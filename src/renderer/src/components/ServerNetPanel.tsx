import type { JSX } from 'react'
import type { LiveCarrier, LiveSample, LiveTraffic } from '@shared/types'
import { cls, fmtBytes } from '../lib/format'
import { CARRIER_META, CARRIER_PING_COUNT, CARRIER_WINDOW_ROUNDS, carrierLatencyTone, carrierLossTone, carrierOf, carrierScore, unavailableLabel, type CarrierTone } from '../lib/carrier'
import { LivePlot, type LivePlotSeries } from './LivePlot'

const carrierSeries: LivePlotSeries[] = CARRIER_META.map((m) => ({
  key: m.key,
  label: m.label,
  color: m.color,
  value: (s) => carrierOf(s.carriers, m.key)?.latencyMs
}))

function CarrierCell(props: { c: LiveCarrier }): JSX.Element {
  const { c } = props
  const latTone = carrierLatencyTone(c.latencyMs)
  const lossTone = carrierLossTone(c.lossPct, c.rounds)
  if (c.unavailable) {
    return (
      <span className="cr-cell cr-cell-none">
        <b>—</b>
        <span className="cr-sub">{unavailableLabel(c.unavailable)}</span>
      </span>
    )
  }
  if (!c.rounds || !c.at) {
    return (
      <span className="cr-cell cr-cell-none">
        <b className="cr-wait">测速中…</b>
        <span className="cr-sub">正在探测</span>
      </span>
    )
  }
  return (
    <span className="cr-cell">
      <b className={cls('mono', latTone !== 'none' && `tone-${latTone}`)}>{c.latencyMs !== undefined ? `${Math.round(c.latencyMs)} ms` : '超时'}</b>
      <span className="cr-sub">
        <span className={cls(lossTone !== 'none' && `tone-${lossTone}`)}>丢包 {c.lossPct !== undefined ? `${c.lossPct.toFixed(1)}%` : '—'}</span>
        {c.jitterMs !== undefined && <i>抖动 {c.jitterMs < 10 ? c.jitterMs.toFixed(1) : Math.round(c.jitterMs)} ms</i>}
      </span>
    </span>
  )
}

function CarrierBoard(props: { carriers?: LiveCarrier[] }): JSX.Element {
  return (
    <div className="carrier-board">
      {CARRIER_META.map((m) => {
        const c = carrierOf(props.carriers, m.key)
        return (
          <div className="cr-row" key={m.key}>
            <span className="cr-name">
              <span className="legend-dot" style={{ background: m.color }} />
              {m.label}
            </span>
            {c ? <CarrierCell c={c} /> : <span className="cr-cell cr-cell-none"><b className="cr-wait">测速中…</b></span>}
          </div>
        )
      })}
    </div>
  )
}

function worstTone(list: LiveCarrier[] | undefined): CarrierTone {
  let worst: CarrierTone = 'none'
  const rank: Record<CarrierTone, number> = { none: 0, good: 1, mid: 2, bad: 3 }
  for (const c of list || []) {
    for (const t of [carrierLatencyTone(c.latencyMs), carrierLossTone(c.lossPct, c.rounds)]) {
      if (rank[t] > rank[worst]) worst = t
    }
  }
  return worst
}

/** 服务器卡片上的三网质量：与资源条同样的三段分段条，每段按延迟与丢包折算出的质量分点亮 */
export function CarrierStrip(props: { carriers?: LiveCarrier[] }): JSX.Element | null {
  const list = props.carriers
  if (!list || !list.length) return null
  const measuring = list.every((c) => !c.unavailable && (!c.rounds || !c.at))
  return (
    <div className="host-carriers" title="从服务器向国内三网探测：最近一轮平均延迟 · 近 10 轮丢包率（约每秒一轮）· 质量条按延迟与丢包折算，越满越好">
      {CARRIER_META.map((m) => {
        const c = carrierOf(list, m.key)
        const latTone = carrierLatencyTone(c?.latencyMs)
        const lossTone = carrierLossTone(c?.lossPct, c?.rounds)
        const score = carrierScore(c)
        const ready = Boolean(c && c.rounds && c.at && !c.unavailable)
        return (
          <span className="hc-item" key={m.key} data-carrier={m.key} data-score={score}>
            <span className="between">
              <span className="hc-name">
                <span className="legend-dot" style={{ background: m.color }} />
                {m.label}
              </span>
              {c?.unavailable ? (
                <strong className="cr-unavail">{unavailableLabel(c.unavailable)}</strong>
              ) : ready && c ? (
                <strong className="hc-vals">
                  <b className={cls('mono', latTone !== 'none' && `tone-${latTone}`, c.latencyMs === undefined && 'cr-timeout')}>
                    {c.latencyMs !== undefined ? `${Math.round(c.latencyMs)} ms` : '超时'}
                  </b>
                  <em className={cls('mono', lossTone !== 'none' && `tone-${lossTone}`)}>丢 {c.lossPct !== undefined ? `${c.lossPct.toFixed(1)}%` : '—'}</em>
                </strong>
              ) : (
                <strong className="cr-wait">{measuring ? '测速中…' : '等待'}</strong>
              )}
            </span>
            <span className="bars hc-bars" style={{ ['--bar' as string]: m.bar }}>
              <span style={{ width: score + '%' }} />
            </span>
          </span>
        )
      })}
    </div>
  )
}

function fmt(v?: number): string {
  return v === undefined ? '—' : fmtBytes(v)
}

