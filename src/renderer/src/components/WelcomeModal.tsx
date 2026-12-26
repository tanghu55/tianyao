import { useState, type JSX } from 'react'
import { ArrowRight, Cable, CloudDownload, Rocket, Server, ShieldCheck, Sparkles, Waypoints } from 'lucide-react'
import { APP_NAME, APP_TAGLINE } from '@shared/constants'
import { useApp } from '../context'
import { Modal } from './ui'
import { Logo } from './Logo'

const FEATURES: { icon: JSX.Element; title: string; desc: string; tone: string }[] = [
  {
    icon: <Server size={18} />,
    title: 'VPS 一键部署',
    desc: '填写 SSH 信息，自动上传内核、签发密钥证书、配置 systemd 与防火墙。',
    tone: 'tone-mint'
  },
  {
    icon: <Waypoints size={18} />,
    title: '五种协议同时上线',
    desc: 'VLESS Reality、VMess WS、Trojan、Shadowsocks 2022、Hysteria2 自由组合。',
    tone: 'tone-iris'
  },
  {
    icon: <Cable size={18} />,
    title: '内置代理客户端',
    desc: '本机混合代理端口、规则 / 全局 / 直连模式、实时流量与出口 IP 检测。',
    tone: 'tone-sky'
  },
  {
    icon: <CloudDownload size={18} />,
    title: '应用内自动更新',
    desc: '新版本发布到 GitHub，应用内下载、校验并自动替换重启。',
    tone: 'tone-amber'
  }
]

export function WelcomeModal(props: { onClose: () => void }): JSX.Element {
  const app = useApp()
  const [busy, setBusy] = useState(false)

  const finish = async (thenAdd: boolean): Promise<void> => {
    if (busy) return
    setBusy(true)
    await app.updateSettings({ onboarded: true })
    setBusy(false)
    props.onClose()
    if (thenAdd) app.openAddServer()
  }

  return (
    <Modal
      size="lg"
      className="welcome-modal"
      onClose={props.onClose}
      dismissable={!busy}
      footer={
        <>
          <div className="deploy-foot-summary">
            <ShieldCheck size={15} /> 所有凭据仅保存在本机，经 macOS 钥匙串加密
          </div>
          <button className="btn btn-ghost" onClick={() => void finish(false)} disabled={busy}>
            先浏览应用
          </button>
          <button className="btn btn-primary" onClick={() => void finish(true)} disabled={busy}>
            <Rocket size={15} /> 添加第一台 VPS
            <ArrowRight size={14} />
          </button>
        </>
      }
    >
      <div className="welcome">
        <div className="welcome-hero">
          <div className="welcome-glow" />
          <Logo size={72} glow />
          <div className="eyebrow welcome-eyebrow">
            <span className="eyebrow-dot" /> WELCOME TO {APP_NAME.toUpperCase()} · {APP_TAGLINE}
          </div>
          <h2>
            把一台 VPS，变成你的
            <span className="grad-text"> 专属网络工作台</span>
          </h2>
          <p>
            {APP_NAME} 把「服务器部署」与「本机代理客户端」装进同一个精致的 macOS 应用：连接 VPS、一键部署多协议节点、真实延迟测速、一键接管系统代理，全程无需手敲命令行。
          </p>
        </div>

        <div className="welcome-features">
          {FEATURES.map((f) => (
            <div className="welcome-feature" key={f.title}>
              <span className={`welcome-feature-icon ${f.tone}`}>{f.icon}</span>
              <div>
                <div className="welcome-feature-title">{f.title}</div>
                <div className="welcome-feature-desc">{f.desc}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="welcome-steps">
          <div className="welcome-step">
            <span className="welcome-step-num">1</span>
            <div>
              <b>连接 VPS</b>
              <span>在「VPS 服务器」页添加 SSH 凭据并测试连通性</span>
            </div>
          </div>
          <div className="welcome-step">
            <span className="welcome-step-num">2</span>
            <div>
              <b>一键部署</b>
              <span>选择要启用的协议与端口，实时查看每一步部署进度</span>
            </div>
          </div>
          <div className="welcome-step">
            <span className="welcome-step-num">3</span>
            <div>
              <b>测速并连接</b>
              <span>在「连接控制台」选择节点，一键开启本机或系统代理</span>
            </div>
          </div>
        </div>

        <div className="welcome-note">
          <Sparkles size={14} /> 没有 VPS？也可以直接导入已有的分享链接或订阅，立刻体验代理客户端。
        </div>
      </div>
    </Modal>
  )
}
