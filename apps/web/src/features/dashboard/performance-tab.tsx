import { useQuery } from '@tanstack/react-query'
import { AlarmClock, ChartBar, ClipboardCheck, Repeat2, Star, UserMinus } from 'lucide-react'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { PERFORMANCE_CRITERIA } from '@falcao-rh/contracts'

import { KpiCard, SpotlightGrid } from '../../components/kpi'
import { Button } from '../../components/ui/button'
import { Select } from '../../components/ui/field'
import { Badge, EmptyState, ErrorState, Panel, SkeletonKpis, SkeletonPanel } from '../../components/ui/layout'
import { api } from '../../lib/api'
import { formatDate, formatMonth, todayIso } from '../../lib/format'
import { orgQueries } from '../../lib/queries'
import type { PerformanceSummary } from '../../lib/types'
import type { ReviewTarget } from './review-drawer'
import { averageText, averageTone } from './reviews-tab'

const year = new Date().getFullYear()
const PERIODS = {
  '12m': { label: 'Últimos 12 meses', from: undefined, to: undefined },
  current: { label: `Ano de ${year}`, from: `${year}-01-01`, to: todayIso() },
  previous: { label: `Ano de ${year - 1}`, from: `${year - 1}-01-01`, to: `${year - 1}-12-31` },
} as const

