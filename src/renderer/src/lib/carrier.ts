import type { CarrierKey, LiveCarrier } from '@shared/types'
export { CARRIER_PING_COUNT, CARRIER_WINDOW_ROUNDS } from '@shared/constants'
export { carrierScore } from '@shared/carrier'

export const CARRIER_META: { key: CarrierKey; label: string; full: string; color: string; bar: string }[] = [
  { key: 'ct', label: '电信', full: '中国电信', color: 'var(--carrier-ct)', bar: 'var(--carrier-ct-bar)' },
  { key: 'cu', label: '联通', full: '中国联通', color: 'var(--carrier-cu)', bar: 'var(--carrier-cu-bar)' },
  { key: 'cm', label: '移动', full: '中国移动', color: 'var(--carrier-cm)', bar: 'var(--carrier-cm-bar)' }
]

export type CarrierTone = 'good' | 'mid' | 'bad' | 'none'

/** 延迟分档（海外 VPS 到国内三网常见 150–220 ms）：≤200 良好，≤350 偏高，其余较差 */
export function carrierLatencyTone(ms?: number): CarrierTone {
  if (ms === undefined) return 'none'
  if (ms <= 200) return 'good'
  if (ms <= 350) return 'mid'
  return 'bad'
}

/** 丢包分档：0 良好，<5% 偏高，≥5% 较差；还没有探测结果时不着色 */
export function carrierLossTone(pct?: number, rounds?: number): CarrierTone {
  if (pct === undefined || !rounds) return 'none'
  if (pct >= 5) return 'bad'
  if (pct > 0) return 'mid'
  return 'good'
}

export function carrierOf(list: LiveCarrier[] | undefined, key: CarrierKey): LiveCarrier | undefined {
  return list?.find((c) => c.key === key)
}

export function unavailableLabel(reason?: string): string {
  if (reason === 'denied') return '无权限'
  if (reason === 'missing') return '未安装 ping'
  return '不可用'
}
