// Rotas do servidor de teste para avaliação de desempenho, painel de desempenho
// e desligamentos. Mesmas respostas da API real (apps/api/src/modules/performance
// e offboarding), com dados fictícios em memória.

// Espelho de packages/contracts/src/performance.ts (este arquivo não importa TypeScript).
const CRITERIA = [
  ['quality', 'Qualidade do Trabalho'], ['productivity', 'Produtividade'], ['punctuality', 'Pontualidade'], ['attendance', 'Assiduidade'],
  ['organization', 'Organização'], ['commitment', 'Comprometimento'], ['teamwork', 'Trabalho em Equipe'], ['communication', 'Comunicação'],
  ['initiative', 'Iniciativa'], ['safety', 'Cumprimento das normas de segurança'], ['technical_knowledge', 'Conhecimento Técnico'],
  ['execution_quality', 'Qualidade da execução'], ['tool_use', 'Uso correto de ferramentas'], ['procedures', 'Cumprimento dos procedimentos'],
  ['equipment_care', 'Conservação de equipamentos'],
]
const DECISIONS = ['keep', 'training', 'reassess_90', 'terminate']
const ITEMS = ['aso_exam', 'notice', 'termination_signed', 'ppe_returned', 'access_revoked', 'guides_delivered', 'benefits_closed']

const day = n => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA')
const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const round = v => Math.round(v * 100) / 100
const average = scores => { const v = Object.values(scores).map(s => s?.score).filter(s => s != null); return v.length ? round(v.reduce((a, b) => a + b, 0) / v.length) : null }
const mean = v => (v.length ? round(v.reduce((a, b) => a + b, 0) / v.length) : null)

const finalizeProblem = r => {
  if (r.periodEnd < r.periodStart) return 'O período termina antes de começar.'
  if (!r.evaluatorName?.trim()) return 'Informe o avaliador.'
  const missing = CRITERIA.find(([k]) => r.scores[k]?.score == null)
  if (missing) return `Preencha a nota de ${missing[1]}.`
  if (!r.decision) return 'Escolha o parecer do gestor.'
  if (r.decision !== 'keep' && (r.justification ?? '').trim().length < 3) return 'Justifique o parecer.'
  return null
}

