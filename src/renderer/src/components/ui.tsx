import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type JSX, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ArrowDown, ArrowUp, Check, CheckCircle2, Copy, Info, Loader2, X, XCircle } from 'lucide-react'
import { PROTOCOL_META } from '@shared/constants'
import type { ProtocolKind, TrafficSample } from '@shared/types'
import { cls, copyText, fmtSpeed, latencyLabel, latencyTone } from '../lib/format'

/* ------------------------------ Modal ------------------------------ */

export function Modal(props: {
  title?: ReactNode
  subtitle?: ReactNode
  icon?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  footer?: ReactNode
  children: ReactNode
  onClose: () => void
  dismissable?: boolean
  className?: string
}): JSX.Element {
  const { title, subtitle, icon, size = 'md', footer, children, onClose, dismissable = true, className } = props
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && dismissable) {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, dismissable])

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && dismissable) onClose()
      }}
    >
      <div className={cls('modal', `modal-${size}`, className)} role="dialog" aria-modal="true">
        {(title || icon) && (
          <div className="modal-head">
            {icon && <div className="modal-icon">{icon}</div>}
            <div className="modal-head-text">
              {title && <div className="modal-title">{title}</div>}
              {subtitle && <div className="modal-subtitle">{subtitle}</div>}
            </div>
            {dismissable && (
              <button className="btn btn-ghost btn-icon modal-close" onClick={onClose} aria-label="关闭" title="关闭">
                <X size={17} />
              </button>
            )}
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  )
}

/* ------------------------------ Confirm ------------------------------ */

export function ConfirmDialog(props: {
  title: string
  message: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  onConfirm: () => Promise<void> | void
  onClose: () => void
}): JSX.Element {
  const { title, message, confirmLabel = '确认', cancelLabel = '取消', danger, onConfirm, onClose } = props
  const [busy, setBusy] = useState(false)
  const run = async (): Promise<void> => {
    setBusy(true)
    try {
      await onConfirm()
      onClose()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      size="sm"
      title={title}
      icon={<AlertTriangle size={20} color={danger ? 'var(--danger)' : 'var(--warn)'} />}
      onClose={onClose}
      dismissable={!busy}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </button>
          <button className={cls('btn', danger ? 'btn-danger' : 'btn-primary')} onClick={() => void run().catch(() => undefined)} disabled={busy}>
            {busy && <Loader2 size={15} className="spin" />}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="confirm-message">{message}</div>
    </Modal>
  )
}

/* ------------------------------ Controls ------------------------------ */

export function Switch(props: {
  label?: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  small?: boolean
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-label={props.label}
      aria-checked={props.checked}
      disabled={props.disabled}
      className={cls('switch', props.checked && 'on', props.small && 'switch-sm')}
      onClick={() => props.onChange(!props.checked)}
    >
      <span className="switch-knob" />
    </button>
  )
}

export function CopyButton(props: { text: string; label?: string; small?: boolean; className?: string; title?: string }): JSX.Element {
  const [done, setDone] = useState(false)
  const click = async (): Promise<void> => {
    if (await copyText(props.text)) {
      setDone(true)
      setTimeout(() => setDone(false), 1400)
    }
  }
  return (
    <button
      type="button"
      className={cls('btn', props.small ? 'btn-secondary btn-sm' : 'btn-secondary', 'btn-icon', !props.label && (props.small ? 'btn-sm' : ''), props.className)}
      onClick={() => void click()}
      title={props.title || '复制'}
    >
      {done ? <Check size={14} color="var(--ok)" /> : <Copy size={14} />}
      {props.label && <span>{done ? '已复制' : props.label}</span>}
    </button>
  )
}

export function Segmented<T extends string>(props: {
  value: T
  options: { value: T; label: ReactNode; hint?: string }[]
  onChange: (v: T) => void
  className?: string
}): JSX.Element {
  return (
    <div className={cls('segmented', props.className)}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={cls('segmented-item', props.value === o.value && 'active')}
          onClick={() => props.onChange(o.value)}
          title={o.hint}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/* ------------------------------ Badges ------------------------------ */

export function ProtocolBadge(props: { protocol: ProtocolKind; size?: 'sm' | 'md' | 'lg'; withLabel?: boolean }): JSX.Element {
  const meta = PROTOCOL_META[props.protocol]
  const size = props.size || 'md'
  return (
    <span className={cls('proto-badge', `proto-${size}`)} style={{ '--proto': meta?.color || '#94a3b8' } as CSSProperties}>
      <span className="proto-mark">{meta?.badge || props.protocol.slice(0, 2).toUpperCase()}</span>
      {props.withLabel && <span className="proto-text">{meta?.short || props.protocol}</span>}
    </span>
  )
}

export function LatencyChip(props: {
  ms?: number | null
  error?: string
  loading?: boolean
  onClick?: () => void
  measuredAt?: number | null
  compact?: boolean
}): JSX.Element {
  const tone = latencyTone(props.ms, props.error)
  const label = props.loading ? '测速中' : latencyLabel(props.ms, props.error)
  const clsName = cls('latency-chip', `tone-${tone}`, props.onClick && 'clickable', props.compact && 'compact')
  const inner = (
    <>
      {props.loading ? <Loader2 size={11} className="spin" /> : <span className="latency-dot" />}
      <span>{label}</span>
    </>
  )
  if (props.onClick) {
    return (
      <button type="button" className={clsName} onClick={props.onClick} title="点击测试真实延迟">
        {inner}
      </button>
    )
  }
  return <span className={clsName}>{inner}</span>
}

/* ------------------------------ Empty state ------------------------------ */

export function EmptyState(props: { icon: ReactNode; title: string; desc?: ReactNode; actions?: ReactNode; compact?: boolean }): JSX.Element {
  return (
    <div className={cls('empty-state', props.compact && 'compact')}>
      <div className="empty-icon">{props.icon}</div>
      <div className="empty-title">{props.title}</div>
      {props.desc && <div className="empty-desc">{props.desc}</div>}
      {props.actions && <div className="empty-actions">{props.actions}</div>}
    </div>
  )
}

/* ------------------------------ Gauge ------------------------------ */

export function GaugeRing(props: {
  value: number | null
  label: string
  sub?: string
  color?: string
  size?: number
  stroke?: number
}): JSX.Element {
  const size = props.size || 96
  const stroke = props.stroke || 8
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = props.value === null || props.value === undefined || !Number.isFinite(props.value) ? null : Math.max(0, Math.min(100, props.value))
  const offset = pct === null ? c : c * (1 - pct / 100)
  return (
    <div className="gauge">
      <div className="gauge-ring" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth={stroke} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={props.color || 'var(--accent)'}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dashoffset .8s var(--ease)', filter: `drop-shadow(0 0 6px ${props.color || 'var(--accent)'}55)` }}
          />
        </svg>
        <div className="gauge-center">
          <div className="gauge-value">{pct === null ? '—' : Math.round(pct)}<span>%</span></div>
        </div>
      </div>
      <div className="gauge-label">{props.label}</div>
      {props.sub && <div className="gauge-sub">{props.sub}</div>}
    </div>
  )
}

/* ------------------------------ Traffic chart ------------------------------ */

function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y} L ${pts[0].x + 0.1} ${pts[0].y}`
  let d = `M ${pts[0].x} ${pts[0].y}`
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1]
    const p1 = pts[i]
    const cx = (p0.x + p1.x) / 2
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`
  }
  return d
}

