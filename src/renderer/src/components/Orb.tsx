import { useEffect, useRef } from 'react'
import { type ModeKey, type ModeOpts, type OrbState, type OrbFrame, MODE_FRAMES, resolvePreset } from 'thinking-orbs/engine'
const tuning: Partial<Record<ModeKey, ModeOpts>> = {
  globe: { dimBase: 0.7, scanMul: 2.4, latRings: 49, lonDensity: 111, rBase: 0.32, rDepth: 1.08, rMin: 0.19 },
  web: { nodeN: 158, thr: 0.44, signals: 10, nodeR: 1.03, nodeRDepth: 1.74, lineW: 0.5 },
  wave: { rings: 35, lonDensity: 108, rBase: 0.36, rDepth: 1.2 },
  braid: { strandN: 164, ghostN: 510, rBase: 0.53, rDepth: 1.12 },
  rubik: { latRings: 34, lonDensity: 88, rBase: 0.4, rDepth: 1.16 },
  ribbon: { lanes: 8, segs: 128, ghostN: 186, rBase: 0.45, rDepth: 1.13 },
  ring: { lanes: 6, segs: 112, rBase: 0.52, rDepth: 0.82 },
  orbits: { orbitN: 49, particles: 12, ghostN: 490, ghostR: 0.82, partR: 0.75, partRDepth: 1.1 }
}
const tau = Math.PI * 2,
  clip = (n: number) => Math.max(0, Math.min(1, n))
