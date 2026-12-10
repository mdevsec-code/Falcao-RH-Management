/**
 * Avaliações de experiência e desligamentos de DEMONSTRAÇÃO para a organização
 * "(DEMO)". Tudo FICTÍCIO. Idempotente: não faz nada se já houver avaliações.
 */
import { and, count, eq } from 'drizzle-orm'

import { OFFBOARDING_ITEMS, PERFORMANCE_CRITERIA, type ReviewDecision, type ReviewScores } from '@falcao-rh/contracts'

import { addDays, calendarDate } from '../lib/dates'
import type { Database } from './client'
import { departments, employeeEvents, employees, offboardingItems, performanceReviews, positions, tenants } from './schema'

const NOTES = ['Caprichoso no acabamento', 'Chega antes do turno', 'Precisa melhorar a organização do posto', 'Usa EPI sem precisar lembrar', 'Ajuda os colegas novos', '']

export const seedDemoPerformance = async (db: Database) => {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, 'falcao-demo'))
  if (!tenant) return null
  const T = tenant.id
  const [existing] = await db.select({ value: count() }).from(performanceReviews).where(eq(performanceReviews.tenantId, T))
  if ((existing?.value ?? 0) > 0) return null

  const today = calendarDate()
  const people = await db
    .select({ id: employees.id, fullName: employees.fullName, registration: employees.registration, cpf: employees.cpf, hireDate: employees.hireDate, departmentName: departments.name, positionTitle: positions.title, departmentId: employees.departmentId, positionId: employees.positionId, unitId: employees.unitId })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(positions, eq(positions.id, employees.positionId))
    .where(and(eq(employees.tenantId, T), eq(employees.status, 'active')))
    .orderBy(employees.registration)

  // Notas por pessoa: um perfil base com variação de ±1 por critério.
  const scoresFor = (base: number, seed: number): ReviewScores =>
    Object.fromEntries(
      PERFORMANCE_CRITERIA.map((c, i) => [c.key, { score: Math.min(5, Math.max(1, base + (((seed + i) % 3) - 1))), note: i % 4 === 0 ? NOTES[(seed + i) % NOTES.length]! : '' }]),
    )
  const plan: [number, ReviewDecision, string][] = [
    [5, 'keep', ''],
    [4, 'keep', ''],
    [4, 'keep', ''],
    [3, 'training', 'Precisa da NR-35 antes de trabalhar em altura.'],
    [3, 'reassess_90', 'Evoluiu no último mês; acompanhar mais um período.'],
    [4, 'keep', ''],
    [2, 'terminate', 'Faltas recorrentes sem justificativa e desatenção às normas de segurança.'],
    [5, 'keep', ''],
  ]
  let finalized = 0
  for (const [i, [base, decision, justification]] of plan.entries()) {
    const p = people[i * 3]
    if (!p) break
    const reviewDate = addDays(today, -(10 + i * 21))
    await db.insert(performanceReviews).values({
      tenantId: T,
      employeeId: p.id,
      evaluatorName: 'Otávio Nogueira (gestor de obra)',
      periodStart: addDays(reviewDate, -90),
      periodEnd: reviewDate,
      reviewDate,
      status: 'finalized',
      scores: scoresFor(base, i),
      strengths: base >= 4 ? 'Qualidade de execução e cuidado com o material.' : 'Disposição para aprender.',
      improvements: base >= 4 ? 'Comunicação com a equipe do turno seguinte.' : 'Pontualidade e uso correto dos EPIs.',
      pdi: base >= 4 ? 'Curso de leitura de projetos.' : 'Integração de segurança e acompanhamento semanal do encarregado.',
      developmentAction: base >= 4 ? 'Inscrever no próximo curso do SENAI.' : 'Reunião quinzenal com o encarregado.',
      decision,
      justification,
      employeeSnapshot: { fullName: p.fullName, registration: p.registration, cpf: p.cpf, departmentName: p.departmentName, positionTitle: p.positionTitle, hireDate: p.hireDate },
      finalizedAt: new Date(`${reviewDate}T18:00:00Z`),
    })
    finalized++
  }

  // Rascunhos em andamento.
  for (const p of [people[1], people[4]]) {
    if (!p) continue
    await db.insert(performanceReviews).values({
      tenantId: T,
      employeeId: p.id,
      evaluatorName: 'Otávio Nogueira (gestor de obra)',
      periodStart: addDays(today, -90),
      periodEnd: today,
      reviewDate: today,
      scores: Object.fromEntries(PERFORMANCE_CRITERIA.slice(0, 6).map(c => [c.key, { score: 4, note: '' }])),
    })
  }

  // Duas pessoas em experiência, sem avaliação: aparecem em "experiência vencendo".
  const model = people[0]
  for (const [n, days] of [[1, 42], [2, 80]] as const) {
    if (!model) break
    const hireDate = addDays(today, -days)
    const [row] = await db
      .insert(employees)
      .values({
        tenantId: T,
        registration: `9${String(n).padStart(3, '0')}`,
        fullName: n === 1 ? 'Ruan Carvalho Teles' : 'Jéssica Moura Santana',
        cpf: n === 1 ? '39053344705' : '15350946056',
        departmentId: model.departmentId,
        positionId: model.positionId,
        unitId: model.unitId,
        hireDate,
        contractType: 'clt',
      })
      .returning()
    await db.insert(employeeEvents).values({ tenantId: T, employeeId: row!.id, type: 'hired', effectiveDate: hireDate })
  }

  // Desligados: checklist em andamento nos dois mais recentes.
  const gone = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.tenantId, T), eq(employees.status, 'terminated')))
    .orderBy(employees.terminationDate)
  let partial = 0
  for (const [k, g] of gone.slice(-2).entries()) {
    for (const item of OFFBOARDING_ITEMS.slice(0, 2 + k * 2))
      await db.insert(offboardingItems).values({ tenantId: T, employeeId: g.id, item: item.key, doneAt: addDays(today, -5), note: item.key === 'aso_exam' ? 'Clínica do trabalho, apto' : '' })
    partial++
  }

  return { finalized, drafts: 2, newHires: 2, offboarding: partial }
}
