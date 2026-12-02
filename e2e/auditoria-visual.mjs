// Auditoria visual e de fluidez no Microsoft Edge, contra o ambiente de teste.
// Uso: npm run teste (em outro terminal) e depois  node e2e/auditoria-visual.mjs
// Saída: test-results/auditoria/relatorio.json e capturas por tela/largura.
import { mkdir, writeFile } from 'node:fs/promises'

import { chromium } from '@playwright/test'

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173'
const OUT = 'test-results/auditoria'
const SHOTS = process.env.SHOTS !== '0'
await mkdir(OUT, { recursive: true })

const VIEWPORTS = { celular: [360, 740], tablet: [768, 1024], notebook: [1280, 800], monitor: [1920, 1080] }
const ROUTES = [
  '/entrar', '/definir-senha', '/vagas/falcao', '/vagas/falcao/mestre-de-obras-bv-8f2k1c9d0a',
  '/painel', '/colaboradores', '/colaboradores/e1', '/recrutamento', '/recrutamento/painel', '/recrutamento/vagas/job-1',
  '/recrutamento/pagina-de-vagas', '/recrutamento/estrangeiros', '/talentos', '/beneficios', '/mobilidade', '/estrutura',
  '/meu-cadastro', '/minha-conta', '/solicitacoes', '/minhas-solicitacoes', '/documentos', '/configuracoes', '/acessos',
]

// Roda dentro da página: devolve os problemas visuais visíveis agora.
const inspect = () => {
  const vw = innerWidth
  const out = []
  const name = el => {
    const t = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 50)
    return `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').slice(0, 3).join('.') : ''} "${t}"`
  }
  const scrollsX = el => { for (let p = el.parentElement; p; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true; return false }
  if (document.documentElement.scrollWidth > vw + 1) out.push({ tipo: 'pagina-rola-para-o-lado', px: document.documentElement.scrollWidth - vw })
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) continue
    const ownText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())
    if (ownText && el.scrollWidth > el.clientWidth + 1 && !/(auto|scroll)/.test(cs.overflowX)) {
      out.push({ tipo: cs.textOverflow === 'ellipsis' ? 'texto-com-reticencias' : 'texto-cortado-ou-vazando', px: el.scrollWidth - el.clientWidth, el: name(el) })
    }
    if (ownText && parseFloat(cs.fontSize) < 11) out.push({ tipo: 'fonte-pequena', px: parseFloat(cs.fontSize), el: name(el) })
    if (r.right > vw + 1 && r.left < vw && !scrollsX(el) && cs.position !== 'fixed') out.push({ tipo: 'sai-da-tela-a-direita', px: Math.round(r.right - vw), el: name(el) })
  }
  // Cartões de KPI: nada pode sair da caixa do cartão.
  for (const card of document.querySelectorAll('[data-spotlight]')) {
    const c = card.getBoundingClientRect()
    for (const el of card.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width && (el.innerText ?? '').trim() && (r.right > c.right + 1 || r.left < c.left - 1)) { out.push({ tipo: 'kpi-transborda', px: Math.round(Math.max(r.right - c.right, c.left - r.left)), el: name(el) }); break }
    }
  }
  // Revelações que nunca terminaram (conteúdo invisível preso).
  const stuck = [...document.querySelectorAll('[data-reveal]')].filter(e => +getComputedStyle(e).opacity < 0.05)
  if (stuck.length) out.push({ tipo: 'revelacao-presa-invisivel', px: stuck.length, el: name(stuck[0]) })
  return out
}

// Quadros perdidos durante N ms (alvo 60 fps).
const frames = ms => new Promise(res => {
  const t = []; const start = performance.now()
  const tick = now => { t.push(now); now - start < ms ? requestAnimationFrame(tick) : res(t) }
  requestAnimationFrame(tick)
}).then(t => {
  const gaps = t.slice(1).map((x, i) => x - t[i])
  return { fps: Math.round((gaps.length / (t.at(-1) - t[0])) * 1000), piorQuadroMs: Math.round(Math.max(...gaps)), quadrosAcimaDe50ms: gaps.filter(g => g > 50).length }
})

const browser = await chromium.launch({ channel: 'msedge' })
const report = []
const dedupe = list => { const seen = new Map(); for (const i of list) { const k = i.tipo + i.el; seen.set(k, { ...i, vezes: (seen.get(k)?.vezes ?? 0) + 1 }) } return [...seen.values()] }

