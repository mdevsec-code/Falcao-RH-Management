import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Printer, Save } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import {
  PERFORMANCE_CRITERIA,
  REVIEW_DECISION_LABELS,
  REVIEW_DECISIONS,
  reviewAverage,
  reviewFinalizeCheck,
  type CriterionKey,
  type ReviewDecision,
  type ReviewScores,
} from '@falcao-rh/contracts'

import { Button } from '../../components/ui/button'
import { Drawer } from '../../components/ui/drawer'
import { Field, Input, Select, Textarea } from '../../components/ui/field'
import { Badge, Skeleton } from '../../components/ui/layout'
import { api, ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { formatDate, todayIso } from '../../lib/format'
import type { EmployeeListItem, Page, ReviewDetail } from '../../lib/types'

/** O que abre a gaveta: uma avaliação existente, ou uma nova (opcionalmente já com a pessoa e o período). */
export type ReviewTarget = { id?: string; employeeId?: string; periodStart?: string; periodEnd?: string }

type Form = {
  employeeId: string
  periodStart: string
  periodEnd: string
  reviewDate: string
  evaluatorName: string
  scores: ReviewScores
  strengths: string
  improvements: string
  pdi: string
  developmentAction: string
  decision: ReviewDecision | null
  justification: string
}

const blank = (target: ReviewTarget, evaluator: string): Form => ({
  employeeId: target.employeeId ?? '',
  periodStart: target.periodStart ?? '',
  periodEnd: target.periodEnd ?? todayIso(),
  reviewDate: todayIso(),
  evaluatorName: evaluator,
  scores: {},
  strengths: '',
  improvements: '',
  pdi: '',
  developmentAction: '',
  decision: null,
  justification: '',
})

export const openPrint = (id: string) => window.open(`/impressos/avaliacao/${id}`, '_blank', 'noopener')

const fail = (error: unknown) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar a avaliação.')

export function ReviewDrawer({ target, onClose, evaluator, canManage }: { target: ReviewTarget | null; onClose: () => void; evaluator: string; canManage: boolean }) {
  const queryClient = useQueryClient()
  const id = target?.id
  const detail = useQuery({ queryKey: ['performance', 'review', id], queryFn: () => api<ReviewDetail>(`/performance/reviews/${id}`), enabled: !!id })
  // shortcut: lista as 100 primeiras pessoas ativas; trocar por busca assíncrona quando o quadro passar disso (ROADMAP).
  const people = useQuery({
    queryKey: ['employees', 'review-picker'],
    queryFn: () => api<Page<EmployeeListItem>>('/employees', { query: { status: 'active', pageSize: 100 } }),
    enabled: !!target && !id,
  })
  const [form, setForm] = useState<Form>(() => blank({}, evaluator))
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    setProblem(null)
    if (!target) return
    if (!target.id) setForm(blank(target, evaluator))
    else if (detail.data) {
      const { employeeId, periodStart, periodEnd, reviewDate, evaluatorName, scores, strengths, improvements, pdi, developmentAction, decision, justification } = detail.data
      setForm({ employeeId, periodStart, periodEnd, reviewDate, evaluatorName, scores, strengths, improvements, pdi, developmentAction, decision, justification })
    }
  }, [target, detail.data, evaluator])

  const readOnly = !canManage || detail.data?.status === 'finalized'
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm(f => ({ ...f, [key]: value }))
  const setScore = (key: CriterionKey, patch: Partial<{ score: number | null; note: string }>) =>
    setForm(f => ({ ...f, scores: { ...f.scores, [key]: { score: f.scores[key]?.score ?? null, note: f.scores[key]?.note ?? '', ...patch } } }))

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['performance'] })
  const save = useMutation({
    mutationFn: async () => {
      const { employeeId, ...rest } = form
      if (id) return api<ReviewDetail>(`/performance/reviews/${id}`, { method: 'PATCH', body: rest })
      return api<ReviewDetail>('/performance/reviews', { method: 'POST', body: form })
    },
  })
  const finalize = useMutation({ mutationFn: (reviewId: string) => api<ReviewDetail>(`/performance/reviews/${reviewId}/finalize`, { method: 'POST' }) })

  const saveDraft = () =>
    save.mutate(undefined, {
      onSuccess: () => {
        toast.success('Rascunho salvo.')
        void refresh()
        onClose()
      },
      onError: fail,
    })

  const submit = async () => {
    const message = !form.employeeId ? 'Escolha o colaborador.' : !form.periodStart ? 'Informe o início do período.' : reviewFinalizeCheck(form)
    setProblem(message)
    if (message) return
    try {
      const saved = await save.mutateAsync()
      await finalize.mutateAsync(saved.id)
      toast.success('Avaliação finalizada.')
      void refresh()
      openPrint(saved.id)
      onClose()
    } catch (error) {
      fail(error)
      void refresh()
    }
  }

  const average = reviewAverage(form.scores)
  const busy = save.isPending || finalize.isPending
  const status = detail.data?.status

  return (
    <Drawer
      open={!!target}
      onOpenChange={open => !open && onClose()}
      title={id ? `Avaliação de ${detail.data?.employee.fullName ?? '…'}` : 'Nova avaliação de desempenho'}
      description="Formulário de avaliação (experiência). Notas de 1 a 5."
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] text-steel">
            Média <strong className="num text-ink">{average?.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) ?? '—'}</strong>
          </span>
          <div className="flex flex-wrap gap-2">
            {id && status === 'finalized' && (
              <Button variant="primary" onClick={() => openPrint(id)}>
                <Printer className="size-4" aria-hidden /> Imprimir formulário
              </Button>
            )}
            {id && status === 'draft' && (
              <Button onClick={() => openPrint(id)}>
                <Printer className="size-4" aria-hidden /> Prévia
              </Button>
            )}
            {!readOnly && (
              <>
                <Button onClick={saveDraft} loading={save.isPending && !finalize.isPending} disabled={busy || !form.employeeId || !form.periodStart}>
                  <Save className="size-4" aria-hidden /> Salvar rascunho
                </Button>
                <Button variant="primary" onClick={() => void submit()} loading={finalize.isPending} disabled={busy}>
                  <CheckCircle2 className="size-4" aria-hidden /> Finalizar
                </Button>
              </>
            )}
          </div>
        </div>
      }
    >
      {id && detail.isPending ? (
        <Skeleton className="h-96" />
      ) : (
        <fieldset disabled={readOnly} className="flex flex-col gap-6">
          {status === 'finalized' && (
            <p className="flex items-center gap-2 text-[13px] text-steel">
              <Badge tone="ok">Finalizada</Badge> em {formatDate(detail.data?.finalizedAt?.slice(0, 10))}. Não pode mais ser alterada.
            </p>
          )}

          <Section title="Dados do colaborador" zh="员工信息">
            {id ? (
              <dl className="grid gap-x-4 gap-y-2 text-[13.5px] sm:grid-cols-2">
                {(
                  [
                    ['Nome', detail.data?.employee.fullName],
                    ['Matrícula', detail.data?.employee.registration],
                    ['Departamento', detail.data?.employee.departmentName ?? '—'],
                    ['Cargo', detail.data?.employee.positionTitle ?? '—'],
                    ['Admissão', formatDate(detail.data?.employee.hireDate)],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-[12px] text-steel">{label}</dt>
                    <dd className="text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <Field label="Colaborador" required>
                {props => (
                  <Select {...props} value={form.employeeId} onChange={e => set('employeeId', e.target.value)}>
                    <option value="">Escolha…</option>
                    {people.data?.items.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} · {p.registration}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Período: de" required>{props => <Input {...props} type="date" value={form.periodStart} onChange={e => set('periodStart', e.target.value)} />}</Field>
              <Field label="Até" required>{props => <Input {...props} type="date" value={form.periodEnd} onChange={e => set('periodEnd', e.target.value)} />}</Field>
              <Field label="Avaliador" required>{props => <Input {...props} value={form.evaluatorName} onChange={e => set('evaluatorName', e.target.value)} />}</Field>
              <Field label="Data da avaliação" required>{props => <Input {...props} type="date" value={form.reviewDate} onChange={e => set('reviewDate', e.target.value)} />}</Field>
            </div>
          </Section>

          {(['core', 'technical'] as const).map(group => (
            <Section key={group} title={group === 'core' ? 'Competências avaliadas' : 'Competências técnicas'} zh={group === 'core' ? '核心评估维度' : '技术技能'}>
              <ul className="flex flex-col divide-y divide-line">
                {PERFORMANCE_CRITERIA.filter(c => c.group === group).map(c => (
                  <li key={c.key} className="flex flex-col gap-2 py-3 first:pt-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span id={`crit-${c.key}`} className="text-[14px] text-ink">
                        {c.pt} <span className="text-[12px] text-steel">{c.zh}</span>
                      </span>
                      <ScorePicker labelledBy={`crit-${c.key}`} value={form.scores[c.key]?.score ?? null} onChange={score => setScore(c.key, { score })} />
                    </div>
                    <Input
                      aria-label={`Observação: ${c.pt}`}
                      placeholder="Observação (opcional)"
                      value={form.scores[c.key]?.note ?? ''}
                      onChange={e => setScore(c.key, { note: e.target.value })}
                      className="h-9 text-[13px]"
                    />
                  </li>
                ))}
              </ul>
            </Section>
          ))}

          <Section title="Feedback e PDI" zh="反馈与个人发展计划">
            <Field label="Pontos fortes">{props => <Textarea {...props} rows={2} value={form.strengths} onChange={e => set('strengths', e.target.value)} />}</Field>
            <Field label="Oportunidades de melhoria">{props => <Textarea {...props} rows={2} value={form.improvements} onChange={e => set('improvements', e.target.value)} />}</Field>
            <Field label="Plano de Desenvolvimento Individual (PDI)">{props => <Textarea {...props} rows={2} value={form.pdi} onChange={e => set('pdi', e.target.value)} />}</Field>
            <Field label="Ação de desenvolvimento">{props => <Textarea {...props} rows={2} value={form.developmentAction} onChange={e => set('developmentAction', e.target.value)} />}</Field>
          </Section>

          <Section title="Parecer do gestor" zh="领导层意见">
            <div role="radiogroup" aria-label="Parecer do gestor" className="grid gap-2 sm:grid-cols-2">
              {REVIEW_DECISIONS.map(d => (
                <label
                  key={d}
                  className={cn(
                    'flex cursor-pointer items-center gap-2.5 rounded-sm border px-3 py-2.5 text-[13.5px] transition-colors has-focus-visible:ring-2 has-focus-visible:ring-brand',
                    form.decision === d ? (d === 'terminate' ? 'border-danger/50 bg-danger-soft text-danger' : 'border-brand bg-brand-soft text-ink') : 'border-line text-ink-soft hover:border-line-strong',
                  )}
                >
                  <input type="radio" name="decision" className="sr-only" checked={form.decision === d} onChange={() => set('decision', d)} />
                  <span>
                    {REVIEW_DECISION_LABELS[d].pt} <span className="text-[12px] opacity-70">{REVIEW_DECISION_LABELS[d].zh}</span>
                  </span>
                </label>
              ))}
            </div>
            <Field label="Justificativa" required={!!form.decision && form.decision !== 'keep'}>
              {props => <Textarea {...props} rows={2} value={form.justification} onChange={e => set('justification', e.target.value)} />}
            </Field>
          </Section>

          {problem && (
            <p role="alert" className="rounded-sm bg-danger-soft px-3 py-2 text-[13.5px] text-danger">
              {problem}
            </p>
          )}
        </fieldset>
      )}
    </Drawer>
  )
}

function Section({ title, zh, children }: { title: string; zh: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="border-b border-line pb-1.5 text-[12px] font-semibold tracking-[0.1em] text-steel uppercase">
        {title} <span className="font-normal tracking-normal normal-case">{zh}</span>
      </h3>
      {children}
    </section>
  )
}

/** Nota 1–5: grupo de rádios nativos (teclado e leitor de tela), com aparência de botões. */
function ScorePicker({ value, onChange, labelledBy }: { value: number | null; onChange: (score: number) => void; labelledBy: string }) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="flex gap-1">
      {[1, 2, 3, 4, 5].map(n => (
        <label
          key={n}
          className={cn(
            'num flex size-9 cursor-pointer items-center justify-center rounded-sm border text-[14px] font-semibold transition-colors has-focus-visible:ring-2 has-focus-visible:ring-brand',
            value === n ? (n <= 2 ? 'border-danger bg-danger text-snow' : n === 3 ? 'border-brand-strong bg-brand text-brand-ink' : 'border-ok bg-ok text-snow') : 'border-line text-steel hover:border-line-strong hover:text-ink',
          )}
        >
          <input type="radio" name={labelledBy} className="sr-only" checked={value === n} onChange={() => onChange(n)} aria-label={`Nota ${n}`} />
          {n}
        </label>
      ))}
    </div>
  )
}
