import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  FileText,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  RotateCw,
  Server,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  Unplug,
  X
} from 'lucide-react'
import { PROTOCOL_META } from '@shared/constants'
import type { ServerInfo, ServerLiveEvent, ServerPublic } from '@shared/types'
import { useApp } from '../context'
import { cls, fmtDateTime, fmtDuration, fmtSpeed } from '../lib/format'
import { DeployModal } from '../components/DeployModal'
import { ServerModal } from '../components/ServerModal'
import { ServerFacts } from '../components/ServerFacts'
import { ServerLivePanel, type LiveView } from '../components/ServerLivePanel'
import { CarrierStrip } from '../components/ServerNetPanel'
import { Modal, Banner, ConfirmDialog, CopyButton, LatencyChip, ProtocolBadge } from '../components/ui'

const STATUS_LABEL: Record<string, string> = {
  deployed: '已部署',
  online: 'SSH 在线',
  offline: '无法连接',
  deploying: '部署中',
  error: '部署异常',
  idle: '尚未检测'
}

/** 渲染层保留的实时采样数量（约 5 分钟，图表窗口取最近 4 分钟） */
const MAX_SAMPLES = 300

function statusTone(status: string): 'ok' | 'bad' | 'warn' | 'neutral' {
  if (status === 'deployed' || status === 'online') return 'ok'
  if (status === 'offline' || status === 'error') return 'bad'
  if (status === 'deploying') return 'warn'
  return 'neutral'
}

function pctOf(used?: number, total?: number): number | null {
  if (used === undefined || !total) return null
  return Math.max(0, Math.min(100, (used / total) * 100))
}

/** 没有实时数据时的回退：使用上次检测持久化的指标 */
function resourcesOf(info?: ServerInfo): { cpu: number | null; mem: number | null; disk: number | null } {
  return {
    cpu: info?.load?.[0] !== undefined && info?.cpuCores ? info.load[0] / info.cpuCores : null,
    mem: pctOf(info?.memUsedMb, info?.memTotalMb),
    disk: pctOf(info?.diskUsedMb, info?.diskTotalMb)
  }
}

function mergeLive(prev: Record<string, LiveView>, ev: ServerLiveEvent): Record<string, LiveView> {
  const cur: LiveView = prev[ev.serverId] || { state: 'connecting', samples: [] }
  if (ev.state === 'stopped') {
    const next = { ...prev }
    delete next[ev.serverId]
    return next
  }
  if (ev.state === 'live') {
    const latencyMs = ev.sample?.latencyMs ?? ev.latencyMs ?? cur.latencyMs
    if (ev.sample) {
      const samples = cur.samples.length >= MAX_SAMPLES ? cur.samples.slice(cur.samples.length - MAX_SAMPLES + 1) : cur.samples.slice()
      samples.push(ev.sample)
      return {
        ...prev,
        [ev.serverId]: {
          state: 'live',
          error: undefined,
          latencyMs,
          since: cur.state === 'live' && cur.since ? cur.since : ev.since ?? Date.now(),
          samples
        }
      }
    }
    return { ...prev, [ev.serverId]: { ...cur, state: 'live', error: undefined, latencyMs, since: ev.since ?? cur.since ?? Date.now() } }
  }
  const state = ev.state === 'error' ? 'error' : ev.state === 'reconnecting' ? 'reconnecting' : 'connecting'
  return { ...prev, [ev.serverId]: { ...cur, state, error: ev.error } }
}

