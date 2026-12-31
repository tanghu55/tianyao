import type { JSX } from 'react'
import { Clock, Cpu, HardDrive, Loader2, MemoryStick, Thermometer, Timer, Wifi } from 'lucide-react'
import type { LiveSample } from '@shared/types'
import { cls, fmtBytes, fmtDuration, fmtElapsed, fmtSpeed } from '../lib/format'
import { Banner } from './ui'
import { LivePlot, type LivePlotSeries } from './LivePlot'
import { ServerNetPanel } from './ServerNetPanel'

export type LiveState = 'connecting' | 'live' | 'reconnecting' | 'error'

export interface LiveView {
  state: LiveState
  error?: string
  latencyMs?: number
  since?: number
  samples: LiveSample[]
}

export const LIVE_WINDOW_MS = 4 * 60_000

const MB = 1024 * 1024

function pct(used?: number, total?: number): number | null {
  if (used === undefined || !total) return null
  return Math.max(0, Math.min(100, (used / total) * 100))
}

function Bar(props: { value: number | null }): JSX.Element {
  return (
    <span className="live-bar" role="presentation">
      <i style={{ width: `${props.value === null ? 0 : props.value}%` }} />
    </span>
  )
}

function StateBadge(props: { state: LiveState; since?: number; now: number }): JSX.Element {
  const { state, since, now } = props
  if (state === 'live') {
    return (
      <span className="live-pill">
        <i className="live-dot" />
        实时
        {since ? <span className="mono live-pill-time">{fmtElapsed(since, now)}</span> : null}
      </span>
    )
  }
  const label = state === 'connecting' ? '连接中…' : state === 'reconnecting' ? '重连中…' : '连接失败'
  return (
    <span className={cls('live-pill', state === 'error' ? 'is-error' : 'is-wait')}>
      <i className="live-dot" />
      {label}
    </span>
  )
}

const cpuMemSeries: LivePlotSeries[] = [
  { key: 'cpu', label: 'CPU', color: 'var(--chart-down)', area: true, value: (s) => s.cpu },
  { key: 'mem', label: '内存', color: 'var(--chart-up)', value: (s) => (s.memTotalMb ? (s.memUsedMb / s.memTotalMb) * 100 : null) }
]

const netSeries: LivePlotSeries[] = [
  { key: 'rx', label: '下载', color: 'var(--chart-down)', area: true, value: (s) => s.netRxBps },
  { key: 'tx', label: '上传', color: 'var(--chart-up)', area: true, value: (s) => s.netTxBps }
]

