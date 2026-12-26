import { useState } from 'react'
import { Activity, Globe2, Loader2, RefreshCw } from 'lucide-react'
import type { ExitInfo, ProxyNode } from '@shared/types'
import { useApp } from '../context'
import { cls, fmtBytes, proxyCurlExample } from '../lib/format'
import { Modal, CopyButton, Banner, EmptyState } from './ui'
function flagEmoji(cc?: string): string {
  if (!cc || cc.length !== 2) return '🌐'
  return cc.toUpperCase().replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)))
}

export function Diagnostics({ selected, onClose }: { selected: ProxyNode | null; onClose: () => void }) {
  const app = useApp()
  const {
    state: { proxy, settings },
    stats
  } = app
  const mode = proxy.mode,
    port = proxy.running ? proxy.port : settings.mixedPort
  const [busyLatency, setBusyLatency] = useState(false)
  const [exitInfo, setExitInfo] = useState<ExitInfo | null>(null)
  const [exitLoading, setExitLoading] = useState(false)
  const [exitError, setExitError] = useState<string | null>(null)
  const testLatency = async (): Promise<void> => {
    if (busyLatency) return
    setBusyLatency(true)
    try {
      if (proxy.running && selected && proxy.nodeId === selected.id) {
        const ms = await window.tianyao.proxy.testLatency()
        if (ms) app.notify('success', '延迟测试完成', `${selected.name} · ${ms} ms`)
        else app.notify('warn', '延迟测试超时', '节点当前可能不可达，请尝试其他节点')
      } else if (selected) {
        const res = await window.tianyao.nodes.test(selected.id)
        if (res.latencyMs) app.notify('success', '延迟测试完成', `${selected.name} · ${res.latencyMs} ms`)
        else app.notify('warn', '延迟测试未通过', res.error || '节点当前不可达')
      }
    } catch (e: any) {
      app.notify('error', '延迟测试失败', String(e?.message || e))
    } finally {
      setBusyLatency(false)
    }
  }

  const checkExit = async (): Promise<void> => {
    if (exitLoading) return
    setExitLoading(true)
    setExitError(null)
    try {
      const info = await window.tianyao.proxy.exitInfo()
      setExitInfo(info)
    } catch (e: any) {
      setExitError(String(e?.message || e))
      setExitInfo(null)
    } finally {
      setExitLoading(false)
    }
  }

  return (
    <Modal title="连接详情" size="lg" onClose={onClose}>
      <div className="diagnostics">
        <div className="between">
          <code>127.0.0.1:{port}</code>
          <CopyButton text={'http://127.0.0.1:' + port} label="复制地址" small />
          <CopyButton text={proxyCurlExample(port)} label="复制终端命令" small />
        </div>
        <div className="between">
          <span>
            下载 {fmtBytes(proxy.running ? stats.downTotal : 0)}　上传 {fmtBytes(proxy.running ? stats.upTotal : 0)}
          </span>
          <button className="btn btn-secondary btn-sm" disabled={!selected || busyLatency} onClick={testLatency}>
            {busyLatency ? '测试中…' : '测试延迟'}
          </button>
        </div>
        <section className="card card-pad exit-section">
          <div className="card-head">
            <div>
              <div className="card-title">出口 IP 检测</div>
              <div className="card-sub">经由当前代理访问外部服务，验证真实出口</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => void checkExit()} disabled={!proxy.running || exitLoading}>
              {exitLoading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
              检测
            </button>
          </div>
          {exitError && <Banner tone="error">{exitError}</Banner>}
          {exitInfo ? (
            <div className="exit-card">
              <div className="exit-top">
                <div className="exit-flag">{flagEmoji(exitInfo.countryCode)}</div>
                <div className="exit-main">
                  <div className="exit-ip mono">{exitInfo.ip}</div>
                  <div className="exit-loc">
                    {[exitInfo.country, exitInfo.city].filter(Boolean).join(' · ') || '未知地区'}
                    {exitInfo.latencyMs ? ` · ${exitInfo.latencyMs} ms` : ''}
                  </div>
                </div>
                <span className="badge badge-ok">{mode === 'direct' ? '直连出口' : '已检测'}</span>
              </div>
              {exitInfo.isp && <div className="exit-isp">{exitInfo.isp}</div>}
            </div>
          ) : (
            <EmptyState
              compact
              icon={<Globe2 size={20} />}
              title={proxy.running ? '点击「检测」查看出口 IP' : '连接代理后即可检测'}
              desc={
                proxy.running
                  ? mode === 'direct'
                    ? '当前为直连模式，出口将显示本机公网 IP。'
                    : '将经由所选节点访问 ipwho.is 并返回出口位置。'
                  : '用于确认节点是否生效以及出口所在地区。'
              }
            />
          )}
        </section>

        <section className="card card-pad conn-section">
          <div className="card-head">
            <div>
              <div className="card-title">活跃连接</div>
              <div className="card-sub">实时连接与目标主机</div>
            </div>
            <span className={cls('count-badge', proxy.running && 'live')}>{proxy.running ? stats.connections.length : 0}</span>
          </div>
          {!proxy.running || stats.connections.length === 0 ? (
            <EmptyState
              compact
              icon={<Activity size={20} />}
              title={proxy.running ? '暂时没有活跃连接' : '代理未连接'}
              desc={proxy.running ? '通过代理访问网络后，连接详情会显示在这里。' : '连接节点后开始追踪每一条经过代理的连接。'}
            />
          ) : (
            <div className="conn-list client-conn-list">
              {stats.connections.map((c) => (
                <div className="conn-row" key={c.id}>
                  <div className="conn-avatar">
                    {c.network === 'udp'
                      ? 'U'
                      : (c.host || c.ip || '?')
                          .replace(/^www\./, '')
                          .slice(0, 1)
                          .toUpperCase()}
                  </div>
                  <div className="conn-main">
                    <div className="conn-host" title={c.host || c.ip}>
                      {c.host || c.ip || '未知目标'}
                      <span className="conn-port">:{c.port}</span>
                    </div>
                    <div className="conn-rule">
                      <span className="net-tag">{c.network.toUpperCase()}</span>
                      {c.chains.length ? c.chains.join(' → ') : c.rule || 'direct'}
                    </div>
                  </div>
                  <div className="conn-bytes mono">{fmtBytes(c.download + c.upload)}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </Modal>
  )
}
