import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, UserMinus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { OFFBOARDING_ITEMS, type OffboardingItem } from '@falcao-rh/contracts'

import { Button } from '../../components/ui/button'
import { DataTable } from '../../components/ui/data-table'
import { Drawer } from '../../components/ui/drawer'
import { Input } from '../../components/ui/field'
import { Badge, ErrorState, Panel, Segmented } from '../../components/ui/layout'
import { api, ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { formatDate, todayIso } from '../../lib/format'
import type { OffboardingRow } from '../../lib/types'
import { openPrint } from './review-drawer'

type Filter = 'pending' | 'done' | 'all'
type Data = { scheduled: OffboardingRow[]; terminated: OffboardingRow[] }

function Progress({ done, total }: { done: number; total: number }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total} aria-label="Itens concluídos">
        <span className={cn('block h-full rounded-full', done === total ? 'bg-ok' : 'bg-brand')} style={{ width: `${(done / total) * 100}%` }} />
      </span>
      <span className="num text-[12.5px] text-steel">
        {done}/{total}
      </span>
    </span>
  )
}

export function OffboardingTab() {
  const [filter, setFilter] = useState<Filter>('pending')
  const [openId, setOpenId] = useState<string | null>(null)
  const query = useQuery({ queryKey: ['offboarding'], queryFn: () => api<Data>('/offboarding') })
  const keep = (r: OffboardingRow) => filter === 'all' || (filter === 'done' ? r.done === r.total : r.done < r.total)
  const open = [...(query.data?.scheduled ?? []), ...(query.data?.terminated ?? [])].find(r => r.employeeId === openId) ?? null

  const columns = (scheduled: boolean) => [
    { label: 'Colaborador', render: (r: OffboardingRow) => <span className="font-medium text-ink">{r.fullName}</span> },
    { label: 'Departamento', render: (r: OffboardingRow) => r.departmentName ?? '—' },
    scheduled
      ? { label: 'Origem', render: () => <Badge tone="danger">Parecer: programar desligamento</Badge> }
      : { label: 'Desligamento', render: (r: OffboardingRow) => formatDate(r.terminationDate) },
    { label: 'Checklist', render: (r: OffboardingRow) => <Progress done={r.done} total={r.total} /> },
  ]

  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  const rows = (list?: OffboardingRow[]) => (list ?? []).filter(keep).map(r => ({ ...r, id: r.employeeId }))

  return (
    <div className="flex flex-col gap-6">
      <div className="w-max">
        <Segmented label="Filtro de desligamentos" value={filter} onChange={setFilter} options={{ pending: 'Pendentes', done: 'Concluídos', all: 'Todos' }} />
      </div>
      <Panel title="Programados" icon={CalendarClock} aside={<span className="text-[12.5px] text-steel">Avaliação com parecer “Programar desligamento”</span>}>
        <DataTable bare rows={rows(query.data?.scheduled)} loading={query.isPending} empty="Nenhum desligamento programado" emptyIcon={CalendarClock} onRowClick={r => setOpenId(r.employeeId)} columns={columns(true)} />
      </Panel>
      <Panel title="Desligados" icon={UserMinus}>
        <DataTable bare rows={rows(query.data?.terminated)} loading={query.isPending} empty={filter === 'pending' ? 'Nenhum checklist pendente' : 'Nenhum desligado'} emptyIcon={UserMinus} onRowClick={r => setOpenId(r.employeeId)} columns={columns(false)} />
      </Panel>
      <ChecklistDrawer row={open} onClose={() => setOpenId(null)} />
    </div>
  )
}

function ChecklistDrawer({ row, onClose }: { row: OffboardingRow | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const save = useMutation({
    mutationFn: ({ item, done, doneAt, note }: { item: OffboardingItem; done: boolean; doneAt: string | null; note: string }) =>
      api<OffboardingRow>(`/offboarding/${row!.employeeId}/items/${item}`, { method: 'PUT', body: { done, doneAt, note } }),
    onSuccess: () => {
      toast.success('Checklist atualizado.')
      void queryClient.invalidateQueries({ queryKey: ['offboarding'] })
    },
    onError: error => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar.'),
  })

  return (
    <Drawer
      open={!!row}
      onOpenChange={o => !o && onClose()}
      title={row ? `Desligamento de ${row.fullName}` : ''}
      description={row?.terminationDate ? `Desligado em ${formatDate(row.terminationDate)}.` : 'Desligamento programado pela avaliação de desempenho.'}
      footer={
        row?.reviewId ? (
          <Button onClick={() => openPrint(row.reviewId!)}>Ver avaliação</Button>
        ) : undefined
      }
    >
      {row && (
        <div className="flex flex-col gap-4">
          <Progress done={row.done} total={row.total} />
          <ul className="flex flex-col divide-y divide-line">
            {OFFBOARDING_ITEMS.map(({ key, label }) => {
              const item = row.items.find(i => i.key === key)!
              const done = !!item.doneAt
              return (
                <li key={key} className="flex flex-col gap-2 py-3">
                  <label className="flex cursor-pointer items-start gap-3 text-[14px] text-ink">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-[var(--color-brand-strong)]"
                      checked={done}
                      disabled={save.isPending}
                      onChange={e => save.mutate({ item: key, done: e.target.checked, doneAt: e.target.checked ? todayIso() : null, note: item.note })}
                    />
                    <span className={cn(done && 'text-steel line-through decoration-steel-soft')}>{label}</span>
                  </label>
                  <div className="ml-7 grid gap-2 sm:grid-cols-[10rem_1fr]">
                    <Input
                      type="date"
                      aria-label={`Data: ${label}`}
                      defaultValue={item.doneAt ?? ''}
                      key={`${key}-${item.doneAt}`}
                      disabled={!done || save.isPending}
                      onBlur={e => e.target.value && e.target.value !== item.doneAt && save.mutate({ item: key, done: true, doneAt: e.target.value, note: item.note })}
                      className="h-9 text-[13px]"
                    />
                    <Input
                      aria-label={`Observação: ${label}`}
                      placeholder="Observação (opcional)"
                      defaultValue={item.note}
                      key={`${key}-note-${item.note}`}
                      disabled={save.isPending}
                      onBlur={e => e.target.value !== item.note && save.mutate({ item: key, done, doneAt: item.doneAt, note: e.target.value })}
                      className="h-9 text-[13px]"
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Drawer>
  )
}
