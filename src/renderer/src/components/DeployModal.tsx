import { useEffect, useMemo, useRef, useState, type CSSProperties, type JSX } from 'react'
import { AlertTriangle, Check, CheckCircle2, Circle, Copy, Loader2, Play, Rocket, Server, ShieldCheck, X } from 'lucide-react'
import { DEFAULT_DEPLOY, PROTOCOL_META, PROTOCOL_ORDER, cloneDeploy } from '@shared/constants'
import type { DeployProgress, DeploySettings, LogEntry, ProtocolKind, ServerPublic } from '@shared/types'
import { useApp } from '../context'
import { cls, validateDeployClient } from '../lib/format'
import { Banner, CopyButton, Modal, ProtocolBadge, Switch } from './ui'

const STEPS = [
  { index: 1, label: '连接服务器', hint: 'SSH 握手与认证' },
  { index: 2, label: '检测系统环境', hint: '架构、系统与服务状态' },
  { index: 3, label: '准备 sing-box 内核', hint: '下载并校验官方 Linux 内核' },
  { index: 4, label: '生成配置与证书', hint: 'Reality 密钥、自签 TLS、分流配置' },
  { index: 5, label: '上传节点文件', hint: 'SFTP 加密传输内核与配置' },
  { index: 6, label: '写入 systemd 并启动', hint: '校验配置、创建守护服务' },
  { index: 7, label: '验证节点运行状态', hint: '检查服务与端口就绪情况' }
]

const SS_METHODS = [
  { value: '2022-blake3-aes-128-gcm', label: '2022 · AES-128-GCM' },
  { value: '2022-blake3-aes-256-gcm', label: '2022 · AES-256-GCM' },
  { value: '2022-blake3-chacha20-poly1305', label: '2022 · ChaCha20-Poly1305' }
] as const