/** 日期统一为 YYYY-MM-DD（vnstat 的日期字符串与时间戳用同一种写法） */
function fmtDay(ts?: number): string {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 详情页「三网质量」：三网实时卡片 + 延迟趋势图 + 流量统计 */
export function ServerNetPanel(props: { samples: LiveSample[]; now: number; windowMs: number; live: boolean }): JSX.Element {
  const { samples, now, windowMs, live } = props
  let carriers: LiveCarrier[] | undefined
  let traffic: LiveTraffic | undefined
  for (let i = samples.length - 1; i >= 0; i--) {
    if (!carriers && samples[i].carriers) carriers = samples[i].carriers
    if (!traffic && samples[i].traffic) traffic = samples[i].traffic
    if (carriers && traffic) break
  }
  const list = carriers || []
  const allUnavailable = list.length > 0 && list.every((c) => c.unavailable)
  const hasTrace = samples.some((s) => (s.carriers || []).some((c) => c.at > 0))
  const tone = worstTone(list)

  return (
    <div className="detail-section net-section">
      <div className="detail-section-head">
        <div>
          <div className="detail-section-title">三网质量与流量</div>
          <div className="detail-section-sub">
            从服务器向电信 / 联通 / 移动探测点发送 ICMP：约每秒一轮、每轮 {CARRIER_PING_COUNT} 包 · 延迟为最近一轮平均，丢包为近 {CARRIER_WINDOW_ROUNDS} 轮统计
          </div>
        </div>
        {allUnavailable ? (
          <span className="badge badge-muted">服务器未允许 ICMP 探测</span>
        ) : tone !== 'none' ? (
          <span className={cls('net-tone', `tone-${tone}`)}>
            <i /> {tone === 'good' ? '三网通畅' : tone === 'mid' ? '轻微波动' : '存在丢包或高延迟'}
          </span>
        ) : null}
      </div>

      <div className="net-grid">
        <div className="net-card">
          <div className="net-card-title">
            实时质量 <span>三网探测</span>
          </div>
          {live && carriers ? (
            <CarrierBoard carriers={carriers} />
          ) : (
            <div className="live-empty">{live ? '正在探测三网延迟…' : '连接后实时探测三网延迟与丢包'}</div>
          )}
        </div>
        <div className="net-card">
          <div className="net-card-title">
            流量统计 <span>{traffic?.totalSince ? `vnstat 累计自 ${fmtDay(traffic.totalSince)}` : '按网卡统计'}</span>
          </div>
          <TrafficBoard traffic={traffic} />
        </div>
      </div>

      <div className="live-chart net-chart">
        <div className="live-chart-title">
          三网延迟 <span>过去 4 分钟 · 服务器 → 国内三网</span>
        </div>
        {live && hasTrace ? (
          <LivePlot
            samples={samples}
            series={carrierSeries}
            windowMs={windowMs}
            now={now}
            minCeiling={50}
            format={(v) => `${Math.round(v)} ms`}
            ariaLabel="过去 4 分钟到电信、联通、移动的探测延迟"
            emptyText="等待三网探测结果…"
          />
        ) : (
          <div className="live-empty">{allUnavailable ? '服务器上的 ping 无权限或未安装，无法探测三网延迟' : '连接后实时绘制三网延迟曲线'}</div>
        )}
      </div>
    </div>
  )
}

function TrafficBoard(props: { traffic?: LiveTraffic }): JSX.Element {
  const t = props.traffic
  if (!t || (t.bootRxBytes === undefined && t.totalRx === undefined)) {
    return <div className="live-empty">正在读取流量统计…</div>
  }
  const hasVnstat = t.totalRx !== undefined || t.todayRx !== undefined || t.monthRx !== undefined
  const rows = [
    hasVnstat
      ? { key: 'today', label: '今日', sub: t.today || '', rx: t.todayRx, tx: t.todayTx, title: 'vnstat 按服务器本地日期统计的今日累计流量' }
      : { key: 'boot', label: '本次开机', sub: '网卡计数', rx: t.bootRxBytes, tx: t.bootTxBytes, title: '本次开机以来默认网卡的累计收发字节数' },
    ...(hasVnstat ? [{ key: 'boot', label: '本次开机', sub: '网卡计数', rx: t.bootRxBytes, tx: t.bootTxBytes, title: '本次开机以来默认网卡的累计收发字节数' }] : []),
    ...(hasVnstat ? [{ key: 'month', label: '本月', sub: t.month || '', rx: t.monthRx, tx: t.monthTx, title: 'vnstat 按服务器本地月份统计的本月累计流量' }] : []),
    ...(hasVnstat ? [{ key: 'total', label: '累计', sub: t.totalSince ? `自 ${fmtDay(t.totalSince)}` : '', rx: t.totalRx, tx: t.totalTx, title: 'vnstat 记录的累计流量' }] : [])
  ]
  return (
    <div className="traffic-board">
      <div className="tb-row tb-head">
        <span />
        <span className="tb-col">
          <i className="legend-dot down" /> 下载
        </span>
        <span className="tb-col">
          <i className="legend-dot up" /> 上传
        </span>
      </div>
      {rows.map((r) => (
        <div className="tb-row" key={r.key} title={r.title} data-traffic={r.key}>
          <span className="tb-label">
            {r.label}
            {r.sub ? <em>{r.sub}</em> : null}
          </span>
          <b className="tb-col mono">{fmt(r.rx)}</b>
          <b className="tb-col mono">{fmt(r.tx)}</b>
        </div>
      ))}
      {!hasVnstat && <div className="fact-note">未检测到 vnstat：仅能显示本次开机以来的网卡累计流量</div>}
    </div>
  )
}
