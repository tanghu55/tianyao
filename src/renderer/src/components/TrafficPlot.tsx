import { useId, useState, type JSX } from 'react'
import type { TrafficSample } from '@shared/types'
import { fmtSpeed } from '../lib/format'

const W = 600
const H = 148
const PAD_TOP = 8
const PAD_BOTTOM = 6

function clock(ts: number): string {
  const d = new Date(ts)
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, '0')).join(':')
}

export function TrafficPlot({
  samples,
  now,
  running,
  minutes
}: {
  minutes: number
  samples: TrafficSample[]
  now: number
  running: boolean
}): JSX.Element {
  const id = useId().replace(/[^a-z0-9]/gi, '')
  const [cursor, setCursor] = useState<number | null>(null)
  const end = Math.max(now, samples.at(-1)?.t ?? 0)
  const WINDOW_MS = minutes * 60000
  const start = end - WINDOW_MS
  const recent = samples.filter((s) => s.t > start && s.t <= end + 500)
  const peak = Math.max(1024, ...recent.map((s) => Math.max(s.up, s.down)))
  const ceiling = 2 ** Math.ceil(Math.log2(peak))
  const x = (t: number): number => Math.max(0, Math.min(W, ((t - start) / WINDOW_MS) * W))
  const y = (v: number): number => PAD_TOP + (1 - Math.min(1, v / ceiling)) * (H - PAD_TOP - PAD_BOTTOM)

  const hovered =
    cursor === null
      ? null
      : recent.reduce<TrafficSample | null>((best, s) => {
          if (!best) return s
          return Math.abs(x(s.t) - cursor) < Math.abs(x(best.t) - cursor) ? s : best
        }, null)
  const hoverNear = hovered && Math.abs(x(hovered.t) - cursor!) < 18 ? hovered : null

  const pathOf = (key: 'up' | 'down'): string =>
    recent
      .map((s, i) => {
        const point = x(s.t).toFixed(1) + ' ' + y(s[key]).toFixed(1)
        if (!i) return 'M' + point
        const previous = recent[i - 1]
        const mid = ((x(s.t) + x(previous.t)) / 2).toFixed(1)
        return 'C' + mid + ' ' + y(previous[key]).toFixed(1) + ',' + mid + ' ' + y(s[key]).toFixed(1) + ',' + point
      })
      .join(' ')
  const areaOf = (key: 'up' | 'down'): string => {
    if (!recent.length) return ''
    const base = H - PAD_BOTTOM
    const last = recent[recent.length - 1]
    const first = recent[0]
    return `${pathOf(key)} L${x(last.t).toFixed(1)} ${base} L${x(first.t).toFixed(1)} ${base} Z`
  }

  const downPath = pathOf('down')
  const upPath = pathOf('up')
  const lastSample = recent.at(-1)

  return (
    <div
      className="traffic-plot"
      onMouseLeave={() => setCursor(null)}
      onMouseMove={(e) => {
        const svg = e.currentTarget.querySelector('.plot-area')
        if (!svg) return
        const r = svg.getBoundingClientRect()
        setCursor(Math.max(0, Math.min(W, ((e.clientX - r.left) / r.width) * W)))
      }}
    >
      <div className="plot-y" aria-hidden="true">
        <span>{fmtSpeed(ceiling)}</span>
        <span>{fmtSpeed(ceiling / 2)}</span>
        <span>0</span>
      </div>
      <div className="plot-area">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={'过去 ' + minutes + ' 分钟上传与下载速率'}>
          <defs>
            <linearGradient id={`${id}-down`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--chart-down)" stopOpacity="0.34" />
              <stop offset="1" stopColor="var(--chart-down)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`${id}-up`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--chart-up)" stopOpacity="0.14" />
              <stop offset="1" stopColor="var(--chart-up)" stopOpacity="0" />
            </linearGradient>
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
          {recent.length > 0 && (
            <>
              <path d={areaOf('up')} fill={`url(#${id}-up)`} />
              <path d={areaOf('down')} fill={`url(#${id}-down)`} />
              <path
                d={upPath}
                fill="none"
                stroke="var(--chart-up)"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={downPath}
                fill="none"
                stroke="var(--chart-down)"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
              {lastSample && (
                <>
                  <circle
                    cx={x(lastSample.t)}
                    cy={y(lastSample.up)}
                    r="4"
                    fill="var(--chart-up)"
                    stroke="var(--surface)"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle
                    cx={x(lastSample.t)}
                    cy={y(lastSample.down)}
                    r="4"
                    fill="var(--chart-down)"
                    stroke="var(--surface)"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              )}
            </>
          )}
          {hoverNear && (
            <>
              <line
                x1={x(hoverNear.t)}
                x2={x(hoverNear.t)}
                y1={PAD_TOP}
                y2={H - PAD_BOTTOM}
                stroke="var(--ink-3)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <circle
                cx={x(hoverNear.t)}
                cy={y(hoverNear.up)}
                r="4"
                fill="var(--chart-up)"
                stroke="var(--surface)"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
              <circle
                cx={x(hoverNear.t)}
                cy={y(hoverNear.down)}
                r="4"
                fill="var(--chart-down)"
                stroke="var(--surface)"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
        </svg>
        {!recent.length && (
          <div className="plot-empty">
            <span className="plot-empty-tick" />
            {running ? '等待第一组流量样本…' : '连接后，这里会实时绘制上传与下载曲线'}
          </div>
        )}
        {hoverNear && (
          <div className="plot-tip" style={{ left: `${Math.min(86, Math.max(14, (x(hoverNear.t) / W) * 100))}%` }}>
            <div className="plot-tip-time">{clock(hoverNear.t)}</div>
            <div className="plot-tip-row">
              <span className="legend-dot down" /> 下载 <b className="mono">{fmtSpeed(hoverNear.down)}</b>
            </div>
            <div className="plot-tip-row">
              <span className="legend-dot up" /> 上传 <b className="mono">{fmtSpeed(hoverNear.up)}</b>
            </div>
          </div>
        )}
      </div>
      <div className="plot-x" aria-hidden="true">
        {[4, 3, 2, 1].map((n) => {
          const sec = n * minutes * 15
          return <span key={n}>{sec < 60 ? sec + ' 秒' : Math.floor(sec / 60) + ' 分' + (sec % 60 ? (sec % 60) + ' 秒' : '钟')}前</span>
        })}
        <span>现在</span>
      </div>
    </div>
  )
}