function field(state: OrbState) {
  const { mode, opts, speed } = resolvePreset(state, 64)
  const config = { ...opts, ...tuning[mode] }
  return (t: number) => MODE_FRAMES[mode](300, 1 + t * speed * (mode === 'wave' ? 0.27 : 0.42), config)
}
export default function Orb({ state, quiet, load }: { state: OrbState; quiet: boolean; load: number }) {
  const ref = useRef<HTMLCanvasElement>(null),
    live = useRef({ t: 0, dx: 0, dy: 0, phase: 0, energy: 0, frame: null as OrbFrame | null }),
    intensity = useRef(load)
  intensity.current = load
  useEffect(() => {
    const a = ref.current!,
      ctx = a.getContext('2d')!,
      s = live.current,
      frameAt = field(state)
    let raf = 0,
      last = 0,
      rx = 0,
      ry = 0,
      birth = s.t,
      previous = s.frame,
      visible = true
    const dim = state === 'breathing',
      incoming = state === 'connecting'
    function render(ms: number) {
      if (!quiet && visible) raf = requestAnimationFrame(render)
      if (last && ms - last < 30) return
      const dt = last ? Math.min(0.06, (ms - last) / 1000) : 0
      last = ms
      if (!quiet) s.t += dt
      const t = s.t,
        u = previous && !quiet ? clip((t - birth) / 0.72) : 1,
        fade = u * u * (3 - 2 * u)
      s.dx += (rx - s.dx) * 0.125
      s.dy += (ry - s.dy) * 0.125
      s.energy = (s.energy || 0) + ((intensity.current || 0) - (s.energy || 0)) * 0.09
      const { dx, dy, energy } = s
      s.phase = (s.phase || 0) + dt * (incoming ? 1.3 : 0.38 + energy * 0.32)
      ctx.setTransform(2, 0, 0, 2, 0, 0)
      ctx.clearRect(0, 0, 560, 360)
      ctx.save()
      ctx.translate(280 + dx * 10, 180 + dy * 8)
      function arc(r: number, y: number, from: number, to: number, alpha: number, w = 0.85) {
        ctx.beginPath()
        ctx.ellipse(0, 0, r, y, 0, from, to)
        ctx.strokeStyle = 'rgba(255,192,138,' + alpha + ')'
        ctx.lineWidth = w
        ctx.stroke()
      }
      function light(x: number, y: number, r: number, k: number) {
        let g = ctx.createRadialGradient(x, y, 0, x, y, r)
        g.addColorStop(0, 'rgba(255,183,100,' + k + ')')
        g.addColorStop(0.22, 'rgba(255,94,21,' + k * 0.62 + ')')
        g.addColorStop(1, 'rgba(255,64,0,0)')
        ctx.fillStyle = g
        ctx.fillRect(x - r, y - r, r * 2, r * 2)
      }
      light(0, 0, 178, 0.13 + 0.05 * energy)
      for (let j = 0; j < 106; j++) {
        const ang = j * 2.4,
          rad = 131 + ((j * 73) % 127)
        ctx.fillStyle = 'rgba(255,197,148,' + (0.16 + 0.14 * Math.sin(t + j)) + ')'
        ctx.fillRect(Math.cos(ang) * rad, Math.sin(ang) * rad * 0.67, 1.1, 1.1)
      }
      for (let i = 0; i < 120; i++) {
        const r = i % 10 === 0 ? 156 : 151
        ctx.fillStyle = i % 10 === 0 ? '#ffd1a4a1' : '#ffbf883b'
        ctx.save()
        ctx.rotate((i * tau) / 120)
        ctx.fillRect(0, 147, i % 10 === 0 ? 1.1 : 0.7, r - 147)
        ctx.restore()
      }
      function orbit(back: boolean) {
        ctx.save()
        ctx.rotate(-0.28 + dx * 0.115)
        for (let i = 0; i < 2; i++) {
          const x = i ? 209 : 247,
            y = (i ? 51 : 65) + dy * 9
          arc(x, y, back ? Math.PI : 0, back ? tau : Math.PI, back ? (i ? 0.1 : 0.2) : i ? 0.18 : 0.39)
          let pos = (s.phase * (i ? 1.54 : 1) + (i ? 0.63 : 2.57)) % tau
          if (pos >= Math.PI !== back) continue
          ctx.globalAlpha = back ? 0.48 : 1
          for (let j = 0; j < 21; j++) arc(x, y, pos - (j + 1) * 0.019, pos - j * 0.019, 0.85 * (1 - j / 21), 1.05)
          let ax = Math.cos(pos) * x,
            ay = Math.sin(pos) * y
          light(ax, ay, 19, 0.86)
          ctx.fillStyle = '#fff8ea'
          ctx.beginPath()
          ctx.arc(ax, ay, i ? 2 : 2.65, 0, tau)
          ctx.fill()
          ctx.globalAlpha = 1
        }
        ctx.restore()
      }
      orbit(true)
      function paint(f: OrbFrame, k: number, drift: number) {
        ctx.save()
        ctx.rotate(-0.22 + dx * 0.14 + drift * 0.35)
        ctx.scale(1 - 0.15 * drift, 1 - 0.15 * drift)
        ctx.globalAlpha = k
        for (let l of f.lines || []) {
          ctx.beginPath()
          ctx.moveTo(l.x1 - 150, l.y1 - 150)
          ctx.lineTo(l.x2 - 150, l.y2 - 150)
          ctx.strokeStyle = 'rgba(255,154,87,' + Math.min(0.71, (l.a ?? 0.5) * 1.26) + ')'
          ctx.lineWidth = 0.85
          ctx.stroke()
        }
        let j = 0
        for (let dot of f.dots) {
          let x = dot.x - 150,
            y = dot.y - 150
          if (drift) {
            let a = j++ * 2.4,
              r = drift * (j % 31)
            x += Math.cos(a) * r
            y += Math.sin(a) * r
          }
          const z = clip(1 - dot.white)
          ctx.globalAlpha = k * clip((dot.a ?? 1) * (0.13 + 1.21 * z))
          ctx.fillStyle = dim ? '#c3c8cf' : z > 0.9 ? '#fff0c8' : z > 0.81 ? '#ffb65c' : z > 0.64 ? '#ff7d29' : '#ff5513'
          ctx.beginPath()
          ctx.arc(x, y, Math.max(0.21, dot.r), 0, tau)
          ctx.fill()
        }
        ctx.restore()
      }
      s.frame = frameAt(t)
      if (previous && fade < 1) paint(previous, 1 - fade, fade)
      else previous = null
      paint(s.frame, fade, fade - 1)
      if (!dim) light(dx * 63, dy * 68, 132, 0.08 + 0.06 * energy)
      orbit(false)
      ctx.restore()
    }
    function move(e: PointerEvent) {
      const b = a.getBoundingClientRect()
      rx = ((e.clientX - b.left) / b.width) * 2 - 1
      ry = ((e.clientY - b.top) / b.height) * 2 - 1
    }
    function reset() {
      rx = ry = 0
    }
    a.addEventListener('pointermove', move)
    a.addEventListener('pointerleave', reset)
    let intersecting = true
    const syncVisibility = () => {
      const next = intersecting && !document.hidden
      if (next === visible) return
      visible = next
      cancelAnimationFrame(raf)
      if (visible) {
        last = 0
        render(0)
      }
    }
    document.addEventListener('visibilitychange', syncVisibility)
    const observe = new IntersectionObserver(([e]) => {
      intersecting = e.isIntersecting
      syncVisibility()
    })
    observe.observe(a)
    syncVisibility()
    if (visible) render(0)
    return () => {
      cancelAnimationFrame(raf)
      observe.disconnect()
      document.removeEventListener('visibilitychange', syncVisibility)
      a.removeEventListener('pointermove', move)
      a.removeEventListener('pointerleave', reset)
    }
  }, [state, quiet])
  return <canvas className="orb" width="1120" height="720" ref={ref} aria-hidden="true" />
}
