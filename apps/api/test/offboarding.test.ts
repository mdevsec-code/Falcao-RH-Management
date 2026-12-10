import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { PERFORMANCE_CRITERIA } from '@falcao-rh/contracts'

import { createTestApp, nextCpf, type TestApp } from './harness'

let t: TestApp
let org: Awaited<ReturnType<TestApp['seedTenant']>>
let other: Awaited<ReturnType<TestApp['seedTenant']>>
const ids = {} as Record<'gone' | 'scheduled' | 'active', string>

type Row = { employeeId: string; done: number; total: number; reviewId: string | null; items: { key: string; doneAt: string | null; note: string }[] }

const call = (role: 'hr' | 'manager', method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, who = org) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: { cookie: who.users[role]!.cookie }, ...(payload ? { payload } : {}) })
const employee = async (name: string) =>
  (await call('hr', 'POST', '/employees', { registration: name, fullName: `Pessoa ${name}`, cpf: nextCpf(), hireDate: '2026-08-01', contractType: 'clt' })).json().id as string

beforeAll(async () => {
  t = await createTestApp()
  org = await t.seedTenant('saida', ['hr', 'manager'])
  other = await t.seedTenant('saida-b', ['hr'])
  ids.gone = await employee('G')
  ids.scheduled = await employee('S')
  ids.active = await employee('A')
  await call('hr', 'POST', `/employees/${ids.gone}/status`, { status: 'terminated', effectiveDate: '2026-12-05', reason: 'Fim de contrato' })
})

afterAll(() => t.close())

describe('desligamentos', () => {
  it('lista desligados com os 7 itens', async () => {
    const res = await call('hr', 'GET', '/offboarding')
    expect(res.statusCode).toBe(200)
    const row = (res.json().terminated as Row[]).find(r => r.employeeId === ids.gone)!
    expect(row.items).toHaveLength(7)
    expect(row.items[0]!.key).toBe('aso_exam')
    expect(row.done).toBe(0)
    expect(row.total).toBe(7)
  })

  it('aparece como programado após parecer de desligamento', async () => {
    const scores = Object.fromEntries(PERFORMANCE_CRITERIA.map(c => [c.key, { score: 2, note: '' }]))
    const review = (
      await call('hr', 'POST', '/performance/reviews', {
        employeeId: ids.scheduled,
        periodStart: '2026-08-01',
        periodEnd: '2026-10-30',
        reviewDate: '2026-10-30',
        evaluatorName: 'RH',
        scores,
        decision: 'terminate',
        justification: 'Não se adaptou à função',
      })
    ).json().id
    expect((await call('hr', 'POST', `/performance/reviews/${review}/finalize`)).statusCode).toBe(200)
    const scheduled = (await call('hr', 'GET', '/offboarding')).json().scheduled as Row[]
    expect(scheduled.map(r => r.employeeId)).toEqual([ids.scheduled])
    expect(scheduled[0]!.reviewId).toBe(review)
  })

  it('marca e desmarca um item', async () => {
    const marked = await call('hr', 'PUT', `/offboarding/${ids.gone}/items/aso_exam`, { done: true, doneAt: '2026-12-01', note: 'Clínica X' })
    expect(marked.statusCode).toBe(200)
    expect(marked.json().done).toBe(1)
    expect(marked.json().items[0]).toEqual({ key: 'aso_exam', doneAt: '2026-12-01', note: 'Clínica X' })

    const unmarked = (await call('hr', 'PUT', `/offboarding/${ids.gone}/items/aso_exam`, { done: false })).json()
    expect(unmarked.done).toBe(0)
    expect(unmarked.items[0].doneAt).toBeNull()
  })

  it('marcar sem data usa hoje', async () => {
    const row = (await call('hr', 'PUT', `/offboarding/${ids.scheduled}/items/notice`, { done: true })).json() as Row
    expect(row.items[1]!.doneAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('pessoa ativa sem parecer não tem checklist', async () => {
    expect((await call('hr', 'PUT', `/offboarding/${ids.active}/items/aso_exam`, { done: true })).statusCode).toBe(404)
  })

  it('item desconhecido é recusado', async () => {
    expect((await call('hr', 'PUT', `/offboarding/${ids.gone}/items/inventado`, { done: true })).statusCode).toBe(400)
  })

  it('gestor não acessa', async () => {
    expect((await call('manager', 'GET', '/offboarding')).statusCode).toBe(403)
  })

  it('outra empresa não enxerga', async () => {
    const res = (await call('hr', 'GET', '/offboarding', undefined, other)).json()
    expect(res).toEqual({ scheduled: [], terminated: [] })
    expect((await call('hr', 'PUT', `/offboarding/${ids.gone}/items/aso_exam`, { done: true }, other)).statusCode).toBe(404)
  })
})
