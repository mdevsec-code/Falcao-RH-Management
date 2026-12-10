import { z } from 'zod'

import { uuid } from './schemas'

// ---------- avaliação de desempenho (formulário bilíngue de experiência) ----------

/** Critérios na ordem do formulário em papel da Falcão (绩效评估表). */
export const PERFORMANCE_CRITERIA = [
  { key: 'quality', group: 'core', pt: 'Qualidade do Trabalho', zh: '工作质量' },
  { key: 'productivity', group: 'core', pt: 'Produtividade', zh: '生产率' },
  { key: 'punctuality', group: 'core', pt: 'Pontualidade', zh: '准时性' },
  { key: 'attendance', group: 'core', pt: 'Assiduidade', zh: '出勤率' },
  { key: 'organization', group: 'core', pt: 'Organização', zh: '组织' },
  { key: 'commitment', group: 'core', pt: 'Comprometimento', zh: '承诺' },
  { key: 'teamwork', group: 'core', pt: 'Trabalho em Equipe', zh: '团队合作' },
  { key: 'communication', group: 'core', pt: 'Comunicação', zh: '沟通' },
  { key: 'initiative', group: 'core', pt: 'Iniciativa', zh: '倡议' },
  { key: 'safety', group: 'core', pt: 'Cumprimento das normas de segurança', zh: '符合安全标准' },
  { key: 'technical_knowledge', group: 'technical', pt: 'Conhecimento Técnico', zh: '技术知识' },
  { key: 'execution_quality', group: 'technical', pt: 'Qualidade da execução', zh: '执行质量' },
  { key: 'tool_use', group: 'technical', pt: 'Uso correto de ferramentas', zh: '正确使用工具' },
  { key: 'procedures', group: 'technical', pt: 'Cumprimento dos procedimentos', zh: '遵守程序' },
  { key: 'equipment_care', group: 'technical', pt: 'Conservação de equipamentos', zh: '设备维护' },
] as const satisfies readonly { key: string; group: 'core' | 'technical'; pt: string; zh: string }[]
export type CriterionKey = (typeof PERFORMANCE_CRITERIA)[number]['key']
const CRITERION_KEYS = PERFORMANCE_CRITERIA.map(c => c.key) as [CriterionKey, ...CriterionKey[]]

export const REVIEW_STATUSES = ['draft', 'finalized'] as const
export type ReviewStatus = (typeof REVIEW_STATUSES)[number]
export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = { draft: 'Rascunho', finalized: 'Finalizada' }

export const REVIEW_DECISIONS = ['keep', 'training', 'reassess_90', 'terminate'] as const
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number]
export const REVIEW_DECISION_LABELS: Record<ReviewDecision, { pt: string; zh: string }> = {
  keep: { pt: 'Permanecer na função', zh: '保持原职' },
  training: { pt: 'Necessita Treinamento', zh: '需要接受培训。' },
  reassess_90: { pt: 'Reavaliar em 90 dias', zh: '90天内进行评估' },
  terminate: { pt: 'Programar desligamento', zh: '办理员工离职手续' },
}

export type CriterionScore = { score: number | null; note: string }
export type ReviewScores = Partial<Record<CriterionKey, CriterionScore>>

const isoDate = z.iso.date()
const longText = z.string().trim().max(2000).default('')
const criterionScore = z.object({
  score: z.number().int('Nota de 1 a 5.').min(1, 'Nota de 1 a 5.').max(5, 'Nota de 1 a 5.').nullable(),
  note: z.string().trim().max(500).default(''),
})

const reviewFields = {
  periodStart: isoDate,
  periodEnd: isoDate,
  reviewDate: isoDate,
  evaluatorName: z.string().trim().min(1, 'Informe o avaliador.').max(120),
  // Objeto estrito em vez de partialRecord: o validador do Fastify não lida bem com chaves por enum.
  scores: z
    .strictObject(Object.fromEntries(CRITERION_KEYS.map(k => [k, criterionScore.optional()])) as Record<CriterionKey, z.ZodOptional<typeof criterionScore>>)
    .default({}),
  strengths: longText,
  improvements: longText,
  pdi: longText,
  developmentAction: longText,
  decision: z.enum(REVIEW_DECISIONS).nullable().default(null),
  justification: longText,
}

export const reviewDraftInput = z.object({ employeeId: uuid, ...reviewFields })
export type ReviewDraftInput = z.infer<typeof reviewDraftInput>

export const reviewUpdateInput = z.object(reviewFields).partial()
export type ReviewUpdateInput = z.infer<typeof reviewUpdateInput>

/** O que falta para finalizar, na ordem do formulário; `null` quando está completa. */
export const reviewFinalizeCheck = (review: {
  periodStart: string
  periodEnd: string
  evaluatorName: string
  scores: ReviewScores
  decision: ReviewDecision | null
  justification: string
}): string | null => {
  if (review.periodEnd < review.periodStart) return 'O período termina antes de começar.'
  if (!review.evaluatorName.trim()) return 'Informe o avaliador.'
  const missing = PERFORMANCE_CRITERIA.find(c => review.scores[c.key]?.score == null)
  if (missing) return `Preencha a nota de ${missing.pt}.`
  if (!review.decision) return 'Escolha o parecer do gestor.'
  if (review.decision !== 'keep' && review.justification.trim().length < 3) return 'Justifique o parecer.'
  return null
}

/** Média das notas preenchidas, com 2 casas; `null` sem nenhuma nota. */
export const reviewAverage = (scores: ReviewScores): number | null => {
  const values = Object.values(scores).flatMap(s => (s?.score == null ? [] : [s.score]))
  if (!values.length) return null
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100
}

// ---------- checklist de desligamento ----------

export const OFFBOARDING_ITEMS = [
  { key: 'aso_exam', label: 'Exame demissional (ASO) realizado' },
  { key: 'notice', label: 'Aviso prévio / comunicação formal entregue' },
  { key: 'termination_signed', label: 'Homologação / assinatura da rescisão' },
  { key: 'ppe_returned', label: 'Devolução de EPI, uniforme e crachá' },
  { key: 'access_revoked', label: 'Baixa de acessos (sistemas, obra, transporte)' },
  { key: 'guides_delivered', label: 'Guias entregues (FGTS, seguro-desemprego)' },
  { key: 'benefits_closed', label: 'Benefícios encerrados (VA/VR, transporte)' },
] as const
export type OffboardingItem = (typeof OFFBOARDING_ITEMS)[number]['key']
export const OFFBOARDING_ITEM_KEYS = OFFBOARDING_ITEMS.map(i => i.key) as [OffboardingItem, ...OffboardingItem[]]

export const offboardingItemInput = z.object({
  done: z.boolean(),
  doneAt: isoDate.nullable().default(null),
  note: z.string().trim().max(500).default(''),
})
export type OffboardingItemInput = z.infer<typeof offboardingItemInput>
