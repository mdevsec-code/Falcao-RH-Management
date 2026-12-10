import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { PERFORMANCE_CRITERIA } from '@falcao-rh/contracts'

import { probationDue } from '../src/modules/performance/performance.service'
import { createTestApp, nextCpf, type TestApp } from './harness'

let t: TestApp
let org: Awaited<ReturnType<TestApp['seedTenant']>>
let other: Awaited<ReturnType<TestApp['seedTenant']>>
const ids = {} as Record<'position' | 'newPosition' | 'dept' | 'manager' | 'report' | 'reportCpf' | 'outsider' | 'review', string>

type Who = 'admin' | 'hr' | 'manager' | 'employee'
const call = (role: Who, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, who = org) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: { cookie: who.users[role]!.cookie }, ...(payload ? { payload } : {}) })

const newEmployee = (extra: object = {}) => ({
  registration: `R${Math.random().toString(36).slice(2, 7)}`,
  fullName: 'Pessoa Qualquer',
  cpf: nextCpf(),
  hireDate: '2026-09-01',
  contractType: 'clt',
  ...extra,
})

const scores = (score: number, skip?: string) =>
  Object.fromEntries(PERFORMANCE_CRITERIA.filter(c => c.key !== skip).map(c => [c.key, { score, note: '' }]))

const draft = (employeeId: string, extra: object = {}) => ({
  employeeId,
  periodStart: '2026-09-01',
  periodEnd: '2026-11-30',
  reviewDate: '2026-12-01',
  evaluatorName: 'Gestora Obra',
  ...extra,
})

beforeAll(async () => {
  t = await createTestApp()
  org = await t.seedTenant('desempenho', ['admin', 'hr', 'manager', 'employee'])
  other = await t.seedTenant('desempenho-b', ['hr'])

  ids.position = (await call('admin', 'POST', '/positions', { title: 'Pedreiro', level: 'I' })).json().id
  ids.newPosition = (await call('admin', 'POST', '/positions', { title: 'Encarregado', level: 'I' })).json().id
  ids.dept = (await call('admin', 'POST', '/departments', { name: 'Obras' })).json().id
  ids.manager = (await call('hr', 'POST', '/employees', newEmployee({ fullName: 'Gestora Obra', hireDate: '2024-01-10' }))).json().id
  const report = newEmployee({ fullName: 'Subordinado', managerId: ids.manager, departmentId: ids.dept, positionId: ids.position })
  ids.reportCpf = report.cpf
  ids.report = (await call('hr', 'POST', '/employees', report)).json().id
  ids.outsider = (await call('hr', 'POST', '/employees', newEmployee({ fullName: 'Fora da Equipe' }))).json().id

  const members = (await call('admin', 'GET', '/members')).json() as { id: string; role: string }[]
  const byRole = Object.fromEntries(members.map(m => [m.role, m.id]))
  await call('admin', 'PATCH', `/members/${byRole.manager}`, { employeeId: ids.manager })
})

afterAll(() => t.close())