for (const [vpName, [width, height]] of Object.entries(VIEWPORTS)) {
  const page = await browser.newPage({ viewport: { width, height }, locale: 'pt-BR' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => m.type() === 'error' && errors.push(m.text()))
  const cdp = await page.context().newCDPSession(page)
  for (const route of ROUTES) {
    errors.length = 0
    const issues = []
    let perf = null
    try {
      await page.goto(BASE + route, { waitUntil: 'networkidle' })
      await page.waitForTimeout(2500)
      issues.push(...(await page.evaluate(inspect)))
      if (SHOTS) await page.screenshot({ path: `${OUT}/${vpName}${route.replaceAll('/', '_')}.png`, fullPage: true })
      // Fluidez: CPU 4x mais lenta (máquina modesta), recarrega e mede a entrada + uma rolagem.
      if (vpName === 'notebook') {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
        await page.goto(BASE + route)
        const entrada = await page.evaluate(frames, 2000)
        const rolagem = await page.evaluate(() => { const go = () => scrollBy(0, 40); const id = setInterval(go, 16); setTimeout(() => clearInterval(id), 1500) }).then(() => page.evaluate(frames, 1500))
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
        perf = { entrada, rolagem }
        await page.goto(BASE + route, { waitUntil: 'networkidle' })
        await page.waitForTimeout(1500)
      }
      // Abas: clica em cada uma e audita.
      for (const tab of await page.getByRole('tab').all()) {
        if (!(await tab.isVisible())) continue
        const label = (await tab.innerText()).trim()
        await tab.click().catch(() => {})
        await page.waitForTimeout(700)
        issues.push(...(await page.evaluate(inspect)).map(i => ({ ...i, onde: `aba ${label}` })))
      }
      // KPIs: passa o mouse e confere se o painel de detalhes cabe na tela.
      if (width >= 768) for (const card of (await page.locator('[data-spotlight][tabindex]').all()).slice(0, 8)) {
        await card.hover().catch(() => {})
        await page.waitForTimeout(300)
        const off = await page.evaluate(() => { const t = [...document.querySelectorAll('[role=tooltip]')].find(e => getComputedStyle(e).visibility === 'visible'); if (!t) return null; const r = t.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1 ? Math.round(Math.max(r.right - innerWidth, -r.left)) : null })
        if (off) issues.push({ tipo: 'detalhe-do-kpi-sai-da-tela', px: off, el: (await card.innerText()).split('\n')[0] })
      }
      // Diálogos de criação: abre, audita, fecha.
      for (const btn of await page.getByRole('button', { name: /^(Nov[oa]|Adicionar|Importar|Cadastrar|Convidar)/ }).all()) {
        if (!(await btn.isVisible())) continue
        const label = (await btn.innerText()).trim()
        await btn.click().catch(() => {})
        await page.waitForTimeout(800)
        if (await page.getByRole('dialog').count()) {
          issues.push(...(await page.evaluate(inspect)).map(i => ({ ...i, onde: `diálogo ${label}` })))
          if (SHOTS) await page.screenshot({ path: `${OUT}/${vpName}${route.replaceAll('/', '_')}__${label.replace(/\W+/g, '-')}.png` })
          await page.keyboard.press('Escape')
          await page.waitForTimeout(400)
        }
      }
    } catch (e) {
      issues.push({ tipo: 'falhou-ao-auditar', el: e.message.split('\n')[0] })
    }
    report.push({ largura: vpName, rota: route, problemas: dedupe(issues), errosNoConsole: [...new Set(errors)], fluidez: perf })
    process.stdout.write('.')
  }
  await page.close()
}

// Página inteira: quanto custa visualmente (efeitos caros contados no painel).
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
await page.goto(BASE + '/painel', { waitUntil: 'networkidle' })
const efeitos = await page.evaluate(() => {
  const all = [...document.querySelectorAll('*')].map(e => getComputedStyle(e))
  return {
    backdropFilter: all.filter(s => s.backdropFilter !== 'none').length,
    filterBlur: all.filter(s => s.filter.includes('blur')).length,
    willChange: all.filter(s => s.willChange !== 'auto').length,
    animacoesInfinitas: document.getAnimations().filter(a => a.effect?.getTiming().iterations === Infinity).length,
    animacoesAtivas: document.getAnimations().length,
  }
})
await browser.close()

await writeFile(`${OUT}/relatorio.json`, JSON.stringify({ efeitosNoPainel: efeitos, telas: report }, null, 2))
console.log(`\nPronto: ${OUT}/relatorio.json`)
