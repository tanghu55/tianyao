import { useEffect, useState, type JSX } from 'react'
import {
  Laptop,
  Globe2,
  Route,
  RadioTower,
  ArrowUpRight,
  AudioLines,
  ChevronDown,
  Check,
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Info,
  Loader2,
  Palette,
  RefreshCw,
  Rocket,
  Settings2,
  ShieldCheck,
  Sparkles
} from 'lucide-react'
import { Circuit } from '../components/Circuit'
import { MODE_META, ACCENTS, APP_TAGLINE, GITHUB_URL, RELEASES_URL } from '@shared/constants'
import type { ProxyMode, AccentTheme, UpdatePhase, UpdateStatus } from '@shared/types'
import { useApp } from '../context'
import { cls, fmtBytes, fmtDateTime, timeAgo } from '../lib/format'
import { Modal, Banner, CopyButton, Switch } from '../components/ui'
import { Logo } from '../components/Logo'

const PHASE_META: Record<UpdatePhase, { label: string; tone: 'ok' | 'bad' | 'warn' | 'neutral' | 'iris' }> = {
  idle: { label: '尚未检查', tone: 'neutral' },
  checking: { label: '正在检查更新', tone: 'warn' },
  available: { label: '发现新版本', tone: 'iris' },
  'not-available': { label: '已是最新版本', tone: 'ok' },
  downloading: { label: '正在下载', tone: 'warn' },
  ready: { label: '下载完成，可安装', tone: 'ok' },
  installing: { label: '正在安装并重启', tone: 'warn' },
  error: { label: '更新失败', tone: 'bad' }
}

function UpdatePhasePill(props: { update: UpdateStatus }): JSX.Element {
  const meta = PHASE_META[props.update.phase]
  const working = props.update.phase === 'checking' || props.update.phase === 'downloading' || props.update.phase === 'installing'
  return (
    <span className={cls('status-pill', `tone-${meta.tone}`)}>
      {working ? (
        <Loader2 size={12} className="spin" />
      ) : (
        <span
          className={cls(
            'status-dot',
            meta.tone === 'ok' && 'on',
            meta.tone === 'bad' && 'bad',
            meta.tone === 'warn' && 'warn',
            meta.tone === 'iris' && 'pulse on'
          )}
        />
      )}
      {meta.label}
    </span>
  )
}

