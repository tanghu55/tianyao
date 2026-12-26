import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Cable,
  Check,
  ChevronDown,
  Download,
  Gauge,
  Globe2,
  Info,
  Loader2,
  Play,
  Power,
  Route,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Square,
  Waypoints,
  Zap
} from 'lucide-react'
import { MODE_META, PROTOCOL_META } from '@shared/constants'
import type { ProxyMode, ProxyNode } from '@shared/types'
import { useApp } from '../context'
import { cls, fmtBytes, fmtElapsed, fmtSpeed, timeAgo } from '../lib/format'
import { Banner, EmptyState, LatencyChip, ProtocolBadge, Switch, TrafficChart } from '../components/ui'

const MODES: ProxyMode[] = ['rule', 'global', 'direct']
const MODE_ICONS: Record<ProxyMode, JSX.Element> = {
  rule: <Route size={16} />,
  global: <Globe2 size={16} />,
  direct: <Zap size={16} />
}

function DashboardStart(): JSX.Element {
  const app = useApp()
  const { servers } = app.state
  const hasServers = servers.length > 0
  const deployedCount = servers.filter((s) => Boolean(s.deploy)).length

  return (
    <>
      <section className="card dash-start">
        <div className="hero-aurora" />
        <div className="dash-start-head">
          <div className="eyebrow">
            <span className="eyebrow-dot" /> GET STARTED · 开始使用
          </div>
          <h2>接入你的第一个代理节点</h2>
          <p>
            天耀既是本机代理客户端，也能把你的 VPS 一键变成节点服务器。已有节点或分享链接，导入后即可在首页选择节点连接；有自己的 VPS，也可以交给天耀自动部署。
          </p>
        </div>
        <div className="dash-start-options">
          <button type="button" className="dash-start-opt primary" onClick={app.openImportNodes}>
            <span className="dash-start-icon">
              <Download size={20} />
            </span>
            <span className="dash-start-main">
              <span className="dash-start-title">
                导入节点 · 作为客户端使用
                <span className="badge badge-ok">已有节点</span>
              </span>
              <span className="dash-start-desc">粘贴 VLESS / VMess / Trojan / Hysteria2 / Shadowsocks 分享链接或订阅，导入后即可连接并接管流量。</span>
            </span>
            <ArrowRight size={17} className="dash-start-arrow" />
          </button>
          <button
            type="button"
            className="dash-start-opt"
            onClick={hasServers ? () => app.navigate('servers') : app.openAddServer}
          >
            <span className="dash-start-icon">
              <Server size={20} />
            </span>
            <span className="dash-start-main">
              <span className="dash-start-title">
                {hasServers ? `部署已添加的 ${servers.length} 台 VPS` : '添加 VPS · 一键部署节点'}
                <span className="badge badge-muted">服务端</span>
              </span>
              <span className="dash-start-desc">
                {hasServers
                  ? deployedCount > 0
                    ? `其中 ${deployedCount} 台已部署节点服务，前往 VPS 服务器查看或继续添加。`
                    : 'SSH 连接后自动安装 sing-box，一次生成 5 种协议节点，可随时重启或卸载。'
                  : 'SSH 连接你的 VPS，自动安装 sing-box 并生成 5 种协议节点，可随时暂停、重启或卸载。'}
              </span>
            </span>
            <ArrowRight size={17} className="dash-start-arrow" />
          </button>
        </div>
        <div className="dash-start-flow">
          <span>
            <b>1</b> 导入或部署节点
          </span>
          <i />
          <span>
            <b>2</b> 首页选择节点一键连接
          </span>
          <i />
          <span>
            <b>3</b> 系统代理 / TUN 接管流量
          </span>
        </div>
      </section>

      <section className="dash-feature-grid">
        <div className="card dash-feature">
          <span className="dash-feature-icon tone-mint">
            <Cable size={17} />
          </span>
          <div className="dash-feature-title">本地混合代理</div>
          <div className="dash-feature-desc">开启 HTTP + SOCKS5 混合端口，仅供本机应用与终端使用，不对外暴露。</div>
        </div>
        <div className="card dash-feature">
          <span className="dash-feature-icon tone-sky">
            <ShieldCheck size={17} />
          </span>
          <div className="dash-feature-title">macOS 系统代理</div>
          <div className="dash-feature-desc">一键把系统 HTTP / HTTPS / SOCKS 流量指向本机代理，断开或退出时自动还原。</div>
        </div>
        <div className="card dash-feature">
          <span className="dash-feature-icon tone-iris">
            <Waypoints size={17} />
          </span>
          <div className="dash-feature-title">TUN 虚拟网卡</div>
          <div className="dash-feature-desc">utun 接管整机 TCP / UDP 流量，不识别系统代理的命令行工具与游戏同样走节点。</div>
        </div>
        <div className="card dash-feature">
          <span className="dash-feature-icon tone-amber">
            <Route size={17} />
          </span>
          <div className="dash-feature-title">三种路由模式</div>
          <div className="dash-feature-desc">规则分流 / 全局代理 / 直连随心切换，切换节点与模式时内核自动热重载。</div>
        </div>
      </section>
    </>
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
      setSelectedId(proxy.nodeId || settings.lastNodeId || nodes[0].id)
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

  const activeNode = nodes.find((n) => n.id === proxy.nodeId)
  const selected = nodes.find((n) => n.id === selectedId) || null
  const isActiveSelected = Boolean(proxy.running && selected && proxy.nodeId === selected.id)
  const mode = settings.mode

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

  if (nodes.length === 0) {
    return (
      <div className="page dashboard-page">
        <DashboardStart />
      </div>
    )
  }

  const serversOnline = servers.filter((s) => s.status === 'online' || s.status === 'deployed').length
  const deployedCount = servers.filter((s) => Boolean(s.deploy)).length
  const tested = nodes.filter((n) => n.latencyMs !== null && n.latencyMs !== undefined)
  const latency = proxy.running ? proxy.lastLatencyMs : null
  const modeMeta = MODE_META[mode]
  const totalTraffic = stats.upTotal + stats.downTotal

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
    if (proxy.running && isActiveSelected) {
      setBusyConnect(true)
      await app.disconnectProxy()
      setBusyConnect(false)
      app.notify('info', '已断开连接')
      return
    }
    if (!selected) return
    setBusyConnect(true)
    const wasRunning = proxy.running
    const ok = await app.connectNode(selected.id, { mode })
    setBusyConnect(false)
    if (ok) app.notify('success', wasRunning ? '已切换节点' : '代理已连接', selected.name)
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
      <section className={cls('hero', 'hero-client', 'card', proxy.running && 'is-running')}>
        <div className="hero-aurora" />
        <div className="hero-left">
          <div className="eyebrow">
            <span className="eyebrow-dot" /> PROXY CONTROL · 本机客户端
          </div>
          {proxy.running ? (
            <h2 className="hero-title">
              正在通过 <span className="grad-text">{activeNode?.name || proxy.nodeName || '代理节点'}</span>
              <br />
              连接世界
            </h2>
          ) : (
            <h2 className="hero-title">
              网络静候启程
              <br />
              <span className="grad-text">一键连接你的专属节点</span>
            </h2>
          )}
          <p className="hero-desc">
            {proxy.running
              ? `${MODE_META[proxy.mode].label} · ${proxy.tunActive ? 'TUN 全局接管 · ' : proxy.systemProxyActive ? '系统代理已开启 · ' : ''}监听 127.0.0.1:${proxy.port} · 已稳定运行 ${fmtElapsed(proxy.startedAt, now)}`
              : selected
                ? `当前选择：${selected.name}。点击右侧光球或「连接并启动代理」，由内置 sing-box 内核在本机转发流量。`
                : '还没有选中节点，先在下方选择一个可用节点。'}
          </p>

          <div className="hero-node">
            <div className="console-label">当前节点</div>
            <div className="node-picker" ref={pickerRef}>
              {selected ? (
                <button type="button" className={cls('node-picker-btn', pickerOpen && 'open')} onClick={() => setPickerOpen((v) => !v)} disabled={busyConnect}>
                  <ProtocolBadge protocol={selected.protocol} size="lg" />
                  <div className="node-picker-text">
                    <div className="node-picker-name">{selected.name}</div>
                    <div className="node-picker-addr mono">
                      {selected.host}:{selected.port} · {PROTOCOL_META[selected.protocol]?.label}
                    </div>
                  </div>
                  <LatencyChip ms={selected.latencyMs} error={selected.latencyError} compact />
                  <ChevronDown size={17} className={cls('node-picker-chevron', pickerOpen && 'open')} />
                </button>
              ) : (
                <div className="node-picker-empty">暂无节点</div>
              )}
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
                          <LatencyChip ms={n.latencyMs} error={n.latencyError} compact />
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
          </div>

          <div className="hero-actions">
            <button
              className={cls('btn', proxy.running && isActiveSelected ? 'btn-danger' : 'btn-primary', 'btn-lg')}
              onClick={() => void toggleConnect()}
              disabled={busyConnect || !selected}
            >
              {busyConnect ? <Loader2 size={16} className="spin" /> : proxy.running && isActiveSelected ? <Square size={15} /> : <Play size={16} />}
              {busyConnect ? '正在启动代理内核…' : proxy.running && isActiveSelected ? '断开连接' : proxy.running ? '切换到该节点' : '连接并启动代理'}
            </button>
            <button className="btn btn-ghost btn-lg" onClick={() => app.navigate('client')}>
              <Cable size={16} /> 连接控制台
              <ArrowRight size={15} />
            </button>
          </div>
          <div className="hero-meta">
            <span className="meta-pill">
              <span className={cls('status-dot', proxy.running && 'pulse on')} />
              {proxy.running ? '运行中' : '待机'}
            </span>
            <span className="meta-pill">
              <Route size={12} /> {MODE_META[proxy.mode].label}
            </span>
            {proxy.tunActive && (
              <span className="meta-pill meta-pill-on">
                <Waypoints size={12} /> TUN 已接管
              </span>
            )}
            {proxy.systemProxyActive && (
              <span className="meta-pill meta-pill-on">
                <ShieldCheck size={12} /> 系统代理已开启
              </span>
            )}
            <span className="meta-pill mono">127.0.0.1:{proxy.port}</span>
          </div>
        </div>

        <div className="hero-right">
          <div className={cls('orb-stage', proxy.running && 'running', busyConnect && 'busy')}>
            <div className="orbit orbit-3" />
            <div className="orbit orbit-2">
              <span className="orbit-dot orbit-dot-a" />
            </div>
            <div className="orbit orbit-1">
              <span className="orbit-dot orbit-dot-b" />
            </div>
            <div className="orb-halo" />
            <button
              type="button"
              className="orb"
              onClick={() => void toggleConnect()}
              disabled={busyConnect || !selected}
              title={proxy.running ? '断开连接' : '连接代理'}
            >
              <span className="orb-inner">
                {busyConnect ? <Loader2 size={30} className="spin" /> : proxy.running ? <Square size={30} strokeWidth={2.2} /> : <Power size={34} strokeWidth={2} />}
              </span>
            </button>
            <div className="orb-caption">
              {proxy.running ? (
                <>
                  <span className="orb-live-dot" /> 已连接 · {proxy.lastLatencyMs ? `${proxy.lastLatencyMs} ms` : '延迟测量中'}
                </>
              ) : selected ? (
                <>点击连接 · {PROTOCOL_META[selected.protocol]?.short}</>
              ) : (
                <>请选择节点</>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="dash-controls">
        <div className="card dash-ctl dash-ctl-mode">
          <div className="dash-ctl-headtext">
            <div className="dash-ctl-title">路由模式</div>
            <div className="dash-ctl-sub">{modeMeta.desc}</div>
          </div>
          <div className="dash-mode-grid">
            {MODES.map((m) => {
              const meta = MODE_META[m]
              const active = mode === m
              return (
                <button
                  key={m}
                  type="button"
                  className={cls('dash-mode-btn', active && 'active', busyMode === m && 'busy')}
                  onClick={() => void changeMode(m)}
                  disabled={Boolean(busyMode)}
                  title={meta.desc}
                >
                  <span className="dash-mode-icon">{busyMode === m ? <Loader2 size={16} className="spin" /> : MODE_ICONS[m]}</span>
                  <span className="dash-mode-label">{meta.label}</span>
                  {active && <Check size={14} className="dash-mode-check" />}
                </button>
              )
            })}
          </div>
        </div>

        <div className={cls('card dash-ctl', proxy.systemProxyActive && 'on')}>
          <div className="dash-ctl-head">
            <span className="dash-ctl-icon sys">
              <ShieldCheck size={17} />
            </span>
            <div className="dash-ctl-headtext">
              <div className="dash-ctl-title">
                macOS 系统代理
                {proxy.systemProxyActive && (
                  <span className="badge badge-ok">
                    <span className="status-dot on" /> 已接管
                  </span>
                )}
              </div>
              <div className="dash-ctl-sub">
                {proxy.tunActive ? 'TUN 开启时自动关闭' : `HTTP / HTTPS / SOCKS → 127.0.0.1:${proxy.port}`}
              </div>
            </div>
            <div className="dash-ctl-switch">
              {busySys && <Loader2 size={14} className="spin" />}
              <Switch
                checked={proxy.systemProxyActive}
                disabled={busySys || busyTun || (!proxy.running && !proxy.systemProxyNeedsRestore)}
                onChange={(v) => void toggleSystemProxy(v)}
              />
            </div>
          </div>
        </div>

        <div className={cls('card dash-ctl', 'dash-ctl-tun', proxy.tunActive && 'on')}>
          <div className="dash-ctl-head">
            <span className="dash-ctl-icon">
              <Waypoints size={17} />
            </span>
            <div className="dash-ctl-headtext">
              <div className="dash-ctl-title">
                TUN 虚拟网卡
                {proxy.tunActive && (
                  <span className="badge badge-ok">
                    <span className="status-dot on" /> 全局接管
                  </span>
                )}
              </div>
              <div className="dash-ctl-sub">{busyTun ? '等待 macOS 管理员授权…' : 'utun 接管整机 TCP / UDP，开启需管理员授权'}</div>
            </div>
            <div className="dash-ctl-switch">
              {busyTun && <Loader2 size={14} className="spin" />}
              <Switch checked={proxy.tunActive} disabled={busyTun || busySys || !proxy.running} onChange={(v) => void toggleTun(v)} />
            </div>
          </div>
        </div>
      </section>

      {proxy.systemProxyNeedsRestore && (
        <Banner
          tone="warn"
          icon={<AlertTriangle size={16} />}
          actions={
            <button className="btn btn-secondary btn-sm" onClick={() => void toggleSystemProxy(false)} disabled={busySys}>
              立即恢复系统代理
            </button>
          }
        >
          检测到 macOS 系统代理可能仍指向本机代理端口。若系统无法联网，请点击右侧按钮恢复原始代理设置。
        </Banner>
      )}

      <section className="stat-grid">
        <div className="stat-card card">
          <div className="stat-top">
            <span className="stat-label">当前延迟</span>
            <span className="stat-icon tone-amber">
              <Gauge size={17} />
            </span>
          </div>
          <div className="stat-value">
            {proxy.running ? (latency ? Math.round(latency) : '—') : '—'}
            {proxy.running && latency ? <span className="stat-unit">ms</span> : null}
          </div>
          <div className="stat-sub">
            {proxy.running ? (latency ? (latency < 200 ? '线路质量优秀' : latency < 500 ? '线路质量良好' : '延迟偏高，可尝试其他节点') : '正在测量真实延迟…') : '连接后自动测量'}
          </div>
        </div>
        <div className="stat-card card">
          <div className="stat-top">
            <span className="stat-label">本次会话流量</span>
            <span className="stat-icon tone-sky">
              <Activity size={17} />
            </span>
          </div>
          <div className="stat-value">{fmtBytes(totalTraffic)}</div>
          <div className="stat-sub">
            <span className="up-text">↑ {fmtBytes(stats.upTotal)}</span> · <span className="down-text">↓ {fmtBytes(stats.downTotal)}</span>
          </div>
        </div>
        <div className="stat-card card">
          <div className="stat-top">
            <span className="stat-label">代理节点</span>
            <span className="stat-icon tone-iris">
              <Waypoints size={17} />
            </span>
          </div>
          <div className="stat-value">{nodes.length}</div>
          <div className="stat-sub">{tested.length > 0 ? `${tested.length} 个节点已完成测速` : '尚未测速，可前往节点页测速'}</div>
        </div>
        <div className="stat-card card">
          <div className="stat-top">
            <span className="stat-label">VPS 服务器</span>
            <span className="stat-icon tone-mint">
              <Server size={17} />
            </span>
          </div>
          <div className="stat-value">
            {serversOnline}
            <span className="stat-unit">/ {servers.length}</span>
          </div>
          <div className="stat-sub">{deployedCount > 0 ? `${deployedCount} 台已部署节点服务` : servers.length ? '尚未部署节点服务' : '尚未添加 VPS，可随时添加'}</div>
        </div>
      </section>

      <section className="dash-grid dash-grid-main">
        <div className="card card-pad chart-card">
          <div className="card-head">
            <div>
              <div className="card-title">实时流量</div>
              <div className="card-sub">最近 60 秒 · 经由本机代理端口的吞吐速率</div>
            </div>
            <div className="speed-pills">
              <div className="speed-pill up">
                <ArrowUp size={13} />
                <span>{fmtSpeed(stats.up)}</span>
              </div>
              <div className="speed-pill down">
                <ArrowDown size={13} />
                <span>{fmtSpeed(stats.down)}</span>
              </div>
            </div>
          </div>
          <TrafficChart samples={stats.samples} running={proxy.running} />
        </div>

        <div className="card card-pad conn-card">
          <div className="card-head">
            <div>
              <div className="card-title">活跃连接</div>
              <div className="card-sub">由代理内核实时上报</div>
            </div>
            <span className={cls('count-badge', proxy.running && 'live')}>{proxy.running ? stats.connections.length : 0}</span>
          </div>
          {stats.connections.length === 0 ? (
            <EmptyState
              compact
              icon={<Globe2 size={22} />}
              title={proxy.running ? '暂时没有活跃连接' : '代理未连接'}
              desc={proxy.running ? '访问网页或应用后，连接会实时出现在这里' : '连接节点后即可观察每个目标主机的流量'}
            />
          ) : (
            <div className="conn-list">
              {stats.connections.slice(0, 6).map((c) => (
                <div className="conn-row" key={c.id}>
                  <div className="conn-avatar">{c.network === 'udp' ? 'U' : (c.host || c.ip || '?').replace(/^www\./, '').slice(0, 1).toUpperCase()}</div>
                  <div className="conn-main">
                    <div className="conn-host" title={c.host || c.ip}>
                      {c.host || c.ip || '未知目标'}
                      <span className="conn-port">:{c.port}</span>
                    </div>
                    <div className="conn-rule">
                      <span className="net-tag">{c.network.toUpperCase()}</span>
                      {c.chains.length ? c.chains.join(' → ') : c.rule || 'direct'}
                    </div>
                  </div>
                  <div className="conn-bytes">{fmtBytes(c.download + c.upload)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="dash-grid dash-grid-even">
        <div className="card card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">节点速览</div>
              <div className="card-sub">收藏与低延迟节点优先</div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => app.navigate('nodes')}>
              全部节点 <ArrowRight size={13} />
            </button>
          </div>
          {quickNodes.length === 0 ? (
            <EmptyState
              compact
              icon={<Sparkles size={22} />}
              title="还没有节点"
              desc="部署一台 VPS 可一次生成 5 种协议节点，也可以直接导入分享链接。"
              actions={
                <button className="btn btn-primary btn-sm" onClick={app.openAddServer}>
                  <Server size={14} /> 添加 VPS
                </button>
              }
            />
          ) : (
            <div className="quick-nodes">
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
                    <LatencyChip ms={n.latencyMs} error={n.latencyError} compact />
                    <button
                      type="button"
                      className={cls('btn btn-icon btn-sm', isActive ? 'btn-danger-soft' : 'btn-secondary')}
                      title={isActive ? '断开连接' : '连接此节点'}
                      onClick={async () => {
                        if (isActive) {
                          await app.disconnectProxy()
                        } else {
                          setSelectedId(n.id)
                          const ok = await app.connectNode(n.id)
                          if (ok) app.notify('success', proxy.running ? '已切换节点' : '代理已连接', n.name)
                        }
                      }}
                    >
                      {isActive ? <Square size={13} /> : <Play size={13} />}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="card card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">最近动态</div>
              <div className="card-sub">部署、连接与内核事件</div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => app.navigate('logs')}>
              全部日志 <ArrowRight size={13} />
            </button>
          </div>
          {recentLogs.length === 0 ? (
            <EmptyState compact icon={<Zap size={22} />} title="暂无动态" desc="操作记录会实时汇总在这里。" />
          ) : (
            <div className="activity-list">
              {recentLogs.map((e) => (
                <div className="activity-row" key={e.id}>
                  <span className={cls('activity-dot', `lvl-${e.level}`)} />
                  <div className="activity-text" title={e.message}>
                    {e.message}
                  </div>
                  <span className="activity-time">{timeAgo(e.ts)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
