import { useQuery } from '@tanstack/react-query'
import { useParams } from '@tanstack/react-router'
import { Download, X } from 'lucide-react'
import type { ReactNode } from 'react'

import { PERFORMANCE_CRITERIA, REVIEW_DECISION_LABELS, REVIEW_DECISIONS } from '@falcao-rh/contracts'

import { Button } from '../../components/ui/button'
import { ErrorState, Skeleton } from '../../components/ui/layout'
import { api } from '../../lib/api'
import { displayCpf, formatDate } from '../../lib/format'
import type { ReviewDetail } from '../../lib/types'

/** Página A4 sem margem do navegador: o documento desenha as próprias margens. */
const PRINT_CSS = `
@page { size: A4; margin: 0; }
@media print {
  html, body { background: #fff !important; }
  [data-print-hide] { display: none !important; }
  [data-sheet] { box-shadow: none !important; margin: 0 !important; border-radius: 0 !important; break-after: page; }
}
[data-sheet] { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`
const TITLE = '绩效评估表（试用期）Formulário de Avaliação de Desempenho'

/**
 * Formulário de avaliação de desempenho (experiência) preenchido, réplica do
 * modelo bilíngue em papel da Falcão. "Baixar PDF" usa a impressão do navegador.
 */
export function PerformanceReviewPrintPage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const query = useQuery({ queryKey: ['performance', 'review', id], queryFn: () => api<ReviewDetail>(`/performance/reviews/${id}`) })
  const r = query.data
  if (r) document.title = `Avaliação de desempenho - ${r.employee.fullName}`

  return (
    <div className="min-h-dvh bg-concrete py-8 print:bg-white print:py-0">
      <style>{PRINT_CSS}</style>
      <div data-print-hide className="mx-auto mb-5 flex w-[210mm] max-w-full flex-wrap items-center justify-between gap-3 px-4">
        <p className="text-[13.5px] text-steel">Confira e baixe. No diálogo, escolha “Salvar como PDF”. As assinaturas são colhidas no papel.</p>
        <div className="flex gap-2">
          <Button onClick={() => window.close()}>
            <X className="size-4" aria-hidden /> Fechar
          </Button>
          <Button variant="primary" disabled={!r} onClick={() => window.print()}>
            <Download className="size-4" aria-hidden /> Baixar PDF
          </Button>
        </div>
      </div>
      {query.isError ? (
        <div className="mx-auto max-w-lg px-4">
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        </div>
      ) : !r ? (
        <Skeleton className="mx-auto h-[297mm] w-[210mm] max-w-full" />
      ) : (
        <div className="flex flex-col gap-8 print:gap-0">
          <PageOne r={r} />
          <PageTwo r={r} />
        </div>
      )}
    </div>
  )
}

function Sheet({ page, draft, children }: { page: 1 | 2; draft: boolean; children: ReactNode }) {
  return (
    <article
      data-sheet
      aria-label={`${TITLE}, página ${page} de 2`}
      className="relative mx-auto flex h-[297mm] w-[210mm] max-w-full flex-col overflow-hidden bg-white px-[13mm] pt-[11mm] pb-[8mm] text-[10.5px] text-[#1b1d22] shadow-pop sm:rounded-[6px]"
    >
      {draft && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[90px] font-bold tracking-[0.2em] text-[#1f3a5f]/[0.07] [transform:rotate(-30deg)]" aria-hidden>
          RASCUNHO
        </span>
      )}
      <div className="border border-[#9aa5b8]">
        <h1 className="bg-[#1f3a5f] px-3 py-[3mm] text-center text-[14.5px] font-bold text-white">{TITLE}</h1>
        {children}
      </div>
      <footer className="mt-auto flex justify-between pt-[3mm] text-[8.5px] text-[#6b7280]">
        <span>{TITLE}</span>
        <span>Page {page} of 2</span>
      </footer>
    </article>
  )
}

const Band = ({ children }: { children: ReactNode }) => <div className="border-t border-[#9aa5b8] bg-[#e3e8f0] px-[2.5mm] py-[1.6mm] font-bold">{children}</div>
const Label = ({ children }: { children: ReactNode }) => <div className="border-t border-r border-[#9aa5b8] bg-[#f5f7fa] px-[2.5mm] py-[1.6mm] font-bold leading-tight">{children}</div>
const Value = ({ children, className = '' }: { children?: ReactNode; className?: string }) => (
  <div className={`border-t border-r border-[#9aa5b8] px-[2.5mm] py-[1.6mm] leading-tight break-words last:border-r-0 ${className}`}>{children}</div>
)

