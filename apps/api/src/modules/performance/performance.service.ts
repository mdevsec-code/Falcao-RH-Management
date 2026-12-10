import { and, desc, eq, type SQL } from 'drizzle-orm'

import {
  can,
  maskCpf,
  reviewAverage,
  reviewFinalizeCheck,
  type ReviewDraftInput,
  type ReviewStatus,
  type ReviewUpdateInput,
} from '@falcao-rh/contracts'

import type { Tx } from '../../db/client'
import { departments, employees, performanceReviews, positions, type ReviewSnapshot } from '../../db/schema'
import type { Ctx } from '../../http/context'
import { audit } from '../../lib/audit'
import { AppError, badRequest } from '../../lib/errors'
import { scopeCondition } from '../employees/employees.service'

type ReviewRow = typeof performanceReviews.$inferSelect

const reviewNotFound = () => new AppError(404, 'not_found', 'Avaliação não encontrada.')
const locked = () => new AppError(409, 'conflict', 'Avaliação finalizada não pode ser alterada.')

const employeeColumns = {
  id: employees.id,
  fullName: employees.fullName,
  registration: employees.registration,
  cpf: employees.cpf,
  hireDate: employees.hireDate,
  departmentName: departments.name,
  positionTitle: positions.title,
}

/** Ficha da pessoa como aparece no formulário, se estiver no escopo de quem pede. */
const employeeInScope = async (tx: Tx, ctx: Ctx, employeeId: string) => {
  const [row] = await tx
    .select(employeeColumns)
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(positions, eq(positions.id, employees.positionId))
    .where(and(eq(employees.id, employeeId), scopeCondition(ctx)))
  if (!row) throw new AppError(404, 'not_found', 'Colaborador não encontrado.')
  return row
}

const loadReview = async (tx: Tx, ctx: Ctx, id: string) => {
  const [row] = await tx
    .select({ review: performanceReviews })
    .from(performanceReviews)
    .innerJoin(employees, eq(employees.id, performanceReviews.employeeId))
    .where(and(eq(performanceReviews.id, id), scopeCondition(ctx)))
  if (!row) throw reviewNotFound()
  return row.review
}

const snapshotOf = (row: Awaited<ReturnType<typeof employeeInScope>>): ReviewSnapshot => ({
  fullName: row.fullName,
  registration: row.registration,
  cpf: row.cpf,
  departmentName: row.departmentName,
  positionTitle: row.positionTitle,
  hireDate: row.hireDate,
})

/** Avaliação com os dados da pessoa: os gravados ao finalizar, ou os atuais no rascunho. */
const present = async (tx: Tx, ctx: Ctx, review: ReviewRow) => {
  const employee = review.employeeSnapshot ?? snapshotOf(await employeeInScope(tx, ctx, review.employeeId))
  const full = can(ctx.role, 'employees.read_sensitive') || review.employeeId === ctx.employeeId
  return { ...review, average: reviewAverage(review.scores), employee: { ...employee, cpf: full ? employee.cpf : maskCpf(employee.cpf) } }
}

export const listReviews = async (tx: Tx, ctx: Ctx, filters: { employeeId?: string; status?: ReviewStatus }) => {
  const conditions: (SQL | undefined)[] = [scopeCondition(ctx)]
  if (filters.employeeId) conditions.push(eq(performanceReviews.employeeId, filters.employeeId))
  if (filters.status) conditions.push(eq(performanceReviews.status, filters.status))
  const rows = await tx
    .select({
      id: performanceReviews.id,
      employeeId: performanceReviews.employeeId,
      employeeName: employees.fullName,
      departmentName: departments.name,
      periodStart: performanceReviews.periodStart,
      periodEnd: performanceReviews.periodEnd,
      reviewDate: performanceReviews.reviewDate,
      evaluatorName: performanceReviews.evaluatorName,
      status: performanceReviews.status,
      decision: performanceReviews.decision,
      scores: performanceReviews.scores,
    })
    .from(performanceReviews)
    .innerJoin(employees, eq(employees.id, performanceReviews.employeeId))
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .where(and(...conditions))
    .orderBy(desc(performanceReviews.reviewDate), desc(performanceReviews.createdAt))
  return rows.map(({ scores, ...row }) => ({ ...row, average: reviewAverage(scores) }))
}

export const getReview = async (tx: Tx, ctx: Ctx, id: string) => present(tx, ctx, await loadReview(tx, ctx, id))

export const createReview = async (tx: Tx, ctx: Ctx, input: ReviewDraftInput) => {
  await employeeInScope(tx, ctx, input.employeeId)
  const [row] = await tx
    .insert(performanceReviews)
    .values({ ...input, tenantId: ctx.tenantId, evaluatorUserId: ctx.userId })
    .returning()
  await audit(tx, ctx, { action: 'performance_review.created', entity: 'performance_review', entityId: row!.id })
  return present(tx, ctx, row!)
}

export const updateReview = async (tx: Tx, ctx: Ctx, id: string, input: ReviewUpdateInput) => {
  const before = await loadReview(tx, ctx, id)
  if (before.status === 'finalized') throw locked()
  const [row] = await tx.update(performanceReviews).set(input).where(eq(performanceReviews.id, id)).returning()
  await audit(tx, ctx, { action: 'performance_review.updated', entity: 'performance_review', entityId: id, changedFields: Object.keys(input) })
  return present(tx, ctx, row!)
}

export const finalizeReview = async (tx: Tx, ctx: Ctx, id: string) => {
  const before = await loadReview(tx, ctx, id)
  if (before.status === 'finalized') throw locked()
  const problem = reviewFinalizeCheck(before)
  if (problem) throw badRequest(problem)
  const snapshot = snapshotOf(await employeeInScope(tx, ctx, before.employeeId))
  const [row] = await tx
    .update(performanceReviews)
    .set({ status: 'finalized', employeeSnapshot: snapshot, finalizedAt: new Date(), finalizedBy: ctx.userId })
    .where(eq(performanceReviews.id, id))
    .returning()
  await audit(tx, ctx, { action: 'performance_review.finalized', entity: 'performance_review', entityId: id, metadata: { decision: before.decision } })
  return present(tx, ctx, row!)
}

export const deleteReview = async (tx: Tx, ctx: Ctx, id: string) => {
  const before = await loadReview(tx, ctx, id)
  if (before.status === 'finalized') throw locked()
  await tx.delete(performanceReviews).where(eq(performanceReviews.id, id))
  await audit(tx, ctx, { action: 'performance_review.deleted', entity: 'performance_review', entityId: id })
}
