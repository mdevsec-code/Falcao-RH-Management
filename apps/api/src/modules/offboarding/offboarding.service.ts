import { and, desc, eq, inArray } from 'drizzle-orm'

import { OFFBOARDING_ITEMS, type OffboardingItem, type OffboardingItemInput } from '@falcao-rh/contracts'

import type { Tx } from '../../db/client'
import { departments, employees, offboardingItems, performanceReviews } from '../../db/schema'
import type { Ctx } from '../../http/context'
import { audit } from '../../lib/audit'
import { AppError } from '../../lib/errors'
import { calendarDate } from '../../lib/dates'

type Person = { employeeId: string; fullName: string; registration: string; departmentName: string | null; terminationDate: string | null; status: string }

const people = (tx: Tx) =>
  tx
    .select({
      employeeId: employees.id,
      fullName: employees.fullName,
      registration: employees.registration,
      departmentName: departments.name,
      terminationDate: employees.terminationDate,
      status: employees.status,
    })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))

/** Última avaliação finalizada de cada pessoa ativa, quando o parecer é "Programar desligamento". */
const scheduledReviews = async (tx: Tx, employeeId?: string) => {
  const rows = await tx
    .select({ employeeId: performanceReviews.employeeId, reviewId: performanceReviews.id, decision: performanceReviews.decision })
    .from(performanceReviews)
    .innerJoin(employees, eq(employees.id, performanceReviews.employeeId))
    .where(
      and(
        eq(performanceReviews.status, 'finalized'),
        eq(employees.status, 'active'),
        employeeId ? eq(performanceReviews.employeeId, employeeId) : undefined,
      ),
    )
    .orderBy(desc(performanceReviews.finalizedAt))
  const latest = new Map<string, (typeof rows)[number]>()
  for (const row of rows) if (!latest.has(row.employeeId)) latest.set(row.employeeId, row)
  return new Map([...latest].filter(([, r]) => r.decision === 'terminate').map(([id, r]) => [id, r.reviewId]))
}

const withItems = async (tx: Tx, list: Person[], reviews: Map<string, string>) => {
  const done = list.length
    ? await tx.select().from(offboardingItems).where(inArray(offboardingItems.employeeId, list.map(p => p.employeeId)))
    : []
  return list.map(({ status: _, ...person }) => {
    const items = OFFBOARDING_ITEMS.map(({ key }) => {
      const row = done.find(d => d.employeeId === person.employeeId && d.item === key)
      return { key, doneAt: row?.doneAt ?? null, note: row?.note ?? '' }
    })
    return { ...person, reviewId: reviews.get(person.employeeId) ?? null, items, done: items.filter(i => i.doneAt).length, total: items.length }
  })
}

export const listOffboarding = async (tx: Tx) => {
  const reviews = await scheduledReviews(tx)
  const scheduled = reviews.size ? await people(tx).where(inArray(employees.id, [...reviews.keys()])).orderBy(employees.fullName) : []
  const terminated = await people(tx).where(eq(employees.status, 'terminated')).orderBy(desc(employees.terminationDate), employees.fullName)
  return { scheduled: await withItems(tx, scheduled, reviews), terminated: await withItems(tx, terminated, reviews) }
}

export const setOffboardingItem = async (tx: Tx, ctx: Ctx, employeeId: string, item: OffboardingItem, input: OffboardingItemInput) => {
  const [person] = await people(tx).where(eq(employees.id, employeeId))
  const reviews = await scheduledReviews(tx, employeeId)
  if (!person || (person.status !== 'terminated' && !reviews.has(employeeId)))
    throw new AppError(404, 'not_found', 'Desligamento não encontrado.')

  const values = input.done
    ? { doneAt: input.doneAt ?? calendarDate(), doneBy: ctx.userId, note: input.note }
    : { doneAt: null, doneBy: null, note: input.note }
  await tx
    .insert(offboardingItems)
    .values({ tenantId: ctx.tenantId, employeeId, item, ...values })
    .onConflictDoUpdate({ target: [offboardingItems.tenantId, offboardingItems.employeeId, offboardingItems.item], set: values })
  await audit(tx, ctx, { action: 'offboarding_item.updated', entity: 'employee', entityId: employeeId, metadata: { item, done: input.done } })
  const [row] = await withItems(tx, [person], reviews)
  return row!
}