/** 服务器详情中的实时监控面板：核心指标、趋势图、每核负载、实时进程 */
export function ServerLivePanel(props: { live?: LiveView; now: number }): JSX.Element {
  const { live, now } = props
  const state: LiveState = live?.state ?? 'connecting'
  const samples = live?.samples ?? []
  const last = samples.at(-1)
  const isLive = state === 'live'
  const cpu = isLive && last ? last.cpu : null
  const memPct = last ? pct(last.memUsedMb, last.memTotalMb) : null
  const diskPct = last ? pct(last.diskUsedMb, last.diskTotalMb) : null
  const swapPct = last && last.swapTotalMb ? pct(last.swapUsedMb, last.swapTotalMb) : null
  const top = last?.top

  const sub =
    state === 'live'
      ? `通过 SSH 每 1 秒采样一次${live?.latencyMs ? ` · 延迟 ${live.latencyMs} ms` : ''}`
      : state === 'connecting'
        ? '正在建立 SSH 实时连接…'
        : state === 'reconnecting'
          ? '实时连接已中断，正在自动重连…'
          : '无法连接服务器，正在自动重试…'

  return (
    <div className="detail-section live-section">
      <div className="detail-section-head">
        <div>
          <div className="detail-section-title">实时监控</div>
          <div className="detail-section-sub">{sub}</div>
        </div>
        <StateBadge state={state} since={live?.since} now={now} />
      </div>

      {state === 'error' && (
        <Banner tone="error">
          无法连接服务器{live?.error ? `：${live.error}` : ''}。天耀会每隔几秒自动重试，连接恢复后实时数据会继续更新。
        </Banner>
      )}
      {state === 'reconnecting' && (
        <Banner tone="warn">{live?.error ? `${live.error}，` : ''}正在重新连接服务器，稍后将自动恢复实时监控。</Banner>
      )}
      {state === 'connecting' && (
        <Banner tone="info" icon={<Loader2 size={16} className="spin" />}>
          正在通过 SSH 连接服务器并启动实时采样…
        </Banner>
      )}

      <div className="live-tiles">
        <div className="live-tile">
          <span className="lt-label">
            <Cpu size={13} /> CPU 使用率
          </span>
          <div className="lt-value mono">
            {cpu === null ? '—' : Math.round(cpu)}
            {cpu !== null && <small>%</small>}
          </div>
          <Bar value={cpu} />
          <span className="lt-sub mono">
            {last?.load?.length ? `负载 ${last.load.slice(0, 3).map((v) => v.toFixed(2)).join(' / ')}` : '等待采样…'}
          </span>
        </div>
        <div className="live-tile">
          <span className="lt-label">
            <MemoryStick size={13} /> 内存
          </span>
          <div className="lt-value mono">
            {memPct === null ? '—' : Math.round(memPct)}
            {memPct !== null && <small>%</small>}
          </div>
          <Bar value={memPct} />
          <span className="lt-sub mono">
            {last ? `${fmtBytes(last.memUsedMb * MB)} / ${fmtBytes(last.memTotalMb * MB)}` : '等待采样…'}
          </span>
        </div>
        <div className="live-tile">
          <span className="lt-label">
            <HardDrive size={13} /> 磁盘 /
          </span>
          <div className="lt-value mono">
            {diskPct === null ? '—' : Math.round(diskPct)}
            {diskPct !== null && <small>%</small>}
          </div>
          <Bar value={diskPct} />
          <span className="lt-sub mono">
            {last?.diskTotalMb ? `${fmtBytes(last.diskUsedMb! * MB)} / ${fmtBytes(last.diskTotalMb * MB)}` : '等待采样…'}
          </span>
        </div>
        <div className="live-tile live-tile-net">
          <span className="lt-label">
            <Wifi size={13} /> 网络吞吐
          </span>
          <div className="lt-net">
            <span className="legend-dot down" />
            <b className="mono">{last?.netRxBps !== undefined ? fmtSpeed(last.netRxBps) : '—'}</b>
            <em>下载</em>
          </div>
          <div className="lt-net">
            <span className="legend-dot up" />
            <b className="mono">{last?.netTxBps !== undefined ? fmtSpeed(last.netTxBps) : '—'}</b>
            <em>上传</em>
          </div>
          <span className="lt-sub mono">
            {last?.netRxPps !== undefined ? `${last.netRxPps} 收 / ${last.netTxPps ?? 0} 发包每秒` : '等待采样…'}
          </span>
        </div>
      </div>

      <div className="live-charts">
        <div className="live-chart">
          <div className="live-chart-title">
            CPU 与内存使用率 <span>过去 4 分钟</span>
          </div>
          <LivePlot
            samples={samples}
            series={cpuMemSeries}
            windowMs={LIVE_WINDOW_MS}
            now={now}
            ceiling={100}
            format={(v) => `${Math.round(v)}%`}
            ariaLabel="过去 4 分钟 CPU 与内存使用率"
            emptyText={isLive ? '等待第一组 CPU 采样…' : '连接后实时绘制 CPU 与内存曲线'}
          />
        </div>
        <div className="live-chart">
          <div className="live-chart-title">
            网络吞吐 <span>过去 4 分钟</span>
          </div>
          <LivePlot
            samples={samples}
            series={netSeries}
            windowMs={LIVE_WINDOW_MS}
            now={now}
            format={(v) => fmtSpeed(v)}
            ariaLabel="过去 4 分钟网络上传与下载速率"
            emptyText={isLive ? '等待第一组网络采样…' : '连接后实时绘制网络吞吐曲线'}
          />
        </div>
      </div>

      <ServerNetPanel samples={samples} now={now} windowMs={LIVE_WINDOW_MS} live={isLive} />

      <div className="live-strip">
        <div className="ls-cell">
          <span className="ls-label">磁盘 IO</span>
          <b className="mono">
            {last?.diskReadBps !== undefined ? `读 ${fmtSpeed(last.diskReadBps)}` : '—'}
            {last?.diskWriteBps !== undefined ? ` · 写 ${fmtSpeed(last.diskWriteBps)}` : ''}
          </b>
          <span className="ls-sub">利用率 {last?.diskUtilPct !== undefined ? `${last.diskUtilPct}%` : '—'}</span>
        </div>
        <div className="ls-cell">
          <span className="ls-label">进程</span>
          <b className="mono">{last?.procsTotal !== undefined ? `${last.procsRunning ?? 0} 运行 / ${last.procsTotal} 总计` : '—'}</b>
          <span className="ls-sub">系统当前共 {last?.procCount ?? '—'} 个进程</span>
        </div>
        <div className="ls-cell">
          <span className="ls-label">TCP 连接</span>
          <b className="mono">{last?.tcpEstablished !== undefined ? `${last.tcpEstablished} 个已建立` : '—'}</b>
          <span className="ls-sub">IPv4 + IPv6 实时统计</span>
        </div>
        <div className="ls-cell">
          <span className="ls-label">Swap 交换分区</span>
          <b className="mono">
            {last?.swapTotalMb === undefined
              ? '—'
              : last.swapTotalMb === 0
                ? '未启用'
                : `${fmtBytes((last.swapUsedMb ?? 0) * MB)} / ${fmtBytes(last.swapTotalMb * MB)}`}
          </b>
          <span className="ls-sub">{swapPct !== null ? `已用 ${Math.round(swapPct)}%` : '无交换分区'}</span>
        </div>
        {last?.tempC !== undefined && (
          <div className="ls-cell">
            <span className="ls-label">
              <Thermometer size={12} /> 温度
            </span>
            <b className="mono">{last.tempC.toFixed(1)} °C</b>
            <span className="ls-sub">传感器实时读数</span>
          </div>
        )}
        <div className="ls-cell">
          <span className="ls-label">
            <Timer size={12} /> 运行时间
          </span>
          <b className="mono">{last ? fmtDuration(last.uptimeSec) : '—'}</b>
          <span className="ls-sub">
            <Clock size={11} /> 开机至今
          </span>
        </div>
      </div>

      <div className="live-cores">
        <div className="live-subhead">
          <span>CPU 核心</span>
          <span className="mono">{last?.cores.length ? `${last.cores.length} 个逻辑核心 · 实时使用率` : '等待采样'}</span>
        </div>
        {last?.cores.length ? (
          <div className="core-grid">
            {last.cores.map((v, i) => (
              <div className="core-cell" key={i} title={`核心 ${i}：${v.toFixed(1)}%`}>
                <span className="core-name mono">C{i}</span>
                <span className="core-bar">
                  <i style={{ width: `${Math.min(100, v)}%` }} />
                </span>
                <span className="core-val mono">{Math.round(v)}%</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="live-empty">连接成功后显示每个核心的实时使用率</div>
        )}
      </div>

      {top?.length ? (
        <div className="live-top">
          <div className="live-subhead">
            <span>实时进程</span>
            <span>按 CPU 使用率排序 · 每 3 秒刷新</span>
          </div>
          <table className="fact-table live-table">
            <thead>
              <tr>
                <th className="num">PID</th>
                <th>进程</th>
                <th>用户</th>
                <th className="num">CPU</th>
                <th className="num">内存</th>
                <th className="num">RSS</th>
              </tr>
            </thead>
            <tbody>
              {top.map((p) => (
                <tr key={p.pid}>
                  <td className="num mono dim">{p.pid}</td>
                  <td className="mono">{p.command}</td>
                  <td>{p.user}</td>
                  <td className="num mono">{p.cpu.toFixed(1)}%</td>
                  <td className="num mono">{p.mem.toFixed(1)}%</td>
                  <td className="num mono">{fmtBytes(p.rssKb * 1024)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}
