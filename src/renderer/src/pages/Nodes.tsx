import { useEffect, useMemo, useState, type JSX } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Gauge,
  Link2,
  ListPlus,
  Loader2,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Rss,
  Search,
  Server,
  Square,
  Star,
  Trash2,
  WifiOff
} from 'lucide-react'
import { PROTOCOL_META, PROTOCOL_ORDER } from '@shared/constants'
import type { NodeSource, ProtocolKind, ProxyNode, Subscription } from '@shared/types'
import { useApp } from '../context'
import { cls, copyText, timeAgo } from '../lib/format'
import { ImportModal } from '../components/ImportModal'
import { ConfirmDialog, CopyButton, EmptyState, LatencyChip, Modal, ProtocolBadge, Segmented } from '../components/ui'
import { BrandIcon } from '../components/Logo'

type SourceFilter = 'all' | NodeSource
const SOURCE_LABEL: Record<NodeSource, string> = { deployed: '自建', subscription: '订阅', imported: '导入' }

export function Nodes(): JSX.Element {
  const app = useApp()
  const { state, intent } = app
  const { nodes, subscriptions, proxy, servers } = state
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [protoFilter, setProtoFilter] = useState<ProtocolKind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [importTab, setImportTab] = useState<'links' | 'subscription' | null>(null)
  const [shareId, setShareId] = useState<string | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [deleteNode, setDeleteNode] = useState<ProxyNode | null>(null)
  const [deleteSub, setDeleteSub] = useState<Subscription | null>(null)
  const [menuAbove, setMenuAbove] = useState(false)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [testingAll, setTestingAll] = useState(false)
  const [testingIds, setTestingIds] = useState<Set<string>>(new Set())
  const [connectingId, setConnectingId] = useState<string | null>(null)
  const [refreshingSub, setRefreshingSub] = useState<string | null>(null)

  useEffect(() => {
    if (intent?.type === 'import-nodes') {
      setImportTab('links')
      app.consumeIntent()
    }
  }, [intent])

  useEffect(() => {
    if (!menuId) return
    const close = (): void => setMenuId(null)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [menuId])

  const counts = useMemo(() => {
    const c: Record<string, number> = { deployed: 0, subscription: 0, imported: 0 }
    for (const n of nodes) c[n.source] = (c[n.source] || 0) + 1
    return c
  }, [nodes])

  const protoCounts = useMemo(() => {
    const c: Partial<Record<ProtocolKind, number>> = {}
    for (const n of nodes) c[n.protocol] = (c[n.protocol] || 0) + 1
    return c
  }, [nodes])

  const testedCount = nodes.filter((n) => n.latencyMs !== null && n.latencyMs !== undefined).length
  const availableCount = nodes.filter((n) => n.latencyMs !== null && n.latencyMs !== undefined && n.latencyMs < 900).length

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return nodes.filter((n) => {
      if (sourceFilter !== 'all' && n.source !== sourceFilter) return false
      if (protoFilter !== 'all' && n.protocol !== protoFilter) return false
      if (!q) return true
      return (
        n.name.toLowerCase().includes(q) ||
        `${n.host}:${n.port}`.toLowerCase().includes(q) ||
        n.host.toLowerCase().includes(q) ||
        (PROTOCOL_META[n.protocol]?.label || '').toLowerCase().includes(q)
      )
    })
  }, [nodes, sourceFilter, protoFilter, query])

  const groups = useMemo(() => {
    const defs: { key: NodeSource; title: string; desc: string }[] = [
      { key: 'deployed', title: '自建节点', desc: '由天耀部署在你 VPS 上的节点，可在服务器页重新部署或修改协议' },
      { key: 'subscription', title: '订阅节点', desc: '来自订阅源，刷新订阅时会自动同步' },
      { key: 'imported', title: '手动导入', desc: '通过分享链接添加的节点' }
    ]
    return defs
      .filter((d) => sourceFilter === 'all' || d.key === sourceFilter)
      .map((d) => ({
        ...d,
        nodes: filtered
          .filter((n) => n.source === d.key)
          .sort((a, b) => {
            const fav = Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))
            if (fav !== 0) return fav
            const la = a.latencyMs ?? 99999
            const lb = b.latencyMs ?? 99999
            if (la !== lb) return la - lb
            return b.createdAt - a.createdAt
          })
      }))
      .filter((g) => g.nodes.length > 0)
  }, [filtered, sourceFilter])

  const shareNode = nodes.find((n) => n.id === shareId) || null
  const editingNode = nodes.find((n) => n.id === editId) || null

  const testOne = async (n: ProxyNode): Promise<void> => {
    if (testingIds.has(n.id)) return
    setMenuId(null)
    setTestingIds((prev) => new Set(prev).add(n.id))
    try {
      const res = await window.tianyao.nodes.test(n.id)
      if (res.latencyMs === null) {
        app.notify('warn', `${n.name} 测速未通过`, res.error || '节点超时或不可达')
      }
    } catch (e: any) {
      app.notify('error', '测速失败', String(e?.message || e))
    } finally {
      setTestingIds((prev) => {
        const next = new Set(prev)
        next.delete(n.id)
        return next
      })
    }
  }

  const testAll = async (): Promise<void> => {
    if (testingAll || nodes.length === 0) return
    setMenuId(null)
    setTestingAll(true)
    try {
      const results = await window.tianyao.nodes.testAll()
      const ok = results.filter((r) => r.latencyMs !== null).length
      app.notify(ok > 0 ? 'success' : 'warn', `测速完成：${ok} / ${results.length} 个节点可用`, ok > 0 ? '延迟为经由节点访问目标网站的真实连通时间' : '请检查节点配置、端口放行或服务器状态')
    } catch (e: any) {
      app.notify('error', '批量测速失败', String(e?.message || e))
    } finally {
      setTestingAll(false)
    }
  }

  const toggleConnect = async (n: ProxyNode): Promise<void> => {
    if (connectingId) return
    setMenuId(null)
    const isActive = proxy.running && proxy.nodeId === n.id
    if (isActive) {
      setConnectingId(n.id)
      await app.disconnectProxy()
      setConnectingId(null)
      app.notify('info', '已断开连接')
      return
    }
    setConnectingId(n.id)
    const ok = await app.connectNode(n.id)
    setConnectingId(null)
    if (ok) app.notify('success', '已连接', n.name)
  }

  const refreshSub = async (sub: Subscription): Promise<void> => {
    setRefreshingSub(sub.id)
    try {
      const updated = await window.tianyao.subscriptions.refresh(sub.id)
      app.notify('success', '订阅已刷新', `${updated.name} · 共 ${updated.nodeCount} 个节点`)
    } catch (e: any) {
      app.notify('error', '刷新订阅失败', String(e?.message || e))
    } finally {
      setRefreshingSub(null)
    }
  }

  const toggleFavorite = async (n: ProxyNode): Promise<void> => {
    try {
      await window.tianyao.nodes.update(n.id, { favorite: !n.favorite })
    } catch (e: any) {
      app.notify('error', '操作失败', String(e?.message || e))
    }
  }

  const showSubsPanel = subscriptions.length > 0 && (sourceFilter === 'all' || sourceFilter === 'subscription') && !query.trim() && protoFilter === 'all'

  const sourceOptions: { value: SourceFilter; label: string }[] = [{ value: 'all', label: `全部 ${nodes.length}` }]
  for (const s of ['deployed', 'subscription', 'imported'] as NodeSource[]) {
    if (counts[s] > 0) sourceOptions.push({ value: s, label: `${SOURCE_LABEL[s]} ${counts[s]}` })
  }

  return (
    <div className="page nodes-page">
      {nodes.length === 0 ? (
        <section className="node-start">
          <div className="node-atlas">
            <span className="atlas-label">
              <i /> 节点库为空
            </span>
            <h1>添加第一个节点</h1>
            <p>选择节点来源，添加后即可测速、收藏和连接。</p>
          </div>
          <div className="source-list">
            <button onClick={() => setImportTab('links')}>
              <em className="source-index mono">01</em>
              <span className="source-icon">
                <Link2 size={18} />
              </span>
              <span className="source-text">
                <b>导入分享链接</b>
                <small>粘贴一个或多个节点链接，或批量导入 Base64 内容</small>
              </span>
              <ArrowUpRight size={16} className="source-arrow" />
            </button>
            <button onClick={() => setImportTab('subscription')}>
              <em className="source-index mono">02</em>
              <span className="source-icon">
                <Rss size={18} />
              </span>
              <span className="source-text">
                <b>添加订阅</b>
                <small>输入订阅地址，批量获取节点并保留更新入口</small>
              </span>
              <ArrowUpRight size={16} className="source-arrow" />
            </button>
            <button onClick={() => app.navigate('servers')}>
              <em className="source-index mono">03</em>
              <span className="source-icon">
                <Server size={18} />
              </span>
              <span className="source-text">
                <b>从 VPS 部署</b>
                <small>{servers.length ? '选择已有服务器，部署所需的代理协议' : '添加自己的服务器，通过 SSH 部署节点'}</small>
              </span>
              <ArrowUpRight size={16} className="source-arrow" />
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="page-head">
            <div>
              <div className="eyebrow">节点库 / NODES</div>
              <h1>
                全部节点 <small>{nodes.length} 个 / {testedCount ? `${availableCount} 个可用` : '尚未测速'}</small>
              </h1>
            </div>
            <div className="page-actions">
              <button className="btn btn-secondary" onClick={() => void testAll()} disabled={testingAll}>
                {testingAll ? <Loader2 size={15} className="spin" /> : <Gauge size={15} />}
                {testingAll ? '正在测速…' : '全部测速'}
              </button>
              <button className="btn btn-primary" onClick={() => setImportTab('links')}>
                <Download size={16} /> 导入 / 订阅
              </button>
            </div>
          </div>

          <div className="filter-bar card">
            <div className="filter-row">
              <div className="search-box">
                <Search size={15} />
                <input
                  className="search-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索节点名称、地址或协议…"
                  spellCheck={false}
                />
                {query && (
                  <button className="search-clear" onClick={() => setQuery('')} title="清空">
                    ×
                  </button>
                )}
              </div>
              <Segmented<SourceFilter> value={sourceFilter} onChange={setSourceFilter} options={sourceOptions} />
            </div>
            <div className="proto-filters">
              <button className={cls('proto-filter', protoFilter === 'all' && 'active')} onClick={() => setProtoFilter('all')}>
                全部协议
              </button>
              {PROTOCOL_ORDER.filter((p) => protoCounts[p]).map((p) => (
                <button
                  key={p}
                  className={cls('proto-filter', protoFilter === p && 'active')}
                  onClick={() => setProtoFilter(protoFilter === p ? 'all' : p)}
                >
                  {PROTOCOL_META[p].short}
                  <span className="proto-filter-count mono">{protoCounts[p]}</span>
                </button>
              ))}
            </div>
          </div>

          {showSubsPanel && (
            <div className="subs-panel">
              {subscriptions.map((sub) => (
                <div className="sub-card card" key={sub.id}>
                  <div className="sub-icon">
                    <Rss size={16} />
                  </div>
                  <div className="sub-main">
                    <div className="sub-title">
                      {sub.name}
                      <span className="badge badge-muted">{sub.nodeCount} 个节点</span>
                      {sub.lastError && (
                        <span className="badge badge-bad">
                          <AlertTriangle size={11} /> 上次刷新失败
                        </span>
                      )}
                    </div>
                    <div className="sub-url mono" title={sub.url}>
                      {sub.url}
                    </div>
                    <div className="sub-meta">{sub.lastError ? sub.lastError : `更新于 ${timeAgo(sub.updatedAt)}`}</div>
                  </div>
                  <button className="btn btn-secondary btn-sm" onClick={() => void refreshSub(sub)} disabled={refreshingSub === sub.id}>
                    <RefreshCw size={13} className={cls(refreshingSub === sub.id && 'spin')} /> 刷新
                  </button>
                  <button className="btn btn-danger-soft btn-sm btn-icon" title="删除订阅" onClick={() => setDeleteSub(sub)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {groups.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<Search size={24} />}
                title="没有匹配的节点"
                desc="试试更换筛选条件或清空搜索关键词。"
                actions={
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setQuery('')
                      setProtoFilter('all')
                      setSourceFilter('all')
                    }}
                  >
                    重置筛选
                  </button>
                }
              />
            </div>
          ) : (
            groups.map((g) => (
              <section className="node-group" key={g.key}>
                <div className="group-head">
                  <div className="group-head-line">
                    <h3>
                      {g.title} <span className="group-count mono">{g.nodes.length}</span>
                    </h3>
                    <p>{g.desc}</p>
                  </div>
                </div>
                <div className="node-list card">
                  <div className="node-list-cols" aria-hidden="true">
                    <span />
                    <span>节点 / 地址</span>
                    <span>收藏</span>
                    <span>延迟</span>
                    <span className="align-right">操作</span>
                  </div>
                  <div className="node-grid">
                    {g.nodes.map((n) => {
                      const meta = PROTOCOL_META[n.protocol]
                      const isActive = proxy.running && proxy.nodeId === n.id
                      const isBusy = connectingId === n.id
                      const isTesting = testingIds.has(n.id) || testingAll
                      return (
                        <div
                          key={n.id}
                          className={cls('node-card', isActive && 'active', n.favorite && 'fav')}
                          data-protocol={n.protocol}
                          title={meta?.label}
                        >
                          <ProtocolBadge protocol={n.protocol} size="md" />
                          <div className="node-card-main">
                            <div className="node-card-title-row">
                              <div className="node-card-name" title={n.name}>
                                {n.name}
                              </div>
                              {isActive && (
                                <span className="badge badge-ok">
                                  <span className="status-dot pulse on" /> 当前连接
                                </span>
                              )}
                            </div>
                            <div className="node-card-addr">
                              <span className="mono">
                                {n.host}
                                <span className="addr-port">:{n.port}</span>
                              </span>
                              <CopyButton text={`${n.host}:${n.port}`} small className="node-mini-copy" title="复制地址" />
                            </div>
                            {isActive && (
                              <div className="node-active-strip">
                                <span className="status-dot pulse on" /> 正在通过此节点转发 · 本地端口 {proxy.port}
                              </div>
                            )}
                          </div>
                          <button
                            className={cls('star-btn', n.favorite && 'on')}
                            title={n.favorite ? '取消收藏' : '收藏节点'}
                            onClick={() => void toggleFavorite(n)}
                          >
                            <Star size={15} fill={n.favorite ? 'currentColor' : 'none'} />
                          </button>
                          <div className="node-latency">
                            <LatencyChip
                              ms={n.latencyMs}
                              error={n.latencyError}
                              loading={isTesting}
                              onClick={testingAll ? undefined : () => void testOne(n)}
                            />
                          </div>
                          <div className="node-card-actions">
                            <button
                              className={cls('btn btn-sm node-connect-btn', isActive ? 'btn-danger-soft' : 'btn-secondary')}
                              disabled={isBusy}
                              onClick={() => void toggleConnect(n)}
                            >
                              {isBusy ? <Loader2 size={13} className="spin" /> : isActive ? <Square size={13} /> : <Play size={13} />}
                              {isActive ? '断开' : '连接'}
                            </button>
                            <button className="btn btn-secondary btn-sm btn-icon" title="分享二维码" onClick={() => setShareId(n.id)}>
                              <QrCode size={14} />
                            </button>
                            <div className="node-menu-wrap">
                              <button
                                className={cls('btn btn-secondary btn-sm btn-icon', menuId === n.id && 'active')}
                                title="更多操作"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setMenuAbove(window.innerHeight - e.currentTarget.getBoundingClientRect().bottom < 245)
                                  setMenuId(menuId === n.id ? null : n.id)
                                }}
                              >
                                <MoreHorizontal size={15} />
                              </button>
                              {menuId === n.id && (
                                <div className={cls('node-menu', menuAbove && 'above')} onClick={(e) => e.stopPropagation()}>
                                  <button
                                    className="node-menu-item"
                                    onClick={async () => {
                                      setMenuId(null)
                                      if (await copyNodeLink(n)) app.notify('success', '分享链接已复制')
                                    }}
                                  >
                                    <Link2 size={14} /> 复制分享链接
                                  </button>
                                  <button
                                    className="node-menu-item"
                                    onClick={() => {
                                      setMenuId(null)
                                      setShareId(n.id)
                                    }}
                                  >
                                    <QrCode size={14} /> 二维码分享
                                  </button>
                                  <button
                                    className="node-menu-item"
                                    onClick={() => {
                                      setMenuId(null)
                                      if (isActive) {
                                        app.notify('warn', '节点连接中', '请先断开连接，再修改节点名称')
                                      } else {
                                        setEditId(n.id)
                                      }
                                    }}
                                  >
                                    <Pencil size={14} /> 重命名
                                  </button>
                                  <button className="node-menu-item" disabled={testingAll} onClick={() => void testOne(n)}>
                                    <Gauge size={14} /> 测试真实延迟
                                  </button>
                                  <div className="node-menu-sep" />
                                  <button
                                    className="node-menu-item danger"
                                    onClick={() => {
                                      setMenuId(null)
                                      setDeleteNode(n)
                                    }}
                                  >
                                    <Trash2 size={14} /> 删除节点
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </section>
            ))
          )}
        </>
      )}

      {importTab && <ImportModal initialTab={importTab} onClose={() => setImportTab(null)} />}
      {shareNode && <NodeShareModal node={shareNode} onClose={() => setShareId(null)} />}
      {editingNode && <RenameModal node={editingNode} onClose={() => setEditId(null)} />}
      {deleteNode && (
        <ConfirmDialog
          title="删除节点"
          danger
          confirmLabel="删除节点"
          message={
            <>
              确定要删除节点 <b>{deleteNode.name}</b> 吗？
              {deleteNode.source === 'deployed' && (
                <div className="confirm-hint">这是自建节点：删除后可在服务器页通过「重新部署」恢复，或修改部署协议。</div>
              )}
              {deleteNode.source === 'subscription' && <div className="confirm-hint">订阅节点将在下次刷新订阅时重新出现。</div>}
            </>
          }
          onClose={() => setDeleteNode(null)}
          onConfirm={async () => {
            try {
              await window.tianyao.nodes.remove(deleteNode.id)
              app.notify('success', '节点已删除', deleteNode.name)
            } catch (e: any) {
              app.notify('error', '删除失败', String(e?.message || e))
              throw e
            }
          }}
        />
      )}
      {deleteSub && (
        <ConfirmDialog
          title="删除订阅"
          danger
          confirmLabel="删除订阅及节点"
          message={
            <>
              确定要删除订阅 <b>{deleteSub.name}</b> 吗？由它导入的 {deleteSub.nodeCount} 个节点也会一并移除。
              <div className="confirm-hint">你可以随时通过订阅链接重新添加。</div>
            </>
          }
          onClose={() => setDeleteSub(null)}
          onConfirm={async () => {
            try {
              await window.tianyao.subscriptions.remove(deleteSub.id)
              app.notify('success', '订阅已删除', deleteSub.name)
            } catch (e: any) {
              app.notify('error', '删除失败', String(e?.message || e))
              throw e
            }
          }}
        />
      )}
    </div>
  )
}

async function copyNodeLink(n: ProxyNode): Promise<boolean> {
  return copyText(n.link)
}

function NodeShareModal({ node, onClose }: { node: ProxyNode; onClose: () => void }): JSX.Element {
  const app = useApp()
  const [qr, setQr] = useState('')
  const [busy, setBusy] = useState(false)
  const isActive = app.state.proxy.running && app.state.proxy.nodeId === node.id
  const meta = PROTOCOL_META[node.protocol]

  useEffect(() => {
    let alive = true
    window.tianyao.app
      .qr(node.link, 600)
      .then((url) => {
        if (alive) setQr(url)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [node.link])

  const toggle = async (): Promise<void> => {
    setBusy(true)
    if (isActive) {
      await app.disconnectProxy()
      app.notify('info', '已断开连接')
    } else {
      const ok = await app.connectNode(node.id)
      if (ok) app.notify('success', '已连接', node.name)
    }
    setBusy(false)
  }

  return (
    <Modal
      size="md"
      title={node.name}
      subtitle="扫码或复制分享链接，在任意兼容客户端中使用此节点"
      icon={<QrCode size={18} />}
      onClose={onClose}
      footer={
        <>
          <div className="deploy-foot-summary">
            <span className="status-dot on" /> {meta?.label} · {meta?.transport} · {node.host}:{node.port}
          </div>
          <button className="btn btn-ghost" onClick={onClose}>
            关闭
          </button>
          <button className={cls('btn', isActive ? 'btn-danger-soft' : 'btn-primary')} onClick={() => void toggle()} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin" /> : isActive ? <Square size={14} /> : <Play size={14} />}
            {isActive ? '断开连接' : '连接此节点'}
          </button>
        </>
      }
    >
      <div className="share-layout">
        <div className="qr-card">
          {qr ? <img src={qr} alt="节点二维码" className="qr-img" /> : <Loader2 size={26} className="spin" />}
          <div className="qr-caption">
            <QrCode size={13} /> 手机客户端扫码导入
          </div>
        </div>
        <div className="share-info">
          <div className="share-row">
            <ProtocolBadge protocol={node.protocol} size="md" withLabel />
            <span className="badge badge-muted">{meta?.transport}</span>
            <span className="badge badge-muted">{SOURCE_LABEL[node.source]}</span>
          </div>
          <div className="share-addr mono">
            {node.host}
            <span>:</span>
            {node.port}
          </div>
          <div className="share-latency">
            <LatencyChip ms={node.latencyMs} error={node.latencyError} />
            <span className="share-latency-note">{node.latencyAt ? `${timeAgo(node.latencyAt)}测速` : '尚未测速'}</span>
          </div>
          <div className="field">
            <span className="field-label">分享链接</span>
            <textarea
              className="textarea mono share-link"
              readOnly
              rows={5}
              value={node.link}
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>
          <div className="share-actions">
            <CopyButton text={node.link} label="复制分享链接" />
          </div>
          <div className="soft-note">
            <Copy size={14} />
            <div>导入到其他客户端时，请确保其内核版本支持对应协议（Hysteria2 需 UDP 放行，Trojan / Hysteria2 使用自签证书）。</div>
          </div>
        </div>
      </div>
    </Modal>
  )
}

function RenameModal({ node, onClose }: { node: ProxyNode; onClose: () => void }): JSX.Element {
  const app = useApp()
  const [name, setName] = useState(node.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    if (!name.trim()) {
      setError('节点名称不能为空')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await window.tianyao.nodes.update(node.id, { name: name.trim() })
      app.notify('success', '节点已重命名', name.trim())
      onClose()
    } catch (e: any) {
      setError(String(e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      size="sm"
      title="重命名节点"
      subtitle="新名称会同步写入分享链接"
      icon={<Pencil size={17} />}
      onClose={onClose}
      dismissable={!busy}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin" /> : <Check size={15} />} 保存名称
          </button>
        </>
      }
    >
      <div className="form-stack">
        {error && (
          <div className="banner banner-error">
            <WifiOff size={15} /> {error}
          </div>
        )}
        <label className="field">
          <span className="field-label">节点名称</span>
          <input
            className="input"
            value={name}
            maxLength={60}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void save()
            }}
          />
        </label>
        <div className="soft-note">
          <ListPlus size={14} />
          <div>收藏与延迟记录不会因重命名而丢失；正在连接的节点需断开后再修改。</div>
        </div>
      </div>
    </Modal>
  )
}