export function DeployModal(props: { server: ServerPublic; onClose: () => void }): JSX.Element {
  const { server, onClose } = props
  const app = useApp()
  const [cfg, setCfg] = useState<DeploySettings>(() => {
    const base = server.deploy?.settings || app.state.settings.defaultDeploy || DEFAULT_DEPLOY
    return cloneDeploy(base)
  })
  const [phase, setPhase] = useState<'config' | 'deploying' | 'done' | 'error'>('config')
  const [progress, setProgress] = useState<DeployProgress | null>(null)
  const [depLogs, setDepLogs] = useState<LogEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ServerPublic | null>(null)
  const activeRef = useRef(false)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const offP = window.tianyao.on('deploy:progress', (p) => {
      if (p.serverId === server.id) setProgress(p)
    })
    const offL = window.tianyao.on('logs:entry', (e) => {
      if (activeRef.current && e.source === 'deploy') {
        setDepLogs((prev) => [...prev.slice(-260), e])
      }
    })
    return () => {
      offP()
      offL()
    }
  }, [server.id])

  useEffect(() => {
    if (phase === 'deploying' && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [depLogs, phase])

  const updateProto = <K extends ProtocolKind>(kind: K, patch: Partial<DeploySettings['protocols'][K]>): void => {
    setCfg((prev) => ({
      ...prev,
      protocols: {
        ...prev.protocols,
        [kind]: { ...prev.protocols[kind], ...patch }
      }
    }))
  }

  const enabledKinds = PROTOCOL_ORDER.filter((k) => cfg.protocols[k].enabled)
  const tcpPorts = useMemo(() => {
    const p = cfg.protocols
    return [...new Set([
      ...(p.vless.enabled ? [p.vless.port] : []),
      ...(p.vmess.enabled ? [p.vmess.port] : []),
      ...(p.trojan.enabled ? [p.trojan.port] : []),
      ...(p.shadowsocks.enabled ? [p.shadowsocks.port] : [])
    ])]
  }, [cfg])
  const udpPorts = useMemo(() => {
    const p = cfg.protocols
    return [...new Set([...(p.shadowsocks.enabled ? [p.shadowsocks.port] : []), ...(p.hysteria2.enabled ? [p.hysteria2.port] : [])])]
  }, [cfg])

  const startDeploy = async (): Promise<void> => {
    const invalid = validateDeployClient(cfg)
    if (invalid) {
      app.notify('error', '部署配置需要调整', invalid)
      return
    }
    setError(null)
    setProgress(null)
    setDepLogs([])
    setResult(null)
    setPhase('deploying')
    activeRef.current = true
    try {
      const updated = await window.tianyao.servers.deploy(server.id, cfg)
      activeRef.current = false
      setResult(updated)
      setPhase('done')
      app.notify('success', '节点部署成功', `${server.name} 已上线 ${updated.deploy?.nodeIds.length || 0} 个节点`)
    } catch (e: any) {
      activeRef.current = false
      setError(String(e?.message || e))
      setPhase('error')
    }
  }

  const stepState = (idx: number): 'done' | 'running' | 'error' | 'pending' => {
    if (phase === 'done') return 'done'
    if (phase === 'error') {
      if (!progress) return idx === 1 ? 'error' : 'pending'
      if (idx < progress.index) return 'done'
      return idx === progress.index ? 'error' : 'pending'
    }
    if (!progress) return idx === 1 ? 'running' : 'pending'
    if (idx < progress.index) return 'done'
    if (idx === progress.index) return progress.status === 'done' ? 'done' : progress.status
    return 'pending'
  }

  const doneCount = STEPS.filter((s) => stepState(s.index) === 'done').length
  const percent = phase === 'done' ? 100 : phase === 'config' ? 0 : Math.round(((doneCount + (phase === 'deploying' ? 0.35 : 0)) / STEPS.length) * 100)

  const deployedNodes = useMemo(() => {
    const ids = result?.deploy?.nodeIds || server.deploy?.nodeIds || []
    return app.state.nodes.filter((n) => n.serverId === server.id && (ids.length === 0 || ids.includes(n.id)))
  }, [app.state.nodes, result, server])

  const title =
    phase === 'done' ? '节点部署完成' : phase === 'deploying' ? '正在部署代理节点' : phase === 'error' ? '部署遇到问题' : server.deploy ? '重新部署节点' : '一键部署代理节点'
  const subtitle = `${server.name} · ${server.username}@${server.host}:${server.port}`

  const footer =
    phase === 'config' ? (
      <>
        <div className="deploy-foot-summary">
          <ShieldCheck size={15} /> 将启用 {enabledKinds.length} 种协议 · TCP {tcpPorts.join(', ') || '—'} · UDP {udpPorts.join(', ') || '—'}
        </div>
        <button className="btn btn-ghost" onClick={onClose}>
          取消
        </button>
        <button className="btn btn-primary" onClick={() => void startDeploy()}>
          <Rocket size={15} /> {server.deploy ? '开始重新部署' : '开始部署'}
        </button>
      </>
    ) : phase === 'deploying' ? (
      <div className="deploy-foot-summary">
        <Loader2 size={14} className="spin" /> 正在远程执行部署流程，请保持网络连接，不要关闭窗口…
      </div>
    ) : phase === 'done' ? (
      <>
        <div className="deploy-foot-summary">
          <CheckCircle2 size={15} color="var(--ok)" /> 已生成 {deployedNodes.length} 个可用节点，可立即连接
        </div>
        <button className="btn btn-ghost" onClick={onClose}>
          完成
        </button>
        <button
          className="btn btn-primary"
          disabled={deployedNodes.length === 0}
          onClick={async () => {
            const first = deployedNodes[0]
            if (!first) return
            const ok = await app.connectNode(first.id, { mode: app.state.settings.mode })
            if (ok) {
              app.notify('success', '已连接', first.name)
              onClose()
              app.navigate('dashboard')
            }
          }}
        >
          <Play size={15} /> 立即连接
        </button>
      </>
    ) : (
      <>
        <div className="deploy-foot-summary deploy-foot-error">
          <AlertTriangle size={15} /> 请根据右侧日志调整后重试
        </div>
        <button className="btn btn-ghost" onClick={() => setPhase('config')}>
          返回修改
        </button>
        <button className="btn btn-primary" onClick={() => void startDeploy()}>
          <Rocket size={15} /> 重试部署
        </button>
      </>
    )

  return (
    <Modal
      size="xl"
      title={title}
      subtitle={subtitle}
      icon={phase === 'done' ? <CheckCircle2 size={20} color="var(--ok)" /> : phase === 'error' ? <AlertTriangle size={20} color="var(--danger)" /> : <Rocket size={20} />}
      onClose={onClose}
      dismissable={phase !== 'deploying'}
      className="deploy-modal"
      footer={footer}
    >
      {phase === 'config' && (
        <div className="deploy-config">
          <div className="deploy-target">
            <div className="deploy-target-icon">
              <Server size={18} />
            </div>
            <div className="deploy-target-main">
              <div className="deploy-target-title">{server.name}</div>
              <div className="deploy-target-sub">
                {app.state.servers.find((s) => s.id === server.id)?.info?.os || 'Linux'} · {app.state.servers.find((s) => s.id === server.id)?.info?.arch || '自动检测架构'}
                {server.deploy ? ' · 将保留已有密钥与节点链接' : ''}
              </div>
            </div>
            <span className="badge badge-mint">{server.deploy ? 'RE-DEPLOY' : 'FIRST DEPLOY'}</span>
          </div>

          <div className="deploy-proto-list">
            {PROTOCOL_ORDER.map((kind) => {
              const meta = PROTOCOL_META[kind]
              const p = cfg.protocols[kind]
              return (
                <div key={kind} className={cls('deploy-proto', !p.enabled && 'off')} style={{ '--proto': meta.color } as CSSProperties}>
                  <div className="deploy-proto-main">
                    <ProtocolBadge protocol={kind} size="md" />
                    <div className="deploy-proto-text">
                      <div className="deploy-proto-title">
                        {meta.label}
                        <span className="transport-tag">{meta.transport}</span>
                      </div>
                      <div className="deploy-proto-desc">{meta.desc}</div>
                    </div>
                    <div className="deploy-port">
                      <span>端口</span>
                      <input
                        className="input mono input-port"
                        value={Number.isFinite(p.port) ? p.port : ''}
                        disabled={!p.enabled}
                        inputMode="numeric"
                        onChange={(e) => {
                          const v = e.target.value.replace(/[^\d]/g, '').slice(0, 5)
                          updateProto(kind, { port: v === '' ? 0 : Number(v) } as any)
                        }}
                      />
                    </div>
                    <Switch checked={p.enabled} onChange={(v) => updateProto(kind, { enabled: v } as any)} />
                  </div>
                  {p.enabled && (
                    <div className="deploy-proto-extra">
                      {kind === 'vless' && (
                        <label className="field field-inline">
                          <span className="field-label">Reality 伪装域名（SNI）</span>
                          <input
                            className="input mono"
                            value={cfg.protocols.vless.serverName}
                            onChange={(e) => updateProto('vless', { serverName: e.target.value.trim() })}
                            placeholder="www.apple.com"
                            spellCheck={false}
                          />
                          <span className="field-hint">Reality 握手将借用该站点的真实 TLS 证书，建议选择服务器可直连的大站域名。</span>
                        </label>
                      )}
                      {kind === 'vmess' && (
                        <label className="field field-inline">
                          <span className="field-label">WebSocket 路径</span>
                          <input
                            className="input mono"
                            value={cfg.protocols.vmess.path}
                            onChange={(e) => updateProto('vmess', { path: e.target.value.trim() })}
                            placeholder="/tianyao-ws"
                            spellCheck={false}
                          />
                          <span className="field-hint">以 / 开头，可自定义为不易猜测的路径；可搭配 CDN 或反代使用。</span>
                        </label>
                      )}
                      {kind === 'trojan' && (
                        <label className="field field-inline">
                          <span className="field-label">TLS SNI / 证书名称</span>
                          <input
                            className="input mono"
                            value={cfg.protocols.trojan.sni}
                            onChange={(e) => updateProto('trojan', { sni: e.target.value.trim() })}
                            placeholder="www.apple.com"
                            spellCheck={false}
                          />
                          <span className="field-hint">自动签发自签证书（120 个月有效），天耀客户端已内置信任该节点。</span>
                        </label>
                      )}
                      {kind === 'shadowsocks' && (
                        <label className="field field-inline">
                          <span className="field-label">加密方式</span>
                          <select
                            className="input select"
                            value={cfg.protocols.shadowsocks.method}
                            onChange={(e) => updateProto('shadowsocks', { method: e.target.value as any })}
                          >
                            {SS_METHODS.map((m) => (
                              <option key={m.value} value={m.value}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                          <span className="field-hint">Shadowsocks 2022 自动生成符合协议长度的 Base64 密钥。</span>
                        </label>
                      )}
                      {kind === 'hysteria2' && (
                        <label className="field field-inline">
                          <span className="field-label">TLS SNI / 证书名称</span>
                          <input
                            className="input mono"
                            value={cfg.protocols.hysteria2.sni}
                            onChange={(e) => updateProto('hysteria2', { sni: e.target.value.trim() })}
                            placeholder="www.apple.com"
                            spellCheck={false}
                          />
                          <span className="field-hint">基于 QUIC 的 UDP 协议，请确保云厂商安全组同时放行该 UDP 端口。</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div className="deploy-firewall">
            <div className="inline-toggle-row">
              <div>
                <div className="inline-toggle-title">自动放行防火墙端口</div>
                <div className="inline-toggle-desc">服务器启用 ufw 或 firewalld 时，自动为节点端口添加放行规则（不会改动 SSH 规则）</div>
              </div>
              <Switch checked={cfg.autoFirewall} onChange={(v) => setCfg((prev) => ({ ...prev, autoFirewall: v }))} />
            </div>
          </div>
        </div>
      )}

      {(phase === 'deploying' || phase === 'error') && (
        <div className="deploy-running">
          {phase === 'error' && error && (
            <Banner tone="error" icon={<AlertTriangle size={16} />}>
              <b>部署失败：</b>
              {error}
            </Banner>
          )}
          <div className="deploy-progress-head">
            <div>
              <div className="deploy-progress-title">{phase === 'error' ? '部署在以下步骤中断' : '正在向 VPS 部署节点'}</div>
              <div className="deploy-progress-sub">
                {progress ? `步骤 ${progress.index} / ${STEPS.length} · ${progress.label}` : '正在建立安全连接…'}
              </div>
            </div>
            <div className="deploy-progress-pct">{percent}%</div>
          </div>
          <div className="progress-bar">
            <div className={cls('progress-fill', phase === 'error' && 'error')} style={{ width: `${Math.max(4, percent)}%` }} />
          </div>
          <div className="deploy-layout">
            <div className="deploy-steps">
              {STEPS.map((s) => {
                const st = stepState(s.index)
                return (
                  <div key={s.index} className={cls('deploy-step', `is-${st}`)}>
                    <div className="deploy-step-icon">
                      {st === 'done' ? <Check size={13} /> : st === 'running' ? <Loader2 size={14} className="spin" /> : st === 'error' ? <X size={13} /> : <Circle size={12} />}
                    </div>
                    <div className="deploy-step-text">
                      <div className="deploy-step-label">{s.label}</div>
                      <div className="deploy-step-hint">{st === 'error' && progress?.detail ? progress.detail : s.hint}</div>
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="deploy-terminal">
              <div className="deploy-terminal-head">
                <span className="term-dots">
                  <i />
                  <i />
                  <i />
                </span>
                实时部署日志
                <span className="term-live">
                  <span className="live-dot" /> {phase === 'deploying' ? 'LIVE' : 'STOPPED'}
                </span>
              </div>
              <div className="deploy-terminal-body" ref={logRef}>
                {depLogs.length === 0 && <div className="term-line dim">等待远程执行输出…</div>}
                {depLogs.map((l) => (
                  <div key={l.id} className={cls('term-line', `lvl-${l.level}`)}>
                    <span className="term-time">{new Date(l.ts).toLocaleTimeString('zh-CN', { hour12: false })}</span>
                    <span className="term-msg">{l.message}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {phase === 'done' && (
        <div className="deploy-done">
          <div className="success-hero">
            <div className="success-ring">
              <Check size={32} strokeWidth={2.6} />
            </div>
            <div>
              <h3>{server.name} 的节点已上线</h3>
              <p>
                {result?.info?.os || 'Linux'} · {result?.info?.arch || ''} · sing-box {result?.deploy?.coreVersion || '1.14'} · 服务已设置为开机自启
              </p>
            </div>
          </div>

          <div className="deploy-node-list">
            {deployedNodes.map((n) => (
              <div className="deploy-node-row" key={n.id}>
                <ProtocolBadge protocol={n.protocol} size="md" />
                <div className="deploy-node-main">
                  <div className="deploy-node-name">{n.name}</div>
                  <div className="deploy-node-addr mono">
                    {n.host}:{n.port}
                  </div>
                </div>
                <span className="badge badge-ok">
                  <span className="status-dot on" /> 已生成
                </span>
                <CopyButton text={n.link} label="复制链接" small />
              </div>
            ))}
          </div>

          <div className="deploy-next-tip">
            <Copy size={14} />
            所有节点已自动加入「节点」页，可随时分享二维码、测速或一键连接。
          </div>
        </div>
      )}
    </Modal>
  )
}
