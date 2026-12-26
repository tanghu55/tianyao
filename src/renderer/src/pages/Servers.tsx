import { useEffect, useMemo, useState, type JSX } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  Cpu,
  FileText,
  KeyRound,
  MemoryStick,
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
import type { ServerInfo, ServerPublic } from '@shared/types'
import { useApp } from '../context'
import { cls, fmtDateTime, fmtDuration, timeAgo } from '../lib/format'
import { DeployModal } from '../components/DeployModal'
import { ServerModal } from '../components/ServerModal'
import { Modal, Banner, ConfirmDialog, CopyButton, LatencyChip, ProtocolBadge } from '../components/ui'

const STATUS_LABEL: Record<string, string> = {
  deployed: '已部署',
  online: 'SSH 在线',
  offline: '无法连接',
  deploying: '部署中',
  error: '部署异常',
  idle: '尚未检测'
}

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

function ResourceColumn(props: { label: string; value: number | null; sub: string; load?: boolean }): JSX.Element {
  const { value } = props
  return (
    <div className="res-col">
      <span className="res-label">{props.label}</span>
      <div className="res-value-row">
        <b className="res-value mono">
          {value === null ? '—' : props.load ? value.toFixed(2) : Math.round(value)}
          {!props.load && value !== null && <small>%</small>}
        </b>
      </div>
      <span className="res-bar" role="presentation">
        <i style={{ width: `${value === null ? 0 : Math.min(100, props.load ? value * 100 : value)}%` }} />
      </span>
      <span className="res-sub mono">{props.sub}</span>
    </div>
  )
}

function resourcesOf(info?: ServerInfo): { cpu: number | null; mem: number | null; disk: number | null } {
  return {
    cpu: info?.load?.[0] !== undefined && info?.cpuCores ? info.load[0] / info.cpuCores : null,
    mem: pctOf(info?.memUsedMb, info?.memTotalMb),
    disk: pctOf(info?.diskUsedMb, info?.diskTotalMb)
  }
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
      app.notify('success', '服务器在线', `${s.name} 状态已刷新`)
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
  const res = resourcesOf(selected?.info)
  const open = (server: ServerPublic) => {
    setSelectedId(server.id)
    setDetail(true)
  }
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
          const { cpu, mem, disk } = resourcesOf(server.info)
          const protocols = [...new Set(nodes.filter((n) => n.serverId === server.id).map((n) => PROTOCOL_META[n.protocol].label))]
          const refreshing = busy === 'inspect:' + server.id
          const disabled = server.status === 'deploying'
          const tone = statusTone(server.status)
          return (
            <article key={server.id} className="host">
              <div className="between">
                <button className="host-title" title={server.name + ' · 服务器详情'} onClick={() => open(server)}>
                  <Server size={18} />
                  <span className="ellipsis">{server.name}</span>
                </button>
                <div className="host-tools">
                  <span title={'最近检测 ' + fmtDateTime(server.lastCheckedAt)}>
                    <i className={cls('lamp', tone === 'ok' ? 'online' : tone)} />
                    {server.status === 'online' ? '在线' : STATUS_LABEL[server.status]}
                  </span>
                  <button className="bare" title="刷新此服务器状态" disabled={!!busy || disabled} onClick={() => inspect(server)}>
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
                {[cpu, mem, disk].map((value, i) => (
                  <button
                    key={i}
                    className="resource"
                    onClick={() => open(server)}
                    title={
                      (i === 0 ? '1 分钟平均负载 ÷ CPU 核数，刻度上限 1.00 · ' : '') +
                      (value === null ? '未采集' : '最近检测 ' + fmtDateTime(server.lastCheckedAt))
                    }
                  >
                    <span className="between">
                      {['每核负载', '内存', '磁盘'][i]}
                      <strong>
                        {value == null ? '—' : i === 0 ? value.toFixed(2) : Math.round(value)}
                        {i !== 0 && value != null && <em>%</em>}
                      </strong>
                    </span>
                    <span className="bars">
                      <span style={{ width: Math.min(100, (value ?? 0) * (i === 0 ? 100 : 1)) + '%' }} />
                    </span>
                  </button>
                ))}
              </div>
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
        <Modal size="xl" title="服务器详情" onClose={() => setDetail(false)}>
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
                  title="刷新状态"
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

            <div className="detail-section">
              <div className="detail-section-head">
                <div>
                  <div className="detail-section-title">系统资源</div>
                  <div className="detail-section-sub">
                    {selected.info?.os || '等待检测系统信息'}
                    {selected.info?.kernel ? ` / 内核 ${selected.info.kernel}` : ''}
                    {selected.lastCheckedAt ? ` / ${timeAgo(selected.lastCheckedAt)}更新` : ''}
                  </div>
                </div>
                <span className="badge badge-muted">
                  <Clock size={12} /> {selected.info?.uptimeSec != null ? '已运行 ' + fmtDuration(selected.info.uptimeSec) : '运行时间未采集'}
                </span>
              </div>

              <div className="resource-board">
                <div className="res-cols">
                  <ResourceColumn
                    label="每核负载"
                    load
                    value={res.cpu}
                    sub={selected.info?.load ? `Load ${selected.info.load[0]?.toFixed(2)} / ${selected.info.cpuCores || '?'} 核` : '点击右上角刷新'}
                  />
                  <ResourceColumn
                    label="内存占用"
                    value={res.mem}
                    sub={selected.info?.memTotalMb ? `${selected.info.memUsedMb} / ${selected.info.memTotalMb} MB` : '点击右上角刷新'}
                  />
                  <ResourceColumn
                    label="磁盘占用"
                    value={res.disk}
                    sub={
                      selected.info?.diskTotalMb
                        ? `${(selected.info.diskUsedMb! / 1024).toFixed(1)} / ${(selected.info.diskTotalMb / 1024).toFixed(1)} GB`
                        : '点击右上角刷新'
                    }
                  />
                </div>
                <div className="info-mini-grid">
                  <div className="info-mini">
                    <span className="info-mini-icon">
                      <Cpu size={14} />
                    </span>
                    <div>
                      <div className="info-mini-label">处理器</div>
                      <div className="info-mini-value" title={selected.info?.cpuModel}>
                        {selected.info?.cpuModel || selected.info?.arch || '—'}
                      </div>
                    </div>
                  </div>
                  <div className="info-mini">
                    <span className="info-mini-icon">
                      <MemoryStick size={14} />
                    </span>
                    <div>
                      <div className="info-mini-label">架构</div>
                      <div className="info-mini-value mono">{selected.info?.arch || '—'}</div>
                    </div>
                  </div>
                  <div className="info-mini">
                    <span className="info-mini-icon">
                      <Activity size={14} />
                    </span>
                    <div>
                      <div className="info-mini-label">SSH 延迟</div>
                      <div className="info-mini-value mono">{selected.info?.latencyMs ? `${selected.info.latencyMs} ms` : '—'}</div>
                    </div>
                  </div>
                  <div className="info-mini">
                    <span className="info-mini-icon">
                      <KeyRound size={14} />
                    </span>
                    <div>
                      <div className="info-mini-label">主机指纹</div>
                      <div className="info-mini-value mono" title={selected.info?.hostFingerprint || '首次连接后记录'}>
                        {selected.info?.hostFingerprint ? selected.info.hostFingerprint.slice(0, 22) + '…' : '首次连接后记录'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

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
