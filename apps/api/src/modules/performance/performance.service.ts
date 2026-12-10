import { and, desc, eq, gte, inArray, lte, type SQL } from 'drizzle-orm'

import {
  can,
  maskCpf,
  PERFORMANCE_CRITERIA,
  REVIEW_DECISIONS,
  reviewAverage,
  reviewFinalizeCheck,
  type ReviewDecision,
  type ReviewDraftInput,
  type ReviewStatus,
  type ReviewUpdateInput,
} from '@falcao-rh/contracts'

import type { Tx } from '../../db/client'
import { departments, employees, performanceReviews, positions, type ReviewSnapshot } from '../../db/schema'
import type { Ctx } from '../../http/context'
import { audit } from '../../lib/audit'
import { addDays, calendarDate } from '../../lib/dates'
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

// ---------- painel de desempenho ----------

/** Janela de aviso antes do marco, e quanto tempo depois da admissão a experiência ainda importa. */
const DUE_WINDOW_DAYS = 15
const PROBATION_LIMIT_DAYS = 120

/**
 * Próximo marco da experiência (45 ou 90 dias) sem avaliação finalizada perto dele.
 * Uma avaliação conta para o marco se foi feita até 15 dias antes dele, ou depois.
 */
export const probationDue = (hireDate: string, today: string, finalized: { reviewDate: string }[]) => {
  if (hireDate < addDays(today, -PROBATION_LIMIT_DAYS)) return null
  for (const milestone of [45, 90] as const) {
    const dueDate = addDays(hireDate, milestone)
    if (dueDate > addDays(today, DUE_WINDOW_DAYS)) return null
    if (!finalized.some(r => r.reviewDate >= addDays(dueDate, -DUE_WINDOW_DAYS))) return { milestone, dueDate }
  }
  return null
}

const avg = (values: number[]) => (values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 : null)

export const performanceSummary = async (tx: Tx, ctx: Ctx, filters: { from?: string; to?: string; departmentId?: string }) => {
  const today = calendarDate()
  const to = filters.to ?? today
  const from = filters.from ?? addDays(to, -365)
  const rows = await tx
    .select({
      scores: performanceReviews.scores,
      decision: performanceReviews.decision,
      reviewDate: performanceReviews.reviewDate,
      departmentId: employees.departmentId,
      departmentName: departments.name,
    })
    .from(performanceReviews)
    .innerJoin(employees, eq(employees.id, performanceReviews.employeeId))
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .where(
      and(
        scopeCondition(ctx),
        eq(performanceReviews.status, 'finalized'),
        gte(performanceReviews.reviewDate, from),
        lte(performanceReviews.reviewDate, to),
        filters.departmentId ? eq(employees.departmentId, filters.departmentId) : undefined,
      ),
    )
  const averages = rows.map(r => ({ ...r, average: reviewAverage(r.scores)! }))

  const decisions = Object.fromEntries(REVIEW_DECISIONS.map(d => [d, 0])) as Record<ReviewDecision, number>
  for (const r of rows) if (r.decision) decisions[r.decision]++

  const groupBy = <K extends string>(key: (r: (typeof averages)[number]) => K) => {
    const groups = new Map<K, typeof averages>()
    for (const r of averages) groups.set(key(r), [...(groups.get(key(r)) ?? []), r])
    return groups
  }
  const byDepartment = [...groupBy(r => r.departmentId ?? '').values()].map(group => ({
    departmentId: group[0]!.departmentId,
    name: group[0]!.departmentName ?? 'Sem departamento',
    average: avg(group.map(r => r.average))!,
    count: group.length,
  }))
  const monthly = [...groupBy(r => r.reviewDate.slice(0, 7)).entries()]
    .map(([month, group]) => ({ month, average: avg(group.map(r => r.average))!, count: group.length }))
    .sort((a, b) => a.month.localeCompare(b.month))

  // Experiência: pessoas ativas admitidas há até 120 dias e suas avaliações finalizadas.
  const recent = await tx
    .select({ employeeId: employees.id, fullName: employees.fullName, hireDate: employees.hireDate })
    .from(employees)
    .where(
      and(
        scopeCondition(ctx),
        eq(employees.status, 'active'),
        gte(employees.hireDate, addDays(today, -PROBATION_LIMIT_DAYS)),
        filters.departmentId ? eq(employees.departmentId, filters.departmentId) : undefined,
      ),
    )
  const done = recent.length
    ? await tx
        .select({ employeeId: performanceReviews.employeeId, reviewDate: performanceReviews.reviewDate })
        .from(performanceReviews)
        .where(and(eq(performanceReviews.status, 'finalized'), inArray(performanceReviews.employeeId, recent.map(e => e.employeeId))))
    : []
  const probation = recent
    .flatMap(e => {
      const due = probationDue(e.hireDate, today, done.filter(r => r.employeeId === e.employeeId))
      return due ? [{ ...e, ...due }] : []
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))

  return {
    finalized: rows.length,
    average: avg(averages.map(r => r.average)),
    byCriterion: PERFORMANCE_CRITERIA.map(c => ({
      key: c.key,
      average: avg(rows.flatMap(r => (r.scores[c.key]?.score == null ? [] : [r.scores[c.key]!.score!]))),
    })),
    byDepartment,
    decisions,
    monthly,
    probationDue: probation,
  }
}
