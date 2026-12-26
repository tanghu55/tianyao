import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import {
  ArrowRight,
  Cable,
  Check,
  ChevronDown,
  Download,
  Info,
  Loader2,
  Play,
  Search,
  Server,
  ShieldCheck,
  Square,
  Waypoints
} from 'lucide-react'
import { TrafficPlot } from '../components/TrafficPlot'
import { MODE_META, PROTOCOL_META } from '@shared/constants'
import type { ProxyMode, ProxyNode } from '@shared/types'
import { useApp } from '../context'
import { cls, fmtBytes, fmtElapsed, fmtSpeed, timeAgo } from '../lib/format'
import { Banner, LatencyChip, ProtocolBadge, Switch } from '../components/ui'

const MODES: ProxyMode[] = ['rule', 'global', 'direct']

function Reading({ value }: { value: string }): JSX.Element {
  const [number, unit] = value.split(' ')
  return (
    <b className="reading-value mono">
      {number}
      {unit && <small> {unit}</small>}
    </b>
  )
}

export function Dashboard(): JSX.Element {
  const app = useApp()
  const { state, stats, logs } = app
  const { proxy, nodes, servers, settings } = state
  const [selectedId, setSelectedId] = useState<string | null>(proxy.nodeId || settings.lastNodeId || nodes[0]?.id || null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [busyConnect, setBusyConnect] = useState(false)
  const [busyMode, setBusyMode] = useState<ProxyMode | null>(null)
  const [busySys, setBusySys] = useState(false)
  const [busyTun, setBusyTun] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [connectionsOpen, setConnectionsOpen] = useState(false)
  const pickerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    if (proxy.running && proxy.nodeId) setSelectedId(proxy.nodeId)
  }, [proxy.running, proxy.nodeId])

  useEffect(() => {
    if (nodes.length === 0) {
      setSelectedId(null)
    } else if (!selectedId || !nodes.some((n) => n.id === selectedId)) {
      setSelectedId(nodes.find((n) => n.id === proxy.nodeId || n.id === settings.lastNodeId)?.id || nodes[0].id)
    }
  }, [nodes, selectedId, proxy.nodeId, settings.lastNodeId])

  useEffect(() => {
    if (!pickerOpen) return
    const onDown = (e: MouseEvent): void => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setPickerOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [pickerOpen])

  const selected = nodes.find((n) => n.id === selectedId) || null
  const mode = proxy.running ? proxy.mode : settings.mode

  const sortedNodes = useMemo(() => {
    return [...nodes].sort((a, b) => {
      const fav = Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))
      if (fav !== 0) return fav
      return (a.latencyMs ?? 99999) - (b.latencyMs ?? 99999)
    })
  }, [nodes])

  const filteredNodes = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase()
    if (!q) return sortedNodes
    return sortedNodes.filter(
      (n) => n.name.toLowerCase().includes(q) || `${n.host}:${n.port}`.toLowerCase().includes(q) || (PROTOCOL_META[n.protocol]?.label || '').toLowerCase().includes(q)
    )
  }, [sortedNodes, pickerQuery])

  const quickNodes = useMemo(() => sortedNodes.slice(0, 4), [sortedNodes])
  const recentLogs = useMemo(() => [...logs].reverse().slice(0, 6), [logs])

  const running = proxy.running
  const connections = running ? stats.connections : []
  const latency = running ? proxy.lastLatencyMs : null
  const total = running ? stats.downTotal + stats.upTotal : 0
  const switching = busyConnect || Boolean(busyMode) || busySys || busyTun

  const chooseNode = async (n: ProxyNode): Promise<void> => {
    setPickerOpen(false)
    setPickerQuery('')
    if (proxy.running) {
      if (proxy.nodeId === n.id) return
      setBusyConnect(true)
      const ok = await app.connectNode(n.id)
      setBusyConnect(false)
      if (ok) app.notify('success', '已切换节点', n.name)
    } else {
      setSelectedId(n.id)
    }
  }

  const toggleConnect = async (): Promise<void> => {
    if (busyConnect) return
    if (proxy.running) {
      setBusyConnect(true)
      await app.disconnectProxy()
      setBusyConnect(false)
      app.notify('info', '已断开连接')
      return
    }
    if (!selected) return
    setBusyConnect(true)
    const ok = await app.connectNode(selected.id, { mode })
    setBusyConnect(false)
    if (ok) app.notify('success', '代理已连接', selected.name)
  }

  const changeMode = async (next: ProxyMode): Promise<void> => {
    if (next === mode || busyMode) return
    setBusyMode(next)
    await app.setProxyMode(next)
    setBusyMode(null)
  }

  const toggleSystemProxy = async (next: boolean): Promise<void> => {
    setBusySys(true)
    await app.setSystemProxy(next)
    setBusySys(false)
  }

  const toggleTun = async (next: boolean): Promise<void> => {
    setBusyTun(true)
    await app.setTunMode(next)
    setBusyTun(false)
  }

  return (
    <div className="page dashboard-page">
      {proxy.systemProxyNeedsRestore && (
        <Banner
          tone="warn"
          icon={<ShieldCheck size={16} />}
          actions={
            <button className="btn btn-secondary btn-sm" onClick={() => void toggleSystemProxy(false)} disabled={busySys}>
              立即恢复系统代理
            </button>
          }
        >
          检测到 macOS 系统代理可能仍指向本机代理端口。若系统无法联网，请点击右侧按钮恢复原始代理设置。
        </Banner>
      )}

      <section className={cls('dash-hero', 'hero-client', !selected && !running && 'dash-start', running && 'is-running')}>
        <div className="dash-hero-status">
          <div className={cls('hero-eyebrow', running && 'live')}>
            <span className={cls('status-dot', running && 'pulse on')} />
            <span>{busyConnect ? '正在切换状态' : running ? '代理已连接' : '代理未连接'}</span>
          </div>
          {running ? (
            <h1 className="dash-hero-reading mono" title="本次会话已运行时长">
              {fmtElapsed(proxy.startedAt, now)}
            </h1>
          ) : (
            <h1 className="dash-hero-title">{selected ? '准备连接' : '开始使用天耀'}</h1>
          )}
          <div className="dash-hero-sub">
            {running ? (
              <>
                <span>{MODE_META[mode].label}</span>
                <i>/</i>
                <span>
                  节点延迟 <b className="mono">{latency != null ? `${Math.round(latency)} ms` : '—'}</b>
                </span>
                <i>/</i>
                <span>
                  本地端口 <b className="mono">{proxy.port}</b>
                </span>
              </>
            ) : selected ? (
              <>
                <span>{MODE_META[mode].label}</span>
                <i>/</i>
                <span>
                  节点延迟 <b className="mono">{selected.latencyMs != null ? `${Math.round(selected.latencyMs)} ms` : '未测速'}</b>
                </span>
                <i>/</i>
                <span>
                  本地端口 <b className="mono">{settings.mixedPort}</b>
                </span>
              </>
            ) : (
              <span>导入订阅或分享链接，或添加 VPS 一键部署节点。</span>
            )}
          </div>
        </div>

        <div className="dash-hero-controls">
          {selected && (
            <div className="node-picker" ref={pickerRef}>
              <button type="button" className={cls('node-picker-btn', pickerOpen && 'open')} onClick={() => setPickerOpen((v) => !v)} disabled={switching}>
                <ProtocolBadge protocol={selected.protocol} size="lg" />
                <div className="node-picker-text">
                  <div className="node-picker-name">{selected.name}</div>
                  <div className="node-picker-addr mono">
                    {selected.host}:{selected.port} / {PROTOCOL_META[selected.protocol]?.label}
                  </div>
                </div>
                <ChevronDown size={16} className={cls('node-picker-chevron', pickerOpen && 'open')} />
              </button>
              {pickerOpen && (
                <div className="node-picker-menu">
                  <div className="node-picker-search">
                    <Search size={14} />
                    <input autoFocus value={pickerQuery} onChange={(e) => setPickerQuery(e.target.value)} placeholder="搜索节点名称、地址或协议…" spellCheck={false} />
                  </div>
                  <div className="node-picker-list">
                    {filteredNodes.length === 0 && <div className="node-picker-none">没有匹配的节点</div>}
                    {filteredNodes.map((n) => {
                      const isActive = proxy.running && proxy.nodeId === n.id
                      return (
                        <button key={n.id} type="button" className={cls('node-picker-item', n.id === selected?.id && 'selected')} onClick={() => void chooseNode(n)}>
                          <ProtocolBadge protocol={n.protocol} size="sm" />
                          <div className="npi-main">
                            <div className="npi-name">
                              {n.name}
                              {isActive && <span className="badge badge-ok">当前连接</span>}
                            </div>
                            <div className="npi-addr mono">
                              {n.host}:{n.port}
                            </div>
                          </div>
                          <LatencyChip ms={isActive ? latency : n.latencyMs} error={isActive ? undefined : n.latencyError} compact />
                          {n.id === selected?.id && <Check size={15} className="npi-check" />}
                        </button>
                      )
                    })}
                  </div>
                  <div className="node-picker-foot">
                    <Info size={12} /> 连接状态下切换节点会立即重新加载代理内核
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="session-actions">
            {!selected && !running ? (
              <>
                <button className="btn btn-secondary btn-lg" onClick={servers.length ? () => app.navigate('servers') : app.openAddServer}>
                  <Server size={15} />
                  {servers.length ? '管理 VPS' : '添加 VPS'}
                </button>
                <button className="btn btn-primary btn-lg dash-start-opt primary" onClick={app.openImportNodes}>
                  <Download size={15} />
                  导入节点
                </button>
              </>
            ) : (
              <button disabled={switching} className={cls('btn btn-lg', running ? 'btn-secondary' : 'btn-primary')} onClick={() => void toggleConnect()}>
                {busyConnect ? <Loader2 className="spin" size={15} /> : running ? <Square size={14} /> : <Play size={15} />}
                {running ? '断开连接' : '连接代理'}
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="dash-grid">
        <section className="dash-panel throughput">
          <header className="panel-head">
            <h2>实时流量</h2>
            <div className="panel-meta">
              <span className="legend-item">
                <span className="legend-dot down" />
                下载
              </span>
              <span className="legend-item">
                <span className="legend-dot up" />
                上传
              </span>
              <span className="panel-span">最近 60 秒</span>
            </div>
          </header>
          <div className="readings">
            <div className="reading">
              <span className="reading-label">
                <span className="legend-dot down" />
                下载速率
              </span>
              <Reading value={fmtSpeed(running ? stats.down : 0)} />
            </div>
            <div className="reading">
              <span className="reading-label">
                <span className="legend-dot up" />
                上传速率
              </span>
              <Reading value={fmtSpeed(running ? stats.up : 0)} />
            </div>
            <div className="reading">
              <span className="reading-label">
                <span className="legend-dot latency" />
                节点延迟
              </span>
              <Reading value={latency != null ? `${Math.round(latency)} ms` : '—'} />
            </div>
          </div>
          <TrafficPlot samples={running ? stats.samples : []} now={now} running={running} />
          <footer className="throughput-foot">
            <span>
              累计下载 <strong className="mono">{fmtBytes(running ? stats.downTotal : 0)}</strong>
            </span>
            <span>
              累计上传 <strong className="mono">{fmtBytes(running ? stats.upTotal : 0)}</strong>
            </span>
            <span>
              会话总量 <strong className="mono">{fmtBytes(total)}</strong>
            </span>
          </footer>
        </section>

        <section className="dash-panel controls">
          <header className="panel-head">
            <h2>代理控制</h2>
            <button className="monitor-link" onClick={() => app.navigate('client')}>
              控制台 <ArrowRight size={14} />
            </button>
          </header>
          <div className="route-options" role="group" aria-label="路由模式">
            {MODES.map((m) => (
              <button key={m} disabled={switching} title={MODE_META[m].desc} aria-pressed={m === mode} onClick={() => void changeMode(m)}>
                {busyMode === m ? <Loader2 className="spin" size={13} /> : MODE_META[m].label.slice(0, 2)}
              </button>
            ))}
          </div>
          <p className="mode-desc">{MODE_META[mode].desc}</p>
          <div className="control-list">
            <div className="control-line">
              <ShieldCheck size={16} />
              <span>系统代理</span>
              <Switch label="系统代理" checked={proxy.systemProxyActive} disabled={switching || (!running && !proxy.systemProxyNeedsRestore)} onChange={toggleSystemProxy} />
            </div>
            <div className="control-line">
              <Waypoints size={16} />
              <span>TUN 虚拟网卡</span>
              <Switch label="TUN 虚拟网卡" checked={proxy.tunActive} disabled={switching || !running} onChange={toggleTun} />
            </div>
            <div className="control-line">
              <Cable size={16} />
              <span>混合端口</span>
              <strong className="mono">{running ? proxy.port : settings.mixedPort}</strong>
            </div>
          </div>
        </section>

        <section className="dash-panel inventory">
          <header className="panel-head">
            <h2>{connectionsOpen ? '活跃连接' : '网络资源'}</h2>
            <button className="monitor-link" onClick={() => setConnectionsOpen(!connectionsOpen)}>
              {connectionsOpen ? '返回资源' : `活跃连接 · ${connections.length}`} <ArrowRight size={14} />
            </button>
          </header>
          {connectionsOpen ? (
            <div className="monitor-list conn-mini-list">
              {!connections.length && <p className="panel-empty">暂无活跃连接</p>}
              {connections.map((c) => (
                <div className="target-line" key={c.id}>
                  <span className="net-tag">{c.network.toUpperCase()}</span>
                  <strong className="mono">
                    {c.host || c.ip}:{c.port}
                  </strong>
                  <span className="target-chain">{c.chains.join(' → ') || c.rule || 'direct'}</span>
                  <span className="mono target-bytes">{fmtBytes(c.download + c.upload)}</span>
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="resource-counts">
                <button onClick={() => app.navigate('nodes')}>
                  <span className="rc-label">
                    <Waypoints size={15} />
                    代理节点
                  </span>
                  <b className="mono">{nodes.length}</b>
                  <ArrowRight size={15} className="rc-arrow" />
                </button>
                <button onClick={() => app.navigate('servers')}>
                  <span className="rc-label">
                    <Server size={15} />
                    VPS 服务器
                  </span>
                  <b className="mono">{servers.length}</b>
                  <ArrowRight size={15} className="rc-arrow" />
                </button>
              </div>
              <div className="monitor-list quick-list">
                {servers.length > 0 && !quickNodes.length && <p className="panel-empty">可在服务器页部署节点</p>}
                {quickNodes.map((n) => {
                  const isActive = proxy.running && proxy.nodeId === n.id
                  return (
                    <div className={cls('quick-node', isActive && 'active')} key={n.id}>
                      <ProtocolBadge protocol={n.protocol} size="sm" />
                      <div className="quick-node-main">
                        <div className="quick-node-name">{n.name}</div>
                        <div className="quick-node-addr mono">
                          {n.host}:{n.port}
                        </div>
                      </div>
                      <LatencyChip ms={isActive ? latency : n.latencyMs} error={isActive ? undefined : n.latencyError} compact />
                      <button
                        type="button"
                        className={cls('btn btn-icon btn-sm', isActive ? 'btn-danger-soft' : 'btn-secondary')}
                        title={isActive ? '断开连接' : '连接此节点'}
                        disabled={switching}
                        onClick={async () => {
                          setBusyConnect(true)
                          if (isActive) {
                            await app.disconnectProxy()
                          } else {
                            const ok = await app.connectNode(n.id)
                            if (ok) app.notify('success', proxy.running ? '已切换节点' : '代理已连接', n.name)
                          }
                          setBusyConnect(false)
                        }}
                      >
                        {isActive ? <Square size={13} /> : <Play size={13} />}
                      </button>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </section>

        <section className="dash-panel events">
          <header className="panel-head">
            <h2>最近动态</h2>
            <button className="monitor-link" onClick={() => app.navigate('logs')}>
              日志 <ArrowRight size={14} />
            </button>
          </header>
          <div className="monitor-list event-list">
            {!recentLogs.length && <p className="panel-empty">暂无记录</p>}
            {recentLogs.map((e) => (
              <div className="activity-row" key={e.id}>
                <span className={cls('activity-dot', `lvl-${e.level}`)} />
                <div className="activity-text" title={e.message}>
                  {e.message}
                </div>
                <span className="activity-time mono">{timeAgo(e.ts)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
