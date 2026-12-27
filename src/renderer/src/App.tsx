import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { AlertTriangle, CheckCircle2, ChevronLeft, ScrollText, AudioLines, Info, RefreshCw, Search, Sparkles, X, XCircle } from 'lucide-react'
import { APP_NAME, APP_TAGLINE, MODE_META } from '@shared/constants'
import type { AppState, Bootstrap, LogEntry, ProxyMode, ProxyStats, Settings } from '@shared/types'
import { AppCtx, type AppCtxValue, type Intent, type PageId, type ToastKind } from './context'
import { cls } from './lib/format'
import { Logo } from './components/Logo'
import { CommandPalette } from './components/CommandPalette'
import { UpdateModal } from './components/UpdateModal'
import { WelcomeModal } from './components/WelcomeModal'
import { Dashboard } from './pages/Dashboard'
import { Servers } from './pages/Servers'
import { Nodes } from './pages/Nodes'
import { Logs } from './pages/Logs'
import { Settings as SettingsPage } from './pages/Settings'

const PAGE_KEY = 'tianyao.page'
const PAGES: { id: PageId; label: string }[] = [
  { id: 'dashboard', label: '概览' },
  { id: 'nodes', label: '代理节点' },
  { id: 'servers', label: '服务器' },
  { id: 'settings', label: '设置' },
  { id: 'logs', label: '运行日志' }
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
  const [navOpen, setNavOpen] = useState(true)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [updateOpen, setUpdateOpen] = useState(false)
  const [welcomeDismissed, setWelcomeDismissed] = useState(false)
  const [quiet, setQuiet] = useState(() => localStorage.getItem('tianyao.quiet') === 'true')
  const [systemQuiet, setSystemQuiet] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const reduced = systemQuiet || quiet
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setSystemQuiet(mq.matches)
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    document.body.dataset.accent = state?.settings.accent || 'aurora'
    localStorage.setItem('tianyao.quiet', String(quiet))
    document.body.classList.toggle('quiet', reduced)
  }, [quiet, reduced, state?.settings.accent])
  const [selectedId, setSelectedId] = useState<string>()
  useEffect(() => {
    if (state?.proxy.running && state.proxy.nodeId) setSelectedId(state.proxy.nodeId)
  }, [state?.proxy.running, state?.proxy.nodeId])
  const [history, setHistory] = useState<Map<string, { t: number; values: number[] }>>(new Map())
  useEffect(() => {
    setHistory((prev) => {
      const next = new Map<string, { t: number; values: number[] }>()
      for (const n of state?.nodes || []) {
        const old = prev.get(n.id)
        if (n.latencyMs != null && n.latencyAt && n.latencyAt !== old?.t)
          next.set(n.id, { t: n.latencyAt, values: [...(old?.values || []), n.latencyMs].slice(-24) })
        else if (old && n.latencyAt) next.set(n.id, old)
      }
      return next
    })
  }, [state?.nodes])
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
    offs.push(
      api.on('proxy:stats', (s) =>
        setStats((prev) => {
          // The core sends a rolling minute. Retain earlier samples locally for the longer ranges.
          const first = s.samples[0]?.t
          if (!s.running || !first || !prev.running || first > (prev.samples.at(-1)?.t ?? 0)) return s
          const prior = prev.samples.filter((x) => x.t >= s.at - 900000 && x.t < first)
          return { ...s, samples: [...prior, ...s.samples].slice(-900) }
        })
      )
    )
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
        const target = p.page === 'client' ? 'dashboard' : PAGES.find((x) => x.id === p?.page)?.id || 'settings'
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
        if (!document.querySelector('.modal-backdrop')) setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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
      notify('info', '已断开连接')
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
          notify('info', '已取消授权', enabled ? '未开启系统代理' : '请检查系统代理状态，必要时重新恢复')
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
          enabled ? '虚拟网卡已接管全部 TCP / UDP 流量，不识别系统代理的应用也会走天耀' : '已关闭虚拟网卡并切回本地混合端口，系统网络恢复直连'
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
    const id = state.proxy.running ? state.proxy.nodeId : selectedId || state.settings.lastNodeId
    const selected = state.nodes.find((n) => n.id === id) || state.nodes[0] || null
    return {
      selected,
      setSelectedId,
      history,
      state,
      boot,
      logs,
      stats,
      reduced,
      systemQuiet,
      setQuiet,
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
    selectedId,
    history,
    logs,
    stats,
    reduced,
    systemQuiet,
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
        <div className="boot-inner">
          <Logo size={80} />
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
              <span aria-hidden="true" className="signal">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>{' '}
              {booting ? '正在唤醒网络工作台…' : '正在加载…'}
            </div>
          )}
        </div>
      </div>
    )
  }

  const { proxy, settings, update } = state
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
      <div className="desktop" data-accent={settings.accent}>
        <header className="mast">
          <button
            className="wordmark"
            aria-expanded={navOpen}
            aria-controls="primary-nav"
            aria-label={navOpen ? '收起主导航' : '展开主导航'}
            title={navOpen ? '收起主导航' : '展开主导航'}
            onClick={() => setNavOpen((open) => !open)}
          >
            <Logo size={40} />
            {APP_NAME}
            <ChevronLeft className="nav-chevron" size={15} />
          </button>
          <nav id="primary-nav" aria-label="主导航" inert={!navOpen}>
            {PAGES.slice(0, 4).map((p) => (
              <button key={p.id} aria-current={page === p.id ? 'page' : undefined} onClick={() => navigate(p.id)}>
                {p.label}
              </button>
            ))}
          </nav>
          <div className="tools">
            {hasUpdate && (
              <button className="upgrade" onClick={openUpdateModal}>
                <Sparkles size={14} />
                {update.phase === 'ready' ? '安装更新' : update.phase === 'downloading' ? Math.round(update.progress || 0) + '%' : '更新'}
              </button>
            )}
            <button aria-current={page === 'logs' ? 'page' : undefined} onClick={() => navigate('logs')} title="运行日志" aria-label="运行日志">
              <ScrollText size={17} />
            </button>
            <button className="finder" onClick={() => setPaletteOpen(true)} title="打开命令面板">
              <Search size={15} />⌘ K
            </button>
          </div>
        </header>
        <main ref={contentRef} className="viewport" key={page}>
          <div className="workspace">{renderPage()}</div>
        </main>
        <footer className="ambient">
          <button className="version" onClick={openUpdateModal} title="打开应用更新">
            v{boot.appVersion} · 应用更新
          </button>
          <button onClick={() => navigate('dashboard')}>
            <i className={cls('lamp', proxy.running && 'online')} />
            {proxy.running ? proxy.mixedListen + ':' + proxy.port + ' · ' + MODE_META[proxy.mode].label : '代理未连接'}
          </button>
          <button aria-pressed={reduced} disabled={systemQuiet} onClick={() => setQuiet(!quiet)}>
            <AudioLines size={15} />
            {systemQuiet ? '跟随系统减弱动效' : reduced ? '恢复动效' : '减弱动效'}
          </button>
        </footer>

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
