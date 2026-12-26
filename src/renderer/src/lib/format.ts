import type { DeploySettings, LogLevel, ProtocolKind } from '@shared/types'
import { PROTOCOL_META } from '@shared/constants'

export function cls(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

export function fmtBytes(n: number | undefined | null, digits = 1): string {
  const v = Number(n) || 0
  if (v < 1024) return `${Math.round(v)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let x = v / 1024
  let i = 0
  while (x >= 1024 && i < units.length - 1) {
    x /= 1024
    i++
  }
  return `${x.toFixed(x >= 100 ? 0 : digits)} ${units[i]}`
}

export function fmtSpeed(n: number | undefined | null): string {
  return `${fmtBytes(n || 0, 1)}/s`
}

export function fmtDuration(sec: number | undefined | null): string {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d} 天 ${h} 小时`
  if (h > 0) return `${h} 小时 ${m} 分`
  if (m > 0) return `${m} 分钟`
  return `${s} 秒`
}

export function fmtElapsed(startedAt?: number, now = Date.now()): string {
  if (!startedAt) return '00:00:00'
  const s = Math.max(0, Math.floor((now - startedAt) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return [h, m, sec].map((x) => String(x).padStart(2, '0')).join(':')
}

export function timeAgo(ts?: number | null): string {
  if (!ts) return '—'
  const diff = Date.now() - ts
  if (diff < 15_000) return '刚刚'
  if (diff < 60_000) return `${Math.floor(diff / 1000)} 秒前`
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
  return new Date(ts).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}

export function fmtDateTime(ts?: number | null): string {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
}

export function fmtClock(ts: number): string {
  const d = new Date(ts)
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, '0')).join(':')
}

export function shortHost(host: string, max = 30): string {
  if (!host) return '—'
  return host.length > max ? `${host.slice(0, max - 1)}…` : host
}

export function latencyTone(ms?: number | null, error?: string): 'none' | 'good' | 'mid' | 'bad' | 'unknown' {
  if (ms === null || ms === undefined) return error ? 'bad' : 'none'
  if (ms < 180) return 'good'
  if (ms < 450) return 'mid'
  if (ms < 900) return 'unknown'
  return 'bad'
}

export function latencyLabel(ms?: number | null, error?: string): string {
  if (ms !== null && ms !== undefined) return `${Math.round(ms)} ms`
  if (error) return error.length > 8 ? '超时' : error
  return '未测速'
}

export function protocolColor(p: ProtocolKind): string {
  return PROTOCOL_META[p]?.color || '#94a3b8'
}

export const LEVEL_LABEL: Record<LogLevel, string> = {
  info: '信息',
  success: '成功',
  warn: '警告',
  error: '错误'
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      return ok
    } catch {
      return false
    }
  }
}

export function validateDeployClient(s: DeploySettings): string | null {
  const p = s.protocols
  const enabled = (Object.keys(p) as (keyof typeof p)[]).filter((k) => p[k].enabled)
  if (enabled.length === 0) return '请至少启用一种代理协议'
  const entries: { name: string; port: number }[] = []
  if (p.vless.enabled) entries.push({ name: 'VLESS Reality', port: Number(p.vless.port) })
  if (p.vmess.enabled) entries.push({ name: 'VMess WS', port: Number(p.vmess.port) })
  if (p.trojan.enabled) entries.push({ name: 'Trojan', port: Number(p.trojan.port) })
  if (p.shadowsocks.enabled) entries.push({ name: 'Shadowsocks', port: Number(p.shadowsocks.port) })
  if (p.hysteria2.enabled) entries.push({ name: 'Hysteria2', port: Number(p.hysteria2.port) })
  for (const e of entries) {
    if (!Number.isInteger(e.port) || e.port < 1 || e.port > 65535) return `${e.name} 端口无效（应为 1–65535）`
  }
  const tcp: { name: string; port: number }[] = []
  if (p.vless.enabled) tcp.push({ name: 'VLESS Reality', port: p.vless.port })
  if (p.vmess.enabled) tcp.push({ name: 'VMess WS', port: p.vmess.port })
  if (p.trojan.enabled) tcp.push({ name: 'Trojan', port: p.trojan.port })
  if (p.shadowsocks.enabled) tcp.push({ name: 'Shadowsocks', port: p.shadowsocks.port })
  for (let i = 0; i < tcp.length; i++) {
    for (let j = i + 1; j < tcp.length; j++) {
      if (tcp[i].port === tcp[j].port) return `TCP 端口 ${tcp[i].port} 冲突：${tcp[i].name} 与 ${tcp[j].name} 不能共用端口`
    }
  }
  if (p.shadowsocks.enabled && p.hysteria2.enabled && p.shadowsocks.port === p.hysteria2.port) {
    return `UDP 端口 ${p.hysteria2.port} 冲突：Shadowsocks 与 Hysteria2 不能共用同一 UDP 端口`
  }
  if (p.vmess.enabled && !/^\/[A-Za-z0-9_\-./]*$/.test(p.vmess.path || '')) return 'VMess WebSocket 路径需以 / 开头，且仅含字母数字与 _ - . /'
  if (p.vless.enabled && !/^[a-zA-Z0-9.-]+$/.test(p.vless.serverName || '')) return 'Reality 伪装域名格式无效'
  return null
}

export function proxyCurlExample(port: number): string {
  return `export https_proxy=http://127.0.0.1:${port} http_proxy=http://127.0.0.1:${port}\ncurl -I https://www.google.com`
}