export function TrafficChart(props: {
  samples: TrafficSample[]
  running: boolean
  height?: number
  compact?: boolean
}): JSX.Element {
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, '')
  const wrapRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const W = 640
  const H = props.compact ? 150 : 184
  const padX = 4
  const padTop = 12
  const padBottom = props.compact ? 12 : 18
  const baseY = H - padBottom
  const samples = props.samples.slice(-60)

  const { upLine, upArea, downLine, downArea, maxVal, plot } = useMemo(() => {
    const mx = Math.max(64 * 1024, ...samples.map((s) => Math.max(s.up, s.down))) * 1.12
    const n = samples.length
    const xOf = (i: number): number => (n <= 1 ? padX + 0.5 : padX + (i / (n - 1)) * (W - padX * 2))
    const yOf = (v: number): number => padTop + (1 - Math.min(1, v / mx)) * (baseY - padTop)
    const upPts = samples.map((s, i) => ({ x: xOf(i), y: yOf(s.up) }))
    const downPts = samples.map((s, i) => ({ x: xOf(i), y: yOf(s.down) }))
    const area = (line: string): string => {
      if (!line) return ''
      return `${line} L ${upPts[upPts.length - 1].x} ${baseY} L ${upPts[0].x} ${baseY} Z`
    }
    return {
      upLine: smoothPath(upPts),
      downLine: smoothPath(downPts),
      upArea: upPts.length ? `${smoothPath(upPts)} L ${upPts[upPts.length - 1].x} ${baseY} L ${upPts[0].x} ${baseY} Z` : '',
      downArea: downPts.length ? `${smoothPath(downPts)} L ${downPts[downPts.length - 1].x} ${baseY} L ${downPts[0].x} ${baseY} Z` : '',
      maxVal: mx,
      plot: { xOf, yOf, area }
    }
  }, [samples, baseY])

  const onMove = (e: React.MouseEvent): void => {
    if (samples.length === 0 || !wrapRef.current) return
    const rect = wrapRef.current.getBoundingClientRect()
    const rel = (e.clientX - rect.left) / rect.width
    const idx = Math.round(Math.max(0, Math.min(1, rel)) * (samples.length - 1))
    setHover(idx)
  }

  const hoverSample = hover !== null ? samples[hover] : null
  const hoverX = hover !== null && samples.length > 0 ? plot.xOf(hover) : 0
  const hoverLeftPct = hoverSample ? Math.min(82, Math.max(4, (hoverX / W) * 100)) : 0

  return (
    <div className="chart-wrap" ref={wrapRef} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="chart-svg" style={{ height: props.height || (props.compact ? 150 : 'auto') }}>
        <defs>
          <linearGradient id={`upArea-${rawId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.34" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`downArea-${rawId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent-2)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent-2)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`upLine-${rawId}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.55" />
            <stop offset="100%" stopColor="var(--accent)" />
          </linearGradient>
          <linearGradient id={`downLine-${rawId}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--accent-2)" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#c4b5fd" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padTop + t * (baseY - padTop)
          return <line key={t} x1={padX} x2={W - padX} y1={y} y2={y} stroke="rgba(255,255,255,.06)" strokeDasharray={t === 1 ? undefined : '3 6'} strokeWidth="1" vectorEffect="non-scaling-stroke" />
        })}
        {samples.length > 0 && (
          <>
            <path d={downArea} fill={`url(#downArea-${rawId})`} />
            <path d={upArea} fill={`url(#upArea-${rawId})`} />
            <path d={downLine} fill="none" stroke={`url(#downLine-${rawId})`} strokeWidth="2.2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            <path d={upLine} fill="none" stroke={`url(#upLine-${rawId})`} strokeWidth="2.2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </>
        )}
        {hoverSample && hover !== null && (
          <>
            <line x1={hoverX} x2={hoverX} y1={padTop} y2={baseY} stroke="rgba(255,255,255,.22)" strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
            <circle cx={hoverX} cy={plot.yOf(hoverSample.down)} r="4" fill="var(--accent-2)" stroke="#0b1020" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            <circle cx={hoverX} cy={plot.yOf(hoverSample.up)} r="4" fill="var(--accent)" stroke="#0b1020" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </>
        )}
      </svg>
      {samples.length === 0 && (
        <div className="chart-empty">
          <span className="chart-empty-dot" />
          {props.running ? '正在等待第一组流量样本…' : '连接后，这里会实时绘制上传与下载曲线'}
        </div>
      )}
      {hoverSample && (
        <div className="chart-tooltip" style={{ left: `${hoverLeftPct}%` }}>
          <div className="chart-tooltip-row">
            <span className="legend-dot up" /> 上传 <b>{fmtSpeed(hoverSample.up)}</b>
          </div>
          <div className="chart-tooltip-row">
            <span className="legend-dot down" /> 下载 <b>{fmtSpeed(hoverSample.down)}</b>
          </div>
        </div>
      )}
      {!props.compact && (
        <div className="chart-axis">
          <span>60 秒前</span>
          <span>峰值量程 {fmtSpeed(maxVal)}</span>
          <span>现在</span>
        </div>
      )}
    </div>
  )
}

/* ------------------------------ Misc ------------------------------ */

export function Banner(props: { tone?: 'info' | 'warn' | 'error' | 'success'; icon?: ReactNode; children: ReactNode; actions?: ReactNode }): JSX.Element {
  const tone = props.tone || 'info'
  const Icon = tone === 'error' ? XCircle : tone === 'warn' ? AlertTriangle : tone === 'success' ? CheckCircle2 : Info
  return (
    <div className={cls('banner', `banner-${tone}`)}>
      <span className="banner-icon">{props.icon || <Icon size={16} />}</span>
      <div className="banner-text">{props.children}</div>
      {props.actions && <div className="banner-actions">{props.actions}</div>}
    </div>
  )
}

export function Legend(props: { up?: boolean; down?: boolean; labels?: [string, string] }): JSX.Element {
  return (
    <div className="legend">
      <span className="legend-item">
        <span className="legend-dot up" /> {props.labels?.[0] || '上传'}
      </span>
      <span className="legend-item">
        <span className="legend-dot down" /> {props.labels?.[1] || '下载'}
      </span>
      {props.up && <ArrowUp size={12} />}
      {props.down && <ArrowDown size={12} />}
    </div>
  )
}
