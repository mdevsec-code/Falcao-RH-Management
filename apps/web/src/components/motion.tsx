import { ArrowUp } from 'lucide-react'
import { useEffect, useRef, useState, type ElementType, type ReactNode, type RefObject } from 'react'

import { cn } from '../lib/cn'
import { gsap, MOTION, reducedMotion, ScrollTrigger, splitTitle, TITLE_HIDDEN_Y, useGSAP } from '../lib/gsap'
import { useT } from '../lib/i18n'

/** Número que conta até o valor; anima de novo quando o valor muda. */
export function CountUp({
  value,
  format = n => Math.round(n).toLocaleString('pt-BR'),
  duration = 1.2,
}: {
  value: number
  format?: (n: number) => string
  duration?: number
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const state = useRef({ n: 0 })
  useGSAP(
    () => {
      const el = ref.current!
      if (reducedMotion()) {
        state.current.n = value
        el.textContent = format(value)
        return
      }
      gsap.to(state.current, {
        n: value,
        duration,
        ease: 'expo.out',
        onUpdate: () => {
          el.textContent = format(state.current.n)
        },
      })
    },
    { dependencies: [value] },
  )
  return (
    <span aria-label={format(value)}>
      <span ref={ref} aria-hidden>
        {format(0)}
      </span>
    </span>
  )
}

/**
 * Título com revelação por caractere atrás de uma máscara, como uma placa
 * sendo montada. O texto real fica acessível (SplitText preserva aria).
 */
export function SplitTitle({
  as: Tag = 'h1',
  children,
  className,
  delay = 0,
}: {
  as?: ElementType
  children: string
  className?: string
  delay?: number
}) {
  const ref = useRef<HTMLElement>(null)
  // Traduz antes de quebrar em letras: depois disso o tradutor de tela não reconhece o texto.
  const text = useT(children)
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add(MOTION.ok, () => {
        // Prévias estáticas (data-no-reveal) usam CSS zoom: o SplitText mede as linhas errado e embaralha as letras.
        if (ref.current!.closest('[data-no-reveal]')) return
        const split = splitTitle(ref.current!)
        gsap.from(split.chars, { yPercent: TITLE_HIDDEN_Y, rotate: 4, duration: 1, stagger: 0.016, delay })
        return () => split.revert()
      })
    },
    { dependencies: [text], scope: ref },
  )
  return (
    // `key`: texto novo remonta o elemento; o SplitText anterior restauraria o texto antigo.
    <Tag key={text} ref={ref} className={className}>
      {text}
    </Tag>
  )
}

/** Atração magnética sutil para ações principais (só com mouse). */
export function Magnetic({ children, strength = 0.22, className = 'inline-flex' }: { children: ReactNode; strength?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add(MOTION.pointer, (_context, contextSafe) => {
        const el = ref.current!
        const x = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3.out' })
        const y = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3.out' })
        const move = contextSafe!((event: PointerEvent) => {
          const box = el.getBoundingClientRect()
          x((event.clientX - box.left - box.width / 2) * strength)
          y((event.clientY - box.top - box.height / 2) * strength)
        }) as (event: PointerEvent) => void
        const leave = contextSafe!(() => {
          x(0)
          y(0)
        }) as () => void
        el.addEventListener('pointermove', move)
        el.addEventListener('pointerleave', leave)
        return () => {
          el.removeEventListener('pointermove', move)
          el.removeEventListener('pointerleave', leave)
        }
      })
    },
    { scope: ref },
  )
  return (
    <span ref={ref} className={`${className} will-change-transform`}>
      {children}
    </span>
  )
}

/**
 * Inclinação 3D leve seguindo o mouse, com a luz (`--mx`, `--my`) indo
 * junto. Para cartões de destaque, nunca para listas.
 */
export function useTilt(ref: RefObject<HTMLElement | null>, max = 5) {
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add(MOTION.pointer, (_context, contextSafe) => {
        const el = ref.current!
        gsap.set(el, { transformPerspective: 900 })
        const rx = gsap.quickTo(el, 'rotationX', { duration: 0.7, ease: 'power3.out' })
        const ry = gsap.quickTo(el, 'rotationY', { duration: 0.7, ease: 'power3.out' })
        const mx = gsap.quickTo(el, '--mx', { duration: 0.5, ease: 'power3.out' })
        const my = gsap.quickTo(el, '--my', { duration: 0.5, ease: 'power3.out' })
        const toX = gsap.utils.mapRange(0, 1, -max, max)
        const toY = gsap.utils.mapRange(0, 1, max, -max)
        const move = contextSafe!((event: PointerEvent) => {
          const box = el.getBoundingClientRect()
          const px = gsap.utils.clamp(0, 1, (event.clientX - box.left) / box.width)
          const py = gsap.utils.clamp(0, 1, (event.clientY - box.top) / box.height)
          ry(toX(px))
          rx(toY(py))
          mx(px * 100)
          my(py * 100)
        }) as (event: PointerEvent) => void
        const leave = contextSafe!(() => {
          rx(0)
          ry(0)
        }) as () => void
        el.addEventListener('pointermove', move)
        el.addEventListener('pointerleave', leave)
        return () => {
          el.removeEventListener('pointermove', move)
          el.removeEventListener('pointerleave', leave)
        }
      })
    },
    { scope: ref },
  )
}

