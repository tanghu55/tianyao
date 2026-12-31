import { app, dialog, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import QRCode from 'qrcode'
import {
  DEFAULT_DEPLOY,
  DEFAULT_SETTINGS,
  GITHUB_REPO,
  cloneDeploy
} from '../shared/constants'
import type {
  AppState,
  Bootstrap,
  DeployProgress,
  DeploySettings,
  ExitInfo,
  ImportResult,
  LogEntry,
  LogLevel,
  NetworkInstallOutcome,
  LogSource,
  ProbeResult,
  ProxyMode,
  ProxyNode,
  ProxyStats,
  ServerDetails,
  ServerInput,
  ServerPublic,
  ServerTestResult,
  Settings,
  Subscription,
  TianyaoEvents,
  TianyaoEventName,
  UpdateStatus
} from '../shared/types'
import { toPublicServer, type PersistedShape, type StoredServer } from './types'
import { Logger } from './services/logger'
import { Store } from './services/store'
import { getCoreBinary, getCoreVersion } from './services/singbox'
import { SshSession } from './services/ssh'
import { buildDeployedNodeLinks } from './services/configs'
import {
  deployToServer,
  collectServerDetails,
  collectServerTraffic,
  fetchRemoteLogs,
  inspectServer,
  makeSession,
  restartRemote,
  undeployRemote,
  validateDeploySettings
} from './services/remote'
import { applyDetailsToInfo } from './services/monitor'
import { ServerMonitor } from './services/server-monitor'
import { ProxyRuntime } from './services/proxy'
import { waitForInstalled } from './services/network-service'
import { runNetworkInstaller } from './services/network-install'
import { Updater } from './services/updater'
import { linkCore, parseNodeLink, renameLink } from './services/links'
import { parseSubscriptionContent, summarizeUnsupported, type SubscriptionParseResult, type UnsupportedNode } from './services/subscription'

export class AppCore {
  readonly logger = new Logger()
  readonly store = new Store()
  readonly proxy: ProxyRuntime
  readonly updater: Updater
  singBoxVersion = 'unknown'
  private window: Electron.BrowserWindow | null = null
  private stateListeners = new Set<(state: AppState) => void>()
  private deploying = new Set<string>()
  private monitors = new Map<string, ServerMonitor>()
  private logUnsub: (() => void) | null = null

  constructor() {
    this.store.load()
    this.proxy = new ProxyRuntime(
      {
        dataDir: this.store.dataDir,
        coreBinary: () => getCoreBinary(),
        log: (level: LogLevel, message: string) => {
          this.logger.add(level, 'proxy', message)
        },
        emitStats: (stats: ProxyStats) => this.emit('proxy:stats', stats),
        onStatusChanged: () => {
          this.emitState()
        }
      },
      { port: this.store.settings.mixedPort, mode: this.store.settings.mode }
    )
    this.proxy.nodeLookup = (id) => this.store.nodes.find((n) => n.id === id)
    this.updater = new Updater({
      log: (level, message) => this.logger.add(level, 'update', message),
      emit: (status) => this.emit('update:status', status),
      quitForUpdate: () => {
        void this.shutdown().finally(() => app.exit(0))
      }
    })
  }

  async init(): Promise<void> {
    this.singBoxVersion = await getCoreVersion(getCoreBinary())
    await this.proxy.recoverSystemProxyOnStartup()
    this.logger.info('app', `天耀 v${app.getVersion()} 已启动 · 内核 ${this.singBoxVersion}`)
  }

  attachWindow(win: Electron.BrowserWindow): void {
    this.window = win
    if (!this.logUnsub) {
      this.logUnsub = this.logger.subscribe((entry) => this.emit('logs:entry', entry))
    }
  }

  emit<K extends TianyaoEventName>(channel: K, payload: TianyaoEvents[K]): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.send(channel, payload)
    }
  }

  onChange(listener: (state: AppState) => void): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  getAppState(): AppState {
    return {
      servers: this.store.servers.map(toPublicServer),
      nodes: this.store.nodes,
      subscriptions: this.store.subscriptions,
      settings: this.store.settings,
      proxy: this.proxy.getStatus(),
      update: this.updater.getStatus()
    }
  }

  emitState(): void {
    const state = this.getAppState()
    this.emit('state:changed', state)
    for (const l of this.stateListeners) {
      try {
        l(state)
      } catch {
        /* ignore */
      }
    }
  }

  bootstrap(): Bootstrap {
    return {
      appVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      isPackaged: app.isPackaged,
      dataDir: this.store.dataDir,
      singBoxVersion: this.singBoxVersion,
      githubRepo: GITHUB_REPO,
      logs: this.logger.recent(400),
      state: this.getAppState()
    }
  }

  // ============================ 服务器 ============================

  private validateServerInput(input: ServerInput): void {
    if (!input.name?.trim()) throw new Error('请填写服务器名称')
    if (!input.host?.trim() || /\s/.test(input.host.trim())) throw new Error('请填写有效的服务器 IP 或域名')
    if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) throw new Error('SSH 端口应为 1–65535')
    if (!input.username?.trim()) throw new Error('请填写 SSH 用户名')
    if (input.authType !== 'password' && input.authType !== 'key') throw new Error('认证方式无效')
  }

  private mergeSecrets(existing: StoredServer['secrets'], incoming: ServerInput['secrets']): StoredServer['secrets'] {
    const out = { ...existing }
    if (!incoming) return out
    for (const key of ['password', 'privateKey', 'passphrase', 'sudoPassword'] as const) {
      const v = incoming[key]
      if (typeof v === 'string' && v.length > 0) out[key] = v
    }
    return out
  }

  async saveServer(input: ServerInput): Promise<ServerPublic> {
    this.validateServerInput(input)
    const host = input.host.trim()
    const now = Date.now()
    if (input.id) {
      const s = this.store.servers.find((x) => x.id === input.id)
      if (!s) throw new Error('服务器不存在')
      s.name = input.name.trim()
      s.host = host
      s.port = Number(input.port)
      s.username = input.username.trim()
      s.authType = input.authType
      s.publicHost = input.publicHost?.trim() || undefined
      s.note = input.note?.trim() || undefined
      s.tags = (input.tags || []).map((t) => t.trim()).filter(Boolean).slice(0, 8)
      s.secrets = this.mergeSecrets(s.secrets, input.secrets)
      s.updatedAt = now
      if (s.authType === 'password' && !s.secrets.password) throw new Error('密码认证需要填写密码')
      if (s.authType === 'key' && !s.secrets.privateKey) throw new Error('密钥认证需要粘贴或选择私钥')
      if (s.deploy) {
        this.refreshDeployedNodes(s)
      }
      this.store.save()
      this.logger.info('app', `已更新服务器「${s.name}」`)
      this.emitState()
      if (this.monitors.has(s.id)) {
        this.stopServerMonitor(s.id)
        this.startServerMonitor(s.id)
      }
      return toPublicServer(s)
    }
    const secrets = this.mergeSecrets({}, input.secrets)
    if (input.authType === 'password' && !secrets.password) throw new Error('密码认证需要填写密码')
    if (input.authType === 'key' && !secrets.privateKey) throw new Error('密钥认证需要粘贴或选择私钥')
    const s: StoredServer = {
      id: randomUUID(),
      name: input.name.trim(),
      host,
      port: Number(input.port),
      username: input.username.trim(),
      authType: input.authType,
      publicHost: input.publicHost?.trim() || undefined,
      note: input.note?.trim() || undefined,
      tags: (input.tags || []).map((t) => t.trim()).filter(Boolean).slice(0, 8),
      createdAt: now,
      updatedAt: now,
      status: 'idle',
      secrets
    }
    this.store.servers.push(s)
    this.store.save()
    this.logger.info('app', `已添加服务器「${s.name}」(${s.username}@${s.host}:${s.port})`)
    this.emitState()
    return toPublicServer(s)
  }

  async removeServer(id: string): Promise<void> {
    const s = this.store.servers.find((x) => x.id === id)
    if (!s) return
    this.stopServerMonitor(id)
    const active = this.store.nodes.find((n) => n.id === this.proxy.getActiveNodeId())
    if (active && active.serverId === id) await this.proxy.disconnect()
    this.store.nodes = this.store.nodes.filter((n) => n.serverId !== id)
    this.store.servers = this.store.servers.filter((x) => x.id !== id)
    this.store.save()
    this.logger.info('app', `已移除服务器「${s.name}」及其部署节点（未卸载远端服务）`)
    this.emitState()
  }

  private objectForTest(input: ServerInput): StoredServer {
    const existing = input.id ? this.store.servers.find((x) => x.id === input.id) : undefined
    const secrets = this.mergeSecrets(existing?.secrets || {}, input.secrets)
    return {
      id: input.id || 'draft',
      name: input.name || 'draft',
      host: input.host.trim(),
      port: Number(input.port) || 22,
      username: input.username.trim(),
      authType: input.authType,
      tags: [],
      createdAt: 0,
      updatedAt: 0,
      status: 'idle',
      secrets
    }
  }

  async testServer(input: ServerInput): Promise<ServerTestResult> {
    this.validateServerInput(input)
    const obj = this.objectForTest(input)
    if (obj.authType === 'password' && !obj.secrets.password) return { ok: false, error: '请填写 SSH 密码' }
    if (obj.authType === 'key' && !obj.secrets.privateKey) return { ok: false, error: '请填写 SSH 私钥' }
    const session = makeSession(obj)
    try {
      await session.connect()
      const info = await inspectServer(session)
      return { ok: true, info, latencyMs: session.latencyMs }
    } catch (e: any) {
      return { ok: false, error: String(e?.message || e) }
    } finally {
      session.end()
    }
  }

  async inspectServerById(id: string): Promise<ServerPublic> {
    const s = this.store.servers.find((x) => x.id === id)
    if (!s) throw new Error('服务器不存在')
    const session = makeSession(s)
    try {
      await session.connect()
      const [info, details, traffic] = await Promise.all([
        inspectServer(session),
        collectServerDetails(session).catch(() => undefined),
        collectServerTraffic(session)
      ])
      this.monitors.get(id)?.applyTraffic(traffic)
      const merged = { ...s.info, ...info }
      s.info = details ? applyDetailsToInfo(merged, details) : merged
      s.lastCheckedAt = Date.now()
      s.lastError = undefined
      s.status = 'online'
      if (s.deploy) {
        s.status = 'deployed'
        if (!(details?.serviceActive ?? info.serviceActive)) {
          s.lastError = '已部署但远端服务当前未运行，可尝试重启服务或重新部署'
        }
      }
      this.store.save()
      this.logger.info('ssh', `「${s.name}」在线 · ${info.os || 'Linux'} · 延迟 ${session.latencyMs ?? '?'} ms`)
      this.emitState()
      return toPublicServer(s)
    } catch (e: any) {
      const msg = String(e?.message || e)
      s.status = 'offline'
      s.lastError = msg
      s.lastCheckedAt = Date.now()
      this.store.save()
      this.logger.error('ssh', `无法连接「${s.name}」：${msg}`)
      this.emitState()
      throw new Error(msg)
    } finally {
      session.end()
    }
  }

  private refreshDeployedNodes(server: StoredServer): { affectedIds: string[]; changedIds: string[] } {
    if (!server.deploy) return { affectedIds: [], changedIds: [] }
    const publicHost = server.publicHost?.trim() || server.host
    const links = buildDeployedNodeLinks(server.name, publicHost, server.deploy.settings, server.deploy.material)
    const oldNodes = this.store.nodes.filter((n) => n.serverId === server.id && n.source === 'deployed')
    const oldById = new Map(oldNodes.map((n) => [n.id, n]))
    const oldLinkById = new Map(oldNodes.map((n) => [n.id, n.link]))
    const newIds: string[] = []
    const affectedIds: string[] = []
    const changedIds: string[] = []
    const now = Date.now()
    for (const [proto, info] of Object.entries(links) as [ProxyNode['protocol'], { name: string; link: string }][]) {
      let parsed
      try {
        parsed = parseNodeLink(info.link)
      } catch {
        continue
      }
      const existing = oldNodes.find((n) => n.protocol === proto)
      if (existing) {
        if (existing.link !== info.link) changedIds.push(existing.id)
        existing.name = info.name
        existing.link = info.link
        existing.host = parsed.host
        existing.port = parsed.port
        existing.serverId = server.id
        existing.source = 'deployed'
        if (existing.link !== oldLinkById.get(existing.id)) {
          existing.latencyMs = null
          existing.latencyAt = null
          existing.latencyError = undefined
        }
        newIds.push(existing.id)
        affectedIds.push(existing.id)
      } else {
        const id = randomUUID()
        const node: ProxyNode = {
          id,
          name: info.name,
          protocol: proto,
          host: parsed.host,
          port: parsed.port,
          link: info.link,
          source: 'deployed',
          serverId: server.id,
          createdAt: now,
          favorite: false,
          latencyMs: null,
          latencyAt: null
        }
        this.store.nodes.push(node)
        newIds.push(id)
        affectedIds.push(id)
      }
    }
    const removeIds = new Set(oldNodes.filter((n) => !newIds.includes(n.id)).map((n) => n.id))
    for (const n of oldNodes) if (removeIds.has(n.id)) affectedIds.push(n.id)
    this.store.nodes = this.store.nodes.filter((n) => !removeIds.has(n.id))
    for (const id of oldById.keys()) {
      if (removeIds.has(id) && this.store.settings.lastNodeId === id) delete this.store.settings.lastNodeId
    }
    server.deploy.nodeIds = newIds
    return { affectedIds, changedIds }
  }

  async deployServer(id: string, settings: DeploySettings): Promise<ServerPublic> {
    const s = this.store.servers.find((x) => x.id === id)
    if (!s) throw new Error('服务器不存在')
    if (this.deploying.has(id)) throw new Error('该服务器正在部署中，请稍候')
    const invalid = validateDeploySettings(settings)
    if (invalid) throw new Error(invalid)
    const settingsClone: DeploySettings = JSON.parse(JSON.stringify(settings))
    this.deploying.add(id)
    const prevStatus = s.status
    s.status = 'deploying'
    s.lastError = undefined
    this.store.save()
    this.emitState()
    this.logger.info('deploy', `开始向「${s.name}」部署 ${Object.entries(settingsClone.protocols).filter(([, v]) => v.enabled).length} 个代理节点`)
    const activeBefore = this.proxy.getActiveNodeId()
    const oldLink = activeBefore ? this.store.nodes.find((n) => n.id === activeBefore)?.link : undefined
    try {
      const outcome = await deployToServer(s, settingsClone, {
        onProgress: (p) => {
          const payload: DeployProgress = { serverId: id, ...p }
          this.emit('deploy:progress', payload)
        },
        log: (level: LogLevel, message: string) => {
          this.logger.add(level, 'deploy', message)
        }
      })
      s.deploy = {
        deployedAt: Date.now(),
        coreVersion: outcome.coreVersion,
        settings: settingsClone,
        material: outcome.material,
        status: 'deployed',
        nodeIds: []
      }
      if (outcome.realityPrivateKey) s.secrets.realityPrivateKey = outcome.realityPrivateKey
      s.info = { ...s.info, ...outcome.info }
      s.status = 'deployed'
      s.lastCheckedAt = Date.now()
      s.lastError = undefined
      this.store.settings.defaultDeploy = cloneDeploy(settingsClone)
      const oldActiveLink = oldLink
      const { affectedIds } = this.refreshDeployedNodes(s)
      s.updatedAt = Date.now()
      this.store.save()
      this.logger.success('deploy', `「${s.name}」部署完成 · 生成 ${s.deploy.nodeIds.length} 个节点`)
      this.emitState()
      if (activeBefore && affectedIds.includes(activeBefore)) {
        const still = this.store.nodes.find((n) => n.id === activeBefore)
        if (!still) await this.proxy.disconnect().catch(() => undefined)
        else if (still.link !== oldActiveLink) await this.proxy.restart().catch(() => undefined)
      }
      return toPublicServer(s)
    } catch (e: any) {
      const msg = String(e?.message || e)
      s.status = s.deploy ? 'deployed' : 'error'
      s.lastError = msg
      this.store.save()
      this.logger.error('deploy', `「${s.name}」部署失败：${msg}`)
      this.emitState()
      throw new Error(msg)
    } finally {
      this.deploying.delete(id)
      void prevStatus
    }
  }

  async undeployServer(id: string): Promise<void> {
    const s = this.store.servers.find((x) => x.id === id)
    if (!s) throw new Error('服务器不存在')
    if (!s.deploy) throw new Error('该服务器尚未部署节点')
    this.logger.info('deploy', `正在卸载「${s.name}」上的天耀节点服务…`)
    try {
      await undeployRemote(s)
    } catch (e: any) {
      const msg = String(e?.message || e)
      this.logger.error('deploy', `卸载失败：${msg}`)
      throw new Error(msg)
    }
    const active = this.store.nodes.find((n) => n.id === this.proxy.getActiveNodeId())
    if (active && active.serverId === id) await this.proxy.disconnect().catch(() => undefined)
    this.store.nodes = this.store.nodes.filter((n) => !(n.serverId === id && n.source === 'deployed'))
    delete s.deploy
    s.status = 'online'
    s.lastError = undefined
    this.store.save()
    this.logger.success('deploy', `已卸载「${s.name}」上的节点服务并清理节点`)
    this.emitState()
  }

  async restartServerService(id: string): Promise<ServerPublic> {
    const s = this.store.servers.find((x) => x.id === id)
    if (!s) throw new Error('服务器不存在')
    if (!s.deploy) throw new Error('该服务器尚未部署节点')
    this.logger.info('deploy', `正在重启「${s.name}」的节点服务…`)
    try {
      const info = await restartRemote(s)
      s.info = { ...s.info, ...info }
      s.status = 'deployed'
      s.lastError = undefined
      s.lastCheckedAt = Date.now()
      this.store.save()
      this.logger.success('deploy', `「${s.name}」节点服务已重启并处于运行状态`)
      this.emitState()
      return toPublicServer(s)
    } catch (e: any) {
      const msg = String(e?.message || e)
      s.lastError = msg
      this.store.save()
      this.logger.error('deploy', `重启失败：${msg}`)
      this.emitState()
      throw new Error(msg)
    }
  }

  async serviceLogs(id: string, lines = 80): Promise<string> {
    const s = this.store.servers.find((x) => x.id === id)
    if (!s) throw new Error('服务器不存在')
    const text = await fetchRemoteLogs(s, lines)
    return text || '（暂无服务日志）'
  }

  // ---------------------------- 实时监控 ----------------------------

  startServerMonitor(id: string): void {
    const s = this.store.servers.find((x) => x.id === id)
    if (!s || this.monitors.has(id)) return
    const monitor = new ServerMonitor(s, {
      emit: (event) => this.emit('servers:live', event),
      onConnected: (info) => this.handleMonitorConnected(s, info),
      onDisconnected: (message) => this.handleMonitorDisconnected(s, message),
      onDetails: (details, latencyMs) => this.handleMonitorDetails(s, details, latencyMs),
      log: (level, message) => this.logger.add(level, 'ssh', message)
    })
    this.monitors.set(id, monitor)
    monitor.start()
  }

  stopServerMonitor(id: string): void {
    const monitor = this.monitors.get(id)
    if (!monitor) return
    this.monitors.delete(id)
    monitor.stop()
  }

  private stopAllMonitors(): void {
    for (const monitor of this.monitors.values()) monitor.stop()
    this.monitors.clear()
  }

  private handleMonitorConnected(s: StoredServer, info: { latencyMs?: number; hostFingerprint?: string }): void {
    if (!this.store.servers.includes(s)) return
    const cameOnline = s.status === 'offline' || s.status === 'idle'
    s.info = {
      ...s.info,
      latencyMs: info.latencyMs ?? s.info?.latencyMs,
      hostFingerprint: info.hostFingerprint || s.info?.hostFingerprint
    }
    s.lastCheckedAt = Date.now()
    if (s.status === 'offline' || s.status === 'idle') s.status = s.deploy ? 'deployed' : 'online'
    if (!this.deploying.has(s.id) && !(s.deploy && s.info?.serviceActive === false)) s.lastError = undefined
    this.store.save()
    this.logger.info('ssh', `「${s.name}」实时监控已连接 · 延迟 ${info.latencyMs ?? '?'} ms${cameOnline ? ' · 已恢复在线' : ''}`)
    this.emitState()
  }

  private handleMonitorDisconnected(s: StoredServer, message: string): void {
    if (!this.store.servers.includes(s)) return
    if (this.deploying.has(s.id)) return
    s.status = 'offline'
    s.lastError = message
    s.lastCheckedAt = Date.now()
    this.store.save()
    this.logger.warn('ssh', `「${s.name}」实时监控无法连接：${message}`)
    this.emitState()
  }

  private handleMonitorDetails(s: StoredServer, details: ServerDetails, latencyMs?: number): void {
    if (!this.store.servers.includes(s)) return
    const base = { ...s.info, latencyMs: latencyMs ?? s.info?.latencyMs }
    s.info = applyDetailsToInfo(base, details)
    s.lastCheckedAt = Date.now()
    if (s.deploy && details.serviceActive === false && !this.deploying.has(s.id)) {
      s.lastError = '已部署但远端服务当前未运行，可尝试重启服务或重新部署'
    }
    this.store.save()
    this.emitState()
  }

  // ============================ 节点 ============================

  private normalizeImportText(text: string): string[] {
    return parseSubscriptionContent(text).links
  }

  private describeNoNodes(parsed: SubscriptionParseResult): string {
    if (parsed.unsupported.length > 0) {
      return `内容中的节点均为暂不支持的协议或传输：${summarizeUnsupported(parsed.unsupported)}`
    }
    if (parsed.format === 'singbox' || parsed.format === 'clash') {
      return `订阅配置中没有可用的节点${parsed.invalid > 0 ? `（${parsed.invalid} 个节点字段不完整）` : ''}`
    }
    return '未识别到节点链接。支持 vless://、vmess://、trojan://、ss://、hy2:// 分享链接、Base64 订阅内容、Clash YAML 与 sing-box JSON'
  }

  async importNodes(text: string, subscriptionName?: string): Promise<ImportResult> {
    const parsedContent = parseSubscriptionContent(text)
    const lines = parsedContent.links
    if (lines.length === 0) throw new Error(this.describeNoNodes(parsedContent))
    if (lines.length > 300) throw new Error('一次最多导入 300 个节点')
    const existingCores = new Set(this.store.nodes.map((n) => `${n.source === 'deployed' ? 'deployed' : 'imported'}:${linkCore(n.link)}`))
    const result: ImportResult = { added: 0, updated: 0, skipped: 0, failed: [] }
    const now = Date.now()
    for (const line of lines) {
      try {
        const parsed = parseNodeLink(line)
        const core = linkCore(line)
        if (existingCores.has(`imported:${core}`) || existingCores.has(`deployed:${core}`)) {
          result.skipped++
          continue
        }
        existingCores.add(`imported:${core}`)
        this.store.nodes.push({
          id: randomUUID(),
          name: parsed.name || `${parsed.host}:${parsed.port}`,
          protocol: parsed.protocol,
          host: parsed.host,
          port: parsed.port,
          link: line,
          source: 'imported',
          createdAt: now,
          favorite: false,
          latencyMs: null,
          latencyAt: null
        })
        result.added++
      } catch (e: any) {
        result.failed.push({ line: line.slice(0, 60), reason: String(e?.message || e) })
      }
    }
    if (result.added > 0) {
      this.store.save()
      const unsupportedNote = parsedContent.unsupported.length
        ? `，跳过 ${parsedContent.unsupported.length} 个暂不支持的节点（${summarizeUnsupported(parsedContent.unsupported)}）`
        : ''
      this.logger.success('app', `${subscriptionName ? `已导入「${subscriptionName}」` : '已导入'} ${result.added} 个节点${result.skipped ? `，跳过 ${result.skipped} 个重复项` : ''}${result.failed.length ? `，${result.failed.length} 条无效` : ''}${unsupportedNote}`)
      this.emitState()
    }
    return result
  }

  async updateNode(id: string, patch: { name?: string; favorite?: boolean }): Promise<ProxyNode> {
    const node = this.store.nodes.find((n) => n.id === id)
    if (!node) throw new Error('节点不存在')
    if (patch.name !== undefined) {
      const name = patch.name.trim()
      if (!name) throw new Error('节点名称不能为空')
      if (name.length > 60) throw new Error('节点名称不能超过 60 个字符')
      node.name = name
      node.link = renameLink(node.link, name)
    }
    if (patch.favorite !== undefined) node.favorite = Boolean(patch.favorite)
    this.store.save()
    this.emitState()
    return node
  }

  async removeNode(id: string): Promise<void> {
    const node = this.store.nodes.find((n) => n.id === id)
    if (!node) return
    if (this.proxy.getActiveNodeId() === id) await this.proxy.disconnect().catch(() => undefined)
    this.store.nodes = this.store.nodes.filter((n) => n.id !== id)
    if (this.store.settings.lastNodeId === id) delete this.store.settings.lastNodeId
    this.store.save()
    this.logger.info('app', `已删除节点「${node.name}」`)
    this.emitState()
  }

  private applyProbeResults(results: ProbeResult[]): void {
    const now = Date.now()
    for (const r of results) {
      const node = this.store.nodes.find((n) => n.id === r.id)
      if (!node) continue
      node.latencyMs = r.latencyMs
      node.latencyAt = now
      node.latencyError = r.error
    }
    this.store.save()
    this.emitState()
  }

  async testNode(id: string): Promise<ProbeResult> {
    const node = this.store.nodes.find((n) => n.id === id)
    if (!node) throw new Error('节点不存在')
    try {
      const [res] = await this.proxy.probeNodes([{ id: node.id, link: node.link }])
      this.applyProbeResults([res])
      return res
    } catch (e: any) {
      return { id, latencyMs: null, error: String(e?.message || e) }
    }
  }

  async testAllNodes(): Promise<ProbeResult[]> {
    const nodes = this.store.nodes.map((n) => ({ id: n.id, link: n.link }))
    if (nodes.length === 0) return []
    this.logger.info('app', `开始对 ${nodes.length} 个节点进行真实连通性测速…`)
    let results: ProbeResult[]
    try {
      results = await this.proxy.probeNodes(nodes)
    } catch (e: any) {
      this.logger.error('app', `测速失败：${e?.message || e}`)
      throw e
    }
    this.applyProbeResults(results)
    const okCount = results.filter((r) => r.latencyMs !== null).length
    this.logger.add(okCount > 0 ? 'success' : 'warn', 'app', `测速完成：${okCount} 个节点可用，${results.length - okCount} 个不可用`)
    return results
  }

  // ============================ 订阅 ============================

  private async requestSubscription(url: string, userAgent: string): Promise<Response> {
    let res: Response
    try {
      res = await fetch(url, {
        headers: { 'User-Agent': userAgent, Accept: '*/*' },
        redirect: 'follow',
        signal: AbortSignal.timeout(20_000)
      })
    } catch (e: any) {
      throw new Error(`订阅拉取失败：${e?.message || e}`)
    }
    if (!res.ok) throw new Error(`订阅拉取失败：HTTP ${res.status}`)
    return res
  }

  /** 拉取 Clash proxy-providers 指向的远程节点列表（单个失败不影响其余节点） */
  private async fetchProviderLinks(urls: string[]): Promise<{ links: string[]; unsupported: UnsupportedNode[]; invalid: number }> {
    const links: string[] = []
    const unsupported: UnsupportedNode[] = []
    let invalid = 0
    for (const providerUrl of urls.slice(0, 6)) {
      try {
        const res = await fetch(providerUrl, {
          headers: { 'User-Agent': 'Tianyao/1.0 (Clash; sing-box)', Accept: '*/*' },
          redirect: 'follow',
          signal: AbortSignal.timeout(15_000)
        })
        if (!res.ok) continue
        const parsed = parseSubscriptionContent(await res.text())
        links.push(...parsed.links)
        unsupported.push(...parsed.unsupported)
        invalid += parsed.invalid
      } catch {
        /* 忽略单个 provider 拉取失败 */
      }
    }
    return { links, unsupported, invalid }
  }

  private linksToNodes(links: string[]): { nodes: { parsed: ReturnType<typeof parseNodeLink>; link: string }[]; failed: number } {
    const nodes: { parsed: ReturnType<typeof parseNodeLink>; link: string }[] = []
    const seen = new Set<string>()
    let failed = 0
    for (const line of links) {
      try {
        const parsed = parseNodeLink(line)
        const core = linkCore(line)
        if (seen.has(core)) continue
        seen.add(core)
        nodes.push({ parsed, link: line.trim() })
      } catch {
        failed++
      }
    }
    return { nodes, failed }
  }

  private async fetchSubscriptionNodes(
    url: string
  ): Promise<{ nodes: { parsed: ReturnType<typeof parseNodeLink>; link: string }[]; failed: number; unsupported: UnsupportedNode[] }> {
    let parsedUrl: URL
    try {
      parsedUrl = new URL(url)
    } catch {
      throw new Error('订阅链接格式无效')
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') throw new Error('订阅链接仅支持 http / https')

    // 不同机场会根据 User-Agent 返回不同格式（分享链接列表 / Clash YAML / sing-box JSON）。
    // 首选天耀标识；若内容中解析不出任何节点，再依次尝试常见客户端标识。
    const userAgents = ['Tianyao/1.0 (Clash; sing-box)', 'clash-verge/v1.7.7', 'v2rayN/6.30']
    let primaryDiag: SubscriptionParseResult | null = null
    let fallbackUnsupported: UnsupportedNode[] = []
    let fallbackInvalid = 0
    let lastFetchError: Error | null = null
    for (const ua of userAgents) {
      let res: Response
      try {
        res = await this.requestSubscription(url, ua)
      } catch (e: any) {
        lastFetchError = e instanceof Error ? e : new Error(String(e?.message || e))
        continue
      }
      const parsed = parseSubscriptionContent(await res.text())
      if (!primaryDiag) primaryDiag = parsed
      let links = parsed.links
      let unsupported = parsed.unsupported
      let invalid = parsed.invalid
      if (parsed.providerUrls.length > 0) {
        const extra = await this.fetchProviderLinks(parsed.providerUrls)
        links = links.concat(extra.links)
        unsupported = unsupported.concat(extra.unsupported)
        invalid += extra.invalid
      }
      const { nodes, failed } = this.linksToNodes(links)
      if (nodes.length > 0) return { nodes, failed: failed + invalid, unsupported }
      if (unsupported.length > 0) {
        fallbackUnsupported = fallbackUnsupported.concat(unsupported)
      } else {
        fallbackInvalid = Math.max(fallbackInvalid, invalid + failed)
      }
    }
    if (!primaryDiag && lastFetchError) throw lastFetchError
    if (fallbackUnsupported.length > 0) throw new Error(`订阅中的节点均为暂不支持的协议或传输：${summarizeUnsupported(fallbackUnsupported)}`)
    if (fallbackInvalid > 0) throw new Error(`订阅内容中有 ${fallbackInvalid} 个节点字段不完整，无法导入`)
    throw new Error(
      primaryDiag && (primaryDiag.format === 'clash' || primaryDiag.format === 'singbox')
        ? '订阅配置中没有可用的节点'
        : '订阅内容中没有可识别的节点链接（支持分享链接列表 / Base64 / Clash YAML / sing-box JSON）'
    )
  }

  async addSubscription(url: string, name?: string): Promise<Subscription> {
    const cleanUrl = url.trim()
    const { nodes, unsupported } = await this.fetchSubscriptionNodes(cleanUrl)
    const now = Date.now()
    let host = '订阅'
    try {
      host = new URL(cleanUrl).hostname
    } catch {
      /* ignore */
    }
    const sub: Subscription = {
      id: randomUUID(),
      name: name?.trim() || host,
      url: cleanUrl,
      createdAt: now,
      updatedAt: now,
      nodeCount: 0
    }
    for (const { parsed, link } of nodes) {
      this.store.nodes.push({
        id: randomUUID(),
        name: parsed.name,
        protocol: parsed.protocol,
        host: parsed.host,
        port: parsed.port,
        link,
        source: 'subscription',
        subscriptionId: sub.id,
        createdAt: now,
        favorite: false,
        latencyMs: null,
        latencyAt: null
      })
    }
    sub.nodeCount = nodes.length
    this.store.subscriptions.push(sub)
    this.store.save()
    const unsupportedNote = unsupported.length ? `（跳过 ${unsupported.length} 个暂不支持的节点：${summarizeUnsupported(unsupported)}）` : ''
    this.logger.success('app', `已添加订阅「${sub.name}」，共 ${sub.nodeCount} 个节点${unsupportedNote}`)
    this.emitState()
    return sub
  }

  async refreshSubscription(id: string): Promise<Subscription> {
    const sub = this.store.subscriptions.find((s) => s.id === id)
    if (!sub) throw new Error('订阅不存在')
    try {
      const { nodes, unsupported } = await this.fetchSubscriptionNodes(sub.url)
      const oldNodes = this.store.nodes.filter((n) => n.subscriptionId === id)
      const oldByCore = new Map(oldNodes.map((n) => [linkCore(n.link), n]))
      const active = this.proxy.getActiveNodeId()
      const activeWasInSub = oldNodes.some((n) => n.id === active)
      const removedIds = new Set(oldNodes.map((n) => n.id))
      this.store.nodes = this.store.nodes.filter((n) => n.subscriptionId !== id)
      const now = Date.now()
      for (const { parsed, link } of nodes) {
        const prev = oldByCore.get(linkCore(link))
        this.store.nodes.push({
          id: prev?.id || randomUUID(),
          name: parsed.name,
          protocol: parsed.protocol,
          host: parsed.host,
          port: parsed.port,
          link,
          source: 'subscription',
          subscriptionId: id,
          createdAt: prev?.createdAt || now,
          favorite: prev?.favorite,
          latencyMs: prev && prev.link === link ? prev.latencyMs ?? null : null,
          latencyAt: prev && prev.link === link ? prev.latencyAt ?? null : null
        })
      }
      sub.nodeCount = nodes.length
      sub.updatedAt = now
      sub.lastError = undefined
      this.store.save()
      if (activeWasInSub && active && removedIds.has(active) && !this.store.nodes.some((n) => n.id === active)) {
        await this.proxy.disconnect().catch(() => undefined)
      }
      const unsupportedNote = unsupported.length ? `（跳过 ${unsupported.length} 个暂不支持的节点：${summarizeUnsupported(unsupported)}）` : ''
      this.logger.success('app', `订阅「${sub.name}」已刷新，共 ${sub.nodeCount} 个节点${unsupportedNote}`)
      this.emitState()
      return sub
    } catch (e: any) {
      const msg = String(e?.message || e)
      sub.lastError = msg
      sub.updatedAt = Date.now()
      this.store.save()
      this.logger.error('app', `刷新订阅「${sub.name}」失败：${msg}`)
      this.emitState()
      throw new Error(msg)
    }
  }

  async removeSubscription(id: string): Promise<void> {
    const sub = this.store.subscriptions.find((s) => s.id === id)
    if (!sub) return
    const active = this.proxy.getActiveNodeId()
    const activeInSub = this.store.nodes.some((n) => n.id === active && n.subscriptionId === id)
    if (activeInSub) await this.proxy.disconnect().catch(() => undefined)
    this.store.nodes = this.store.nodes.filter((n) => n.subscriptionId !== id)
    this.store.subscriptions = this.store.subscriptions.filter((s) => s.id !== id)
    this.store.save()
    this.logger.info('app', `已删除订阅「${sub.name}」及其 ${sub.nodeCount} 个节点`)
    this.emitState()
  }

  // ============================ 本机代理 ============================

  async connectProxy(nodeId: string, opts?: { mode?: ProxyMode; port?: number }): Promise<void> {
    const node = this.store.nodes.find((n) => n.id === nodeId)
    if (!node) throw new Error('节点不存在')
    const mode = opts?.mode || this.store.settings.mode || 'rule'
    const port = Number(opts?.port || this.store.settings.mixedPort)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('本地代理端口无效')
    this.store.settings.mode = mode
    this.store.settings.lastNodeId = nodeId
    // TUN 与系统代理互斥：期望开启 TUN 时不再同时启用系统代理
    const wantTun = Boolean(this.store.settings.tunMode)
    this.store.save()
    this.proxy.syncSettings({
      mode,
      mixedPort: this.store.settings.mixedPort,
      systemProxy: this.store.settings.systemProxy && !wantTun,
      tunMode: wantTun
    })
    try {
      await this.proxy.connect(node, { mode, port })
      const st = this.proxy.getStatus()
      let dirty = false
      if (this.store.settings.systemProxy && !st.systemProxyActive) {
        this.store.settings.systemProxy = false
        this.proxy.syncSettings({ systemProxy: false })
        dirty = true
      }
      // TUN 启动失败（如取消授权或内核报错）时已回退为普通模式，这里同步清除期望状态
      if (this.store.settings.tunMode && !st.tunActive) {
        this.store.settings.tunMode = false
        this.proxy.syncSettings({ tunMode: false })
        dirty = true
      }
      if (st.tunActive && this.store.settings.systemProxy) {
        this.store.settings.systemProxy = false
        dirty = true
      }
      if (dirty) this.store.save()
      this.emitState()
    } catch (e: any) {
      const msg = String(e?.message || e)
      this.logger.error('proxy', `连接失败：${msg}`)
      this.emitState()
      throw new Error(msg)
    }
  }

  async disconnectProxy(): Promise<void> {
    await this.proxy.disconnect()
    this.store.settings.systemProxy = false
    this.store.settings.tunMode = false
    this.proxy.syncSettings({ systemProxy: false, tunMode: false })
    this.store.save()
    this.emitState()
  }

  async installNetwork(): Promise<NetworkInstallOutcome> {
    if (!app.isPackaged || process.execPath !== '/Applications/Tianyao.app/Contents/MacOS/Tianyao') {
      throw new Error('请先将天耀安装到「应用程序」文件夹，再从那里打开')
    }
    const outcome = await runNetworkInstaller(process.resourcesPath)
    if (outcome === 'cancelled') return outcome
    if (!(await waitForInstalled(5000))) {
      throw new Error('网络服务已安装但未能启动，请检查系统后台项目权限后重试')
    }
    this.logger.success('app', '天耀网络服务已安装')
    this.emitState()
    return outcome
  }

  private async changeNetwork(operation: Promise<void>): Promise<void> {
    try {
      await operation
    } finally {
      const status = this.proxy.getStatus()
      this.store.settings.systemProxy = status.systemProxyActive
      this.store.settings.tunMode = status.tunActive
      this.store.save()
      this.emitState()
    }
  }

  setSystemProxy(enabled: boolean): Promise<void> {
    return this.changeNetwork(this.proxy.setSystemProxy(enabled))
  }

  setTunMode(enabled: boolean): Promise<void> {
    return this.changeNetwork(this.proxy.setTunMode(enabled))
  }

  async setMode(mode: ProxyMode): Promise<void> {
    if (!['rule', 'global', 'direct'].includes(mode)) throw new Error('模式无效')
    this.store.settings.mode = mode
    this.store.save()
    try {
      await this.proxy.restart(mode)
      this.emitState()
    } catch (e: any) {
      this.logger.error('proxy', `切换模式失败：${e?.message || e}`)
      this.emitState()
      throw new Error(String(e?.message || e))
    }
  }

  async testActiveLatency(): Promise<number | null> {
    return this.proxy.testLatency()
  }

  async exitInfo(): Promise<ExitInfo> {
    return this.proxy.getExitInfo()
  }

  // ============================ 设置与日志 ============================

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const s = this.store.settings
    if (patch.mixedPort !== undefined) {
      const p = Number(patch.mixedPort)
      if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Error('本地代理端口应为 1024–65535 的整数')
      if (p !== s.mixedPort) {
        if (this.proxy.getStatus().running) throw new Error('请先断开代理连接，再修改本地代理端口')
        s.mixedPort = p
      }
    }
    if (patch.accent !== undefined) {
      if (!['aurora', 'ember', 'glacier', 'orchid'].includes(patch.accent)) throw new Error('主题配色无效')
      s.accent = patch.accent
    }
    if (patch.launchAtLogin !== undefined) {
      s.launchAtLogin = Boolean(patch.launchAtLogin)
      try {
        if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.launchAtLogin })
      } catch (e: any) {
        this.logger.warn('app', `设置开机自启失败：${e?.message || e}`)
      }
    }
    if (patch.closeToTray !== undefined) s.closeToTray = Boolean(patch.closeToTray)
    if (patch.autoCheckUpdates !== undefined) s.autoCheckUpdates = Boolean(patch.autoCheckUpdates)
    if (patch.onboarded !== undefined) s.onboarded = Boolean(patch.onboarded)
    if (patch.defaultDeploy) {
      const merged = { ...DEFAULT_DEPLOY, ...patch.defaultDeploy, protocols: { ...DEFAULT_DEPLOY.protocols, ...patch.defaultDeploy.protocols } }
      s.defaultDeploy = merged
    }
    if (patch.mode !== undefined && patch.mode !== s.mode) {
      s.mode = patch.mode
      this.store.save()
      await this.proxy.restart(s.mode)
    }
    this.store.save()
    this.proxy.syncSettings({ mixedPort: s.mixedPort, mode: s.mode })
    this.emitState()
    return s
  }

  clearLogs(): void {
    this.logger.clear()
    this.emit('logs:cleared', null)
  }

  async exportLogs(): Promise<string | null> {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
    const res = await dialog.showSaveDialog(this.window!, {
      title: '导出日志',
      defaultPath: join(app.getPath('desktop'), `tianyao-logs-${stamp}.txt`),
      filters: [{ name: '文本文件', extensions: ['txt', 'log'] }]
    })
    if (res.canceled || !res.filePath) return null
    const lines = this.logger
      .all()
      .map((e) => `[${new Date(e.ts).toISOString()}] [${e.level.toUpperCase()}] [${e.source}] ${e.message}`)
      .join('\n')
    writeFileSync(res.filePath, `${lines}\n`, 'utf8')
    return res.filePath
  }

  // ============================ 更新 ============================

  checkUpdates(manual = false): Promise<UpdateStatus> {
    return this.updater.check(manual)
  }

  downloadUpdate(): Promise<UpdateStatus> {
    return this.updater.download()
  }

  installUpdate(): Promise<void> {
    return this.updater.install()
  }

  // ============================ 应用工具 ============================

  async openExternal(url: string): Promise<void> {
    if (!/^https:\/\//i.test(url)) throw new Error('仅允许打开 HTTPS 链接')
    await shell.openExternal(url)
  }

  async revealDataDir(): Promise<void> {
    await shell.openPath(this.store.dataDir)
  }

  async openLogsDir(): Promise<void> {
    const dir = join(this.store.dataDir, 'updates')
    mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
  }

  async renderQr(text: string, size = 320): Promise<string> {
    if (!text || text.length > 4000) throw new Error('二维码内容无效')
    return QRCode.toDataURL(text, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: Math.min(Math.max(size, 160), 720),
      color: { dark: '#0b1020ff', light: '#ffffffff' }
    })
  }

  async shutdown(): Promise<void> {
    this.stopAllMonitors()
    try {
      await this.proxy.shutdown()
    } catch (e: any) {
      this.logger.warn('proxy', `退出清理时出错：${e?.message || e}`)
    }
    try {
      this.store.save()
    } catch {
      /* ignore */
    }
  }
}

export type { PersistedShape }
