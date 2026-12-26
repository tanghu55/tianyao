import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import {
  AlertTriangle,
  Cable,
  CheckCircle2,
  ExternalLink,
  Info,
  LayoutDashboard,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ScrollText,
  Search,
  Server,
  Settings2,
  Sparkles,
  Waypoints,
  X,
  XCircle
} from 'lucide-react'
import { APP_NAME, APP_TAGLINE, GITHUB_URL, MODE_META } from '@shared/constants'
import type { AppState, Bootstrap, LogEntry, ProxyMode, ProxyStats, Settings } from '@shared/types'
import { AppCtx, type AppCtxValue, type Intent, type PageId, type ToastKind } from './context'
import { cls, fmtElapsed } from './lib/format'
import { Logo } from './components/Logo'
import { CommandPalette } from './components/CommandPalette'
import { UpdateModal } from './components/UpdateModal'
import { WelcomeModal } from './components/WelcomeModal'
import { Dashboard } from './pages/Dashboard'
import { Servers } from './pages/Servers'
import { Nodes } from './pages/Nodes'
import { Client } from './pages/Client'
import { Logs } from './pages/Logs'
import { Settings as SettingsPage } from './pages/Settings'

const PAGE_KEY = 'tianyao.page'
const PAGES: { id: PageId; label: string; icon: JSX.Element }[] = [
  { id: 'dashboard', label: '仪表盘', icon: <LayoutDashboard size={17} /> },
  { id: 'servers', label: 'VPS 服务器', icon: <Server size={17} /> },
  { id: 'nodes', label: '代理节点', icon: <Waypoints size={17} /> },
  { id: 'client', label: '连接控制台', icon: <Cable size={17} /> },
  { id: 'logs', label: '运行日志', icon: <ScrollText size={17} /> },
  { id: 'settings', label: '设置', icon: <Settings2 size={17} /> }
]

const EMPTY_STATS: ProxyStats = { at: 0, up: 0, down: 0, upTotal: 0, downTotal: 0, connections: [], samples: [], running: false }

interface Toast {
  id: number
  kind: ToastKind
  title: string
  message?: string
}

const TOAST_ICON: Record<ToastKind, JSX.Element> = {
  success: <CheckCircle2 size={18} />,
  error: <XCircle size={18} />,
  info: <Info size={18} />,
  warn: <AlertTriangle size={18} />
}

function errMsg(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message?: string }).message || e)
  return String(e)
}

function readInitialPage(): PageId {
  try {
    const saved = localStorage.getItem(PAGE_KEY)
    if (saved && PAGES.some((p) => p.id === saved)) return saved as PageId
  } catch {
    // ignore
  }
  return 'dashboard'
}

