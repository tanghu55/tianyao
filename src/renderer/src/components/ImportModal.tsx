import { useState, type JSX } from 'react'
import { CheckCircle2, Download, Link2, ListPlus, Loader2, Rss, XCircle } from 'lucide-react'
import type { ImportResult } from '@shared/types'
import { useApp } from '../context'
import { Banner, Modal, Segmented } from './ui'

type Tab = 'links' | 'subscription'

export function ImportModal(props: { initialTab?: Tab; onClose: () => void }): JSX.Element {
  const app = useApp()
  const [tab, setTab] = useState<Tab>(props.initialTab || 'links')
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [subName, setSubName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)

  const importLinks = async (): Promise<void> => {
    if (!text.trim()) {
      setError('请粘贴至少一条节点分享链接')
      return
    }
    setError(null)
    setResult(null)
    setBusy(true)
    try {
      const res = await window.tianyao.nodes.importText(text)
      setResult(res)
      if (res.added > 0) {
        app.notify('success', `已导入 ${res.added} 个节点`, res.skipped ? `跳过 ${res.skipped} 个重复节点` : undefined)
      } else {
        app.notify('info', '没有新增节点', res.skipped ? '链接对应的节点已存在' : '请检查链接格式')
      }
    } catch (e: any) {
      setError(String(e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  const addSub = async (): Promise<void> => {
    if (!url.trim()) {
      setError('请填写订阅链接')
      return
    }
    setError(null)
    setBusy(true)
    try {
      const sub = await window.tianyao.subscriptions.add(url.trim(), subName.trim() || undefined)
      app.notify('success', '订阅已添加', `${sub.name} · 共 ${sub.nodeCount} 个节点`)
      props.onClose()
    } catch (e: any) {
      setError(String(e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      size="lg"
      title="导入节点与订阅"
      subtitle="支持 vless://、vmess://、trojan://、ss://、hy2:// 分享链接，以及 Base64、Clash YAML、sing-box JSON 订阅内容"
      icon={<Download size={19} />}
      onClose={props.onClose}
      dismissable={!busy}
      footer={
        tab === 'links' ? (
          <>
            <div className="deploy-foot-summary">
              <ListPlus size={15} /> 每行一条链接，自动去重并解析节点名称
            </div>
            <button className="btn btn-ghost" onClick={props.onClose} disabled={busy}>
              {result?.added ? '完成' : '取消'}
            </button>
            <button className="btn btn-primary" onClick={() => void importLinks()} disabled={busy || !text.trim()}>
              {busy ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
              导入节点
            </button>
          </>
        ) : (
          <>
            <div className="deploy-foot-summary">
              <Rss size={15} /> 刷新订阅时会保留节点的收藏与测速记录
            </div>
            <button className="btn btn-ghost" onClick={props.onClose} disabled={busy}>
              取消
            </button>
            <button className="btn btn-primary" onClick={() => void addSub()} disabled={busy || !url.trim()}>
              {busy ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />}
              拉取并添加订阅
            </button>
          </>
        )
      }
    >
      <div className="form-stack">
        <Segmented<Tab>
          value={tab}
          onChange={(v) => {
            setTab(v)
            setError(null)
          }}
          options={[
            { value: 'links', label: '粘贴分享链接' },
            { value: 'subscription', label: '订阅链接' }
          ]}
        />
        {error && <Banner tone="error">{error}</Banner>}

        {tab === 'links' ? (
          <>
            <label className="field">
              <span className="field-label">节点分享链接</span>
              <textarea
                className="textarea mono import-textarea"
                rows={8}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={'vless://uuid@host:443?security=reality&sni=www.apple.com&pbk=...&sid=...#节点名称\nhy2://password@host:8443?sni=www.apple.com&insecure=1#Hysteria2 节点\nss://...@host:8388#SS 节点\n（也可以直接粘贴整段 Base64 订阅内容、Clash YAML 或 sing-box JSON 配置）'}
                spellCheck={false}
              />
              <span className="field-hint">从其他客户端复制的分享链接可直接粘贴；整段 Base64 订阅内容、Clash YAML 或 sing-box JSON 订阅配置也会自动识别。</span>
            </label>
            {result && (
              <div className="import-result">
                <div className="import-result-stats">
                  <div className="import-stat ok">
                    <CheckCircle2 size={16} />
                    <b>{result.added}</b>
                    <span>新增节点</span>
                  </div>
                  <div className="import-stat muted">
                    <ListPlus size={16} />
                    <b>{result.skipped}</b>
                    <span>已存在跳过</span>
                  </div>
                  <div className="import-stat bad">
                    <XCircle size={16} />
                    <b>{result.failed.length}</b>
                    <span>无法解析</span>
                  </div>
                </div>
                {result.failed.length > 0 && (
                  <div className="import-failed">
                    {result.failed.slice(0, 4).map((f, i) => (
                      <div key={i} className="import-failed-row">
                        <span className="mono">{f.line}</span>
                        <span>{f.reason}</span>
                      </div>
                    ))}
                    {result.failed.length > 4 && <div className="import-failed-more">还有 {result.failed.length - 4} 条无效链接未显示</div>}
                  </div>
                )}
                {result.added > 0 && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      props.onClose()
                      app.navigate('nodes')
                    }}
                  >
                    前往节点页查看
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <label className="field">
              <span className="field-label">订阅地址</span>
              <input
                className="input mono"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/api/v1/client/subscribe?token=..."
                spellCheck={false}
                autoCapitalize="off"
              />
              <span className="field-hint">支持返回分享链接列表、Base64、Clash YAML 或 sing-box JSON 的订阅地址（http / https），自动识别格式。</span>
            </label>
            <label className="field">
              <span className="field-label">订阅名称（可选）</span>
              <input className="input" value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="默认使用订阅域名作为名称" />
            </label>
            <div className="soft-note">
              <Rss size={15} />
              <div>
                添加后可在节点页随时刷新订阅、更新节点列表。天耀会以通用客户端标识拉取订阅，并按返回内容自动识别格式（分享链接列表 / Base64 / Clash YAML / sing-box JSON）。
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
