/**
 * Avaliação de desempenho (experiência) e checklist de desligamento.
 * Isolamento por tenant, privilégios, chaves compostas e a trava da avaliação
 * finalizada na migração `0020_performance_offboarding_security.sql`.
 */
import { date, index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'

import { OFFBOARDING_ITEM_KEYS, REVIEW_DECISIONS, REVIEW_STATUSES, type ReviewScores } from '@falcao-rh/contracts'

import { employees, tenants } from './domain'

const id = () => uuid('id').primaryKey().defaultRandom()
const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' })
const employeeId = () =>
  uuid('employee_id')
    .notNull()
    .references(() => employees.id, { onDelete: 'cascade' })
const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()

/** Dados da pessoa como estavam ao finalizar: o histórico não muda quando a ficha muda. */
export type ReviewSnapshot = {
  fullName: string
  registration: string
  cpf: string
  departmentName: string | null
  positionTitle: string | null
  hireDate: string
}

export const reviewStatusEnum = pgEnum('review_status', REVIEW_STATUSES)
export const reviewDecisionEnum = pgEnum('review_decision', REVIEW_DECISIONS)
export const offboardingItemEnum = pgEnum('offboarding_item', OFFBOARDING_ITEM_KEYS)

export const performanceReviews = pgTable(
  'performance_reviews',
  {
    id: id(),
    tenantId: tenantId(),
    employeeId: employeeId(),
    evaluatorUserId: uuid('evaluator_user_id'),
    evaluatorName: text('evaluator_name').notNull(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    reviewDate: date('review_date').notNull(),
    status: reviewStatusEnum('status').default('draft').notNull(),
    scores: jsonb('scores').$type<ReviewScores>().default({}).notNull(),
    strengths: text('strengths').default('').notNull(),
    improvements: text('improvements').default('').notNull(),
    pdi: text('pdi').default('').notNull(),
    developmentAction: text('development_action').default('').notNull(),
    decision: reviewDecisionEnum('decision'),
    justification: text('justification').default('').notNull(),
    employeeSnapshot: jsonb('employee_snapshot').$type<ReviewSnapshot>(),
    finalizedAt: timestamp('finalized_at', { withTimezone: true }),
    finalizedBy: uuid('finalized_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [index('performance_reviews_employee_idx').on(t.tenantId, t.employeeId, t.reviewDate)],
)

export const offboardingItems = pgTable(
  'offboarding_items',
  {
    id: id(),
    tenantId: tenantId(),
    employeeId: employeeId(),
    item: offboardingItemEnum('item').notNull(),
    doneAt: date('done_at'),
    doneBy: uuid('done_by'),
    note: text('note').default('').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [uniqueIndex('offboarding_items_employee_item_uq').on(t.tenantId, t.employeeId, t.item)],
)
