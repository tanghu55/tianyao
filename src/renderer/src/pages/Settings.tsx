import { useEffect, useRef, useState, type JSX } from 'react'
import {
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
import { ACCENTS, APP_TAGLINE, GITHUB_URL, RELEASES_URL } from '@shared/constants'
import type { AccentTheme, UpdatePhase, UpdateStatus } from '@shared/types'
import { useApp } from '../context'
import { cls, fmtBytes, fmtDateTime, timeAgo } from '../lib/format'
import { Banner, CopyButton, Switch } from '../components/ui'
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
      {working ? <Loader2 size={12} className="spin" /> : <span className={cls('status-dot', meta.tone === 'ok' && 'on', meta.tone === 'bad' && 'bad', meta.tone === 'warn' && 'warn', meta.tone === 'iris' && 'pulse on')} />}
      {meta.label}
    </span>
  )
}

export function Settings(): JSX.Element {
  const app = useApp()
  const { state, boot, intent } = app
  const { settings, update, proxy } = state
  const updateRef = useRef<HTMLDivElement>(null)
  const [port, setPort] = useState(String(settings.mixedPort))
  const [portBusy, setPortBusy] = useState(false)
  const [flash, setFlash] = useState(false)

  useEffect(() => {
    setPort(String(settings.mixedPort))
  }, [settings.mixedPort])

  useEffect(() => {
    if (intent?.type === 'open-update') {
      updateRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      setFlash(true)
      const t = setTimeout(() => setFlash(false), 1800)
      app.consumeIntent()
      return () => clearTimeout(t)
    }
  }, [intent])

  const savePort = async (): Promise<void> => {
    const n = Number(port)
    if (!Number.isInteger(n) || n < 1024 || n > 65535) {
      app.notify('warn', '端口无效', '本地混合代理端口需为 1024–65535 之间的整数')
      return
    }
    if (n === settings.mixedPort) return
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

  return (
    <div className="page settings-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">PREFERENCES · 偏好设置</div>
          <h1>偏好设置</h1>
          <p className="page-sub">调整本机代理端口、外观主题与更新策略，所有设置仅保存在这台 Mac 上。</p>
        </div>
      </div>

      <div className="settings-layout">
        <section className="card settings-card">
          <div className="settings-card-head">
            <span className="settings-card-icon tone-mint">
              <Settings2 size={17} />
            </span>
            <div>
              <div className="settings-card-title">通用与代理</div>
              <div className="settings-card-sub">本地代理端口的监听方式与应用运行行为</div>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-text">
              <div className="settings-row-title">本地混合代理端口</div>
              <div className="settings-row-desc">
                同时提供 HTTP 与 SOCKS5 代理，仅监听 127.0.0.1。当前端口 <code>127.0.0.1:{settings.mixedPort}</code>
                {proxy.running ? ' · 代理运行中，断开后可修改' : ''}。
              </div>
            </div>
            <div className="settings-row-control settings-port-control">
              <input
                className="input mono input-port"
                value={port}
                onChange={(e) => setPort(e.target.value.replace(/[^\d]/g, '').slice(0, 5))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void savePort()
                }}
                disabled={proxy.running || portBusy}
                inputMode="numeric"
              />
              <button className="btn btn-secondary" onClick={() => void savePort()} disabled={proxy.running || portBusy || String(settings.mixedPort) === port}>
                {portBusy ? <Loader2 size={14} className="spin" /> : null}
                保存
              </button>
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
            <span className="settings-card-icon tone-iris">
              <Palette size={17} />
            </span>
            <div>
              <div className="settings-card-title">外观主题</div>
              <div className="settings-card-sub">极光主题色会同步应用到按钮、图表、光球与背景光晕</div>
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
                      <span key={i} className="accent-swatch" style={{ background: c, boxShadow: `0 0 14px ${c}66` }} />
                    ))}
                  </span>
                  <span className="accent-name">{a.label}</span>
                  {active && <CheckCircle2 size={16} className="accent-check" />}
                </button>
              )
            })}
          </div>
        </section>

        <section ref={updateRef} className={cls('card settings-card update-settings-card', flash && 'flash')}>
          <div className="settings-card-head">
            <span className="settings-card-icon tone-amber">
              <CloudDownload size={17} />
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
              <Rocket size={16} />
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
              更新包通过 SHA-256 摘要校验完整性，替换应用前会验证新版本信息，失败时自动回滚到当前版本。支持自动更新需将天耀安装到「应用程序」目录。
            </div>
          </div>
        </section>

        <section className="card settings-card">
          <div className="settings-card-head">
            <span className="settings-card-icon tone-sky">
              <HardDrive size={17} />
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
              <button className="btn btn-secondary btn-sm" onClick={() => void window.tianyao.app.revealDataDir().catch((e: any) => app.notify('error', '无法打开目录', String(e?.message || e)))}>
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
              <button className="btn btn-secondary btn-sm" onClick={() => void window.tianyao.app.openLogsDir().catch((e: any) => app.notify('error', '无法打开目录', String(e?.message || e)))}>
                <FolderOpen size={14} /> 打开日志目录
              </button>
            </div>
          </div>
        </section>

        <section className="card settings-card about-card">
          <div className="about-glow" />
          <div className="about-main">
            <Logo size={54} glow />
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
    </div>
  )
}
