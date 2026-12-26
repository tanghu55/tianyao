import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type JSX, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, CheckCircle2, Copy, Info, Loader2, X, XCircle } from 'lucide-react'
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
                <X size={16} />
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
      icon={<AlertTriangle size={18} color={danger ? 'var(--danger)' : 'var(--warn)'} />}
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
      className={cls('btn', 'btn-secondary', props.small && 'btn-sm', !props.label && 'btn-icon', props.className)}
      onClick={() => void click()}
      title={props.title || '复制'}
    >
      {done ? <Check size={props.small ? 13 : 14} color="var(--ok)" /> : <Copy size={props.small ? 13 : 14} />}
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
    <div className={cls('segmented', props.className)} role="tablist">
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={props.value === o.value}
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
    <span className={cls('proto-badge', `proto-${size}`, props.withLabel && 'with-label')} style={{ '--proto': meta?.color || '#96989A' } as CSSProperties}>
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

/* ------------------------------ Traffic chart (compact) ------------------------------ */

export function TrafficChart(props: {
  samples: TrafficSample[]
  running: boolean
  height?: number
  compact?: boolean
}): JSX.Element {
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, '')
  const wrapRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const W = 320
  const H = props.height || (props.compact ? 112 : 140)
  const padX = 2
  const padTop = 6
  const padBottom = 4
  const baseY = H - padBottom
  const samples = props.samples.slice(-60)

  const { upLine, downLine, areas, mx: maxVal } = useMemo(() => {
    const mx = Math.max(32 * 1024, ...samples.map((s) => Math.max(s.up, s.down))) * 1.15
    const n = samples.length
    const xOf = (i: number): number => (n <= 1 ? padX + 0.5 : padX + (i / (n - 1)) * (W - padX * 2))
    const yOf = (v: number): number => padTop + (1 - Math.min(1, v / mx)) * (baseY - padTop)
    const upPts = samples.map((s, i) => ({ x: xOf(i), y: yOf(s.up) }))
    const downPts = samples.map((s, i) => ({ x: xOf(i), y: yOf(s.down) }))
    const line = (pts: { x: number; y: number }[]): string => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
    const area = (pts: { x: number; y: number }[]): string =>
      pts.length ? `${line(pts)} L${pts[pts.length - 1].x.toFixed(1)} ${baseY} L${pts[0].x.toFixed(1)} ${baseY} Z` : ''
    return { upLine: line(upPts), downLine: line(downPts), areas: { up: area(upPts), down: area(downPts) }, mx }
  }, [samples, baseY])

  const onMove = (e: React.MouseEvent): void => {
    if (samples.length === 0 || !wrapRef.current) return
    const rect = wrapRef.current.getBoundingClientRect()
    const rel = (e.clientX - rect.left) / rect.width
    const idx = Math.round(Math.max(0, Math.min(1, rel)) * (samples.length - 1))
    setHover(idx)
  }

  const hoverSample = hover !== null ? samples[hover] : null
  const hoverX = hover !== null && samples.length > 0 ? (samples.length <= 1 ? padX + 0.5 : padX + (hover / (samples.length - 1)) * (W - padX * 2)) : 0
  const hoverY = (v: number): number => padTop + (1 - Math.min(1, v / maxVal)) * (baseY - padTop)

  return (
    <div className="chart-wrap traffic-chart" ref={wrapRef} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="chart-svg" style={{ height: H }}>
        <defs>
          <linearGradient id={`miniDown-${rawId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-down)" stopOpacity="0.2" />
            <stop offset="100%" stopColor="var(--chart-down)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`miniUp-${rawId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-up)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--chart-up)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((t) => {
          const y = padTop + t * (baseY - padTop)
          return <line key={t} x1={padX} x2={W - padX} y1={y} y2={y} stroke="var(--line-soft)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        })}
        {samples.length > 0 && (
          <>
            <path d={areas.down} fill={`url(#miniDown-${rawId})`} />
            <path d={areas.up} fill={`url(#miniUp-${rawId})`} />
            <path d={downLine} fill="none" stroke="var(--chart-down)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            <path d={upLine} fill="none" stroke="var(--chart-up)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </>
        )}
        {hoverSample && hover !== null && (
          <>
            <line x1={hoverX} x2={hoverX} y1={padTop} y2={baseY} stroke="var(--ink-3)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            <circle cx={hoverX} cy={hoverY(hoverSample.down)} r="3" fill="var(--chart-down)" stroke="var(--surface)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            <circle cx={hoverX} cy={hoverY(hoverSample.up)} r="3" fill="var(--chart-up)" stroke="var(--surface)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          </>
        )}
      </svg>
      {samples.length === 0 && (
        <div className="chart-empty">
          {props.running ? '等待第一组流量样本…' : '连接后绘制实时曲线'}
        </div>
      )}
      {hoverSample && (
        <div className="chart-tooltip" style={{ left: `${Math.min(80, Math.max(12, (hoverX / W) * 100))}%` }}>
          <div className="chart-tooltip-row">
            <span className="legend-dot down" /> 下载 <b className="mono">{fmtSpeed(hoverSample.down)}</b>
          </div>
          <div className="chart-tooltip-row">
            <span className="legend-dot up" /> 上传 <b className="mono">{fmtSpeed(hoverSample.up)}</b>
          </div>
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
