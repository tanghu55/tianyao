import { useRef, useState, type JSX } from 'react'
import { CheckCircle2, Eye, EyeOff, FileKey2, KeyRound, Loader2, Pencil, PlugZap, Server, ShieldCheck, XCircle } from 'lucide-react'
import type { AuthType, ServerInput, ServerPublic, ServerTestResult } from '@shared/types'
import { useApp } from '../context'
import { cls, fmtDuration } from '../lib/format'
import { Banner, Modal, Segmented } from './ui'

export function ServerModal(props: {
  server?: ServerPublic
  onClose: () => void
  onSaved: (server: ServerPublic) => void
}): JSX.Element {
  const { server } = props
  const app = useApp()
  const editing = Boolean(server)
  const [name, setName] = useState(server?.name || '')
  const [host, setHost] = useState(server?.host || '')
  const [port, setPort] = useState(String(server?.port || 22))
  const [username, setUsername] = useState(server?.username || 'root')
  const [authType, setAuthType] = useState<AuthType>(server?.authType || 'password')
  const [password, setPassword] = useState('')
  const [privateKey, setPrivateKey] = useState('')
  const [keyFileName, setKeyFileName] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [sudoPassword, setSudoPassword] = useState('')
  const [showSecret, setShowSecret] = useState(false)
  const [publicHost, setPublicHost] = useState(server?.publicHost || '')
  const [tags, setTags] = useState((server?.tags || []).join(', '))
  const [note, setNote] = useState(server?.note || '')
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testResult, setTestResult] = useState<ServerTestResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const existingHasPassword = Boolean(server?.hasPassword)
  const existingHasKey = Boolean(server?.hasPrivateKey)

  const buildInput = (): ServerInput => {
    const secrets: NonNullable<ServerInput['secrets']> = {}
    if (password) secrets.password = password
    if (privateKey) secrets.privateKey = privateKey
    if (passphrase) secrets.passphrase = passphrase
    if (sudoPassword) secrets.sudoPassword = sudoPassword
    return {
      id: server?.id,
      name: name.trim(),
      host: host.trim(),
      port: Number(port) || 0,
      username: username.trim(),
      authType,
      publicHost: publicHost.trim() || undefined,
      note: note.trim() || undefined,
      tags: tags
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8),
      secrets
    }
  }

  const validateLocal = (input: ServerInput): string | null => {
    if (!input.name) return '请给这台服务器起个名字'
    if (!input.host || /\s/.test(input.host)) return '请填写有效的服务器 IP 或域名'
    if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) return 'SSH 端口应为 1–65535'
    if (!input.username) return '请填写 SSH 用户名'
    if (input.authType === 'password') {
      const has = Boolean(input.secrets?.password) || (editing && existingHasPassword)
      if (!has) return '请填写 SSH 密码'
    } else {
      const has = Boolean(input.secrets?.privateKey) || (editing && existingHasKey)
      if (!has) return '请粘贴私钥内容或从文件读取'
    }
    return null
  }

  const readKeyFile = async (file: File): Promise<void> => {
    try {
      const text = await file.text()
      setPrivateKey(text)
      setKeyFileName(file.name)
      setTestResult(null)
    } catch {
      app.notify('error', '读取私钥文件失败')
    }
  }

  const runTest = async (): Promise<void> => {
    const input = buildInput()
    const invalid = validateLocal(input)
    if (invalid) {
      setError(invalid)
      return
    }
    setError(null)
    setTesting(true)
    setTestResult(null)
    try {
      const res = await window.tianyao.servers.test(input)
      setTestResult(res)
    } catch (e: any) {
      setTestResult({ ok: false, error: String(e?.message || e) })
    } finally {
      setTesting(false)
    }
  }

  const save = async (): Promise<void> => {
    const input = buildInput()
    const invalid = validateLocal(input)
    if (invalid) {
      setError(invalid)
      return
    }
    setError(null)
    setSaving(true)
    try {
      const saved = await window.tianyao.servers.save(input)
      app.notify('success', editing ? '服务器已更新' : '服务器已添加', `${saved.name} · ${saved.username}@${saved.host}:${saved.port}`)
      props.onSaved(saved)
      props.onClose()
    } catch (e: any) {
      setError(String(e?.message || e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      size="lg"
      title={editing ? '编辑服务器' : '添加 VPS 服务器'}
      subtitle={editing ? '修改连接信息；凭据留空表示保持原值不变' : '使用 SSH 连接你的 VPS，随后即可一键部署代理节点'}
      icon={editing ? <Pencil size={19} /> : <Server size={19} />}
      onClose={props.onClose}
      dismissable={!saving && !testing}
      footer={
        <div className="server-modal-foot">
          <div className="server-modal-test">
            <button className="btn btn-secondary" onClick={() => void runTest()} disabled={testing || saving}>
              {testing ? <Loader2 size={15} className="spin" /> : <PlugZap size={15} />}
              {testing ? '正在连接…' : '测试连接'}
            </button>
            {testResult && (
              <div className={cls('test-inline', testResult.ok ? 'ok' : 'fail')}>
                {testResult.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                <span>
                  {testResult.ok
                    ? `连接成功 · ${testResult.info?.os || 'Linux'} · ${testResult.info?.arch || ''} · ${testResult.latencyMs ?? testResult.info?.latencyMs ?? '?'} ms`
                    : testResult.error || '连接失败'}
                </span>
              </div>
            )}
          </div>
          <div className="server-modal-buttons">
            <button className="btn btn-ghost" onClick={props.onClose} disabled={saving}>
              取消
            </button>
            <button className="btn btn-primary" onClick={() => void save()} disabled={saving || testing}>
              {saving ? <Loader2 size={15} className="spin" /> : <ShieldCheck size={15} />}
              {editing ? '保存修改' : '保存服务器'}
            </button>
          </div>
        </div>
      }
    >
      <div className="form-stack">
        {error && <Banner tone="error">{error}</Banner>}

        <div className="form-section-title">基础信息</div>
        <div className="form-grid form-grid-2">
          <label className="field">
            <span className="field-label">服务器名称</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：东京 · 软银" autoFocus />
          </label>
          <label className="field">
            <span className="field-label">SSH 端口</span>
            <input className="input mono" value={port} onChange={(e) => setPort(e.target.value.replace(/[^\d]/g, '').slice(0, 5))} placeholder="22" />
          </label>
          <label className="field">
            <span className="field-label">服务器地址（IP 或域名）</span>
            <input className="input mono" value={host} onChange={(e) => setHost(e.target.value)} placeholder="203.0.113.10" spellCheck={false} autoCapitalize="off" />
          </label>
          <label className="field">
            <span className="field-label">SSH 用户名</span>
            <input className="input mono" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="root" spellCheck={false} autoCapitalize="off" />
          </label>
        </div>

        <div className="form-section-title">SSH 认证</div>
        <div className="auth-row">
          <Segmented<AuthType>
            value={authType}
            onChange={(v) => {
              setAuthType(v)
              setTestResult(null)
            }}
            options={[
              { value: 'password', label: '密码认证' },
              { value: 'key', label: '私钥认证' }
            ]}
          />
          {editing && authType === server?.authType && (
            <span className="auth-hint">
              <KeyRound size={13} /> {authType === 'password' ? (existingHasPassword ? '已保存密码，留空保持不变' : '尚未保存密码') : existingHasKey ? '已保存私钥，留空保持不变' : '尚未保存私钥'}
            </span>
          )}
        </div>

        {authType === 'password' ? (
          <label className="field">
            <span className="field-label">SSH 密码</span>
            <div className="input-affix">
              <input
                className="input mono"
                type={showSecret ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editing && existingHasPassword ? '留空则保持已保存的密码' : '输入 root 密码'}
                autoComplete="new-password"
              />
              <button type="button" className="input-affix-btn" onClick={() => setShowSecret((v) => !v)} title={showSecret ? '隐藏' : '显示'}>
                {showSecret ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </label>
        ) : (
          <>
            <div className="field">
              <div className="field-label-row">
                <span className="field-label">SSH 私钥</span>
                <button type="button" className="link-btn" onClick={() => fileRef.current?.click()}>
                  <FileKey2 size={13} /> 从文件读取{keyFileName ? `（${keyFileName}）` : ''}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pem,.key,.txt,text/plain,*/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void readKeyFile(f)
                    e.target.value = ''
                  }}
                />
              </div>
              <textarea
                className="textarea mono"
                rows={4}
                value={privateKey}
                onChange={(e) => {
                  setPrivateKey(e.target.value)
                  setKeyFileName('')
                }}
                placeholder={editing && existingHasKey ? '已保存私钥；留空保持，或粘贴新的私钥替换' : '-----BEGIN OPENSSH PRIVATE KEY-----\n…'}
                spellCheck={false}
              />
            </div>
            <label className="field">
              <span className="field-label">私钥口令（可选）</span>
              <input
                className="input mono"
                type={showSecret ? 'text' : 'password'}
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="私钥未加密时留空"
                autoComplete="new-password"
              />
            </label>
          </>
        )}

        <label className="field">
          <span className="field-label">sudo 密码（可选）</span>
          <input
            className="input mono"
            type="password"
            value={sudoPassword}
            onChange={(e) => setSudoPassword(e.target.value)}
            placeholder="仅非 root 用户需要；root 用户留空即可"
            autoComplete="new-password"
          />
          <span className="field-hint">用于在非 root 账号下安装 systemd 服务、放行防火墙端口。凭据会经 macOS 钥匙串加密后仅保存在本机。</span>
        </label>

        <div className="form-section-title">节点接入（可选）</div>
        <div className="form-grid form-grid-2">
          <label className="field">
            <span className="field-label">公网接入地址</span>
            <input
              className="input mono"
              value={publicHost}
              onChange={(e) => setPublicHost(e.target.value)}
              placeholder={host || '默认与服务器地址相同'}
              spellCheck={false}
              autoCapitalize="off"
            />
            <span className="field-hint">SSH 地址与节点接入地址不同时填写（如 NAT 中转、独立域名）。</span>
          </label>
          <label className="field">
            <span className="field-label">标签</span>
            <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="日本, 软银, 生产（逗号分隔）" />
          </label>
        </div>
        <label className="field">
          <span className="field-label">备注</span>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：到期时间、用途…" />
        </label>

        {testResult?.ok && testResult.info && (
          <div className="test-detail-card">
            <div className="test-detail-head">
              <CheckCircle2 size={15} color="var(--ok)" /> 服务器信息
            </div>
            <div className="test-detail-grid">
              <span>系统</span>
              <b>{testResult.info.os || '—'}</b>
              <span>内核</span>
              <b className="mono">{testResult.info.kernel || '—'}</b>
              <span>架构 / 核心</span>
              <b>
                {testResult.info.arch || '—'} · {testResult.info.cpuCores || '?'} 核
              </b>
              <span>内存</span>
              <b>
                {testResult.info.memUsedMb ?? '?'} / {testResult.info.memTotalMb ?? '?'} MB
              </b>
              <span>运行时间</span>
              <b>{fmtDuration(testResult.info.uptimeSec)}</b>
              <span>主机指纹</span>
              <b className="mono ellipsis" title={testResult.info.hostFingerprint}>
                {testResult.info.hostFingerprint || '—'}
              </b>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
