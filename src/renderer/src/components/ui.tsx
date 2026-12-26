import { useEffect, useState, type CSSProperties, type JSX, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, CheckCircle2, Copy, Info, Loader2, X, XCircle } from 'lucide-react'
import { PROTOCOL_META } from '@shared/constants'
import type { ProtocolKind } from '@shared/types'
import { cls, copyText, latencyLabel, latencyTone } from '../lib/format'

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