const share = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)}%` : '—')
const LABEL = Object.fromEntries(PERFORMANCE_CRITERIA.map(c => [c.key, c.pt]))

export function PerformanceTab({ canManage, onEvaluate }: { canManage: boolean; onEvaluate: (target: ReviewTarget) => void }) {
  const [period, setPeriod] = useState<keyof typeof PERIODS>('12m')
  const [departmentId, setDepartmentId] = useState('')
  const departments = useQuery(orgQueries.departments)
  const filters = { from: PERIODS[period].from, to: PERIODS[period].to, departmentId: departmentId || undefined }
  const query = useQuery({
    queryKey: ['performance', 'summary', filters],
    queryFn: () => api<PerformanceSummary>('/performance/summary', { query: filters }),
    placeholderData: previous => previous,
  })
  const d = query.data

  return (
    <div className="flex flex-col gap-6">
      <div className="grid w-full gap-2 sm:flex sm:w-auto">
        <Select aria-label="Período" value={period} onChange={e => setPeriod(e.target.value as keyof typeof PERIODS)} className="sm:w-48">
          {Object.entries(PERIODS).map(([key, p]) => (
            <option key={key} value={key}>
              {p.label}
            </option>
          ))}
        </Select>
        <Select aria-label="Departamento" value={departmentId} onChange={e => setDepartmentId(e.target.value)} className="sm:w-56">
          <option value="">Todos os departamentos</option>
          {departments.data?.map(dep => (
            <option key={dep.id} value={dep.id}>
              {dep.name}
            </option>
          ))}
        </Select>
      </div>

      {query.isError && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {!d && query.isPending && (
        <>
          <SkeletonKpis />
          <SkeletonPanel chart />
        </>
      )}

      {d && (
        <>
          <SpotlightGrid className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard icon={ClipboardCheck} tone="info" label="Avaliações finalizadas" value={d.finalized} note="No período escolhido" />
            <KpiCard icon={Star} tone="brand" label="Média geral" value={averageText(d.average)} note="Escala de 1 a 5" />
            <KpiCard icon={Repeat2} tone="warn" label="Reavaliar em 90 dias" value={share(d.decisions.reassess_90, d.finalized)} note={`${d.decisions.reassess_90} de ${d.finalized} avaliações`} />
            <KpiCard icon={UserMinus} tone="danger" label="Programar desligamento" value={share(d.decisions.terminate, d.finalized)} note={`${d.decisions.terminate} de ${d.finalized} avaliações`} />
          </SpotlightGrid>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Panel title="Média por competência" icon={ChartBar} aside={<span className="text-[12.5px] text-steel">De 1 a 5</span>}>
              {d.finalized === 0 ? (
                <EmptyState icon={ChartBar} title="Sem avaliações finalizadas no período" />
              ) : (
                <div className="h-[470px]">
                  <ResponsiveContainer>
                    <BarChart data={d.byCriterion.map(c => ({ name: LABEL[c.key], media: c.average }))} layout="vertical" margin={{ left: 8, right: 16 }}>
                      <CartesianGrid horizontal={false} stroke="var(--color-line)" />
                      <XAxis type="number" domain={[0, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fontSize: 12, fill: 'var(--color-steel)' }} />
                      <YAxis type="category" dataKey="name" width={170} tick={{ fontSize: 12, fill: 'var(--color-ink-soft)' }} />
                      <Tooltip formatter={value => [averageText(Number(value)), 'Média']} cursor={{ fill: 'var(--color-sunken)' }} />
                      <Bar dataKey="media" fill="var(--color-brand)" radius={[0, 4, 4, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <div className="flex flex-col gap-6">
              <Panel title="Experiência vencendo" icon={AlarmClock} aside={<span className="text-[12.5px] text-steel">Marcos de 45 e 90 dias</span>}>
                {d.probationDue.length === 0 ? (
                  <p className="px-5 py-4 text-[13.5px] text-steel">Ninguém com marco de experiência sem avaliação nos próximos 15 dias.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {d.probationDue.map(p => {
                      const late = p.dueDate < todayIso()
                      return (
                        <li key={p.employeeId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                          <span className="min-w-0">
                            <span className="block break-words text-[14px] text-ink">{p.fullName}</span>
                            <span className="block text-[12.5px] text-steel">
                              {p.milestone} dias em {formatDate(p.dueDate)} · admissão {formatDate(p.hireDate)}
                            </span>
                          </span>
                          <span className="flex items-center gap-2">
                            <Badge tone={late ? 'danger' : 'warn'}>{late ? 'Atrasada' : 'Em breve'}</Badge>
                            {canManage && (
                              <Button size="sm" onClick={() => onEvaluate({ employeeId: p.employeeId, periodStart: p.hireDate, periodEnd: p.dueDate })}>
                                Avaliar
                              </Button>
                            )}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </Panel>

              <Panel title="Por departamento" icon={ChartBar}>
                {d.byDepartment.length === 0 ? (
                  <p className="px-5 py-4 text-[13.5px] text-steel">Sem dados no período.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {[...d.byDepartment]
                      .sort((a, b) => b.average - a.average)
                      .map(dep => (
                        <li key={dep.departmentId ?? 'none'} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                          <span className="min-w-0 break-words text-ink">{dep.name}</span>
                          <span className="flex shrink-0 items-center gap-2 text-steel">
                            {dep.count} {dep.count === 1 ? 'avaliação' : 'avaliações'}
                            <Badge tone={averageTone(dep.average)}>{averageText(dep.average)}</Badge>
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </Panel>
            </div>
          </div>

          {d.monthly.length > 0 && (
            <Panel title="Evolução mensal" icon={ChartBar} aside={<span className="text-[12.5px] text-steel">Média das avaliações finalizadas em cada mês</span>}>
              <div className="h-56">
                <ResponsiveContainer>
                  <BarChart data={d.monthly.map(m => ({ mes: formatMonth(m.month), media: m.average, avaliacoes: m.count }))} margin={{ left: -16, right: 8 }}>
                    <CartesianGrid vertical={false} stroke="var(--color-line)" />
                    <XAxis dataKey="mes" tick={{ fontSize: 12, fill: 'var(--color-steel)' }} />
                    <YAxis domain={[0, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fontSize: 12, fill: 'var(--color-steel)' }} />
                    <Tooltip formatter={(value, name) => (name === 'media' ? [averageText(Number(value)), 'Média'] : [value, 'Avaliações'])} cursor={{ fill: 'var(--color-sunken)' }} />
                    <Bar dataKey="media" fill="var(--color-info)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          )}
        </>
      )}
    </div>
  )
}