/**
 * Luz que segue o mouse sobre um grupo de cartões: o brilho do
 * `[data-spotlight]` sob o mouse recebe `--mx`/`--my` em pixels, e o CSS o desenha.
 */
export function useSpotlight(ref: RefObject<HTMLElement | null>) {
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add(MOTION.pointer, (_context, contextSafe) => {
        const root = ref.current!
        // Só o cartão sob o mouse (o brilho só aparece nele), uma vez por quadro, e as
        // variáveis vão no próprio brilho: no cartão, por serem herdadas, recalculavam
        // o estilo de tudo dentro dele, em todos os cartões, a cada movimento.
        let frame = 0
        let x = 0
        let y = 0
        let card: HTMLElement | null = null
        const paint = () => {
          frame = 0
          if (!card) return
          const box = card.getBoundingClientRect()
          const glow = card.querySelector<HTMLElement>('[data-spotlight-glow]') ?? card
          glow.style.setProperty('--mx', `${x - box.left}px`)
          glow.style.setProperty('--my', `${y - box.top}px`)
        }
        const move = contextSafe!((event: PointerEvent) => {
          x = event.clientX
          y = event.clientY
          card = (event.target as Element).closest<HTMLElement>('[data-spotlight]')
          if (!frame) frame = requestAnimationFrame(paint)
        }) as (event: PointerEvent) => void
        root.addEventListener('pointermove', move)
        return () => {
          root.removeEventListener('pointermove', move)
          cancelAnimationFrame(frame)
        }
      })
    },
    { scope: ref },
  )
}

/** Brilho do holofote para usar dentro de um `[data-spotlight]` com `group`. */
export function SpotlightGlow({ tone = 'brand' }: { tone?: 'brand' | 'ink' }) {
  return (
    <span
      aria-hidden
      data-spotlight-glow
      className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-500 group-hover:opacity-100"
      style={{
        background: `radial-gradient(420px circle at var(--mx, 50%) var(--my, 50%), ${
          tone === 'brand' ? 'rgb(254 190 2 / 0.13)' : 'color-mix(in oklab, var(--color-ink) 6%, transparent)'
        }, transparent 45%)`,
      }}
    />
  )
}

/**
 * Motor de revelação da área de conteúdo. Todo bloco marcado com
 * `data-reveal` (painéis, tabelas, cartões) sobe e aparece quando entra na
 * tela, em cascata com os vizinhos que chegaram junto (IntersectionObserver).
 * Linhas de tabela (`data-reveal-row`) entram com deslocamento menor.
 *
 * Um MutationObserver percebe blocos que chegam depois (dados carregados,
 * troca de aba), então nada precisa se registrar manualmente. Trocar de
 * rota (`routeKey`) reverte tudo e recomeça.
 */