export function Servers(): JSX.Element {
  const app = useApp()
  const { state, intent } = app
  const { servers, nodes } = state
  const [selectedId, setSelectedId] = useState<string | null>(servers[0]?.id ?? null)
  const [modal, setModal] = useState<{ mode: 'add' } | { mode: 'edit'; id: string } | null>(null)
  const [deployId, setDeployId] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ type: 'remove' | 'undeploy'; server: ServerPublic } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [logs, setLogs] = useState<{ id: string; text: string; loading?: boolean } | null>(null)
  const [live, setLive] = useState<Record<string, LiveView>>({})
  const [now, setNow] = useState(() => Date.now())
  const startedRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    const off = window.tianyao.on('servers:live', (ev) => setLive((prev) => mergeLive(prev, ev)))
    return () => {
      off()
      for (const id of Array.from(startedRef.current)) void window.tianyao.servers.monitorStop(id).catch(() => undefined)
      startedRef.current.clear()
    }
  }, [])

  const idsKey = servers.map((s) => s.id).join(',')
  useEffect(() => {
    const ids = new Set(idsKey ? idsKey.split(',') : [])
    for (const id of Array.from(startedRef.current)) {
      if (!ids.has(id)) {
        startedRef.current.delete(id)
        void window.tianyao.servers.monitorStop(id).catch(() => undefined)
      }
    }
    for (const id of ids) {
      if (!startedRef.current.has(id)) {
        startedRef.current.add(id)
        void window.tianyao.servers.monitorStart(id).catch(() => undefined)
      }
    }
  }, [idsKey])

  useEffect(() => {
    if (servers.length === 0) {
      setSelectedId(null)
    } else if (!selectedId || !servers.some((s) => s.id === selectedId)) {
      setSelectedId(servers[0].id)
    }
  }, [servers, selectedId])

  useEffect(() => {
    if (intent?.type === 'add-server') {
      setModal({ mode: 'add' })
      app.consumeIntent()
    }
  }, [intent])

  const selected = servers.find((s) => s.id === selectedId) || servers[0] || null
  const deployServer = servers.find((s) => s.id === deployId) || null
  const editServer = modal?.mode === 'edit' ? servers.find((s) => s.id === modal.id) : undefined

  const selectedNodes = useMemo(() => (selected ? nodes.filter((n) => n.serverId === selected.id && n.source === 'deployed') : []), [nodes, selected])

  useEffect(() => {
    setLogs((prev) => (prev && prev.id !== selectedId ? null : prev))
  }, [selectedId])

  const inspect = async (s: ServerPublic): Promise<void> => {
    setBusy(`inspect:${s.id}`)
    try {
      await window.tianyao.servers.inspect(s.id)
      app.notify('success', '服务器在线', `${s.name} 状态与系统详情已刷新`)
    } catch (e: any) {
      app.notify('error', '无法连接服务器', String(e?.message || e))
    } finally {
      setBusy(null)
    }
  }

  const restart = async (s: ServerPublic): Promise<void> => {
    setBusy(`restart:${s.id}`)
    try {
      await window.tianyao.servers.restart(s.id)
      app.notify('success', '服务已重启', `${s.name} 上的节点服务运行正常`)
    } catch (e: any) {
      app.notify('error', '重启服务失败', String(e?.message || e))
    } finally {
      setBusy(null)
    }
  }

  const loadLogs = async (s: ServerPublic): Promise<void> => {
    setLogs({ id: s.id, text: '', loading: true })
    try {
      const text = await window.tianyao.servers.logs(s.id, 120)
      setLogs({ id: s.id, text })
    } catch (e: any) {
      setLogs({ id: s.id, text: `读取日志失败：${e?.message || e}` })
    }
  }

  const [detail, setDetail] = useState(false)
  const [journal, setJournal] = useState(false)
  const open = (server: ServerPublic) => {
    setSelectedId(server.id)
    setDetail(true)
  }
  const selectedLive = selected ? live[selected.id] : undefined
  return (
    <div className="cardsPage">
      <div className="between">
        <h1>
          服务器<sup>{String(servers.length).padStart(2, '0')}</sup>
        </h1>
        <button className="pill" onClick={() => setModal({ mode: 'add' })}>
          <Plus size={15} />
          添加服务器
        </button>
      </div>
      {!servers.length && (
        <div className="first-host">
          <Server size={40} strokeWidth={1.3} />
          <h2>接入第一台服务器</h2>
          <p>通过 SSH 添加 VPS，部署后可在代理节点中查看和连接。</p>
          <div className="between">
            <button className="pill light" onClick={() => setModal({ mode: 'add' })}>
              添加 VPS
            </button>
            <button className="bare" onClick={app.openImportNodes}>
              导入已有节点 <ArrowRight size={14} />
            </button>
          </div>
        </div>
      )}
      <div className="hostgrid">
        {servers.map((server) => {
          const lv = live[server.id]
          const last = lv?.samples.at(-1)
          const isLive = lv?.state === 'live'
          const fallback = resourcesOf(server.info)
          const cpuValue = isLive ? (last?.cpu ?? null) : fallback.cpu
          const memValue = isLive ? pctOf(last?.memUsedMb, last?.memTotalMb) : fallback.mem
          const diskValue = isLive ? pctOf(last?.diskUsedMb, last?.diskTotalMb) : fallback.disk
          const protocols = [...new Set(nodes.filter((n) => n.serverId === server.id).map((n) => PROTOCOL_META[n.protocol].label))]
          const refreshing = busy === 'inspect:' + server.id
          const disabled = server.status === 'deploying'
          const tone = statusTone(server.status)
          const metrics = [
            { label: isLive ? 'CPU' : '每核负载', value: cpuValue, load: !isLive, live: isLive },
            { label: '内存', value: memValue, load: false, live: isLive },
            { label: '磁盘', value: diskValue, load: false, live: isLive }
          ]
          return (
            <article key={server.id} className="host">
              <div className="between">
                <button className="host-title" title={server.name + ' · 服务器详情'} onClick={() => open(server)}>
                  <Server size={18} />
                  <span className="ellipsis">{server.name}</span>
                </button>
                <div className="host-tools">
                  {isLive ? (
                    <span title={'实时监控中 · 每 1 秒刷新' + (lv?.latencyMs ? ` · 延迟 ${lv.latencyMs} ms` : '')}>
                      <i className="lamp online pulse" />
                      实时
                    </span>
                  ) : lv?.state === 'connecting' || lv?.state === 'reconnecting' ? (
                    <span title="正在建立 SSH 实时监控连接">
                      <i className="lamp warn pulse" />
                      {lv.state === 'connecting' ? '连接中' : '重连中'}
                    </span>
                  ) : lv?.state === 'error' ? (
                    <span title={lv.error || '无法连接服务器'}>
                      <i className="lamp bad" />
                      离线
                    </span>
                  ) : (
                    <span title={'最近检测 ' + fmtDateTime(server.lastCheckedAt)}>
                      <i className={cls('lamp', tone === 'ok' ? 'online' : tone)} />
                      {server.status === 'online' ? '在线' : STATUS_LABEL[server.status]}
                    </span>
                  )}
                  <button className="bare" title="刷新此服务器状态与系统详情" disabled={!!busy || disabled} onClick={() => inspect(server)}>
                    <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
                  </button>
                  {server.deploy && (
                    <button
                      className="bare"
                      title="读取服务日志"
                      disabled={disabled}
                      onClick={() => {
                        setSelectedId(server.id)
                        setJournal(true)
                        void loadLogs(server)
                      }}
                    >
                      <FileText size={15} />
                    </button>
                  )}
                </div>
              </div>
              <div className="ip ellipsis selectable" title={server.host + ' · ' + (server.info?.os || '系统未采集')}>
                {server.host}
                <em>·</em>
                {server.info?.os || '系统未采集'}
              </div>
              <div className="resources">
                {metrics.map((m, i) => (
                  <button
                    key={i}
                    className="resource"
                    onClick={() => open(server)}
                    title={
                      i === 0
                        ? m.live
                          ? `实时 CPU 使用率（每 1 秒刷新）${last?.load?.length ? ` · 负载 ${last.load.slice(0, 3).map((v) => v.toFixed(2)).join(' / ')}` : ''}`
                          : '1 分钟平均负载 ÷ CPU 核数，刻度上限 1.00 · ' + (m.value === null ? '未采集' : '最近检测 ' + fmtDateTime(server.lastCheckedAt))
                        : m.live
                          ? `实时${i === 1 ? '内存' : '根分区磁盘'}占用（每 1 秒刷新）`
                          : m.value === null
                            ? '未采集'
                            : '最近检测 ' + fmtDateTime(server.lastCheckedAt)
                    }
                  >
                    <span className="between">
                      {m.label}
                      <strong>
                        {m.value == null ? '—' : m.load ? m.value.toFixed(2) : Math.round(m.value)}
                        {!m.load && m.value != null && <em>%</em>}
                      </strong>
                    </span>
                    <span className="bars">
                      <span style={{ width: Math.min(100, (m.value ?? 0) * (m.load ? 100 : 1)) + '%' }} />
                    </span>
                  </button>
                ))}
              </div>
              {isLive && last && (
                <>
                  <CarrierStrip carriers={last.carriers} />
                  <div className="host-live">
                    <span className="mono" title="实时网络吞吐">
                      <em className="down">↓</em> {last.netRxBps !== undefined ? fmtSpeed(last.netRxBps) : '—'}
                      <em className="up">↑</em> {last.netTxBps !== undefined ? fmtSpeed(last.netTxBps) : '—'}
                    </span>
                    <span className="mono" title="1 分钟平均负载">
                      负载 {last.load[0] !== undefined ? last.load[0].toFixed(2) : '—'}
                    </span>
                    <span className="mono" title="开机至今">
                      运行 {fmtDuration(last.uptimeSec)}
                    </span>
                  </div>
                </>
              )}
              <div className="hostfoot between">
                <button className="ellipsis" onClick={() => open(server)} title="查看服务器详情">
                  {protocols.join(' · ') || (server.deploy ? '服务详情' : '尚未部署')}
                </button>
                <button
                  className="bare"
                  disabled={disabled || !!busy}
                  onClick={() => {
                    setSelectedId(server.id)
                    setDeployId(server.id)
                  }}
                >
                  {disabled ? '部署中' : server.deploy ? '重新部署' : '部署节点'}
                  <ArrowRight size={15} />
                </button>
              </div>
            </article>
          )
        })}
      </div>
      {journal && selected && logs?.id === selected.id && (
        <Modal
          size="lg"
          title={selected.name + ' · 服务日志'}
          onClose={() => {
            setJournal(false)
            setLogs(null)
          }}
        >
          <pre className="service-logs-body">{logs.loading ? '正在读取…' : logs.text}</pre>
        </Modal>
      )}
      {detail && selected && !modal && !confirm && !deployServer && (
        <Modal size="xl" className="server-detail-modal" title="服务器详情" onClose={() => setDetail(false)}>
          <div className="server-detail">
            <div className="detail-head">
              <div className={cls('detail-avatar', `tone-${statusTone(selected.status)}`)}>
                <Server size={22} />
              </div>
              <div className="detail-title-wrap">
                <div className="detail-title-row">
                  <h2>{selected.name}</h2>
                  <span className={cls('status-pill', `tone-${statusTone(selected.status)}`)}>
                    <span
                      className={cls('status-dot', statusTone(selected.status) === 'ok' && 'on', statusTone(selected.status) === 'bad' && 'bad')}
                    />
                    {STATUS_LABEL[selected.status] || selected.status}
                  </span>
                  {selectedLive?.state === 'live' && (
                    <span className="live-pill">
                      <i className="live-dot" />
                      实时监控中
                    </span>
                  )}
                </div>
                <div className="detail-address">
                  <span className="mono">
                    {selected.username}@{selected.host}:{selected.port}
                  </span>
                  <CopyButton text={`${selected.username}@${selected.host}:${selected.port}`} small />
                  {selected.publicHost && selected.publicHost !== selected.host && (
                    <span className="badge badge-muted">接入地址 {selected.publicHost}</span>
                  )}
                  {selected.tags.map((t) => (
                    <span key={t} className="badge badge-muted">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              <div className="detail-actions">
                <button
                  className="btn btn-secondary btn-icon"
                  title="刷新状态与系统详情"
                  onClick={() => void inspect(selected)}
                  disabled={busy === `inspect:${selected.id}` || selected.status === 'deploying'}
                >
                  <RefreshCw size={15} className={cls(busy === `inspect:${selected.id}` && 'spin')} />
                </button>
                <button
                  className="btn btn-secondary btn-icon"
                  title="编辑服务器"
                  onClick={() => setModal({ mode: 'edit', id: selected.id })}
                  disabled={selected.status === 'deploying'}
                >
                  <Pencil size={15} />
                </button>
                <button
                  className="btn btn-danger-soft btn-icon"
                  title="移除服务器"
                  onClick={() => setConfirm({ type: 'remove', server: selected })}
                  disabled={selected.status === 'deploying'}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>

            {selected.status === 'deploying' && (
              <Banner tone="info" icon={<RefreshCw size={16} className="spin" />}>
                正在向这台服务器部署节点，实时进度请查看部署窗口或日志页。
              </Banner>
            )}
            {selected.lastError && selected.status !== 'deploying' && (
              <Banner tone={selected.status === 'offline' || selected.status === 'error' ? 'error' : 'warn'} icon={<AlertTriangle size={16} />}>
                {selected.lastError}
              </Banner>
            )}
            {selected.note && <div className="detail-note">{selected.note}</div>}

            <ServerLivePanel live={selectedLive} now={now} />

            <div className="detail-section">
              <div className="detail-section-head">
                <div>
                  <div className="detail-section-title">代理节点服务</div>
                  <div className="detail-section-sub">
                    {selected.deploy
                      ? `sing-box ${selected.deploy.coreVersion} / ${fmtDateTime(selected.deploy.deployedAt)} 部署`
                      : '由天耀托管：/usr/local/bin/tianyao-sing-box + systemd 守护进程'}
                  </div>
                </div>
                {selected.deploy && (
                  <span className="badge badge-mint">
                    <ShieldCheck size={12} /> 由天耀托管
                  </span>
                )}
              </div>

              {!selected.deploy ? (
                <div className="deploy-cta">
                  <div className="deploy-cta-art">
                    <Rocket size={22} />
                  </div>
                  <div className="deploy-cta-text">
                    <div className="deploy-cta-title">这台服务器还没有部署节点</div>
                    <div className="deploy-cta-desc">
                      一次部署同时上线 VLESS Reality、VMess WS、Trojan TLS、Shadowsocks 2022 与 Hysteria 2，可自由选择启用的协议与端口。
                    </div>
                  </div>
                  <button className="btn btn-primary" onClick={() => setDeployId(selected.id)}>
                    <Rocket size={15} /> 一键部署节点
                  </button>
                </div>
              ) : (
                <>
                  <div className="deployed-node-list">
                    {selectedNodes.map((n) => {
                      const isActive = state.proxy.running && state.proxy.nodeId === n.id
                      return (
                        <div className={cls('deployed-node-row', isActive && 'active')} key={n.id}>
                          <ProtocolBadge protocol={n.protocol} size="md" />
                          <div className="deployed-node-main">
                            <div className="deployed-node-name">
                              {PROTOCOL_META[n.protocol]?.label}
                              {isActive && (
                                <span className="badge badge-ok">
                                  <span className="status-dot on" /> 当前连接
                                </span>
                              )}
                            </div>
                            <div className="deployed-node-addr mono">
                              {n.host}:{n.port} / {PROTOCOL_META[n.protocol]?.transport}
                            </div>
                          </div>
                          <LatencyChip ms={n.latencyMs} error={n.latencyError} compact />
                          <CopyButton text={n.link} title="复制分享链接" small />
                          <button
                            className={cls('btn btn-sm', isActive ? 'btn-danger-soft' : 'btn-secondary')}
                            onClick={async () => {
                              if (isActive) {
                                await app.disconnectProxy()
                                app.notify('info', '已断开连接')
                              } else {
                                const ok = await app.connectNode(n.id)
                                if (ok) app.notify('success', '已连接', n.name)
                              }
                            }}
                          >
                            {isActive ? <Square size={13} /> : <Play size={13} />}
                            {isActive ? '断开' : '连接'}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                  <div className="deploy-actions">
                    <button className="btn btn-primary" onClick={() => setDeployId(selected.id)} disabled={selected.status === 'deploying'}>
                      <Rocket size={15} /> 重新部署 / 修改协议
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => void restart(selected)}
                      disabled={busy === `restart:${selected.id}` || selected.status === 'deploying'}
                    >
                      <RotateCw size={15} className={cls(busy === `restart:${selected.id}` && 'spin')} /> 重启服务
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => (logs?.id === selected.id ? setLogs(null) : void loadLogs(selected))}
                      disabled={selected.status === 'deploying'}
                    >
                      <Terminal size={15} /> {logs?.id === selected.id ? '收起日志' : '服务日志'}
                    </button>
                    <button
                      className="btn btn-danger-soft"
                      onClick={() => setConfirm({ type: 'undeploy', server: selected })}
                      disabled={selected.status === 'deploying'}
                    >
                      <Unplug size={15} /> 卸载节点
                    </button>
                    <button className="btn btn-ghost push-right" onClick={() => app.navigate('nodes')}>
                      在节点页管理 <ArrowRight size={14} />
                    </button>
                  </div>
                  {logs?.id === selected.id && (
                    <div className="service-logs">
                      <div className="service-logs-head">
                        <span>
                          <FileText size={14} /> journalctl -u tianyao.service / 最近 120 行
                        </span>
                        <div className="service-logs-actions">
                          {!logs.loading && <CopyButton text={logs.text} small title="复制日志" />}
                          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setLogs(null)} title="关闭">
                            <X size={14} />
                          </button>
                        </div>
                      </div>
                      <pre className="service-logs-body">{logs.loading ? '正在通过 SSH 读取服务日志…' : logs.text}</pre>
                    </div>
                  )}
                </>
              )}
            </div>

            <ServerFacts info={selected.info} />

            <div className="detail-section detail-section-last">
              <div className="detail-section-head">
                <div>
                  <div className="detail-section-title">连接信息</div>
                  <div className="detail-section-sub">用于 SSH 管理与节点接入的配置摘要</div>
                </div>
              </div>
              <div className="kv-grid">
                <div className="kv">
                  <span>SSH 地址</span>
                  <b className="mono">
                    {selected.host}:{selected.port}
                  </b>
                </div>
                <div className="kv">
                  <span>登录用户</span>
                  <b className="mono">{selected.username}</b>
                </div>
                <div className="kv">
                  <span>认证方式</span>
                  <b>{selected.authType === 'password' ? '密码认证' : '私钥认证'}</b>
                </div>
                <div className="kv">
                  <span>公网接入地址</span>
                  <b className="mono">{selected.publicHost || selected.host}</b>
                </div>
                <div className="kv">
                  <span>远端服务</span>
                  <b className="mono">tianyao.service</b>
                </div>
                <div className="kv">
                  <span>配置目录</span>
                  <b className="mono">/etc/tianyao</b>
                </div>
                <div className="kv">
                  <span>最近检测</span>
                  <b>{fmtDateTime(selected.lastCheckedAt)}</b>
                </div>
                <div className="kv">
                  <span>添加时间</span>
                  <b>{fmtDateTime(selected.createdAt)}</b>
                </div>
              </div>
            </div>
          </div>
        </Modal>
      )}
      {modal && <ServerModal server={editServer} onClose={() => setModal(null)} onSaved={(s) => setSelectedId(s.id)} />}
      {deployServer && <DeployModal server={deployServer} onClose={() => setDeployId(null)} />}
      {confirm && (
        <ConfirmDialog
          title={confirm.type === 'remove' ? '移除服务器' : '卸载节点服务'}
          danger
          confirmLabel={confirm.type === 'remove' ? '移除服务器' : '卸载节点服务'}
          message={
            confirm.type === 'remove' ? (
              <>
                确定要移除服务器 <b>{confirm.server.name}</b> 吗？
                <br />
                本机保存的 SSH 凭据、部署配置与对应节点将一并删除；远端已安装的服务不会被自动卸载。
                {confirm.server.deploy && <div className="confirm-hint">如需彻底清理远端服务，请先点击「卸载节点」。</div>}
              </>
            ) : (
              <>
                将停止并删除 <b>{confirm.server.name}</b> 上的 <code>tianyao.service</code>、sing-box 内核与 <code>/etc/tianyao</code>{' '}
                配置目录，同时移除本机对应的自建节点。
                <div className="confirm-hint">此操作不可撤销，但不会影响该服务器的其他服务或 SSH 配置。</div>
              </>
            )
          }
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            const s = confirm.server
            try {
              if (confirm.type === 'remove') {
                await window.tianyao.servers.remove(s.id)
                setDetail(false)
                app.notify('success', '服务器已移除', s.name)
              } else {
                await window.tianyao.servers.undeploy(s.id)
                app.notify('success', '节点服务已卸载', s.name)
              }
            } catch (e: any) {
              app.notify('error', confirm.type === 'remove' ? '移除失败' : '卸载失败', String(e?.message || e))
              throw e
            }
          }}
        />
      )}
    </div>
  )
}