describe('avaliações de desempenho', () => {
  it('RH cria rascunho, edita e finaliza', async () => {
    const created = await call('hr', 'POST', '/performance/reviews', draft(ids.report, { scores: { quality: { score: 4, note: 'Capricho' } } }))
    expect(created.statusCode).toBe(201)
    const review = created.json()
    expect(review.status).toBe('draft')
    expect(review.evaluatorName).toBe('Gestora Obra')
    ids.review = review.id

    const edited = await call('hr', 'PATCH', `/performance/reviews/${ids.review}`, { strengths: 'Pontual', scores: scores(4), decision: 'keep' })
    expect(edited.statusCode).toBe(200)
    expect(edited.json().strengths).toBe('Pontual')

    const done = await call('hr', 'POST', `/performance/reviews/${ids.review}/finalize`)
    expect(done.statusCode).toBe(200)
    expect(done.json().status).toBe('finalized')
    expect(done.json().finalizedAt).toBeTruthy()
    expect(done.json().employee.fullName).toBe('Subordinado')
  })

  it('finalizar incompleto explica o que falta', async () => {
    const id = (await call('hr', 'POST', '/performance/reviews', draft(ids.report, { scores: scores(3, 'equipment_care'), decision: 'keep' }))).json().id
    const response = await call('hr', 'POST', `/performance/reviews/${id}/finalize`)
    expect(response.statusCode).toBe(400)
    expect(response.json().message).toContain('Preencha a nota de')
    expect((await call('hr', 'DELETE', `/performance/reviews/${id}`)).statusCode).toBe(204)
  })

  it('finalizada não muda', async () => {
    const edit = await call('hr', 'PATCH', `/performance/reviews/${ids.review}`, { strengths: 'mudou' })
    expect(edit.statusCode).toBe(409)
    expect(edit.json().message).toBe('Avaliação finalizada não pode ser alterada.')
    expect((await call('hr', 'POST', `/performance/reviews/${ids.review}/finalize`)).statusCode).toBe(409)
    expect((await call('hr', 'DELETE', `/performance/reviews/${ids.review}`)).statusCode).toBe(409)
  })

  it('snapshot mantém os dados da época', async () => {
    expect((await call('hr', 'PATCH', `/employees/${ids.report}`, { positionId: ids.newPosition })).statusCode).toBe(200)
    const review = (await call('hr', 'GET', `/performance/reviews/${ids.review}`)).json()
    expect(review.employee.positionTitle).toBe('Pedreiro')
    expect(review.employee.departmentName).toBe('Obras')
  })

  it('lista com média e histórico por pessoa', async () => {
    const list = (await call('hr', 'GET', `/performance/reviews?employeeId=${ids.report}`)).json() as { id: string; average: number; status: string }[]
    expect(list).toHaveLength(1)
    expect(list[0]!.average).toBe(4)
    expect(list[0]!.status).toBe('finalized')
  })

  it('gestor avalia só a equipe', async () => {
    const mine = await call('manager', 'POST', '/performance/reviews', draft(ids.report))
    expect(mine.statusCode).toBe(201)
    expect((await call('manager', 'POST', '/performance/reviews', draft(ids.outsider))).statusCode).toBe(404)

    const outsiderReview = (await call('hr', 'POST', '/performance/reviews', draft(ids.outsider))).json().id
    expect((await call('manager', 'GET', `/performance/reviews/${outsiderReview}`)).statusCode).toBe(404)
    expect((await call('manager', 'PATCH', `/performance/reviews/${outsiderReview}`, { pdi: 'x' })).statusCode).toBe(404)
    const list = (await call('manager', 'GET', '/performance/reviews')).json() as { employeeId: string }[]
    expect(list.every(r => r.employeeId === ids.report)).toBe(true)
  })

  it('gestor vê CPF mascarado; RH vê completo', async () => {
    const asManager = (await call('manager', 'GET', `/performance/reviews/${ids.review}`)).json()
    expect(asManager.employee.cpf).not.toBe(ids.reportCpf)
    expect(asManager.employee.cpf).toContain('*')
    expect((await call('hr', 'GET', `/performance/reviews/${ids.review}`)).json().employee.cpf).toBe(ids.reportCpf)
  })

  it('outra empresa não enxerga', async () => {
    expect((await call('hr', 'GET', `/performance/reviews/${ids.review}`, undefined, other)).statusCode).toBe(404)
    expect((await call('hr', 'GET', '/performance/reviews', undefined, other)).json()).toEqual([])
  })

  it('colaborador sem permissão', async () => {
    expect((await call('employee', 'GET', '/performance/reviews')).statusCode).toBe(403)
  })

  it('nota fora de 1–5 é recusada na entrada', async () => {
    expect((await call('hr', 'POST', '/performance/reviews', draft(ids.report, { scores: { quality: { score: 7, note: '' } } }))).statusCode).toBe(400)
  })
})

describe('marcos da experiência', () => {
  const today = '2026-12-09'
  it('aponta o marco de 45 ou 90 dias sem avaliação', () => {
    expect(probationDue('2026-10-25', today, [])).toEqual({ milestone: 45, dueDate: '2026-12-09' })
    expect(probationDue('2026-11-05', today, [])).toEqual({ milestone: 45, dueDate: '2026-12-20' })
    expect(probationDue('2026-11-20', today, [])).toBeNull()
    expect(probationDue('2026-09-10', today, [])).toEqual({ milestone: 45, dueDate: '2026-10-25' })
    expect(probationDue('2026-09-10', today, [{ reviewDate: '2026-10-20' }])).toEqual({ milestone: 90, dueDate: '2026-12-09' })
    expect(probationDue('2026-09-10', today, [{ reviewDate: '2026-10-20' }, { reviewDate: '2026-12-01' }])).toBeNull()
    expect(probationDue('2026-08-01', today, [])).toBeNull()
  })
})

describe('resumo do painel de desempenho', () => {
  it('calcula médias, pareceres e ignora rascunhos', async () => {
    const id = (await call('hr', 'POST', '/performance/reviews', draft(ids.outsider, { scores: scores(2), decision: 'terminate', justification: 'Faltas seguidas' }))).json().id
    expect((await call('hr', 'POST', `/performance/reviews/${id}/finalize`)).statusCode).toBe(200)

    const summary = (await call('hr', 'GET', '/performance/summary?from=2026-01-01&to=2026-12-31')).json()
    expect(summary.finalized).toBe(2)
    expect(summary.average).toBe(3)
    expect(summary.byCriterion).toHaveLength(15)
    expect(summary.byCriterion[0]).toEqual({ key: 'quality', average: 3 })
    expect(summary.decisions).toEqual({ keep: 1, training: 0, reassess_90: 0, terminate: 1 })
    expect(summary.monthly).toEqual([{ month: '2026-12', average: 3, count: 2 }])
    expect(summary.byDepartment).toContainEqual({ departmentId: ids.dept, name: 'Obras', average: 4, count: 1 })
    expect(Array.isArray(summary.probationDue)).toBe(true)
  })

  it('gestor vê só o resumo da equipe', async () => {
    const summary = (await call('manager', 'GET', '/performance/summary?from=2026-01-01&to=2026-12-31')).json()
    expect(summary.finalized).toBe(1)
    expect(summary.average).toBe(4)
  })
})