export function RevealScope({ routeKey, className, children }: { routeKey: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      const root = ref.current!
      // Toda rota nova começa do topo (fora do contexto: reverter não pode rolar de volta).
      window.scrollTo(0, 0)

      const mm = gsap.matchMedia()
      mm.add(MOTION.ok, (_context, contextSafe) => {
        // Troca de página: sobe e aparece. Sem blur: filtro em blocos grandes repinta tudo a cada quadro e travava máquinas modestas.
        gsap.fromTo(
          root,
          { autoAlpha: 0, y: 14 },
          { autoAlpha: 1, y: 0, duration: 0.6, clearProps: 'transform,opacity,visibility' },
        )

        const seen = new WeakSet<Element>()
        let frame = 0

        // IntersectionObserver em vez de ScrollTrigger.batch: o navegador avisa quem
        // entrou na tela sem medir nada na thread principal. Antes, cada bloco e cada
        // linha virava um gatilho e todo conteúdo novo pedia ScrollTrigger.refresh(),
        // que remedia a página inteira (era o grosso da CPU na troca de página).
        const group = (selector: string, from: gsap.TweenVars, to: gsap.TweenVars, batchMax: number) => {
          const enter = contextSafe!((targets: Element[]) => {
            for (let i = 0; i < targets.length; i += batchMax)
              gsap.to(targets.slice(i, i + batchMax), { ...to, overwrite: true, clearProps: 'transform,opacity,visibility' })
          }) as (targets: Element[]) => void
          const io = new IntersectionObserver(
            entries => {
              const hits = entries.filter(e => e.isIntersecting).map(e => e.target)
              hits.forEach(el => io.unobserve(el))
              if (hits.length) enter(hits)
            },
            { rootMargin: '0px 0px -4% 0px' }, // equivale ao antigo start: 'top 96%'
          )
          const scan = () => {
            const fresh = gsap.utils.toArray<HTMLElement>(selector, root).filter(el => !seen.has(el) && !el.closest('[data-no-reveal]'))
            fresh.forEach(el => seen.add(el))
            if (fresh.length) gsap.set(fresh, from)
            fresh.forEach(el => io.observe(el))
            return fresh.length > 0
          }
          return { scan, io }
        }

        const blocks = group(
          '[data-reveal]',
          { autoAlpha: 0, y: 24, scale: 0.985 },
          { autoAlpha: 1, y: 0, scale: 1, duration: 0.8, stagger: { each: 0.07, ease: 'power1.in' } },
          6,
        )
        const rows = group('[data-reveal-row]', { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.55, stagger: 0.028 }, 30)
        const scan = contextSafe!(() => {
          frame = 0
          const grew = [blocks.scan(), rows.scan()].some(Boolean)
          // Conteúdo novo empurra o que está abaixo: os poucos gatilhos que restam
          // (linha do tempo da ficha, lista do painel) recalculam a posição.
          if (grew) ScrollTrigger.refresh()
        }) as () => void

        scan()
        const observer = new MutationObserver(() => {
          if (!frame) frame = requestAnimationFrame(scan)
        })
        observer.observe(root, { childList: true, subtree: true })
        return () => {
          observer.disconnect()
          blocks.io.disconnect()
          rows.io.disconnect()
          cancelAnimationFrame(frame)
        }
      })
    },
    { scope: ref, dependencies: [routeKey], revertOnUpdate: true },
  )

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  )
}

/**
 * Indicador que desliza até o item ativo (menu, abas): estica e recolhe sobre o
 * `[data-indicator]` sobre o item com `[data-active="true"]`; ao redimensionar,
 * reencaixa sem animar.
 */
export function useIndicator(container: RefObject<HTMLElement | null>, active: unknown) {
  const first = useRef(true)
  useGSAP(
    () => {
      const root = container.current
      const indicator = root?.querySelector<HTMLElement>('[data-indicator]')
      if (!root || !indicator) return
      // Posição do item em relação ao contêiner (o indicador é absoluto dentro dele).
      const box = (el: HTMLElement) => {
        const r = el.getBoundingClientRect()
        const b = root.getBoundingClientRect()
        return { x: r.left - b.left + root.scrollLeft, y: r.top - b.top + root.scrollTop, width: r.width, height: r.height }
      }
      const fit = (animate: boolean) => {
        const target = root.querySelector<HTMLElement>('[data-active="true"]')
        if (!target) return gsap.to(indicator, { autoAlpha: 0, duration: animate ? 0.2 : 0 })
        const to = box(target)
        const visible = Number(gsap.getProperty(indicator, 'opacity')) > 0.5
        gsap.killTweensOf(indicator)
        if (!animate || reducedMotion() || !visible) {
          gsap.set(indicator, { ...to, autoAlpha: 1, top: 0, left: 0 })
          return
        }
        // Movimento líquido: estica até o item novo e depois recolhe sobre ele.
        const fromY = Number(gsap.getProperty(indicator, 'y'))
        const fromH = Number(gsap.getProperty(indicator, 'height'))
        const down = to.y > fromY
        const reach = down ? to.y + to.height - fromY : fromY + fromH - to.y
        const distance = Math.min(1, Math.abs(to.y - fromY) / 240)
        gsap
          .timeline({ defaults: { overwrite: 'auto' } })
          .to(indicator, { x: to.x, width: to.width, duration: 0.35 }, 0)
          .to(indicator, { height: reach, ...(down ? {} : { y: to.y }), duration: 0.1 + distance * 0.08, ease: 'power3.in' }, 0)
          .to(indicator, { y: to.y, height: to.height, duration: 0.5, ease: 'expo.out' })
        const icon = target.querySelector('svg')
        if (icon) gsap.fromTo(icon, { scale: 0.7, rotate: -10 }, { scale: 1, rotate: 0, duration: 0.6, ease: 'back.out(3)', clearProps: 'transform' })
      }
      fit(!first.current)
      first.current = false
      // O observador dispara ao ser criado: ignorar essa primeira chamada, senão
      // ela reposiciona sem animar e corta a transição que acabou de começar.
      let armed = false
      const resize = new ResizeObserver(() => {
        if (armed) fit(false)
        armed = true
      })
      resize.observe(root)
      return () => resize.disconnect()
    },
    { scope: container, dependencies: [active] },
  )
}

