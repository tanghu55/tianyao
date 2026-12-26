import { useEffect, useMemo, useState, type JSX } from 'react'
import {
  AlertTriangle,
  ArrowUpDown,
  Signal,
  Check,
  Copy,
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
import { Atlas, DisplayName, CityIcon, cityOf } from '../components/Location'

type SourceFilter = 'all' | NodeSource
const SOURCE_LABEL: Record<NodeSource, string> = { deployed: '自建', subscription: '订阅', imported: '导入' }

export function Nodes(): JSX.Element {
  const app = useApp()
  const { state, intent } = app
  const { nodes, subscriptions, proxy } = state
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
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('keydown', escape)
    }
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
      app.notify(
        ok > 0 ? 'success' : 'warn',
        `测速完成：${ok} / ${results.length} 个节点可用`,
        ok > 0 ? '延迟为经由节点访问目标网站的真实连通时间' : '请检查节点配置、端口放行或服务器状态'
      )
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

  const showSubsPanel =
    subscriptions.length > 0 && (sourceFilter === 'all' || sourceFilter === 'subscription') && !query.trim() && protoFilter === 'all'

  const sourceOptions: { value: SourceFilter; label: string }[] = [{ value: 'all', label: `全部 ${nodes.length}` }]
  for (const s of ['deployed', 'subscription', 'imported'] as NodeSource[]) {
    if (counts[s] > 0) sourceOptions.push({ value: s, label: `${SOURCE_LABEL[s]} ${counts[s]}` })
  }

  const [favorite, setFavorite] = useState(false)
  const [sort, setSort] = useState(false)
  const [filters, setFilters] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const { history, selected: current } = app
  const visible = filtered.filter((n) => !favorite || n.favorite)
  if (sort) visible.sort((a, b) => (a.latencyMs ?? Infinity) - (b.latencyMs ?? Infinity))
  const focus = visible.find((n) => n.id === hover) || (current && visible.includes(current) ? current : visible[0])
  const activeFilters = query.trim() || sourceFilter !== 'all' || protoFilter !== 'all'
  return (
    <div className="directory">
      <div className="geo">
        <div className="geoCopy">
          <div className="eyeline">
            <i className={cls('lamp', proxy.running ? 'online' : 'offline')} />
            {!focus ? '线路概览' : focus !== current ? '预览线路' : proxy.running && proxy.mode !== 'direct' ? '当前线路' : '候选线路'}
          </div>
          <h1 className="geoName">
            <DisplayName name={focus?.name || '代理节点'} />
          </h1>
          <div className="geoMeta">
            {focus ? (
              <>
                <b>
                  <Signal size={16} />
                  {focus.latencyMs != null ? focus.latencyMs + ' ms' : focus.latencyError ? '不可达' : '未测速'}
                </b>
                <span />
                {PROTOCOL_META[focus.protocol].label}
                {cityOf(focus.name) && (
                  <>
                    <span />
                    {cityOf(focus.name)?.code}
                  </>
                )}
              </>
            ) : nodes.length ? (
              '当前没有匹配的节点'
            ) : (
              '导入节点或订阅后即可查看线路'
            )}
          </div>
        </div>
        <Atlas
          nodes={visible}
          onPick={(n) => {
            const button = document.getElementById('node-' + n.id)
            button?.focus({ preventScroll: true })
            button?.scrollIntoView({ block: 'nearest', behavior: app.reduced ? 'instant' : 'smooth' })
          }}
          focus={focus}
          testing={testingAll}
          quiet={app.reduced}
        />
        <small className="geo-note">按名称绘制 · 位置仅供参考</small>
      </div>
      <div className="between nodebar">
        <div className="filters">
          {[false, true].map((f) => (
            <button key={String(f)} className="filter" aria-pressed={f === favorite} onClick={() => setFavorite(f)}>
              {f ? '收藏' : '全部节点'}
              <span>{f ? nodes.filter((n) => n.favorite).length : nodes.length}</span>
              {f === favorite && <b />}
            </button>
          ))}
        </div>
        <div className="nodeTools">
          <button className="bare" aria-pressed={filters || !!activeFilters} onClick={() => setFilters(!filters)}>
            <Search size={15} />
            筛选
          </button>
          <button className="bare" aria-pressed={sort} onClick={() => setSort(!sort)}>
            <ArrowUpDown size={15} />
            延迟优先
          </button>
          <button className="bare" onClick={() => setImportTab('links')}>
            <Plus size={16} />
            导入节点
          </button>
          <button className="pill light" disabled={!nodes.length || testingAll || !!testingIds.size} onClick={testAll}>
            {testingAll ? <Loader2 size={15} className="spin" /> : <Gauge size={16} />}
            {testingAll ? '测速中' : '全部测速'}
          </button>
        </div>
      </div>
      {filters && (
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
      )}
      {!!activeFilters && (
        <button
          className="bare"
          onClick={() => {
            setProtoFilter('all')
            setSourceFilter('all')
            setQuery('')
          }}
        >
          已筛选 {visible.length} 个节点 · 清除条件
        </button>
      )}
      <div className="routes">
        <div className="cols">
          <span>位置与地址</span>
          <span>协议</span>
          <span>延迟波动</span>
          <span>延迟</span>
          <span />
        </div>
        {visible.map((n) => {
          const isActive = proxy.running && n.id === proxy.nodeId
          const isTesting = testingAll || testingIds.has(n.id)
          const data = history.get(n.id)?.values || []
          return (
            <div
              key={n.id}
              className={cls('lineItem', n === current && 'selectedLine')}
              onMouseEnter={() => setHover(n.id)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(n.id)}
              onBlur={() => setHover(null)}
            >
              <button
                id={'node-' + n.id}
                className="city"
                title={n.name + ' · ' + n.host + ':' + n.port + ' · 查看分享信息'}
                onClick={() => setShareId(n.id)}
              >
                <span className="citytile">
                  <CityIcon name={n.name} />
                </span>
                <span className="citytext">
                  <b>
                    <span className="ellipsis">{n.name}</span>
                    {isActive && <Check size={14} />}
                  </b>
                  <small className="ellipsis">
                    {n.host}:{n.port}
                  </small>
                </span>
              </button>
              <div className="proto">
                {PROTOCOL_META[n.protocol].label}
                <small>{SOURCE_LABEL[n.source]}</small>
              </div>
              {data.length < 2 ? (
                <span className="waiting" title="最近测速时间，再次测速后显示延迟曲线">
                  {data.length ? timeAgo(n.latencyAt) : '暂无记录'}
                </span>
              ) : (
                <svg className="ping" viewBox="0 0 110 32" aria-label="最近测速记录">
                  <polyline
                    points={data.map((v, i) => [2 + (i * 106) / (data.length - 1), 29 - (v * 26) / Math.max(...data, 1)].join(',')).join(' ')}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                </svg>
              )}
              <button className="ms" title={n.latencyError || '测试延迟'} disabled={isTesting} onClick={() => testOne(n)}>
                {isTesting ? (
                  <Loader2 size={16} className="spin" />
                ) : n.latencyMs != null ? (
                  <>
                    <i className={cls('lamp', n.latencyMs < 450 && 'online')} />
                    {n.latencyMs}
                    <small>ms</small>
                  </>
                ) : (
                  <small>{n.latencyError ? '不可达' : '未测速'}</small>
                )}
              </button>
              <div className="rowTools">
                <button className="bare" disabled={!!connectingId} onClick={() => toggleConnect(n)}>
                  {connectingId === n.id ? <Loader2 size={15} className="spin" /> : isActive ? '断开' : '连接'}
                </button>
                <button
                  className="saveNode"
                  aria-pressed={!!n.favorite}
                  title={n.favorite ? '取消收藏' : '收藏节点'}
                  onClick={() => toggleFavorite(n)}
                >
                  <Star size={16} fill={n.favorite ? 'currentColor' : 'none'} />
                </button>
                <div className="node-menu-wrap">
                  <button
                    className={cls('bare', menuId === n.id && 'active')}
                    title="更多操作"
                    aria-label="更多操作"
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
        {!visible.length && (
          <EmptyState
            icon={<Rss size={22} />}
            title={!nodes.length ? '还没有节点' : favorite && !activeFilters ? '还没有收藏' : '没有匹配的节点'}
            desc={!nodes.length ? '导入分享链接或订阅，也可以在服务器页面部署。' : '试试其他筛选条件，或点击星标收藏节点。'}
          />
        )}
      </div>

      {showSubsPanel && !favorite && (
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
                <RefreshCw size={13} className={cls(refreshingSub === sub.id && 'spin')} /> 更新订阅
              </button>
              <button className="btn btn-danger-soft btn-sm btn-icon" title="删除订阅" onClick={() => setDeleteSub(sub)}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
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
            <textarea className="textarea mono share-link" readOnly rows={5} value={node.link} onFocus={(e) => e.currentTarget.select()} />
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
