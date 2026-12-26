import { useEffect, useMemo, useState, type JSX } from 'react'
import {
  Orbit,
  ArrowUpDown,
  ArrowDownLeft,
  ArrowUpRight,
  Power,
  Settings2,
  RadioTower,
  Laptop,
  Globe2,
  Route,
  Network,
  Pause,
  Check,
  ChevronDown,
  Download,
  Info,
  Loader2,
  Search,
  Server,
  ShieldCheck,
  Activity,
  Gauge
} from 'lucide-react'
import { TrafficPlot } from '../components/TrafficPlot'
import { MODE_META, PROTOCOL_META } from '@shared/constants'
import type { ProxyMode, ProxyNode } from '@shared/types'
import { useApp } from '../context'
import { cls, fmtBytes, fmtElapsed, fmtSpeed } from '../lib/format'
import { Modal, Banner, LatencyChip, ProtocolBadge, Switch } from '../components/ui'

import NumberFlow from '@number-flow/react'
import Orb from '../components/Orb'
import { Diagnostics } from '../components/Diagnostics'
import { DisplayName, cityOf } from '../components/Location'

const MODES: ProxyMode[] = ['rule', 'global', 'direct']
const shapes = ['searching', 'listening', 'working', 'weaving', 'connecting', 'solving', 'composing'] as const
const labels = ['星球', '涟漪', '星轨', '螺旋', '星网', '矩阵', '光带']

function Reading({ value }: { value: string }) {
  const { reduced } = useApp()
  const [num, unit] = value.split(' ')
  const digits = num.split('.')[1]?.length || 0
  return (
    <b>
      <NumberFlow value={Number(num)} animated={!reduced} format={{ minimumFractionDigits: digits, maximumFractionDigits: digits }} />
      <small>{unit}</small>
    </b>
  )
}

