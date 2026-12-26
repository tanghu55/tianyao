import { useEffect, useRef, type JSX } from 'react'
import { AlertTriangle, ArrowRight, CheckCircle2, Download, ExternalLink, Info, Loader2, Rocket, ShieldCheck, Sparkles } from 'lucide-react'
import { APP_NAME, APP_TAGLINE, RELEASES_URL } from '@shared/constants'
import { useApp } from '../context'
import { cls, fmtBytes } from '../lib/format'
import { Banner, Modal } from './ui'
import { Logo } from './Logo'

export function UpdateModal(props: { onClose: () => void }): JSX.Element {
  const app = useApp()
  const u = app.state.update
  const notesRef = useRef<HTMLPreElement>(null)
  const phase = u.phase
  const working = phase === 'checking' || phase === 'downloading' || phase === 'installing'
  const percent = Math.max(0, Math.min(100, Math.round(u.progress || 0)))
  const hasNew = phase === 'available' || phase === 'ready' || phase === 'downloading' || phase === 'installing'

  useEffect(() => {
    if (notesRef.current) notesRef.current.scrollTop = 0
  }, [u.latestVersion])

  const openRelease = (): void => {
    void window.tianyao.app
      .openExternal(u.htmlUrl || RELEASES_URL)
      .catch((e: any) => app.notify('error', '无法打开链接', String(e?.message || e)))
  }

  return (
    <Modal
      size="md"
      className="update-modal"
      title={hasNew ? `发现新版本 v${u.latestVersion}` : '应用更新'}
      subtitle={`${APP_NAME} 应用内更新 · 当前版本 v${u.currentVersion}`}
      icon={<Sparkles size={19} />}
      onClose={props.onClose}
      dismissable={phase !== 'installing'}
      footer={
        <>
          <div className="deploy-foot-summary">
            <ShieldCheck size={15} /> SHA-256 校验 · 失败自动回滚
          </div>
          <button className="btn btn-ghost" onClick={props.onClose} disabled={phase === 'installing'}>
            {phase === 'ready' ? '稍后安装' : '关闭'}
          </button>
          {phase === 'available' && (
            <button className="btn btn-primary" onClick={() => void app.downloadUpdate()} disabled={!u.canInstall}>
              <Download size={15} /> 下载更新{u.assetSize ? ` · ${fmtBytes(u.assetSize)}` : ''}
            </button>
          )}
          {phase === 'downloading' && (
            <button className="btn btn-primary" disabled>
              <Loader2 size={15} className="spin" /> 正在下载 {percent}%
            </button>
          )}
          {phase === 'ready' && (
            <button className="btn btn-primary" onClick={() => void app.installUpdate()} disabled={!u.canInstall}>
              <Rocket size={15} /> 立即安装并重启
            </button>
          )}
          {phase === 'installing' && (
            <button className="btn btn-primary" disabled>
              <Loader2 size={15} className="spin" /> 正在安装…
            </button>
          )}
          {(phase === 'idle' || phase === 'not-available' || phase === 'error') && (
            <button className="btn btn-primary" onClick={() => void app.checkUpdates(true)}>
              {phase === 'error' ? <Rocket size={15} /> : <Download size={15} />}
              {phase === 'error' ? '重新检查更新' : '检查更新'}
            </button>
          )}
          {phase === 'checking' && (
            <button className="btn btn-primary" disabled>
              <Loader2 size={15} className="spin" /> 正在检查…
            </button>
          )}
        </>
      }
    >
      <div className="update-modal-body">
        <div className="update-hero">
          <Logo size={46} glow />
          <div className="update-hero-text">
            <div className="update-hero-title">
              {u.latestVersion ? `v${u.currentVersion}` : APP_NAME}
              {hasNew && u.latestVersion && (
                <>
                  <ArrowRight size={16} />
                  <span className="grad-text">v{u.latestVersion}</span>
                </>
              )}
            </div>
            <div className="update-hero-sub">
              {phase === 'idle' && '点击「检查更新」向 GitHub Releases 查询最新版本。'}
              {phase === 'checking' && '正在连接 GitHub Releases 获取版本信息…'}
              {phase === 'available' && `新版本已发布${u.assetName ? ` · ${u.assetName}` : ''}，下载后可在应用内直接安装。`}
              {phase === 'not-available' && `你正在使用最新版本 v${u.currentVersion}，无需更新。`}
              {phase === 'downloading' && `正在下载 ${u.assetName || '安装包'}，请保持网络连接。`}
              {phase === 'ready' && '更新包已下载并通过校验，点击「立即安装并重启」完成升级。'}
              {phase === 'installing' && '正在替换应用并重新启动，请稍候…'}
              {phase === 'error' && '更新流程中断，请查看原因后重试。'}
            </div>
          </div>
        </div>

        {phase === 'downloading' && (
          <div className="update-progress">
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${Math.max(3, percent)}%` }} />
            </div>
            <div className="update-progress-meta">
              <span>{percent}%</span>
              <span className="mono">
                {fmtBytes(u.transferred)} / {fmtBytes(u.assetSize)}
              </span>
            </div>
          </div>
        )}

        {phase === 'error' && u.error && (
          <Banner tone="error" icon={<AlertTriangle size={16} />}>
            {u.error}
          </Banner>
        )}
        {phase === 'not-available' && (
          <Banner tone="success" icon={<CheckCircle2 size={16} />}>
            天耀 v{u.currentVersion} 已是最新版本。感谢你的关注！
          </Banner>
        )}
        {phase === 'ready' && (
          <Banner tone="success" icon={<CheckCircle2 size={16} />}>
            新版本已就绪。安装时应用会短暂退出并自动重新打开，当前代理连接会随之断开。
          </Banner>
        )}

        {hasNew && u.releaseNotes && (
          <div className="update-notes">
            <div className="update-notes-title">更新说明</div>
            <pre ref={notesRef}>{u.releaseNotes}</pre>
          </div>
        )}

        {!hasNew && phase !== 'error' && (
          <div className="soft-note">
            <Info size={15} />
            <div>
              {APP_NAME} · {APP_TAGLINE}。新版本由 GitHub Releases 发布，应用会下载与当前芯片架构匹配的安装包并校验 SHA-256 摘要。
            </div>
          </div>
        )}

        {!u.canInstall && (phase === 'available' || phase === 'ready' || phase === 'downloading') && (
          <Banner tone="warn" icon={<AlertTriangle size={16} />}>
            当前以开发模式或非打包方式运行，无法自动替换应用文件。请前往 GitHub Releases 下载正式安装包手动安装。
          </Banner>
        )}

        {(u.htmlUrl || hasNew) && (
          <div className="update-release-link">
            <button className="btn btn-ghost btn-sm" onClick={openRelease}>
              <ExternalLink size={14} /> 在 GitHub 查看发布说明
            </button>
            {u.publishedAt && <span className="update-published">发布于 {new Date(u.publishedAt).toLocaleDateString('zh-CN')}</span>}
          </div>
        )}
      </div>
    </Modal>
  )
}
