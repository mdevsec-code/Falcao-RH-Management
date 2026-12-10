import { useQuery } from '@tanstack/react-query'
import { ClipboardCheck, Plus } from 'lucide-react'
import { useState } from 'react'

import { REVIEW_DECISION_LABELS, REVIEW_STATUS_LABELS, REVIEW_STATUSES, type ReviewStatus } from '@falcao-rh/contracts'

import { Button } from '../../components/ui/button'
import { DataTable } from '../../components/ui/data-table'
import { Select } from '../../components/ui/field'
import { Badge, ErrorState } from '../../components/ui/layout'
import { api } from '../../lib/api'
import { formatDate } from '../../lib/format'
import type { ReviewListItem } from '../../lib/types'
import { ReviewDrawer, type ReviewTarget } from './review-drawer'

export const averageText = (n: number | null) => (n == null ? '—' : n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }))
export const averageTone = (n: number | null) => (n == null ? 'neutral' : n < 3 ? 'danger' : n < 4 ? 'warn' : 'ok')

export function ReviewsTab({ canManage, evaluator, target, setTarget }: { canManage: boolean; evaluator: string; target: ReviewTarget | null; setTarget: (t: ReviewTarget | null) => void }) {
  const [employeeId, setEmployeeId] = useState('')
  const [status, setStatus] = useState<ReviewStatus | ''>('')
  const all = useQuery({ queryKey: ['performance', 'reviews'], queryFn: () => api<ReviewListItem[]>('/performance/reviews') })
  const people = [...new Map((all.data ?? []).map(r => [r.employeeId, r.employeeName])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const rows = (all.data ?? []).filter(r => (!employeeId || r.employeeId === employeeId) && (!status || r.status === status))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid w-full gap-2 sm:flex sm:w-auto">
          <Select aria-label="Colaborador" value={employeeId} onChange={e => setEmployeeId(e.target.value)} className="sm:w-64">
            <option value="">Todas as pessoas</option>
            {people.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
          <Select aria-label="Situação" value={status} onChange={e => setStatus(e.target.value as ReviewStatus | '')} className="sm:w-44">
            <option value="">Todas as situações</option>
            {REVIEW_STATUSES.map(s => (
              <option key={s} value={s}>
                {REVIEW_STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </div>
        {canManage && (
          <Button variant="primary" onClick={() => setTarget({})}>
            <Plus className="size-4" aria-hidden /> Nova avaliação
          </Button>
        )}
      </div>

      {all.isError ? (
        <ErrorState error={all.error} onRetry={() => all.refetch()} />
      ) : (
        <DataTable
          rows={rows}
          loading={all.isPending}
          empty={employeeId ? 'Nenhuma avaliação desta pessoa' : 'Nenhuma avaliação ainda'}
          emptyIcon={ClipboardCheck}
          emptyHint={canManage ? 'Use “Nova avaliação” para preencher o formulário de experiência.' : undefined}
          onRowClick={r => setTarget({ id: r.id })}
          minWidth={820}
          columns={[
            { label: 'Colaborador', render: r => <span className="font-medium text-ink">{r.employeeName}</span> },
            { label: 'Período', render: r => `${formatDate(r.periodStart)} a ${formatDate(r.periodEnd)}` },
            { label: 'Avaliador', render: r => r.evaluatorName },
            { label: 'Média', render: r => <Badge tone={averageTone(r.average)}>{averageText(r.average)}</Badge> },
            { label: 'Parecer', render: r => (r.decision ? REVIEW_DECISION_LABELS[r.decision].pt : '—') },
            { label: 'Situação', render: r => <Badge tone={r.status === 'finalized' ? 'ok' : 'neutral'}>{REVIEW_STATUS_LABELS[r.status]}</Badge> },
          ]}
        />
      )}

      <ReviewDrawer target={target} onClose={() => setTarget(null)} evaluator={evaluator} canManage={canManage} />
    </div>
  )
}
