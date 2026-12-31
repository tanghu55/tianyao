import type { LiveCarrier } from './types'

/** 三网质量分（0–100，用于卡片上的分段质量条） */
export const CARRIER_SCORE_FULL_MS = 100
export const CARRIER_SCORE_ZERO_MS = 400
/** 近 10 轮丢包率达到该百分比时，丢包因子归零 */
export const CARRIER_SCORE_ZERO_LOSS = 25

export type CarrierScoreInput = Pick<LiveCarrier, 'latencyMs' | 'lossPct' | 'rounds' | 'at' | 'unavailable'>

/**
 * 把一次三网探测结果折算成 0–100 的质量分：
 * 最近一轮平均延迟 ≤100 ms 满分、≥400 ms 为 0（线性）；再按近 10 轮丢包率折算（25% 及以上记 0）。
 * 尚无结果、不可用或最近一轮超时（没有延迟）为 0；有延迟但质量极差时至少保留 1 段（3 分），与「没有数据」的全暗条区分开。
 */
export function carrierScore(c: CarrierScoreInput | undefined): number {
  if (!c || c.unavailable || !c.rounds || !c.at || c.latencyMs === undefined || !Number.isFinite(c.latencyMs)) return 0
  const lat = Math.min(1, Math.max(0, (CARRIER_SCORE_ZERO_MS - c.latencyMs) / (CARRIER_SCORE_ZERO_MS - CARRIER_SCORE_FULL_MS)))
  const loss = c.lossPct !== undefined && Number.isFinite(c.lossPct) ? Math.min(100, Math.max(0, c.lossPct)) : 0
  const quality = lat * Math.max(0, 1 - loss / CARRIER_SCORE_ZERO_LOSS)
  return Math.max(3, Math.min(100, Math.round(quality * 100)))
}