export function Settings(): JSX.Element {
  const app = useApp()
  const { state, boot, intent } = app
  const { settings, update, proxy } = state
  const [port, setPort] = useState(String(settings.mixedPort))
  const [portBusy, setPortBusy] = useState(false)
  const [general, setGeneral] = useState(false)
  const [networkReady, setNetworkReady] = useState(Boolean(proxy.networkInstalled))
  useEffect(() => {
    setNetworkReady(Boolean(proxy.networkInstalled))
  }, [proxy.networkInstalled])
  useEffect(() => {
    const refresh = () => {
      void window.tianyao.bootstrap().then(data => setNetworkReady(Boolean(data.state.proxy.networkInstalled))).catch(() => {})
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  const [installingNetwork, setInstallingNetwork] = useState(false)
  const installNetwork = async () => {
    setInstallingNetwork(true)
    try {
      const outcome = await window.tianyao.proxy.installNetwork()
      if (outcome === 'cancelled') {
        app.notify('info', '已取消安装网络服务', '未安装网络服务，可随时再次点击安装')
        return
      }
      setNetworkReady(true)
      app.notify('success', '网络服务已安装', '现在可以开启系统代理或 TUN 网卡')
    } catch (e: any) {
      app.notify('error', '无法安装网络服务', e.message)
    } finally {
      setInstallingNetwork(false)
    }
  }
  const [changing, setChanging] = useState(false)

  useEffect(() => {
    setPort(String(settings.mixedPort))
  }, [settings.mixedPort])

  useEffect(() => {
    if (intent?.type === 'open-update') {
      app.openUpdateModal()
      app.consumeIntent()
    }
  }, [intent])

  const savePort = async (): Promise<void> => {
    const n = Number(port)
    if (!Number.isInteger(n) || n < 1024 || n > 65535) {
      app.notify('warn', '端口无效', '本地混合代理端口需为 1024–65535 之间的整数')
      return
    }
    if (portBusy || n === settings.mixedPort) return
    if (proxy.running) {
      app.notify('warn', '请先断开代理', '代理运行期间无法修改本地端口，断开后再试一次')
      return
    }
    setPortBusy(true)
    const ok = await app.updateSettings({ mixedPort: n })
    setPortBusy(false)
    if (ok) app.notify('success', '本地代理端口已更新', `之后将通过 127.0.0.1:${n} 提供代理服务`)
  }

  const openUrl = (url: string): void => {
    void window.tianyao.app.openExternal(url).catch((e: any) => app.notify('error', '无法打开链接', String(e?.message || e)))
  }

  const phase = update.phase
  const working = phase === 'checking' || phase === 'downloading' || phase === 'installing'
  const percent = Math.max(0, Math.min(100, Math.round(update.progress || 0)))

  const kind = proxy.tunActive ? 2 : proxy.systemProxyActive ? 1 : 0
  const labels = ['手动配置', '系统代理', 'TUN 网卡']
  const mode = proxy.running ? proxy.mode : settings.mode
  const node = app.selected
  const chooseKind = async (i: number) => {
    if (changing || i === kind || !proxy.running) return
    setChanging(true)
    try {
      if (i === 2 || (i === 0 && kind === 2)) await app.setTunMode(i === 2)
      else await app.setSystemProxy(i === 1)
    } finally {
      setChanging(false)
    }
  }
  const valid = Number(port) >= 1024 && Number(port) <= 65535
  const dns = mode === 'rule' ? '223.5.5.5 · 1.1.1.1' : mode === 'direct' ? '223.5.5.5' : '1.1.1.1'
  const option = (Icon: typeof Laptop, name: string, desc: string, control: React.ReactNode) => (
    <div className="optionRow">
      <div className="opTitle">
        <Icon size={17} strokeWidth={1.7} />
        <div>
          {name}
          <p>{desc}</p>
        </div>
      </div>
      {control}
    </div>
  )
  return (
    <div className="settingsDesk">
      <section className="configPreview">
        <div className="chipZone">
          <Circuit kind={kind} />
        </div>
        <div className="configName">
          <h1>{labels[kind]}</h1>
          <code>127.0.0.1:{proxy.running ? proxy.port : settings.mixedPort}</code>
        </div>
        <div className="policySample">
          <div className="between">
            <b>分流预览</b>
            <span>{MODE_META[mode].label}</span>
          </div>
          {['局域网', '常用国内域名', '其他网站'].map((text, i) => {
            const via = i > 0 && mode !== 'direct' && (i !== 1 || mode === 'global')
            return (
              <div className="pathSample" key={text}>
                <span>{text}</span>
                <div />
                <span className={via ? 'via' : ''}>
                  {via ? <RadioTower size={13} /> : <ArrowUpRight size={13} />}
                  <span className="ellipsis">{via ? (proxy.running ? node?.name : '代理节点') : '直连'}</span>
                </span>
              </div>
            )
          })}
        </div>
      </section>
      <section className="configEdit">
        <div className="between settingsTitle">
          <h1>设置</h1>
          <button className="bare" onClick={() => setGeneral(true)}>
            <Settings2 size={15} />
            通用与更新
          </button>
        </div>
        <div className="kindPicker">
          <div className="between">
            <h2>网络接管</h2>
            {networkReady ? (
              <span className="networkReady"><ShieldCheck size={14} />网络服务已安装</span>
            ) : (
              <button className="bare networkSetup" disabled={installingNetwork} onClick={installNetwork}>
                {installingNetwork ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                {installingNetwork ? '正在安装…' : '安装网络服务'}
              </button>
            )}
          </div>
          <div className="rail kindModes" style={{ '--index': kind } as React.CSSProperties}>
            {labels.map((name, i) => (
              <button key={name} disabled={!proxy.running || changing} aria-pressed={kind === i} onClick={() => chooseKind(i)}>
                {name}
              </button>
            ))}
          </div>
          <p>
            {!networkReady
              ? installingNetwork
                ? '请在系统弹窗中输入管理员密码授权一次，安装完成后即可开启系统代理或 TUN。'
                : '本地代理无需安装。系统代理和 TUN 只需在首次安装网络服务时授权一次。'
              : !proxy.running
              ? '连接节点后可切换接管方式，系统代理与 TUN 互斥。'
              : ['通过本机端口连接，不接管系统流量。', '支持系统代理的应用将使用本机端口。', '虚拟网卡接管系统流量，系统代理已关闭。'][kind]}
          </p>
        </div>
        {option(
          Laptop,
          '本机端口',
          proxy.running
            ? '断开连接后可修改'
            : !valid
              ? '请输入 1024 至 65535 之间的整数'
              : port !== String(settings.mixedPort)
                ? '按回车或点对勾保存'
                : '本地 HTTP / SOCKS 入口',
          <form
            className="portEdit"
            onSubmit={(e) => {
              e.preventDefault()
              void savePort()
            }}
          >
            <input
              aria-label="本机端口"
              value={port}
              aria-invalid={!valid}
              disabled={proxy.running || portBusy}
              onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setPort(String(settings.mixedPort))
              }}
              inputMode="numeric"
              maxLength={5}
            />
            <button
              type="submit"
              disabled={!valid || proxy.running || portBusy || Number(port) === settings.mixedPort}
              aria-label="保存端口"
              title="保存端口"
            >
              <Check size={15} />
            </button>
          </form>
        )}
        {option(
          Globe2,
          'DNS 解析',
          mode === 'rule' ? '常用国内域名本地解析，其余使用加密解析' : mode === 'global' ? '通过代理使用 DNS over HTTPS' : '使用本地 UDP 解析',
          <code>{dns}</code>
        )}
        {option(
          Route,
          '路由规则',
          mode === 'rule' ? '局域网和常用国内域名直连' : mode === 'global' ? '局域网直连，其余流量通过代理' : '所有流量直连',
          <div className="selectWrap">
            <select
              aria-label="路由规则"
              value={mode}
              disabled={changing}
              onChange={async (e) => {
                setChanging(true)
                try {
                  await app.setProxyMode(e.target.value as ProxyMode)
                } finally {
                  setChanging(false)
                }
              }}
            >
              {Object.entries(MODE_META).map(([id, m]) => (
                <option key={id} value={id}>
                  {m.label}
                </option>
              ))}
            </select>
            <ChevronDown size={13} />
          </div>
        )}
        {option(
          AudioLines,
          '减弱动效',
          app.systemQuiet ? '已跟随系统减弱动效' : '暂停粒子运动和数字滚动',
          <Switch label="减弱动效" checked={app.reduced} onChange={app.setQuiet} disabled={app.systemQuiet} />
        )}
      </section>
      {general && (
        <Modal title="通用与更新" size="xl" onClose={() => setGeneral(false)}>
          <div className="settings-layout">
            <section className="card settings-card">
              <div className="settings-card-head">
                <span className="settings-card-icon">
                  <Settings2 size={16} />
                </span>
                <div>
                  <div className="settings-card-title">通用</div>
                  <div className="settings-card-sub">启动与窗口行为</div>
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-text">
                  <div className="settings-row-title">登录时自动启动天耀</div>
                  <div className="settings-row-desc">开机登录 macOS 后自动在后台启动，并在菜单栏常驻。</div>
                </div>
                <div className="settings-row-control">
                  <Switch checked={settings.launchAtLogin} onChange={(v) => void app.updateSettings({ launchAtLogin: v })} />
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-text">
                  <div className="settings-row-title">关闭窗口时保留在菜单栏</div>
                  <div className="settings-row-desc">点击窗口关闭按钮时隐藏到菜单栏继续运行代理；关闭此项后关闭窗口将直接退出并断开代理。</div>
                </div>
                <div className="settings-row-control">
                  <Switch checked={settings.closeToTray} onChange={(v) => void app.updateSettings({ closeToTray: v })} />
                </div>
              </div>

              <div className="settings-row settings-row-last">
                <div className="settings-row-text">
                  <div className="settings-row-title">启动时自动检查更新</div>
                  <div className="settings-row-desc">每次启动后自动向 GitHub Releases 查询新版本，发现更新时在顶部提示。</div>
                </div>
                <div className="settings-row-control">
                  <Switch checked={settings.autoCheckUpdates} onChange={(v) => void app.updateSettings({ autoCheckUpdates: v })} />
                </div>
              </div>
            </section>

            <section className="card settings-card">
              <div className="settings-card-head">
                <span className="settings-card-icon">
                  <Palette size={16} />
                </span>
                <div>
                  <div className="settings-card-title">外观主题</div>
                  <div className="settings-card-sub">选择按钮、开关与流量曲线的强调色</div>
                </div>
              </div>
              <div className="accent-grid">
                {ACCENTS.map((a) => {
                  const active = settings.accent === a.id
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className={cls('accent-card', active && 'active')}
                      onClick={() => void app.updateSettings({ accent: a.id as AccentTheme })}
                    >
                      <span className="accent-swatches">
                        {a.colors.map((c, i) => (
                          <span key={i} className="accent-swatch" style={{ background: c }} />
                        ))}
                      </span>
                      <span className="accent-name">{a.label}</span>
                      {active && <CheckCircle2 size={16} className="accent-check" />}
                    </button>
                  )
                })}
              </div>
            </section>

            <section className="card settings-card update-settings-card">
              <div className="settings-card-head">
                <span className="settings-card-icon">
                  <CloudDownload size={16} />
                </span>
                <div>
                  <div className="settings-card-title">应用更新</div>
                  <div className="settings-card-sub">新版本发布在 GitHub Releases，应用内直接下载、校验并安装</div>
                </div>
                <UpdatePhasePill update={update} />
              </div>

              <div className="update-version-row">
                <div className="update-version-box">
                  <span className="update-version-label">当前版本</span>
                  <span className="update-version-value mono">v{update.currentVersion}</span>
                </div>
                <div className="update-version-arrow">
                  <Rocket size={15} />
                </div>
                <div className="update-version-box">
                  <span className="update-version-label">最新版本</span>
                  <span className={cls('update-version-value mono', phase === 'available' || phase === 'ready' ? 'is-new' : '')}>
                    {update.latestVersion ? `v${update.latestVersion}` : '—'}
                  </span>
                </div>
                <div className="update-checked-at">
                  {update.checkedAt ? `上次检查：${timeAgo(update.checkedAt)}` : '尚未检查'}
                  {update.publishedAt ? ` · 发布于 ${fmtDateTime(Date.parse(update.publishedAt))}` : ''}
                </div>
              </div>

              {phase === 'downloading' && (
                <div className="update-progress">
                  <div className="progress-bar">
                    <div className="progress-fill" style={{ width: `${Math.max(3, percent)}%` }} />
                  </div>
                  <div className="update-progress-meta">
                    <span>
                      正在下载 {update.assetName || '安装包'} · {percent}%
                    </span>
                    <span className="mono">
                      {fmtBytes(update.transferred)} / {fmtBytes(update.assetSize)}
                    </span>
                  </div>
                </div>
              )}

              {phase === 'error' && update.error && (
                <Banner tone="error" icon={<AlertTriangle size={16} />}>
                  {update.error}
                </Banner>
              )}
              {phase === 'not-available' && (
                <Banner tone="success" icon={<CheckCircle2 size={16} />}>
                  当前已是最新版本 v{update.currentVersion}，无需更新。
                </Banner>
              )}
              {phase === 'installing' && (
                <Banner tone="info" icon={<Loader2 size={16} className="spin" />}>
                  正在替换应用并重新启动天耀，安装过程中请勿退出应用。
                </Banner>
              )}
              {(phase === 'available' || phase === 'ready') && update.releaseNotes && (
                <div className="update-notes">
                  <div className="update-notes-title">v{update.latestVersion} 更新内容</div>
                  <pre>{update.releaseNotes}</pre>
                </div>
              )}

              <div className="update-actions">
                <button className="btn btn-secondary" onClick={() => void app.checkUpdates(true)} disabled={working}>
                  {phase === 'checking' ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                  检查更新
                </button>
                {phase === 'available' && (
                  <button className="btn btn-primary" onClick={() => void app.downloadUpdate()} disabled={!update.canInstall}>
                    <Download size={15} /> 下载新版本 {update.assetSize ? `(${fmtBytes(update.assetSize)})` : ''}
                  </button>
                )}
                {phase === 'ready' && (
                  <button className="btn btn-primary" onClick={() => void app.installUpdate()} disabled={!update.canInstall}>
                    <Rocket size={15} /> 立即安装并重启
                  </button>
                )}
                {update.htmlUrl && (
                  <button className="btn btn-ghost" onClick={() => openUrl(update.htmlUrl || RELEASES_URL)}>
                    <ExternalLink size={14} /> 查看发布页面
                  </button>
                )}
              </div>
              {!update.canInstall && (phase === 'available' || phase === 'ready' || phase === 'downloading') && (
                <div className="soft-note">
                  <Info size={15} />
                  <div>当前以开发模式或非打包方式运行，无法自动替换应用。安装更新请使用 GitHub Releases 中的正式安装包。</div>
                </div>
              )}
              <div className="soft-note">
                <ShieldCheck size={15} />
                <div>
                  安装前会核对版本号、应用签名和签名证书。证书与当前版本不一致时会停止安装。请将天耀安装到「应用程序」目录。
                </div>
              </div>
            </section>

            <section className="card settings-card">
              <div className="settings-card-head">
                <span className="settings-card-icon">
                  <HardDrive size={16} />
                </span>
                <div>
                  <div className="settings-card-title">数据与存储</div>
                  <div className="settings-card-sub">服务器凭据经 macOS 钥匙串加密后保存在本机数据目录</div>
                </div>
              </div>
              <div className="settings-row">
                <div className="settings-row-text">
                  <div className="settings-row-title">本机数据目录</div>
                  <div className="settings-row-desc mono settings-path" title={boot.dataDir}>
                    {boot.dataDir}
                  </div>
                </div>
                <div className="settings-row-control settings-row-btns">
                  <CopyButton text={boot.dataDir} small />
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      void window.tianyao.app.revealDataDir().catch((e: any) => app.notify('error', '无法打开目录', String(e?.message || e)))
                    }
                  >
                    <FolderOpen size={14} /> 在访达中显示
                  </button>
                </div>
              </div>
              <div className="settings-row settings-row-last">
                <div className="settings-row-text">
                  <div className="settings-row-title">应用运行日志目录</div>
                  <div className="settings-row-desc">日志同时保存在应用中，可随时导出为文本文件；该目录不会包含任何服务器密码或私钥。</div>
                </div>
                <div className="settings-row-control settings-row-btns">
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      void window.tianyao.app.openLogsDir().catch((e: any) => app.notify('error', '无法打开目录', String(e?.message || e)))
                    }
                  >
                    <FolderOpen size={14} /> 打开日志目录
                  </button>
                </div>
              </div>
            </section>

            <section className="card settings-card about-card">
              <div className="about-main">
                <Logo size={52} />
                <div>
                  <div className="about-title">
                    天耀 <span className="about-en">Tianyao</span>
                    <span className="badge badge-mint">v{boot.appVersion}</span>
                  </div>
                  <div className="about-tag">
                    <Sparkles size={13} /> {APP_TAGLINE}
                  </div>
                </div>
              </div>
              <div className="about-meta">
                <div className="kv">
                  <span>代理内核</span>
                  <b className="mono">{boot.singBoxVersion || 'sing-box'}</b>
                </div>
                <div className="kv">
                  <span>运行平台</span>
                  <b className="mono">
                    {boot.platform} · {boot.arch}
                  </b>
                </div>
                <div className="kv">
                  <span>运行模式</span>
                  <b>{boot.isPackaged ? '正式安装版' : '开发调试版'}</b>
                </div>
                <div className="kv">
                  <span>开源协议</span>
                  <b>MIT License</b>
                </div>
              </div>
              <div className="about-links">
                <button className="btn btn-secondary" onClick={() => openUrl(GITHUB_URL)}>
                  <ExternalLink size={14} /> GitHub 仓库
                </button>
                <button className="btn btn-secondary" onClick={() => openUrl(RELEASES_URL)}>
                  <ExternalLink size={14} /> 发布记录
                </button>
              </div>
            </section>
          </div>
        </Modal>
      )}
    </div>
  )
}
