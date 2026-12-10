import { describe, expect, it } from 'vitest'

import {
  can,
  OFFBOARDING_ITEMS,
  PERFORMANCE_CRITERIA,
  reviewAverage,
  reviewDraftInput,
  reviewFinalizeCheck,
  type CriterionKey,
} from './index'

const all = (score: number) =>
  Object.fromEntries(PERFORMANCE_CRITERIA.map(c => [c.key, { score, note: '' }])) as Record<CriterionKey, { score: number; note: string }>

const complete = {
  periodStart: '2026-10-01',
  periodEnd: '2026-12-01',
  evaluatorName: 'Ana Gestora',
  scores: all(4),
  decision: 'keep' as const,
  justification: '',
}

describe('formulário de avaliação de desempenho', () => {
  it('tem 15 critérios na ordem do formulário', () => {
    expect(PERFORMANCE_CRITERIA.map(c => c.key)).toEqual([
      'quality',
      'productivity',
      'punctuality',
      'attendance',
      'organization',
      'commitment',
      'teamwork',
      'communication',
      'initiative',
      'safety',
      'technical_knowledge',
      'execution_quality',
      'tool_use',
      'procedures',
      'equipment_care',
    ])
    expect(PERFORMANCE_CRITERIA.filter(c => c.group === 'core')).toHaveLength(10)
    expect(PERFORMANCE_CRITERIA.filter(c => c.group === 'technical')).toHaveLength(5)
    const safety = PERFORMANCE_CRITERIA.find(c => c.key === 'safety')!
    expect(safety.pt).toBe('Cumprimento das normas de segurança')
    expect(safety.zh).toBe('符合安全标准')
  })

  it('média ignora notas vazias', () => {
    expect(
      reviewAverage({ quality: { score: 5, note: '' }, productivity: { score: 4, note: '' }, punctuality: { score: null, note: '' } }),
    ).toBe(4.5)
    expect(reviewAverage({})).toBeNull()
    expect(reviewAverage({ quality: { score: 5, note: '' }, productivity: { score: 4, note: '' }, punctuality: { score: 4, note: '' } })).toBe(4.33)
  })

  it('finalizar exige tudo', () => {
    const { equipment_care: _, ...fourteen } = all(3)
    expect(reviewFinalizeCheck({ ...complete, scores: fourteen })).toContain('Preencha a nota de')
    expect(reviewFinalizeCheck({ ...complete, decision: null })).toBe('Escolha o parecer do gestor.')
    expect(reviewFinalizeCheck({ ...complete, decision: 'terminate', justification: '' })).toBe('Justifique o parecer.')
    expect(reviewFinalizeCheck({ ...complete, periodEnd: '2026-09-01' })).toBe('O período termina antes de começar.')
    expect(reviewFinalizeCheck({ ...complete, evaluatorName: '' })).toBe('Informe o avaliador.')
    expect(reviewFinalizeCheck(complete)).toBeNull()
    expect(reviewFinalizeCheck({ ...complete, decision: 'training', justification: 'Precisa de NR-35' })).toBeNull()
  })

  it('nota fora de 1–5 é recusada', () => {
    const base = { employeeId: '7f0e2a0c-1d2b-4c3d-8e4f-5a6b7c8d9e0f', periodStart: '2026-10-01', periodEnd: '2026-12-01', reviewDate: '2026-12-01', evaluatorName: 'Ana' }
    for (const score of [0, 6, 3.5]) expect(reviewDraftInput.safeParse({ ...base, scores: { quality: { score, note: '' } } }).success).toBe(false)
    expect(reviewDraftInput.safeParse({ ...base, scores: { quality: { score: 5, note: '' } } }).success).toBe(true)
    expect(reviewDraftInput.safeParse({ ...base, scores: { inventado: { score: 5, note: '' } } }).success).toBe(false)
  })

  it('checklist de desligamento tem 7 itens', () => {
    expect(OFFBOARDING_ITEMS.map(i => i.key)).toEqual([
      'aso_exam',
      'notice',
      'termination_signed',
      'ppe_returned',
      'access_revoked',
      'guides_delivered',
      'benefits_closed',
    ])
  })

  it('permissões de desempenho', () => {
    expect(can('manager', 'performance.manage')).toBe(true)
    expect(can('manager', 'performance.read')).toBe(true)
    expect(can('employee', 'performance.read')).toBe(false)
    expect(can('hr', 'performance.read')).toBe(true)
    expect(can('hr', 'performance.manage')).toBe(true)
  })
})
