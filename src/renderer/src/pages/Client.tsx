import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowDown,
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
  RefreshCw,
  Route,
  Search,
  Server,
  ShieldCheck,
  Square,
  Terminal,
  Waypoints,
  Zap
} from 'lucide-react'
import { MODE_META, PROTOCOL_META } from '@shared/constants'
import type { ExitInfo, ProxyMode, ProxyNode } from '@shared/types'
import { useApp } from '../context'
import { cls, fmtBytes, fmtElapsed, fmtSpeed, proxyCurlExample } from '../lib/format'
import { Banner, CopyButton, EmptyState, LatencyChip, ProtocolBadge, Switch, TrafficChart } from '../components/ui'

const MODE_ICONS: Record<ProxyMode, JSX.Element> = {
  rule: <Route size={18} />,
  global: <Globe2 size={18} />,
  direct: <Zap size={18} />
}
const MODES: ProxyMode[] = ['rule', 'global', 'direct']

function flagEmoji(cc?: string): string {
  if (!cc || cc.length !== 2) return '🌐'
  return cc
    .toUpperCase()
    .replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)))
}

export function Client(): JSX.Element {
  const app = useApp()
  const { state, stats } = app
  const { proxy, nodes, settings } = state
  const activeNode = nodes.find((n) => n.id === proxy.nodeId) || null
  const [selectedId, setSelectedId] = useState<string | null>(proxy.nodeId || settings.lastNodeId || nodes[0]?.id || null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [busyConnect, setBusyConnect] = useState(false)
  const [busyMode, setBusyMode] = useState<ProxyMode | null>(null)
  const [busySys, setBusySys] = useState(false)
  const [busyTun, setBusyTun] = useState(false)
  const [busyLatency, setBusyLatency] = useState(false)
  const [exitInfo, setExitInfo] = useState<ExitInfo | null>(null)
  const [exitLoading, setExitLoading] = useState(false)
  const [exitError, setExitError] = useState<string | null>(null)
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

  useEffect(() => {
    setExitInfo(null)
    setExitError(null)
  }, [proxy.nodeId, proxy.startedAt])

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
    const ok = await app.connectNode(selected.id, { mode })
    setBusyConnect(false)
    if (ok) app.notify('success', proxy.running ? '已切换节点' : '代理已连接', selected.name)
  }

  const changeMode = async (next: ProxyMode): Promise<void> => {
    if (next === mode || busyMode) return
    setBusyMode(next)
    await app.setProxyMode(next)
    setBusyMode(null)
  }

  const testLatency = async (): Promise<void> => {
    if (busyLatency) return
    setBusyLatency(true)
    try {
      if (proxy.running && selected && proxy.nodeId === selected.id) {
        const ms = await window.tianyao.proxy.testLatency()
        if (ms) app.notify('success', '延迟测试完成', `${selected.name} · ${ms} ms`)
        else app.notify('warn', '延迟测试超时', '节点当前可能不可达，请尝试其他节点')
      } else if (selected) {
        const res = await window.tianyao.nodes.test(selected.id)
        if (res.latencyMs) app.notify('success', '延迟测试完成', `${selected.name} · ${res.latencyMs} ms`)
        else app.notify('warn', '延迟测试未通过', res.error || '节点当前不可达')
      }
    } catch (e: any) {
      app.notify('error', '延迟测试失败', String(e?.message || e))
    } finally {
      setBusyLatency(false)
    }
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

  const checkExit = async (): Promise<void> => {
    if (exitLoading) return
    setExitLoading(true)
    setExitError(null)
    try {
      const info = await window.tianyao.proxy.exitInfo()
      setExitInfo(info)
    } catch (e: any) {
      setExitError(String(e?.message || e))
      setExitInfo(null)
    } finally {
      setExitLoading(false)
    }
  }

  if (nodes.length === 0) {
    return (
      <div className="page client-page">
        <div className="page-head">
          <div>
            <div className="eyebrow">LOCAL CLIENT · 本机代理</div>
            <h1>连接控制台</h1>
            <p className="page-sub">内置 sing-box 内核，在本机开启 HTTP / SOCKS5 混合代理端口。</p>
          </div>
        </div>
        <div className="card empty-hero empty-hero-sm">
          <div className="empty-hero-glow" />
          <div className="empty-icon big">
            <Cable size={30} />
          </div>
          <h2>先准备一个代理节点</h2>
          <p className="empty-hero-desc">连接控制台需要一个可用节点。你可以在 VPS 上一键部署节点，或导入已有的分享链接与订阅。</p>
          <div className="empty-hero-actions">
            <button className="btn btn-primary btn-lg" onClick={() => app.navigate('servers')}>
              <Server size={16} /> 部署 VPS 节点
            </button>
            <button className="btn btn-secondary btn-lg" onClick={app.openImportNodes}>
              <Download size={16} /> 导入分享链接
            </button>
          </div>
        </div>
      </div>
    )
  }

  const modeMeta = MODE_META[mode]

  return (
    <div className="page client-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">LOCAL CLIENT · 本机代理</div>
          <h1>连接控制台</h1>
          <p className="page-sub">内置 sing-box 内核 · 本地混合代理 / TUN 虚拟网卡 · 规则分流 / 全局 / 直连随心切换</p>
        </div>
        <div className="page-actions">
          <span className={cls('status-pill big', proxy.running ? 'tone-ok' : 'tone-neutral')}>
            <span className={cls('status-dot', proxy.running && 'pulse on')} />
            {proxy.running ? `已连接 · ${fmtElapsed(proxy.startedAt, now)}` : '未连接'}
          </span>
        </div>
      </div>

      <div className="client-layout">
        <div className="client-main">
          <section className={cls('card client-console', proxy.running && 'running')}>
            <div className="console-aurora" />
            <div className="console-head">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow-dot" /> PROXY ENGINE
                </div>
                <h2>{proxy.running ? `正在通过 ${activeNode?.name || proxy.nodeName} 转发` : '选择节点并启动代理'}</h2>
                <p>
                  {proxy.running
                    ? `${MODE_META[proxy.mode].label} · ${proxy.tunActive ? 'TUN 全局接管 · ' : ''}监听 127.0.0.1:${proxy.port} · 内核 sing-box ${app.boot.singBoxVersion.replace(/^sing-box version\s*/i, '')}`
                    : '代理仅监听本机 127.0.0.1，不对外暴露端口。连接后可复制地址到任意应用，或一键设为系统代理。'}
                </p>
              </div>
              <div className="console-latency">
                <LatencyChip ms={proxy.running ? proxy.lastLatencyMs : selected?.latencyMs} error={proxy.running ? undefined : selected?.latencyError} />
              </div>
            </div>

            <div className="console-field">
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

            <div className="console-field">
              <div className="console-label">路由模式</div>
              <div className="mode-grid">
                {MODES.map((m) => {
                  const meta = MODE_META[m]
                  const active = mode === m
                  return (
                    <button
                      key={m}
                      type="button"
                      className={cls('mode-card', active && 'active', busyMode === m && 'busy')}
                      onClick={() => void changeMode(m)}
                      disabled={Boolean(busyMode)}
                    >
                      <span className="mode-icon">{busyMode === m ? <Loader2 size={17} className="spin" /> : MODE_ICONS[m]}</span>
                      <span className="mode-text">
                        <span className="mode-title">{meta.label}</span>
                        <span className="mode-desc">{meta.desc}</span>
                      </span>
                      <span className="mode-radio">{active && <span />}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="console-primary-row">
              <button
                type="button"
                className={cls('btn btn-lg', 'console-connect-btn', proxy.running && isActiveSelected ? 'btn-danger' : 'btn-primary')}
                onClick={() => void toggleConnect()}
                disabled={busyConnect || !selected}
              >
                {busyConnect ? <Loader2 size={18} className="spin" /> : proxy.running && isActiveSelected ? <Square size={16} /> : <Play size={18} />}
                {busyConnect ? '正在启动代理内核…' : proxy.running ? (isActiveSelected ? '断开连接' : '切换到该节点') : '连接并启动代理'}
              </button>
              <button className="btn btn-secondary btn-lg" onClick={() => void testLatency()} disabled={busyLatency || !selected}>
                {busyLatency ? <Loader2 size={16} className="spin" /> : <Gauge size={16} />}
                测试真实延迟
              </button>
            </div>

            <div className="console-endpoint">
              <div className="endpoint-icon">
                <Globe2 size={18} />
              </div>
              <div className="endpoint-text">
                <div className="endpoint-label">
                  本地混合代理 <span className="badge badge-muted">HTTP + SOCKS5</span>
                </div>
                <div className="endpoint-addr mono">127.0.0.1:{proxy.port}</div>
              </div>
              <div className="endpoint-actions">
                <CopyButton text={`http://127.0.0.1:${proxy.port}`} label="复制地址" small />
                <CopyButton text={proxyCurlExample(proxy.port)} label="复制终端命令" small />
              </div>
            </div>

            <div className={cls('console-sysproxy', 'tun-card', proxy.tunActive && 'tun-on')}>
              <div className="sysproxy-icon">
                <Waypoints size={18} />
              </div>
              <div className="sysproxy-text">
                <div className="sysproxy-title">
                  TUN 模式 · 虚拟网卡
                  {proxy.tunActive && (
                    <span className="badge badge-ok">
                      <span className="status-dot on" /> 已接管全局流量
                    </span>
                  )}
                </div>
                <div className="sysproxy-desc">
                  {busyTun
                    ? '正在等待 macOS 管理员授权（或内核切换），请在弹出的系统窗口中输入密码…'
                    : `通过 utun 虚拟网卡接管整机 TCP / UDP 流量，不识别系统代理的应用和命令行工具也会走代理。开启时 macOS 会请求管理员授权；与系统代理互斥，切换节点或模式时热重载、无需重复授权。`}
                </div>
              </div>
              <div className="sysproxy-control">
                {busyTun && <Loader2 size={15} className="spin" />}
                <Switch
                  checked={proxy.tunActive}
                  disabled={busyTun || busySys || !proxy.running}
                  onChange={(v) => void toggleTun(v)}
                />
              </div>
            </div>

            <div className="console-sysproxy">
              <div className="sysproxy-icon">
                <ShieldCheck size={18} />
              </div>
              <div className="sysproxy-text">
                <div className="sysproxy-title">
                  macOS 系统代理
                  {proxy.systemProxyActive && (
                    <span className="badge badge-ok">
                      <span className="status-dot on" /> 已接管系统流量
                    </span>
                  )}
                  {proxy.tunActive && <span className="badge badge-muted">TUN 开启时自动关闭</span>}
                </div>
                <div className="sysproxy-desc">开启后自动设置所有网络服务的 HTTP / HTTPS / SOCKS 代理为 127.0.0.1:{proxy.port}。设置时 macOS 会请求管理员授权，断开或退出天耀时会自动恢复原设置。</div>
              </div>
              <div className="sysproxy-control">
                {busySys && <Loader2 size={15} className="spin" />}
                <Switch
                  checked={proxy.systemProxyActive}
                  disabled={busySys || busyTun || (!proxy.running && !proxy.systemProxyNeedsRestore)}
                  onChange={(v) => void toggleSystemProxy(v)}
                />
              </div>
            </div>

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
          </section>

          <div className="client-tip-grid">
            <div className="card card-pad tip-card">
              <div className="tip-icon">
                <Terminal size={17} />
              </div>
              <div>
                <div className="tip-title">终端与命令行</div>
                <div className="tip-desc">
                  在终端执行 <code>export https_proxy=http://127.0.0.1:{proxy.port} http_proxy=http://127.0.0.1:{proxy.port}</code>，或直接为 curl 添加{' '}
                  <code>-x http://127.0.0.1:{proxy.port}</code>。
                </div>
              </div>
            </div>
            <div className="card card-pad tip-card">
              <div className="tip-icon">
                <Route size={17} />
              </div>
              <div>
                <div className="tip-title">当前模式 · {modeMeta.label}</div>
                <div className="tip-desc">{modeMeta.desc}。切换模式或节点时内核会自动平滑重载，代理端口保持不变。</div>
              </div>
            </div>
          </div>
        </div>

        <aside className="client-side">
          <section className="card card-pad">
            <div className="card-head">
              <div>
                <div className="card-title">本次会话</div>
                <div className="card-sub">{proxy.running ? `已连接 ${fmtElapsed(proxy.startedAt, now)}` : '等待连接'}</div>
              </div>
              <span className={cls('count-badge', proxy.running && 'live')}>{proxy.running ? 'LIVE' : 'IDLE'}</span>
            </div>
            <div className="mini-stat-grid">
              <div className="mini-stat">
                <span className="mini-stat-label">
                  <ArrowDown size={12} /> 下载速度
                </span>
                <b className="down-text">{fmtSpeed(stats.down)}</b>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">
                  <ArrowUp size={12} /> 上传速度
                </span>
                <b className="up-text">{fmtSpeed(stats.up)}</b>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">累计下载</span>
                <b>{fmtBytes(stats.downTotal)}</b>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">累计上传</span>
                <b>{fmtBytes(stats.upTotal)}</b>
              </div>
            </div>
            <TrafficChart samples={stats.samples} running={proxy.running} compact />
          </section>

          <section className="card card-pad">
            <div className="card-head">
              <div>
                <div className="card-title">出口 IP 检测</div>
                <div className="card-sub">经由当前代理访问外部服务，验证真实出口</div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => void checkExit()} disabled={!proxy.running || exitLoading}>
                {exitLoading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
                检测
              </button>
            </div>
            {exitError && <Banner tone="error">{exitError}</Banner>}
            {exitInfo ? (
              <div className="exit-card">
                <div className="exit-top">
                  <div className="exit-flag">{flagEmoji(exitInfo.countryCode)}</div>
                  <div className="exit-main">
                    <div className="exit-ip mono">{exitInfo.ip}</div>
                    <div className="exit-loc">
                      {[exitInfo.country, exitInfo.city].filter(Boolean).join(' · ') || '未知地区'}
                      {exitInfo.latencyMs ? ` · ${exitInfo.latencyMs} ms` : ''}
                    </div>
                  </div>
                  <span className="badge badge-ok">已通过代理</span>
                </div>
                {exitInfo.isp && <div className="exit-isp">{exitInfo.isp}</div>}
              </div>
            ) : (
              <EmptyState
                compact
                icon={<Globe2 size={22} />}
                title={proxy.running ? '点击「检测」查看出口 IP' : '连接代理后即可检测'}
                desc={proxy.running ? (mode === 'direct' ? '当前为直连模式，出口将显示本机公网 IP。' : '将经由所选节点访问 ipwho.is 并返回出口位置。') : '用于确认节点是否生效以及出口所在地区。'}
              />
            )}
          </section>

          <section className="card card-pad">
            <div className="card-head">
              <div>
                <div className="card-title">活跃连接</div>
                <div className="card-sub">实时连接与目标主机</div>
              </div>
              <span className={cls('count-badge', proxy.running && 'live')}>{proxy.running ? stats.connections.length : 0}</span>
            </div>
            {stats.connections.length === 0 ? (
              <EmptyState
                compact
                icon={<Activity size={22} />}
                title={proxy.running ? '暂时没有活跃连接' : '代理未连接'}
                desc={proxy.running ? '通过代理访问网络后，连接详情会显示在这里。' : '连接节点后开始追踪每一条经过代理的连接。'}
              />
            ) : (
              <div className="conn-list client-conn-list">
                {stats.connections.slice(0, 12).map((c) => (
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
          </section>
        </aside>
      </div>
    </div>
  )
}
