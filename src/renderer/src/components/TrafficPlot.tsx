import { useId, useState, type JSX } from 'react'
import type { TrafficSample } from '@shared/types'
import { fmtSpeed } from '../lib/format'

export function TrafficPlot({ samples, now, running }: {
  samples: TrafficSample[]
  now: number
  running: boolean
}): JSX.Element {
  const id = useId().replace(/[^a-z0-9]/gi, '')
  const [cursor, setCursor] = useState<number | null>(null)
  const end = Math.max(now, samples.at(-1)?.t ?? 0)
  const recent = samples.filter((s) => s.t > end - 60000)
  const peak = Math.max(1024, ...recent.map((s) => Math.max(s.up, s.down)))
  const ceiling = 2 ** Math.ceil(Math.log2(peak))
  const x = (s: TrafficSample): number => 600 - (end - s.t) / 100
  const y = (v: number): number => 120 * (1 - v / ceiling)
  const hovered = cursor === null ? null : recent.find((s) => Math.abs(x(s) - cursor) < 6)
  return (
    <div className="traffic-plot" onMouseLeave={() => setCursor(null)} onMouseMove={(e) => {
      const r = e.currentTarget.getBoundingClientRect()
      setCursor((e.clientX - r.left) * 600 / r.width)
    }}>
      {[1, .5, 0].map((ratio) => (
        <span className="plot-unit" key={ratio} style={{ top: (1 - ratio) * 100 + '%' }}>
          {ratio ? fmtSpeed(ceiling * ratio) : '0'}
        </span>
      ))}
      <svg viewBox="0 0 600 120" preserveAspectRatio="none" aria-label="过去一分钟上传与下载速率">
        {[0, 30, 60, 90, 120].map((v) => <path key={v} d={`M0 ${v}h600`} stroke="currentColor" strokeDasharray={v === 120 ? undefined : '4 4'} />)}
        {(['down', 'up'] as const).map((key) => {
          const color = key === 'down' ? 'var(--rx)' : 'var(--tx)'
          const line = recent.map((s, i) => `${i ? 'L' : 'M'}${x(s)} ${y(s[key])}`).join(' ')
          const last = recent.at(-1)
          if (!last) return null
          return (
            <g key={key}>
              <linearGradient id={id + key} x1="0" y1="0" x2="0" y2="1">
                <stop stopColor={color} stopOpacity=".24" />
                <stop offset="1" stopColor={color} stopOpacity=".01" />
              </linearGradient>
              <path d={`${line} L${x(last)} 120 L${x(recent[0])} 120Z`} fill={`url(#${id + key})`} />
              <path d={line} stroke={color} fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" />
              <circle cx={x(last)} cy={y(last[key])} r="2.5" fill={color} />
            </g>
          )
        })}
      </svg>
      <div className="plot-times"><span>60 秒前</span><span>45 秒</span><span>30 秒</span><span>15 秒</span><span>现在</span></div>
      {!recent.length && <div className="plot-placeholder">{running ? '等待流量采样' : '连接后显示实时流量'}</div>}
      {hovered && <div className="plot-tip" style={{ left: Math.min(82, Math.max(18, x(hovered) / 6)) + '%' }}>
        {new Date(hovered.t).toLocaleTimeString()}<br />↓ {fmtSpeed(hovered.down)}<br />↑ {fmtSpeed(hovered.up)}
      </div>}
    </div>
  )
}