export function App(): JSX.Element {
  const [boot, setBoot] = useState<Bootstrap | null>(null)
  const [state, setState] = useState<AppState | null>(null)
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [stats, setStats] = useState<ProxyStats>(EMPTY_STATS)
  const [bootError, setBootError] = useState<string | null>(null)
  const [booting, setBooting] = useState(true)
  const [page, setPage] = useState<PageId>(readInitialPage)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [intent, setIntent] = useState<Intent>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [updateOpen, setUpdateOpen] = useState(false)
  const [welcomeDismissed, setWelcomeDismissed] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('tianyao.sidebar') === 'collapsed'
    } catch {
      return false
    }
  })
  const prevPhaseRef = useRef<string>('idle')
  const toastSeq = useRef(0)
  const contentRef = useRef<HTMLElement>(null)

  /* ------------------------------ Toasts ------------------------------ */

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const notify = useCallback(
    (kind: ToastKind, title: string, message?: string) => {
      const id = ++toastSeq.current
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, message }])
      window.setTimeout(() => dismissToast(id), kind === 'error' ? 6200 : 4600)
    },
    [dismissToast]
  )

  /* ------------------------------ Boot & events ------------------------------ */

  const load = useCallback(async () => {
    if (!window.tianyao) {
      setBootError('未检测到桌面端运行环境，请通过天耀桌面应用打开。')
      setBooting(false)
      return
    }
    setBooting(true)
    setBootError(null)
    try {
      const b = await window.tianyao.bootstrap()
      prevPhaseRef.current = b.state.update.phase
      setBoot(b)
      setState(b.state)
      setLogs(b.logs || [])
      setBooting(false)
    } catch (e) {
      setBootError(errMsg(e))
      setBooting(false)
    }
  }, [])

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((current) => {
      const next = !current
      try {
        localStorage.setItem('tianyao.sidebar', next ? 'collapsed' : 'expanded')
      } catch {
        // ignore
      }
      return next
    })
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!window.tianyao) return
    const api = window.tianyao
    const offs: (() => void)[] = []
    offs.push(api.on('state:changed', (next) => setState(next)))
    offs.push(
      api.on('logs:entry', (entry) => {
        setLogs((prev) => {
          const next = [...prev, entry]
          if (next.length > 1200) next.splice(0, next.length - 1200)
          return next
        })
      })
    )
    offs.push(api.on('logs:cleared', () => setLogs([])))
    offs.push(api.on('proxy:stats', (s) => setStats(s)))
    offs.push(
      api.on('update:status', (u) => {
        const prev = prevPhaseRef.current
        prevPhaseRef.current = u.phase
        setState((s) => (s ? { ...s, update: u } : s))
        if (u.phase === 'available' && prev !== 'available' && prev !== 'ready') {
          notify('info', `发现新版本 v${u.latestVersion}`, '点击顶部「更新」提示查看更新内容')
        } else if (u.phase === 'ready' && prev !== 'ready' && prev !== 'installing') {
          notify('success', '新版本已下载完成', '点击顶部提示立即安装并重启')
        }
      })
    )
    offs.push(
      api.on('nav:open', (payload) => {
        const p = payload as { page?: string; focus?: string }
        const target = PAGES.find((x) => x.id === p?.page)?.id || 'settings'
        setPage(target)
        try {
          localStorage.setItem(PAGE_KEY, target)
        } catch {
          // ignore
        }
        if (p?.focus === 'update') setIntent({ type: 'open-update', nonce: Date.now() })
      })
    )
    return () => offs.forEach((off) => off())
  }, [notify])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleSidebar])

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0
  }, [page])

  /* ------------------------------ Navigation ------------------------------ */

  const navigate = useCallback((next: PageId) => {
    setPage(next)
    try {
      localStorage.setItem(PAGE_KEY, next)
    } catch {
      // ignore
    }
  }, [])

  const consumeIntent = useCallback(() => setIntent(null), [])

  const openAddServer = useCallback(() => {
    navigate('servers')
    setIntent({ type: 'add-server', nonce: Date.now() })
  }, [navigate])

  const openImportNodes = useCallback(() => {
    navigate('nodes')
    setIntent({ type: 'import-nodes', nonce: Date.now() })
  }, [navigate])

  const openUpdateModal = useCallback(() => setUpdateOpen(true), [])

  /* ------------------------------ Actions ------------------------------ */

  const updateSettings = useCallback(
    async (patch: Partial<Settings>): Promise<boolean> => {
      try {
        const s = await window.tianyao.settings.update(patch)
        setState((prev) => (prev ? { ...prev, settings: s } : prev))
        return true
      } catch (e) {
        notify('error', '保存设置失败', errMsg(e))
        return false
      }
    },
    [notify]
  )

  const connectNode = useCallback(
    async (nodeId: string, opts?: { mode?: ProxyMode; port?: number }): Promise<boolean> => {
      try {
        await window.tianyao.proxy.connect(nodeId, opts)
        return true
      } catch (e) {
        notify('error', '连接失败', errMsg(e))
        return false
      }
    },
    [notify]
  )

  const disconnectProxy = useCallback(async (): Promise<void> => {
    try {
      await window.tianyao.proxy.disconnect()
    } catch (e) {
      notify('error', '断开失败', errMsg(e))
    }
  }, [notify])

  const setProxyMode = useCallback(
    async (mode: ProxyMode): Promise<void> => {
      try {
        await window.tianyao.proxy.setMode(mode)
        notify('info', `已切换为${MODE_META[mode].label}`, MODE_META[mode].desc)
      } catch (e) {
        notify('error', '切换路由模式失败', errMsg(e))
      }
    },
    [notify]
  )

  const setSystemProxy = useCallback(
    async (enabled: boolean): Promise<void> => {
      try {
        await window.tianyao.proxy.setSystemProxy(enabled)
        notify(
          'success',
          enabled ? '系统代理已开启' : '系统代理已恢复',
          enabled ? 'macOS 的 HTTP / HTTPS / SOCKS 流量已指向本机代理端口' : '已还原 macOS 原始网络代理设置'
        )
      } catch (e) {
        const m = errMsg(e)
        if (/cancel|取消|User canceled|-128/i.test(m)) {
          notify('info', '已取消授权', '未修改 macOS 系统代理设置')
        } else {
          notify('error', enabled ? '开启系统代理失败' : '恢复系统代理失败', m)
        }
      }
    },
    [notify]
  )

  const setTunMode = useCallback(
    async (enabled: boolean): Promise<void> => {
      try {
        await window.tianyao.proxy.setTunMode(enabled)
        notify(
          'success',
          enabled ? 'TUN 模式已开启' : 'TUN 模式已关闭',
          enabled
            ? '虚拟网卡已接管全部 TCP / UDP 流量，不识别系统代理的应用也会走天耀'
            : '已关闭虚拟网卡并切回本地混合端口，系统网络恢复直连'
        )
      } catch (e) {
        const m = errMsg(e)
        if (/cancel|取消|User canceled|-128/i.test(m)) {
          notify('info', '已取消管理员授权', '未开启 TUN 模式，代理保持普通连接')
        } else {
          notify('error', enabled ? '开启 TUN 模式失败' : '关闭 TUN 模式失败', m)
        }
      }
    },
    [notify]
  )

  const checkUpdates = useCallback(
    async (manual = false): Promise<void> => {
      try {
        const st = await window.tianyao.updates.check(manual)
        prevPhaseRef.current = st.phase
        setState((prev) => (prev ? { ...prev, update: st } : prev))
        if (manual) {
          if (st.phase === 'not-available') notify('success', '已是最新版本', `当前版本 v${st.currentVersion}`)
          else if (st.phase === 'error') notify('error', '检查更新失败', st.error || '无法连接到 GitHub Releases')
          else if (st.phase === 'available' && prevPhaseRef.current === 'available') {
            notify('info', `发现新版本 v${st.latestVersion}`, '点击顶部「更新」提示或在设置中下载')
          }
        }
      } catch (e) {
        if (manual) notify('error', '检查更新失败', errMsg(e))
      }
    },
    [notify]
  )

  const downloadUpdate = useCallback(async (): Promise<void> => {
    try {
      await window.tianyao.updates.download()
    } catch (e) {
      notify('error', '下载更新失败', errMsg(e))
    }
  }, [notify])

  const installUpdate = useCallback(async (): Promise<void> => {
    try {
      await window.tianyao.updates.install()
    } catch (e) {
      notify('error', '安装更新失败', errMsg(e))
    }
  }, [notify])

  /* ------------------------------ Context ------------------------------ */

  const ctxValue = useMemo<AppCtxValue | null>(() => {
    if (!boot || !state) return null
    return {
      state,
      boot,
      logs,
      stats,
      notify,
      navigate,
      intent,
      consumeIntent,
      openAddServer,
      openImportNodes,
      openUpdateModal,
      connectNode,
      disconnectProxy,
      setProxyMode,
      setSystemProxy,
      setTunMode,
      updateSettings,
      checkUpdates,
      downloadUpdate,
      installUpdate
    }
  }, [
    boot,
    state,
    logs,
    stats,
    notify,
    navigate,
    intent,
    consumeIntent,
    openAddServer,
    openImportNodes,
    openUpdateModal,
    connectNode,
    disconnectProxy,
    setProxyMode,
    setSystemProxy,
    setTunMode,
    updateSettings,
    checkUpdates,
    downloadUpdate,
    installUpdate
  ])

  /* ------------------------------ Boot screens ------------------------------ */

  if (bootError || !ctxValue || !boot || !state) {
    return (
      <div className="boot-screen">
        <div className="ambient">
          <div className="ambient-blob blob-1" />
          <div className="ambient-blob blob-2" />
          <div className="ambient-blob blob-3" />
          <div className="ambient-grid" />
        </div>
        <div className="boot-inner">
          <Logo size={84} glow />
          <div className="boot-brand">{APP_NAME}</div>
          <div className="boot-tag">{APP_TAGLINE}</div>
          {bootError ? (
            <div className="boot-error">
              <AlertTriangle size={16} />
              <span>{bootError}</span>
              <button className="btn btn-primary" onClick={() => void load()}>
                <RefreshCw size={14} /> 重试
              </button>
            </div>
          ) : (
            <div className="boot-loading">
              <span aria-hidden="true" className="signal"><i /><i /><i /><i /><i /></span> {booting ? '正在唤醒网络工作台…' : '正在加载…'}
            </div>
          )}
        </div>
      </div>
    )
  }

  const { proxy, servers, nodes, settings, update } = state
  const pageMeta = PAGES.find((p) => p.id === page) || PAGES[0]
  const hasUpdate = update.phase === 'available' || update.phase === 'ready' || update.phase === 'downloading' || update.phase === 'installing'
  const showWelcome = !settings.onboarded && !welcomeDismissed

  const renderPage = (): JSX.Element => {
    switch (page) {
      case 'dashboard':
        return <Dashboard />
      case 'servers':
        return <Servers />
      case 'nodes':
        return <Nodes />
      case 'client':
        return <Client />
      case 'logs':
        return <Logs />
      case 'settings':
        return <SettingsPage />
      default:
        return <Dashboard />
    }
  }

  return (
    <AppCtx.Provider value={ctxValue}>
      <div className={cls('app-shell', sidebarCollapsed && 'sidebar-collapsed')} data-accent={settings.accent}>
        <div className="ambient">
          <div className="ambient-blob blob-1" />
          <div className="ambient-blob blob-2" />
          <div className="ambient-blob blob-3" />
          <div className="ambient-grid" />
        </div>

        <aside className="sidebar">
          <div className="sidebar-drag" />
          <div className="brand">
            <Logo size={38} glow />
            <div className="brand-text">
              <div className="brand-name">{APP_NAME}</div>
              <div className="brand-sub">TIANYAO</div>
            </div>
          </div>

          <nav className="nav" aria-label="主导航">
            <div className="nav-section-label">工作台</div>
            {PAGES.slice(0, 4).map((p) => (
              <button
                key={p.id}
                type="button"
                className={cls('nav-item', page === p.id && 'active')}
                onClick={() => navigate(p.id)}
                title={p.label}
              >
                <span className="nav-icon">{p.icon}</span>
                <span className="nav-label">{p.label}</span>
                {p.id === 'servers' && servers.length > 0 && <span className="nav-badge">{servers.length}</span>}
                {p.id === 'nodes' && nodes.length > 0 && <span className="nav-badge">{nodes.length}</span>}
                {p.id === 'client' && proxy.running && (
                  <span className="nav-live">
                    <span className="status-dot pulse on" /> 运行中
                  </span>
                )}
              </button>
            ))}
            <div className="nav-section-label nav-section-gap">系统</div>
            {PAGES.slice(4).map((p) => (
              <button
                key={p.id}
                type="button"
                className={cls('nav-item', page === p.id && 'active')}
                onClick={() => navigate(p.id)}
                title={p.label}
              >
                <span className="nav-icon">{p.icon}</span>
                <span className="nav-label">{p.label}</span>
                {p.id === 'logs' && logs.some((l) => l.level === 'error') && <span className="nav-badge nav-badge-alert">!</span>}
              </button>
            ))}
          </nav>

        </aside>
          <div className="sidebar-foot">
            <button type="button" className={cls('side-status', proxy.running && 'on')} onClick={() => navigate('client')} title="打开连接控制台">
              <div className="side-status-top">
                <span className={cls('status-dot', proxy.running && 'pulse on')} />
                <span className="side-status-title">{proxy.running ? '代理运行中' : '代理未连接'}</span>
                {proxy.running && proxy.startedAt && <span className="side-status-time mono">{fmtElapsed(proxy.startedAt)}</span>}
              </div>
              <div className="side-status-node">{proxy.running ? nodes.find((n) => n.id === proxy.nodeId)?.name || proxy.nodeName || '代理节点' : nodes.length > 0 ? `已就绪 ${nodes.length} 个节点` : '暂无可用节点'}</div>
              <div className="side-status-port mono">{proxy.running ? `127.0.0.1:${proxy.port} · ${MODE_META[proxy.mode].label}` : '点击前往连接控制台'}</div>
            </button>
            <div className="side-meta">
              <span className="side-version mono">v{boot.appVersion}</span>
              <button
                type="button"
                className="side-link"
                title="打开 GitHub 仓库"
                onClick={() => void window.tianyao.app.openExternal(GITHUB_URL).catch((e: any) => notify('error', '无法打开链接', errMsg(e)))}
              >
                <ExternalLink size={13} /> GitHub
              </button>
            </div>
          </div>

        <div className="main">
          <header className="topbar">
            <div className="topbar-left">
              <button
                type="button"
                className="sidebar-toggle"
                onClick={toggleSidebar}
                title={sidebarCollapsed ? '展开导航文字' : '收起导航文字'}
                aria-label={sidebarCollapsed ? '展开导航文字' : '收起导航文字'}
                aria-expanded={!sidebarCollapsed}
              >
                {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
              </button>
              <span className="topbar-crumb">
                <span className="topbar-root">{APP_NAME}</span>
                <span className="topbar-sep">/</span>
                <span className="topbar-page">{pageMeta.label}</span>
              </span>
              <span className="workspace-state"><span className="workspace-state-dot" /> 工作台在线</span>
            </div>
            <div className="topbar-right">
              {hasUpdate && (
                <button type="button" className={cls('top-pill', 'update-pill', (update.phase === 'available' || update.phase === 'ready') && 'on')} onClick={openUpdateModal} title="查看应用更新">
                  {update.phase === 'downloading' || update.phase === 'installing' ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                  {update.phase === 'available' && `新版本 v${update.latestVersion} 可更新`}
                  {update.phase === 'downloading' && `正在下载更新 ${Math.round(update.progress || 0)}%`}
                  {update.phase === 'ready' && '更新已就绪 · 重启安装'}
                  {update.phase === 'installing' && '正在安装更新…'}
                </button>
              )}
              <button type="button" className={cls('top-pill', proxy.running && 'on')} onClick={() => navigate('client')} title="打开连接控制台">
                <span className={cls('status-dot', proxy.running && 'pulse on')} />
                {proxy.running ? `${nodes.find((n) => n.id === proxy.nodeId)?.name || '代理运行中'}` : '未连接'}
              </button>
              <button type="button" className="palette-trigger" onClick={() => setPaletteOpen(true)} title="打开命令面板">
                <Search size={14} />
                <span>搜索或执行命令</span>
                <kbd className="kbd">⌘K</kbd>
              </button>
            </div>
          </header>

          <main className="content" ref={contentRef} key={page}>
            {renderPage()}
          </main>
        </div>

        <div className="toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={cls('toast', `toast-${t.kind}`)} role="status">
              <span className="toast-icon">{TOAST_ICON[t.kind]}</span>
              <div className="toast-body">
                <div className="toast-title">{t.title}</div>
                {t.message && <div className="toast-msg">{t.message}</div>}
              </div>
              <button type="button" className="toast-close" onClick={() => dismissToast(t.id)} aria-label="关闭提示">
                <X size={14} />
              </button>
            </div>
          ))}
        </div>

        {showWelcome && <WelcomeModal onClose={() => setWelcomeDismissed(true)} />}
        {updateOpen && <UpdateModal onClose={() => setUpdateOpen(false)} />}
        {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} />}
      </div>
    </AppCtx.Provider>
  )
}