export function Dashboard(): JSX.Element {
  const app = useApp()
  const { state, stats, reduced } = app
  const { proxy, nodes, servers, settings } = state
  const { selected, setSelectedId } = app
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [busyConnect, setBusyConnect] = useState(false)
  const [busyMode, setBusyMode] = useState<ProxyMode | null>(null)
  const [busySys, setBusySys] = useState(false)
  const [busyTun, setBusyTun] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [connectionsOpen, setConnectionsOpen] = useState(false)
  const [shape, setShape] = useState(0)
  const [span, setSpan] = useState(1)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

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
      (n) =>
        n.name.toLowerCase().includes(q) ||
        `${n.host}:${n.port}`.toLowerCase().includes(q) ||
        (PROTOCOL_META[n.protocol]?.label || '').toLowerCase().includes(q)
    )
  }, [sortedNodes, pickerQuery])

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

  const direct = mode === 'direct'
  const port = running ? proxy.port : settings.mixedPort
  const title = direct && selected ? '本地直连' : selected?.name || proxy.nodeName || '开始使用天耀'
  const delay = latency ?? selected?.latencyMs
  const openPicker = () => {
    setPickerQuery('')
    setPickerOpen(true)
  }
  return (
    <div className="overview">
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

      <section className="hero">
        <div className="intro">
          <div className={cls('state', !running && 'off')}>
            <i />
            {busyConnect ? '切换中' : running ? '已连接' : '未连接'}
            <em>/</em>
            <span>{running ? fmtElapsed(proxy.startedAt, now) : '00:00:00'}</span>
          </div>
          <button className="choose" title={title} disabled={!selected || switching} onClick={openPicker}>
            <DisplayName name={title} />
            {selected && <ChevronDown size={23} />}
          </button>
          <div className="ip selectable" title={selected && !direct ? selected.host + ':' + selected.port : undefined}>
            {selected ? (
              <>
                {direct ? '本地网络' : PROTOCOL_META[selected.protocol].label}
                <em>·</em>
                {direct ? '不经代理节点' : selected.host + ':' + selected.port}
              </>
            ) : (
              '导入订阅或分享链接，也可以从服务器部署节点。'
            )}
          </div>
          <div className={cls('trip', busyConnect ? 'joining' : running ? 'running' : 'idle', direct && 'bypass')} aria-label="网络路径">
            <span>
              <Laptop size={16} />
              {proxy.tunActive ? 'TUN' : proxy.systemProxyActive ? '本机' : '端口 ' + port}
            </span>
            <div className="beam" />
            <span className="hop">
              {busyConnect ? (
                <>
                  <Loader2 className="spin" size={14} />
                  切换中
                </>
              ) : !running ? (
                <>
                  <Pause size={14} />
                  已断开
                </>
              ) : direct ? (
                <>
                  <Route size={15} />
                  本地直连
                </>
              ) : (
                <>
                  <RadioTower size={15} />
                  {cityOf(selected?.name)?.code || '代理节点'}
                  {delay != null && (
                    <>
                      <em>·</em>
                      {delay} ms
                    </>
                  )}
                </>
              )}
            </span>
            <div className="beam tail" />
            <span>
              <Globe2 size={16} />
              互联网
            </span>
          </div>
          <div className="actions">
            {selected || running ? (
              <>
                <button className={cls('power', !running && 'lit')} onClick={toggleConnect} disabled={switching}>
                  {busyConnect ? <Loader2 size={17} className="spin" /> : <Power size={17} />}
                  {running ? '断开连接' : '开启连接'}
                </button>
                <button className="text" onClick={openPicker} disabled={switching}>
                  <ArrowUpDown size={15} />
                  {direct ? '预选节点' : '切换节点'}
                </button>
              </>
            ) : (
              <>
                <button className="power lit" onClick={app.openImportNodes}>
                  <Download size={16} />
                  导入节点
                </button>
                <button className="text" onClick={servers.length ? () => app.navigate('servers') : app.openAddServer}>
                  <Server size={15} />
                  {servers.length ? '管理服务器' : '添加服务器'}
                </button>
              </>
            )}
          </div>
        </div>
        <button
          className={cls('universe', !running && 'standby')}
          onClick={() => setShape((shape + 1) % shapes.length)}
          title="点击切换粒子形态"
          aria-label="切换粒子形态"
        >
          <Orb state={busyConnect ? 'connecting' : shapes[shape]} quiet={reduced} load={running ? Math.min(1, stats.down / 16777216) : 0} />
          <span className="orbit-tag">
            <Orbit size={14} />
            {labels[shape]}
            <span className="marks">
              {labels.map((label, i) => (
                <span key={label} className={shape === i ? 'lit' : ''} />
              ))}
            </span>
          </span>
        </button>
      </section>
      <section className="split">
        <div className="traffic">
          <div className="between">
            <h2>实时流量</h2>
            <div className="ranges">
              {[1, 5, 15].map((t) => (
                <button key={t} aria-pressed={span === t} onClick={() => setSpan(t)}>
                  {t} 分钟
                </button>
              ))}
            </div>
          </div>
          <div className="numbers">
            <div>
              <label>
                <ArrowDownLeft size={15} />
                下载
              </label>
              <Reading value={fmtSpeed(running ? stats.down : 0)} />
            </div>
            <div>
              <label>
                <ArrowUpRight size={15} />
                上传
              </label>
              <Reading value={fmtSpeed(running ? stats.up : 0)} />
            </div>
            <div>
              <label>
                <Activity size={14} />
                本次流量
              </label>
              <Reading value={fmtBytes(total)} />
            </div>
          </div>
          <TrafficPlot samples={running ? stats.samples : []} running={running} now={now} minutes={span} />
        </div>
        <div className="routing">
          <div className="between">
            <h2>路由控制</h2>
            <button className="text" onClick={() => app.navigate('settings')}>
              <Settings2 size={15} />
              设置
            </button>
          </div>
          <div className="rail" style={{ '--index': MODES.indexOf(mode) } as React.CSSProperties}>
            {MODES.map((m) => (
              <button key={m} disabled={switching} title={MODE_META[m].desc} aria-pressed={mode === m} onClick={() => changeMode(m)}>
                {MODE_META[m].label.slice(0, 2)}
              </button>
            ))}
          </div>
          <div className="setting" title={running ? '设置 macOS 系统代理' : '连接后可用'}>
            <span>
              <ShieldCheck size={17} />
              系统代理
            </span>
            <Switch
              label="系统代理"
              checked={proxy.systemProxyActive}
              disabled={switching || (!running && !proxy.systemProxyNeedsRestore)}
              onChange={toggleSystemProxy}
            />
          </div>
          <div className="setting" title={running ? '通过虚拟网卡接管流量，需要管理员授权' : '连接后可用'}>
            <span>
              <Network size={17} />
              TUN 虚拟网卡
            </span>
            <Switch label="TUN 虚拟网卡" checked={proxy.tunActive} disabled={switching || !running} onChange={toggleTun} />
          </div>
          <button className="text details" onClick={() => setConnectionsOpen(true)}>
            <Gauge size={14} />
            连接详情 · {connections.length} 条活跃连接
          </button>
        </div>
      </section>
      {connectionsOpen && <Diagnostics key={proxy.startedAt} selected={selected} onClose={() => setConnectionsOpen(false)} />}
      {pickerOpen && (
        <Modal title="切换节点" onClose={() => setPickerOpen(false)}>
          <div className="node-picker-search">
            <Search size={14} />
            <input
              autoFocus
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder="搜索节点名称、地址或协议…"
              spellCheck={false}
            />
          </div>
          <div className="node-picker-list">
            {filteredNodes.length === 0 && <div className="node-picker-none">没有匹配的节点</div>}
            {filteredNodes.map((n) => {
              const isActive = proxy.running && proxy.nodeId === n.id
              return (
                <button
                  key={n.id}
                  type="button"
                  className={cls('node-picker-item', n.id === selected?.id && 'selected')}
                  onClick={() => void chooseNode(n)}
                >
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
        </Modal>
      )}
    </div>
  )
}