/** Linha de tendência desenhada da esquerda para a direita (DrawSVG). */
export function Sparkline({
  values,
  className,
  stroke = 'var(--color-brand)',
  fill = 'rgb(254 190 2 / 0.18)',
  delay = 0.3,
}: {
  values: number[]
  className?: string
  stroke?: string
  fill?: string
  delay?: number
}) {
  const ref = useRef<SVGSVGElement>(null)
  // O viewBox acompanha a largura real: traço sem distorção e DrawSVG medindo certo.
  const [width, setWidth] = useState(240)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const resize = new ResizeObserver(([entry]) => setWidth(Math.max(40, Math.round(entry!.contentRect.width))))
    resize.observe(el)
    return () => resize.disconnect()
  }, [])
  const height = 64
  const min = Math.min(...values)
  const max = Math.max(...values)
  const toY = gsap.utils.mapRange(min, max === min ? min + 1 : max, height - 6, 8)
  const step = values.length > 1 ? width / (values.length - 1) : width
  const points = values.map((v, i) => [i * step, toY(v)] as const)
  // Curva suave: pontos de controle no meio de cada trecho.
  const line = points.reduce((path, [x, y], i) => {
    if (i === 0) return `M${x},${y}`
    const [px, py] = points[i - 1]!
    const cx = (px + x) / 2
    return `${path} C${cx},${py} ${cx},${y} ${x},${y}`
  }, '')
  const area = `${line} L${width},${height} L0,${height} Z`
  const last = points[points.length - 1]

  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add(MOTION.ok, () => {
        gsap
          .timeline({ delay })
          .from('[data-line]', { drawSVG: 0, duration: 1.6, ease: 'power2.inOut' })
          .from('[data-area]', { autoAlpha: 0, duration: 1 }, 0.5)
          .from('[data-dot]', { scale: 0, transformOrigin: 'center', duration: 0.5, ease: 'back.out(3)' }, '-=0.3')
      })
    },
    { scope: ref, dependencies: [values.join(','), width], revertOnUpdate: true },
  )

  if (values.length < 2) return null
  return (
    <svg ref={ref} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className={className} aria-hidden>
      <path data-area d={area} fill={fill} />
      <path data-line d={line} fill="none" stroke={stroke} strokeWidth={2} strokeLinecap="round" />
      {last && <circle data-dot cx={last[0]} cy={last[1]} r={3.5} fill={stroke} />}
    </svg>
  )
}

/** Anel de progresso desenhado com DrawSVG (0 a 1). */
export function Ring({
  value,
  size = 120,
  thickness = 10,
  className,
  track = 'rgb(255 255 255 / 0.1)',
  color = 'var(--color-brand)',
  children,
}: {
  value: number
  size?: number
  thickness?: number
  className?: string
  track?: string
  color?: string
  children?: ReactNode
}) {
  const ref = useRef<SVGSVGElement>(null)
  const r = (size - thickness) / 2
  const clamped = gsap.utils.clamp(0, 1, value)
  useGSAP(
    () => {
      const arc = ref.current!.querySelector('[data-arc]')!
      if (reducedMotion()) return gsap.set(arc, { drawSVG: `0% ${clamped * 100}%` })
      gsap.fromTo(arc, { drawSVG: '0% 0%' }, { drawSVG: `0% ${clamped * 100}%`, duration: 1.6, ease: 'expo.out', delay: 0.2 })
    },
    { scope: ref, dependencies: [clamped] },
  )
  return (
    <div className={cn('relative grid place-items-center', className)} style={{ width: size, height: size }}>
      <svg ref={ref} width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={thickness} />
        <circle data-arc cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={thickness} strokeLinecap="round" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  )
}

/** Volta ao topo: aparece depois de rolar um bocado, desliza com ScrollTo. */
export function BackToTop() {
  const ref = useRef<HTMLButtonElement>(null)
  const { contextSafe } = useGSAP(() => {
    const el = ref.current!
    gsap.set(el, { autoAlpha: 0, y: 16 })
    ScrollTrigger.create({
      start: 700,
      end: 'max',
      onToggle: self => gsap.to(el, { autoAlpha: self.isActive ? 1 : 0, y: self.isActive ? 0 : 16, duration: 0.4, overwrite: true }),
    })
  })
  const toTop = contextSafe(() => gsap.to(window, { scrollTo: 0, duration: reducedMotion() ? 0 : 1, ease: 'power3.inOut' }))
  return (
    <button
      ref={ref}
      type="button"
      onClick={toTop}
      aria-label="Voltar ao topo"
      className="fixed right-5 bottom-5 z-30 flex size-11 items-center justify-center rounded-full border border-line bg-paper/90 text-ink shadow-lift backdrop-blur-md transition-colors hover:border-ink"
    >
      <ArrowUp className="size-[18px]" aria-hidden />
    </button>
  )
}