function PageOne({ r }: { r: ReviewDetail }) {
  const e = r.employee
  const table = (group: 'core' | 'technical') => (
    <>
      <Band>{group === 'core' ? '核心评估维度 / Competências Avaliadas' : '技术技能 / Competências Técnicas'}</Band>
      <div className="grid grid-cols-[1.9fr_0.75fr_1.6fr] border-t-2 border-[#1f3a5f]">
        <Label>{group === 'core' ? '评估项目 / Competência' : '技术项目 / Competência Técnica'}</Label>
        <Label>
          <span className="block text-center">评分(1–5) Nota (1–5)</span>
        </Label>
        <div className="border-t border-[#9aa5b8] bg-[#f5f7fa] px-[2.5mm] py-[1.6mm] text-center font-bold">备注/说明 Observações</div>
        {PERFORMANCE_CRITERIA.filter(c => c.group === group).map(c => (
          <Row3 key={c.key} a={<><b>{c.zh}</b> {c.pt}</>} b={r.scores[c.key]?.score ?? ''} c={r.scores[c.key]?.note ?? ''} />
        ))}
      </div>
    </>
  )
  return (
    <Sheet page={1} draft={r.status === 'draft'}>
      <Band>员工信息 Dados do Colaborador</Band>
      <div className="grid grid-cols-[1fr_1.2fr_0.9fr_1.2fr_0.9fr_1.1fr]">
        <Label>姓名 Nome Completo</Label>
        <Value>{e.fullName}</Value>
        <Label>部门 Departamento</Label>
        <Value>{e.departmentName}</Value>
        <Label>职位 Cargo</Label>
        <Value>{e.positionTitle}</Value>
        <Label>员工编号 Matrícula</Label>
        <Value>{e.registration}</Value>
        <Label>CPF</Label>
        <Value>{displayCpf(e.cpf)}</Value>
        <Label>入职日期 Data de Admissão</Label>
        <Value>{formatDate(e.hireDate)}</Value>
      </div>
      <div className="grid grid-cols-[1fr_5.3fr]">
        <Label>评估周期 Período de Avaliação</Label>
        <Value>
          De: {formatDate(r.periodStart)} &nbsp;&nbsp;&nbsp; Até: {formatDate(r.periodEnd)}
        </Value>
      </div>
      <div className="grid grid-cols-[1fr_2.1fr_1fr_2.2fr]">
        <Label>评估人 Avaliador</Label>
        <Value>{r.evaluatorName}</Value>
        <Label>评估日期 Data da Avaliação</Label>
        <Value>{formatDate(r.reviewDate)}</Value>
      </div>
      {table('core')}
      {table('technical')}
      <Band>反馈与个人发展计划 (PDI) / Feedback e Plano de Desenvolvimento Individual (PDI)</Band>
      <div className="grid min-h-[34mm] grid-cols-3">
        {(
          [
            ['优势亮点 Pontos Fortes', r.strengths],
            ['待提升项 Oportunidade de Melhorias', r.improvements],
            ['个人发展计划 Plano de Desenvolvimento Individual (PDI)', r.pdi],
          ] as const
        ).map(([label, text]) => (
          <Value key={label}>
            <b className="block">{label}</b>
            <span className="mt-[1.5mm] block whitespace-pre-wrap">{text}</span>
          </Value>
        ))}
      </div>
    </Sheet>
  )
}

function Row3({ a, b, c }: { a: ReactNode; b: ReactNode; c: ReactNode }) {
  return (
    <>
      <Value>{a}</Value>
      <Value className="text-center text-[12px] font-bold">{b}</Value>
      <Value>{c}</Value>
    </>
  )
}

function PageTwo({ r }: { r: ReviewDetail }) {
  return (
    <Sheet page={2} draft={r.status === 'draft'}>
      <div className="min-h-[22mm] border-t border-[#9aa5b8] px-[2.5mm] py-[1.6mm]">
        <b>发展措施 Ação de Desenvolvimento:</b>
        <p className="mt-[1.5mm] whitespace-pre-wrap">{r.developmentAction}</p>
      </div>
      <Band>領導階層意見 / PARECER DO GESTOR</Band>
      <div className="border-t-2 border-[#1f3a5f] px-[2.5mm] py-[2mm]">
        <div className="grid grid-cols-2 gap-y-[2mm]">
          {REVIEW_DECISIONS.map(d => (
            <span key={d}>
              <span className="font-bold">{r.decision === d ? '☒' : '☐'}</span> {REVIEW_DECISION_LABELS[d].pt} ({REVIEW_DECISION_LABELS[d].zh})
            </span>
          ))}
        </div>
        <p className="mt-[3mm] font-bold">Justificativa (备注/说明):</p>
        <p className="min-h-[12mm] whitespace-pre-wrap">{r.justification}</p>
      </div>
      <div className="border-t border-[#9aa5b8] bg-[#f5f7fa] px-[2.5mm] py-[2mm]">
        <p className="font-bold">CIÊNCIA DO COLABORADOR (员工科学)</p>
        <p className="mt-[1mm] leading-snug">
          Declaro que participei da avaliação de desempenho, recebi feedback sobre os resultados e estou ciente de que esta avaliação tem como objetivo apoiar meu desenvolvimento profissional.
          我声明我已参加绩效评估，并已收到结果反馈，且我知悉此次评估旨在支持我的职业发展。
        </p>
      </div>
      <Band>签字确认区 / Assinaturas</Band>
      <div className="grid grid-cols-2 border-t-2 border-[#1f3a5f]">
        {['员工本人 Colaborador(a)：', '直属上级 Gestor Imediato：', '人力资源负责人 Responsável de RH：', '上级管理层 Gestor Superior：', '中方人力负责人 Gerente RH：', '中方项目负责人：Lider Projeto Chinês'].map(label => (
          <Value key={label} className="h-[13mm] font-bold even:border-r-0">
            {label}
          </Value>
        ))}
      </div>
    </Sheet>
  )
}