export function performanceRoutes({ employees }) {
  const byId = id => employees.find(e => e.id === id)
  const snapshot = e => ({ fullName: e.fullName, registration: e.registration, cpf: '52998224725', departmentName: e.departmentName, positionTitle: e.positionTitle, hireDate: e.hireDate })
  const scoresFor = (base, seed) => Object.fromEntries(CRITERIA.map(([k], i) => [k, { score: Math.min(5, Math.max(1, base + (((seed + i) % 3) - 1))), note: i === 0 ? 'Capricho no acabamento' : '' }]))

  let next = 1
  const blank = { strengths: '', improvements: '', pdi: '', developmentAction: '', decision: null, justification: '', employeeSnapshot: null, finalizedAt: null, finalizedBy: null, evaluatorUserId: 'u-admin' }
  const reviews = []
  const active = employees.filter(e => e.status === 'active')
  const plan = [[5, 'keep', ''], [4, 'keep', ''], [3, 'training', 'Precisa da NR-35 antes de trabalhar em altura.'], [4, 'keep', ''], [3, 'reassess_90', 'Evoluiu no último mês; acompanhar mais um período.'], [2, 'terminate', 'Faltas recorrentes e desatenção às normas de segurança.'], [4, 'keep', ''], [5, 'keep', '']]
  plan.forEach(([base, decision, justification], i) => {
    const e = active[i * 3 + 2]
    if (!e) return
    const reviewDate = day(-(10 + i * 21))
    reviews.push({
      ...blank, id: `rv${next++}`, employeeId: e.id, evaluatorName: 'Otávio Nogueira Queiroz', periodStart: addDays(reviewDate, -90), periodEnd: reviewDate, reviewDate,
      status: 'finalized', scores: scoresFor(base, i), decision, justification,
      strengths: base >= 4 ? 'Qualidade de execução e cuidado com o material.' : 'Disposição para aprender.',
      improvements: base >= 4 ? 'Comunicação com o turno seguinte.' : 'Pontualidade e uso correto dos EPIs.',
      pdi: base >= 4 ? 'Curso de leitura de projetos.' : 'Integração de segurança e acompanhamento semanal.',
      developmentAction: base >= 4 ? 'Inscrever no próximo curso do SENAI.' : 'Reunião quinzenal com o encarregado.',
      employeeSnapshot: snapshot(e), finalizedAt: `${reviewDate}T18:00:00.000Z`, createdAt: `${reviewDate}T12:00:00.000Z`,
    })
  })
  for (const e of [active[0], active[4]].filter(Boolean))
    reviews.push({ ...blank, id: `rv${next++}`, employeeId: e.id, evaluatorName: 'Otávio Nogueira Queiroz', periodStart: day(-90), periodEnd: day(0), reviewDate: day(0), status: 'draft', scores: Object.fromEntries(CRITERIA.slice(0, 6).map(([k]) => [k, { score: 4, note: '' }])), createdAt: new Date().toISOString() })

  const checklist = new Map() // `${employeeId}:${item}` → { doneAt, note }
  employees.filter(e => e.status === 'terminated').slice(0, 2).forEach((e, k) => ITEMS.slice(0, 2 + k * 2).forEach(item => checklist.set(`${e.id}:${item}`, { doneAt: day(-5), note: item === 'aso_exam' ? 'Clínica do trabalho, apto' : '' })))

  const detail = r => {
    const e = byId(r.employeeId)
    return { ...r, tenantId: 't1', updatedAt: r.createdAt, average: average(r.scores), employee: r.employeeSnapshot ?? snapshot(e) }
  }
  const listItem = r => {
    const e = byId(r.employeeId)
    return { id: r.id, employeeId: r.employeeId, employeeName: e.fullName, departmentName: e.departmentName, periodStart: r.periodStart, periodEnd: r.periodEnd, reviewDate: r.reviewDate, evaluatorName: r.evaluatorName, status: r.status, decision: r.decision, average: average(r.scores) }
  }
  const fail = (status, message) => ({ __status: status, code: status === 409 ? 'conflict' : 'bad_request', message })

  const probationDue = (hireDate, today, done) => {
    if (hireDate < addDays(today, -120)) return null
    for (const milestone of [45, 90]) {
      const dueDate = addDays(hireDate, milestone)
      if (dueDate > addDays(today, 15)) return null
      if (!done.some(r => r.reviewDate >= addDays(dueDate, -15))) return { milestone, dueDate }
    }
    return null
  }

  const summary = q => {
    const to = q.get('to') ?? day(0), from = q.get('from') ?? addDays(to, -365), dept = q.get('departmentId')
    const rows = reviews.filter(r => r.status === 'finalized' && r.reviewDate >= from && r.reviewDate <= to && (!dept || byId(r.employeeId).departmentId === dept))
    const decisions = Object.fromEntries(DECISIONS.map(d => [d, rows.filter(r => r.decision === d).length]))
    const group = key => rows.reduce((m, r) => m.set(key(r), [...(m.get(key(r)) ?? []), r]), new Map())
    const byDepartment = [...group(r => byId(r.employeeId).departmentId ?? '').values()].map(g => ({ departmentId: byId(g[0].employeeId).departmentId, name: byId(g[0].employeeId).departmentName ?? 'Sem departamento', average: mean(g.map(r => average(r.scores))), count: g.length }))
    const monthly = [...group(r => r.reviewDate.slice(0, 7)).entries()].map(([month, g]) => ({ month, average: mean(g.map(r => average(r.scores))), count: g.length })).sort((a, b) => a.month.localeCompare(b.month))
    const today = day(0)
    const probation = employees
      .filter(e => e.status === 'active' && (!dept || e.departmentId === dept))
      .flatMap(e => { const due = probationDue(e.hireDate, today, reviews.filter(r => r.status === 'finalized' && r.employeeId === e.id)); return due ? [{ employeeId: e.id, fullName: e.fullName, hireDate: e.hireDate, ...due }] : [] })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    return {
      finalized: rows.length,
      average: mean(rows.map(r => average(r.scores))),
      byCriterion: CRITERIA.map(([key]) => ({ key, average: mean(rows.map(r => r.scores[key]?.score).filter(s => s != null)) })),
      byDepartment, decisions, monthly, probationDue: probation,
    }
  }

  const scheduledReview = employeeId => {
    const latest = reviews.filter(r => r.status === 'finalized' && r.employeeId === employeeId).sort((a, b) => b.finalizedAt.localeCompare(a.finalizedAt))[0]
    return latest?.decision === 'terminate' && byId(employeeId)?.status === 'active' ? latest.id : null
  }
  const offRow = e => {
    const items = ITEMS.map(key => ({ key, doneAt: checklist.get(`${e.id}:${key}`)?.doneAt ?? null, note: checklist.get(`${e.id}:${key}`)?.note ?? '' }))
    return { employeeId: e.id, fullName: e.fullName, registration: e.registration, departmentName: e.departmentName, terminationDate: e.status === 'terminated' ? day(-40) : null, reviewId: scheduledReview(e.id), items, done: items.filter(i => i.doneAt).length, total: items.length }
  }

  return (method, p, payload, q) => {
    let m
    if (p === '/performance/summary' && method === 'GET') return summary(q)
    if (p === '/performance/reviews' && method === 'GET')
      return reviews
        .filter(r => (!q.get('employeeId') || r.employeeId === q.get('employeeId')) && (!q.get('status') || r.status === q.get('status')))
        .sort((a, b) => b.reviewDate.localeCompare(a.reviewDate) || b.createdAt.localeCompare(a.createdAt))
        .map(listItem)
    if (p === '/performance/reviews' && method === 'POST') {
      if (!byId(payload?.employeeId)) return null
      const r = { ...blank, scores: {}, ...payload, id: `rv${next++}`, status: 'draft', createdAt: new Date().toISOString() }
      reviews.push(r)
      return { ...detail(r), __status: 201 }
    }
    if ((m = /^\/performance\/reviews\/([\w-]+)(\/finalize)?$/.exec(p))) {
      const r = reviews.find(x => x.id === m[1])
      if (!r) return null
      if (method === 'GET') return detail(r)
      if (r.status === 'finalized') return fail(409, 'Avaliação finalizada não pode ser alterada.')
      if (method === 'DELETE') { reviews.splice(reviews.indexOf(r), 1); return {} }
      if (method === 'PATCH') { Object.assign(r, payload ?? {}); return detail(r) }
      if (m[2] && method === 'POST') {
        const problem = finalizeProblem(r)
        if (problem) return fail(400, problem)
        Object.assign(r, { status: 'finalized', employeeSnapshot: snapshot(byId(r.employeeId)), finalizedAt: new Date().toISOString(), finalizedBy: 'u-admin' })
        return detail(r)
      }
    }
    if (p === '/offboarding' && method === 'GET')
      return {
        scheduled: employees.filter(e => scheduledReview(e.id)).map(offRow),
        terminated: employees.filter(e => e.status === 'terminated').map(offRow),
      }
    if ((m = /^\/offboarding\/([\w-]+)\/items\/(\w+)$/.exec(p)) && method === 'PUT') {
      const e = byId(m[1])
      if (!e || (e.status !== 'terminated' && !scheduledReview(e.id))) return null
      if (!ITEMS.includes(m[2])) return fail(400, 'Dados inválidos.')
      checklist.set(`${e.id}:${m[2]}`, payload?.done ? { doneAt: payload.doneAt ?? day(0), note: payload.note ?? '' } : { doneAt: null, note: payload?.note ?? '' })
      return offRow(e)
    }
    return undefined
  }
}
