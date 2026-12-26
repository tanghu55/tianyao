import { useEffect, useMemo, useState, type JSX } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Cable,
  Gauge,
  Globe2,
  Play,
  Power,
  Route,
  Server,
  Sparkles,
  Square,
  Waypoints,
  Zap
} from 'lucide-react'
import { MODE_META, PROTOCOL_META } from '@shared/constants'
import { useApp } from '../context'
import { cls, fmtBytes, fmtElapsed, fmtSpeed, latencyTone, timeAgo } from '../lib/format'
import { EmptyState, LatencyChip, ProtocolBadge, TrafficChart } from '../components/ui'

export function Dashboard(): JSX.Element {
  const app = useApp()
  const { state, stats, logs } = app
  const { proxy, nodes, servers, settings } = state
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const activeNode = nodes.find((n) => n.id === proxy.nodeId)
  const quickNode = useMemo(() => {
    if (activeNode) return activeNode
    const last = nodes.find((n) => n.id === settings.lastNodeId)
    if (last) return last
    const sorted = [...nodes].sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)))
    return sorted[0]
  }, [activeNode, nodes, settings.lastNodeId])

  const serversOnline = servers.filter((s) => s.status === 'online' || s.status === 'deployed').length
  const deployedCount = servers.filter((s) => Boolean(s.deploy)).length
  const tested = nodes.filter((n) => n.latencyMs !== null && n.latencyMs !== undefined)
  const availableCount = tested.length
  const latency = proxy.running ? proxy.lastLatencyMs : null
  const modeMeta = MODE_META[proxy.mode]
  const totalTraffic = stats.upTotal + stats.downTotal

  const toggle = async (): Promise<void> => {
    if (busy) return
    if (proxy.running) {
      setBusy(true)
      await app.disconnectProxy()
      setBusy(false)
      return
    }
    if (!quickNode) {
      app.navigate(nodes.length === 0 ? 'servers' : 'nodes')
      return
    }
    setBusy(true)
    const ok = await app.connectNode(quickNode.id)
    setBusy(false)
    if (ok) app.notify('success', '代理已连接', `当前节点：${quickNode.name}`)
  }

  const quickNodes = useMemo(() => {
    const score = (n: (typeof nodes)[number]): number => (n.favorite ? -10000 : 0) + (n.latencyMs ?? 99999)
    return [...nodes].sort((a, b) => score(a) - score(b)).slice(0, 4)
  }, [nodes])

  const recentLogs = useMemo(() => [...logs].reverse().slice(0, 6), [logs])

  return (
    <div className="page dashboard-page">
      <section className={cls('hero card', proxy.running && 'is-running')}>
        <div className="hero-aurora" />
        <div className="hero-left">
          <div className="eyebrow">
            <span className="eyebrow-dot" /> PROXY CONTROL · 代理控制台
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
              <span className="grad-text">一键接入你的专属节点</span>
            </h2>
          )}
          <p className="hero-desc">
            {proxy.running
              ? `${modeMeta.label} 已生效 · 本地流量经由 127.0.0.1:${proxy.port} 转发 · 已稳定运行 ${fmtElapsed(proxy.startedAt, now)}`
              : quickNode
                ? `已就绪：${quickNode.name}。点击右侧光球或下方按钮，立即通过节点访问网络。`
                : '还没有可用节点。连接一台 VPS 一键部署，或导入已有分享链接，开启你的网络工作台。'}
          </p>
          <div className="hero-actions">
            <button className={cls('btn', proxy.running ? 'btn-secondary' : 'btn-primary', 'btn-lg')} onClick={() => void toggle()} disabled={busy}>
              {proxy.running ? <Square size={15} /> : <Play size={16} />}
              {proxy.running ? '断开连接' : quickNode ? '立即连接' : nodes.length ? '选择节点' : '开始部署'}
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
              <Route size={12} /> {modeMeta.label}
            </span>
            <span className="meta-pill mono">127.0.0.1:{proxy.port}</span>
          </div>
        </div>

        <div className="hero-right">
          <div className={cls('orb-stage', proxy.running && 'running', busy && 'busy')}>
            <div className="orbit orbit-3" />
            <div className="orbit orbit-2">
              <span className="orbit-dot orbit-dot-a" />
            </div>
            <div className="orbit orbit-1">
              <span className="orbit-dot orbit-dot-b" />
            </div>
            <div className="orb-halo" />
            <button type="button" className="orb" onClick={() => void toggle()} disabled={busy} title={proxy.running ? '断开连接' : '连接代理'}>
              <span className="orb-inner">
                {proxy.running ? <Square size={30} strokeWidth={2.2} /> : <Power size={34} strokeWidth={2} />}
              </span>
            </button>
            <div className="orb-caption">
              {proxy.running ? (
                <>
                  <span className="orb-live-dot" /> 已连接 · {proxy.lastLatencyMs ? `${proxy.lastLatencyMs} ms` : '延迟测量中'}
                </>
              ) : quickNode ? (
                <>点击开启 · {PROTOCOL_META[quickNode.protocol]?.short}</>
              ) : (
                <>等待第一个节点</>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="stat-grid">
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
          <div className="stat-sub">{deployedCount > 0 ? `${deployedCount} 台已部署节点服务` : servers.length ? '尚未部署节点服务' : '添加第一台 VPS 开始'}</div>
        </div>
        <div className="stat-card card">
          <div className="stat-top">
            <span className="stat-label">代理节点</span>
            <span className="stat-icon tone-iris">
              <Waypoints size={17} />
            </span>
          </div>
          <div className="stat-value">{nodes.length}</div>
          <div className="stat-sub">{tested.length > 0 ? `${availableCount} 个节点真实可用` : nodes.length ? '尚未测速，点击节点页测速' : '部署或导入后出现在这里'}</div>
        </div>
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
                          const ok = await app.connectNode(n.id)
                          if (ok) app.notify('success', isActive ? '已断开' : '已连接', n.name)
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
