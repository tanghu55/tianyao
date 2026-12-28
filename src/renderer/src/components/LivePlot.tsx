import { useId, useState, type JSX } from 'react'
import type { LiveSample } from '@shared/types'

export interface LivePlotSeries {
  key: string
  label: string
  color: string
  area?: boolean
  value: (s: LiveSample) => number | null | undefined
}

const W = 600
const H = 124
const PAD_TOP = 8
const PAD_BOTTOM = 6
const GAP_MS = 4500

function clock(ts: number): string {
  const d = new Date(ts)
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, '0')).join(':')
}

function agoLabel(ms: number): string {
  const sec = Math.round(ms / 1000)
  if (sec <= 0) return '现在'
  if (sec < 60) return `${sec} 秒前`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s ? `${m} 分 ${s} 秒前` : `${m} 分钟前`
}

/**
 * 实时指标趋势图：支持多条曲线（同一刻度）、固定或自适应上限、断线断开与悬停十字线。
 */
export function LivePlot(props: {
  samples: LiveSample[]
  series: LivePlotSeries[]
  windowMs: number
  now: number
  ceiling?: number
  minCeiling?: number
  format: (v: number) => string
  ariaLabel: string
  emptyText?: string
}): JSX.Element {
  const { samples, series, windowMs, now, ceiling: fixedCeiling, minCeiling = 1024, format, ariaLabel, emptyText } = props
  const id = useId().replace(/[^a-z0-9]/gi, '')
  const [cursor, setCursor] = useState<number | null>(null)
  const end = Math.max(now, samples.at(-1)?.t ?? 0)
  const start = end - windowMs
  const recent = samples.filter((s) => s.t >= start - 500 && s.t <= end + 500)

  let peak = 0
  for (const s of recent) {
    for (const se of series) {
      const v = se.value(s)
      if (typeof v === 'number' && Number.isFinite(v) && v > peak) peak = v
    }
  }
  const ceiling = fixedCeiling ?? 2 ** Math.ceil(Math.log2(Math.max(minCeiling, peak || 1)))
  const x = (t: number): number => Math.max(0, Math.min(W, ((t - start) / windowMs) * W))
  const y = (v: number): number => PAD_TOP + (1 - Math.min(1, Math.max(0, v) / ceiling)) * (H - PAD_TOP - PAD_BOTTOM)
  const base = H - PAD_BOTTOM

  const segmentsOf = (se: LivePlotSeries): { t: number; v: number }[][] => {
    const segs: { t: number; v: number }[][] = []
    let cur: { t: number; v: number }[] = []
    let prevT: number | null = null
    for (const s of recent) {
      const v = se.value(s)
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        if (cur.length) segs.push(cur)
        cur = []
        prevT = null
        continue
      }
      if (prevT !== null && s.t - prevT > GAP_MS && cur.length) {
        segs.push(cur)
        cur = []
      }
      cur.push({ t: s.t, v })
      prevT = s.t
    }
    if (cur.length) segs.push(cur)
    return segs
  }

  const linePath = (pts: { t: number; v: number }[]): string =>
    pts
      .map((p, i) => {
        const point = x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1)
        if (!i) return 'M' + point
        const prev = pts[i - 1]
        const mid = ((x(p.t) + x(prev.t)) / 2).toFixed(1)
        return 'C' + mid + ' ' + y(prev.v).toFixed(1) + ',' + mid + ' ' + y(p.v).toFixed(1) + ',' + point
      })
      .join(' ')

  const areaPath = (pts: { t: number; v: number }[]): string => {
    if (pts.length < 2) return ''
    const first = pts[0]
    const last = pts[pts.length - 1]
    return `${linePath(pts)} L${x(last.t).toFixed(1)} ${base} L${x(first.t).toFixed(1)} ${base} Z`
  }

  const hovered =
    cursor === null
      ? null
      : recent.reduce<LiveSample | null>((best, s) => {
          if (!best) return s
          return Math.abs(x(s.t) - cursor) < Math.abs(x(best.t) - cursor) ? s : best
        }, null)
  const hoverNear = hovered && Math.abs(x(hovered.t) - cursor!) < 18 ? hovered : null

  const lastOf = (se: LivePlotSeries): number | null => {
    for (let i = recent.length - 1; i >= 0; i--) {
      const v = se.value(recent[i])
      if (typeof v === 'number' && Number.isFinite(v)) return v
    }
    return null
  }

  const ticks = [ceiling, ceiling / 2, 0]
  const xMarks = [0, 0.25, 0.5, 0.75, 1].map((f) => agoLabel(windowMs * (1 - f)))

  return (
    <div className="live-chart-body">
      <div className="live-legend">
        {series.map((se) => {
          const last = lastOf(se)
          return (
            <span className="legend-item" key={se.key}>
              <span className="legend-dot" style={{ background: se.color }} />
              {se.label}
              <b className="mono">{last === null ? '—' : format(last)}</b>
            </span>
          )
        })}
      </div>
      <div
        className="live-plot"
        onMouseLeave={() => setCursor(null)}
        onMouseMove={(e) => {
          const svg = e.currentTarget.querySelector('.plot-area')
          if (!svg) return
          const r = svg.getBoundingClientRect()
          setCursor(Math.max(0, Math.min(W, ((e.clientX - r.left) / r.width) * W)))
        }}
      >
        <div className="plot-y" aria-hidden="true">
          {ticks.map((v) => (
            <span key={v}>{format(v)}</span>
          ))}
        </div>
        <div className="plot-area">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={ariaLabel}>
            <defs>
              {series.map((se) => (
                <linearGradient key={se.key} id={`${id}-${se.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={se.color} stopOpacity={se.area ? '0.24' : '0'} />
                  <stop offset="1" stopColor={se.color} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>
            {[0, 0.5, 1].map((ratio) => (
              <line
                key={ratio}
                x1="0"
                x2={W}
                y1={PAD_TOP + ratio * (H - PAD_TOP - PAD_BOTTOM)}
                y2={PAD_TOP + ratio * (H - PAD_TOP - PAD_BOTTOM)}
                stroke="var(--line-soft)"
                strokeWidth="1"
                strokeDasharray={ratio === 0.5 ? '3 5' : undefined}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {recent.length > 0 &&
              series.map((se) => {
                const segs = segmentsOf(se)
                const latest = segs[segs.length - 1]?.at(-1)
                return (
                  <g key={se.key}>
                    {segs.map((seg, i) => (
                      <g key={i}>
                        {se.area && <path d={areaPath(seg)} fill={`url(#${id}-${se.key})`} />}
                        <path
                          d={linePath(seg)}
                          fill="none"
                          stroke={se.color}
                          strokeWidth="2"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    ))}
                    {latest && (
                      <circle
                        cx={x(latest.t)}
                        cy={y(latest.v)}
                        r="4"
                        fill={se.color}
                        stroke="var(--surface)"
                        strokeWidth="2"
                        vectorEffect="non-scaling-stroke"
                      />
                    )}
                  </g>
                )
              })}
            {hoverNear && (
              <>
                <line
                  x1={x(hoverNear.t)}
                  x2={x(hoverNear.t)}
                  y1={PAD_TOP}
                  y2={base}
                  stroke="var(--ink-3)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
                {series.map((se) => {
                  const v = se.value(hoverNear)
                  if (typeof v !== 'number' || !Number.isFinite(v)) return null
                  return (
                    <circle
                      key={se.key}
                      cx={x(hoverNear.t)}
                      cy={y(v)}
                      r="4"
                      fill={se.color}
                      stroke="var(--surface)"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                    />
                  )
                })}
              </>
            )}
          </svg>
          {!recent.length && (
            <div className="plot-empty">
              <span className="plot-empty-tick" />
              {emptyText || '等待实时采样…'}
            </div>
          )}
          {hoverNear && (
            <div className="plot-tip" style={{ left: `${Math.min(86, Math.max(14, (x(hoverNear.t) / W) * 100))}%` }}>
              <div className="plot-tip-time">{clock(hoverNear.t)}</div>
              {series.map((se) => {
                const v = se.value(hoverNear)
                return (
                  <div className="plot-tip-row" key={se.key}>
                    <span className="legend-dot" style={{ background: se.color }} /> {se.label}{' '}
                    <b className="mono">{typeof v === 'number' && Number.isFinite(v) ? format(v) : '—'}</b>
                  </div>
                )
              })}
            </div>
          )}
        </div>
        <div className="plot-x" aria-hidden="true">
          {xMarks.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      </div>
    </div>
  )
}
