import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import WebSocket from 'ws'
import { CN_DOMAIN_SUFFIXES, DEFAULT_CONTROL_PORT } from '../../shared/constants'
import type {
  ConnectionInfo,
  ExitInfo,
  LogLevel,
  ProbeResult,
  ProxyMode,
  ProxyNode,
  ProxyStats,
  ProxyStatus,
  TrafficSample
} from '../../shared/types'
import { buildClientConfig, buildProbeConfig } from './configs'
import { parseNodeLink } from './links'
import {
  checkCoreConfig,
  clashRequest,
  getFreePort,
  isPortFree,
  randomToken,
  randomHex,
  runProcess,
  waitForClashApi
} from './singbox'
import { stripAnsi } from './logger'
import { installed, NetworkService, type NetworkMode, type Relay } from './network-service'

export interface ProxyHost {
  dataDir: string
  coreBinary(): string
  log(level: LogLevel, message: string): void
  emitStats(stats: ProxyStats): void
  onStatusChanged(): void
}

interface ProxyBackupEntry {
  name: string
  web: { enabled: boolean; server: string; port: number }
  secure: { enabled: boolean; server: string; port: number }
  socks: { enabled: boolean; server: string; port: number }
}

interface ProxyBackup {
  createdAt: number
  services: ProxyBackupEntry[]
}

const PROBE_URL = 'https://www.gstatic.com/generate_204'

function emptyStats(): ProxyStats {
  return { at: Date.now(), up: 0, down: 0, upTotal: 0, downTotal: 0, connections: [], samples: [], running: false }
}

function modeLabel(mode: ProxyMode): string {
  return mode === 'rule' ? '规则分流' : mode === 'global' ? '全局代理' : '直连模式'
}

export class ProxyRuntime {
  private host: ProxyHost
  private child: ChildProcessWithoutNullStreams | null = null
  private ws: WebSocket | null = null
  private wsRetry: NodeJS.Timeout | null = null
  private pollTimer: NodeJS.Timeout | null = null
  private stopping = false
  private exited = false
  private exitWaiters: (() => void)[] = []
  private queue: Promise<unknown> = Promise.resolve()
  private secret = ''
  private runtimeDir: string
  private totals = { up: 0, down: 0 }
  private lastUp = 0
  private lastDown = 0
  private lastTrafficAt = 0
  private samples: TrafficSample[] = []
  private connections: ConnectionInfo[] = []
  private logTail: string[] = []
  private lineBuf = ''
  private probing = false
  private desiredSystemProxy = false
  private desiredTun = false
  private relay?: Relay
  private readonly network = new NetworkService(() => {
    if (!this.status.tunActive && !this.status.systemProxyActive) return
    this.clearNetworkStatus(this.status.systemProxyActive)
    this.host.log('error', '天耀网络服务中断，已切回本地端口')
  })
  private status: ProxyStatus

  constructor(host: ProxyHost, initial: { port: number; mode: ProxyMode }) {
    this.host = host
    this.runtimeDir = join(host.dataDir, 'runtime')
    mkdirSync(this.runtimeDir, { recursive: true })
    this.status = {
      running: false,
      mode: initial.mode,
      port: initial.port,
      controlPort: DEFAULT_CONTROL_PORT,
      systemProxyActive: false,
      systemProxyNeedsRestore: false,
      tunActive: false,
      mixedListen: '127.0.0.1',
      lastLatencyMs: null
    }
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  syncSettings(patch: { mixedPort?: number; mode?: ProxyMode; systemProxy?: boolean; tunMode?: boolean }): void {
    if (patch.mode) this.status.mode = patch.mode
    if (patch.mixedPort && !this.status.running) this.status.port = patch.mixedPort
    if (patch.systemProxy !== undefined) this.desiredSystemProxy = patch.systemProxy
    if (patch.tunMode !== undefined) this.desiredTun = patch.tunMode
    this.host.onStatusChanged()
  }

  getStatus(): ProxyStatus {
    return { ...this.status, networkInstalled: installed() }
  }

  snapshotStats(): ProxyStats {
    return {
      at: Date.now(),
      up: this.lastUp,
      down: this.lastDown,
      upTotal: this.totals.up,
      downTotal: this.totals.down,
      connections: [...this.connections],
      samples: [...this.samples],
      running: this.status.running
    }
  }

  getActiveNodeId(): string | undefined {
    return this.status.running ? this.status.nodeId : undefined
  }

  connect(node: ProxyNode, opts: { mode?: ProxyMode; port?: number } = {}): Promise<void> {
    return this.enqueue(async () => {
      await this.startInternal(node, opts.mode ?? this.status.mode, opts.port ?? this.status.port)
    })
  }

  disconnect(): Promise<void> {
    return this.enqueue(() => this.stopInternal(true, '用户断开连接'))
  }

  restart(mode?: ProxyMode): Promise<void> {
    return this.enqueue(async () => {
      if (mode) this.status.mode = mode
      if (!this.status.running || !this.status.nodeId) return
      const node = this.nodeLookup?.(this.status.nodeId)
      if (!node) return this.stopInternal(true, '当前节点已不存在')
      await this.startInternal(node, this.status.mode, this.status.port)
    })
  }

  setTunMode(enabled: boolean): Promise<void> {
    return this.enqueue(() => this.switchNetwork(enabled ? 'tun' : 'off'))
  }

  setSystemProxy(enabled: boolean): Promise<void> {
    return this.enqueue(() => this.switchNetwork(enabled ? 'proxy' : 'off'))
  }

  private clearNetworkStatus(restore = false): void {
    this.status.systemProxyActive = this.desiredSystemProxy = false
    this.status.tunActive = this.desiredTun = false
    this.status.systemProxyNeedsRestore = restore
    this.host.onStatusChanged()
  }

  private async switchNetwork(mode: NetworkMode): Promise<void> {
    if (mode !== 'off' && !this.status.running) throw new Error('请先连接代理节点')
    if (mode !== 'off' && process.platform !== 'darwin') throw new Error('网络接管仅支持 macOS')
    if (existsSync(this.backupPath)) await this.restoreLegacyProxy()
    const current = this.status.tunActive ? 'tun' : this.status.systemProxyActive ? 'proxy' : 'off'
    if (mode === current && !this.status.systemProxyNeedsRestore) return
    try {
      await this.network.apply(mode, this.status.port, this.relay)
    } catch (error) {
      const needRestore = current === 'proxy' || this.status.systemProxyNeedsRestore || String(error).includes('恢复失败')
      this.network.close()
      this.clearNetworkStatus(needRestore)
      throw error
    }
    if (mode !== 'off' && !this.status.running) {
      this.network.close()
      throw new Error('本地内核已退出，网络接管已取消')
    }
    this.status.tunActive = this.desiredTun = mode === 'tun'
    this.status.systemProxyActive = this.desiredSystemProxy = mode === 'proxy'
    this.status.systemProxyNeedsRestore = false
    this.host.log('info', mode === 'off' ? '已关闭网络接管' : mode === 'tun' ? '已开启 TUN 虚拟网卡' : '已开启系统代理')
    this.host.onStatusChanged()
  }

  nodeLookup?: (id: string) => ProxyNode | undefined

  private setStatusFromIdle(error?: string): void {
    const keepMode = this.status.mode
    const keepPort = this.status.port
    this.status = {
      running: false,
      mode: keepMode,
      port: keepPort,
      controlPort: this.status.controlPort,
      systemProxyActive: this.status.systemProxyActive,
      systemProxyNeedsRestore: this.status.systemProxyNeedsRestore,
      tunActive: false,
      mixedListen: '127.0.0.1',
      lastLatencyMs: null,
      error
    }
  }

  private emitStats(): void {
    this.host.emitStats(this.snapshotStats())
  }

  /** 以当前用户身份启动普通本地内核并等待 Clash API 就绪 */
  private async spawnLocalCore(bin: string, controlPort: number, config: Record<string, any>): Promise<void> {
    const file = join(this.runtimeDir, 'client.json')
    writeFileSync(file, JSON.stringify(config, null, 2), { mode: 0o600 })
    chmodSync(file, 0o600)
    const child = spawn(bin, ['run', '-c', file, '-D', this.runtimeDir], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env }
    })
    this.child = child
    try {
      child.stdin.end()
    } catch {
      /* ignore */
    }
    const onData = (chunk: Buffer): void => this.ingestCoreOutput(chunk.toString())
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('error', (err) => {
      this.exited = true
      this.logTail.push(String(err?.message || err))
      this.flushExitWaiters()
    })
    child.on('exit', (code, signal) => {
      this.exited = true
      this.flushExitWaiters()
      if (this.child === child) this.child = null
      if (!this.stopping && this.status.running) {
        const tail = this.logTail.slice(-3).join(' | ')
        this.host.log('error', `代理内核意外退出（code=${code}, signal=${signal}）${tail ? `：${tail}` : ''}`)
        this.closeTraffic()
        this.connections = []
        this.network.close()
        this.clearNetworkStatus(this.status.systemProxyActive)
        this.setStatusFromIdle(`代理内核意外退出${tail ? `：${tail.slice(0, 200)}` : ''}`)
        this.emitStats()
        this.host.onStatusChanged()
      }
    })
    const ready = await waitForClashApi(controlPort, this.secret, () => !this.exited, 7000)
    if (!ready) {
      const tail = this.logTail.slice(-4).join('\n')
      await this.killChild()
      this.setStatusFromIdle('内核启动失败')
      this.emitStats()
      this.host.onStatusChanged()
      throw new Error(`本地代理内核启动失败${tail ? `：${tail.slice(0, 400)}` : '（启动超时）'}`)
    }
  }

  /** 生成并校验客户端配置（不启动内核） */
  private async prepareRuntime(
    node: ProxyNode,
    mode: ProxyMode,
    port: number
  ): Promise<{ bin: string; config: Record<string, any>; controlPort: number }> {
    let outbound: Record<string, any>
    try {
      outbound = parseNodeLink(node.link).outbound
    } catch (e: any) {
      throw new Error(`节点配置无效：${e?.message || e}`)
    }
    if (!(await isPortFree(port))) {
      throw new Error(`本地端口 ${port} 已被占用，请在「设置」中更换本地端口`)
    }
    this.status.mode = mode
    this.status.port = port
    let controlPort = DEFAULT_CONTROL_PORT
    while (controlPort === port || controlPort === this.relay?.port || !(await isPortFree(controlPort))) controlPort = await getFreePort()
    this.status.controlPort = controlPort
    this.secret = randomToken(18)
    if (!this.relay || this.relay.port === port) {
      let relayPort = await getFreePort()
      while (relayPort === port || relayPort === controlPort) relayPort = await getFreePort()
      this.relay = { port: relayPort, key: randomHex(16) }
    }
    const config = buildClientConfig({ outbound, mode, port, controlPort, secret: this.secret, relay: this.relay })
    const bin = this.host.coreBinary()
    const chk = await checkCoreConfig(bin, config, this.runtimeDir)
    if (!chk.ok) throw new Error(`客户端配置校验失败：${chk.error || '未知错误'}`)
    return { bin, config, controlPort }
  }

  /** 逐行解析内核输出：写入日志尾部，并把 ERROR / WARN 转记到应用日志 */
  private ingestCoreOutput(text: string): void {
    this.lineBuf += text
    const lines = this.lineBuf.split(/\r?\n/)
    this.lineBuf = lines.pop() || ''
    for (const raw of lines) {
      const line = stripAnsi(raw).trim()
      if (!line) continue
      this.logTail.push(line)
      if (this.logTail.length > 30) this.logTail.shift()
      if (/FATAL|ERROR|panic/i.test(line)) this.host.log('error', `client: ${line.slice(0, 600)}`)
      else if (/WARN/i.test(line)) this.host.log('warn', `client: ${line.slice(0, 600)}`)
    }
  }

  private async startInternal(node: ProxyNode, mode: ProxyMode, port: number): Promise<void> {
    // Only the unprivileged core changes when switching nodes or routing modes.
    const keep = this.status.running && this.status.port === port
    const desired = this.desiredTun ? 'tun' : this.desiredSystemProxy ? 'proxy' : 'off'
    if (this.child) await this.stopInternal(!keep, '切换配置', keep)
    let controlPort: number
    try {
      const runtime = await this.prepareRuntime(node, mode, port)
      controlPort = runtime.controlPort
      this.logTail = []
      this.lineBuf = ''
      this.exited = false
      this.stopping = false
      await this.spawnLocalCore(runtime.bin, controlPort, runtime.config)
    } catch (error) {
      await this.stopInternal(true, '本地代理启动失败')
      throw error
    }
    this.totals = { up: 0, down: 0 }
    this.lastUp = 0
    this.lastDown = 0
    this.lastTrafficAt = 0
    this.samples = []
    this.connections = []
    this.status = {
      running: true,
      nodeId: node.id,
      nodeName: node.name,
      mode,
      port,
      controlPort,
      startedAt: Date.now(),
      systemProxyActive: this.status.systemProxyActive,
      systemProxyNeedsRestore: this.status.systemProxyNeedsRestore,
      tunActive: this.status.tunActive,
      mixedListen: '127.0.0.1',
      lastLatencyMs: null
    }
    this.host.log('success', `代理已启动${this.status.tunActive ? ' · TUN 全局接管' : ''} · ${node.name} · ${modeLabel(mode)} · 本地端口 ${port}`)
    this.openTraffic()
    this.scheduleConnPoll()
    this.emitStats()
    this.host.onStatusChanged()

    if (desired !== 'off') {
      try {
        await this.switchNetwork(desired)
      } catch (error) {
        this.host.log('warn', '已保留普通连接，网络接管未启用。' + String(error))
      }
    }
    setTimeout(() => {
      if (this.status.running) void this.testLatency().catch(() => null)
    }, 450)
  }

  private flushExitWaiters(): void {
    const ws = this.exitWaiters.splice(0)
    for (const w of ws) w()
  }

  private waitForExit(timeoutMs = 2500): Promise<void> {
    if (!this.child || this.exited) return Promise.resolve()
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, timeoutMs)
      this.exitWaiters.push(() => {
        clearTimeout(timer)
        resolve()
      })
    })
  }

  private async killChild(): Promise<void> {
    const child = this.child
    if (!child) return
    try {
      child.kill('SIGTERM')
    } catch {
      /* ignore */
    }
    await this.waitForExit(2000)
    if (this.child === child && !this.exited) {
      try {
        child.kill('SIGKILL')
      } catch {
        /* ignore */
      }
      await this.waitForExit(800)
    }
    if (this.child === child) this.child = null
  }

  private closeTraffic(): void {
    if (this.wsRetry) {
      clearTimeout(this.wsRetry)
      this.wsRetry = null
    }
    if (this.pollTimer) {
      clearTimeout(this.pollTimer)
      this.pollTimer = null
    }
    if (this.ws) {
      const ws = this.ws
      this.ws = null
      try {
        // 握手过程中关闭会异步触发 error，保留错误处理器；旧连接不再接收流量。
        ws.removeAllListeners('message')
        ws.close()
      } catch {
        /* ignore */
      }
    }
  }

  private async stopInternal(restoreProxy: boolean, reason: string, keepStatus = false): Promise<void> {
    const wasRunning = this.status.running
    this.stopping = true
    this.closeTraffic()
    if (restoreProxy) {
      try {
        if (this.status.tunActive || this.status.systemProxyActive || this.status.systemProxyNeedsRestore) {
          await this.switchNetwork('off')
        }
      } catch (error) {
        this.host.log('warn', '网络恢复失败，' + String(error))
      } finally {
        this.network.close()
        this.relay = undefined
      }
    }
    await this.killChild()
    const prevNode = this.status.nodeName
    this.connections = []
    this.samples = []
    this.totals = { up: 0, down: 0 }
    this.lastUp = 0
    this.lastDown = 0
    if (!keepStatus) this.setStatusFromIdle()
    if (wasRunning) this.host.log('info', `代理已断开${prevNode ? ` · ${prevNode}` : ''}（${reason}）`)
    if (!keepStatus) {
      this.emitStats()
      this.host.onStatusChanged()
    }
    this.stopping = false
  }

  // ---------------- 流量与连接监控 ----------------

  private openTraffic(): void {
    if (!this.status.running) return
    const url = `ws://127.0.0.1:${this.status.controlPort}/traffic?token=${encodeURIComponent(this.secret)}`
    let ws: WebSocket
    try {
      ws = new WebSocket(url, { handshakeTimeout: 4000 })
    } catch {
      return
    }
    this.ws = ws
    ws.on('message', (data) => {
      try {
        const j = JSON.parse(data.toString())
        this.onTraffic(Number(j.up) || 0, Number(j.down) || 0)
      } catch {
        /* ignore */
      }
    })
    ws.on('close', () => {
      if (this.ws === ws) {
        this.ws = null
        if (this.status.running && !this.stopping) {
          this.wsRetry = setTimeout(() => this.openTraffic(), 1200)
        }
      }
    })
    ws.on('error', () => {
      /* close 会触发重连 */
    })
  }

  private onTraffic(up: number, down: number): void {
    const now = Date.now()
    const dt = this.lastTrafficAt ? Math.min(3, Math.max(0.2, (now - this.lastTrafficAt) / 1000)) : 1
    this.lastTrafficAt = now
    this.totals.up += up * dt
    this.totals.down += down * dt
    this.lastUp = up
    this.lastDown = down
    this.samples.push({ t: now, up, down })
    if (this.samples.length > 60) this.samples.splice(0, this.samples.length - 60)
    this.emitStats()
  }

  private scheduleConnPoll(): void {
    if (!this.status.running) return
    this.pollTimer = setTimeout(async () => {
      try {
        const data = await clashRequest<{ connections?: any[] }>(this.status.controlPort, this.secret, '/connections', 'GET', 3000)
        const list: ConnectionInfo[] = (data.connections || []).slice(0, 40).map((c: any) => ({
          id: String(c.id || ''),
          host: String(c.metadata?.host || c.metadata?.destinationIP || ''),
          ip: String(c.metadata?.destinationIP || ''),
          port: Number(c.metadata?.destinationPort || 0),
          network: String(c.metadata?.network || 'tcp'),
          rule: String(c.rule || ''),
          chains: Array.isArray(c.chains) ? c.chains.map(String) : [],
          upload: Number(c.upload || 0),
          download: Number(c.download || 0),
          start: String(c.start || '')
        }))
        this.connections = list
        this.emitStats()
      } catch {
        // 本地内核切换时请求可能短暂失败，退出事件负责清理。
      }
      if (this.status.running) this.scheduleConnPoll()
    }, 1500)
  }

  async testLatency(): Promise<number | null> {
    if (!this.status.running) return null
    try {
      const url = encodeURIComponent(PROBE_URL)
      const r = await clashRequest<{ delay: number }>(
        this.status.controlPort,
        this.secret,
        `/proxies/proxy/delay?url=${url}&timeout=6000`,
        'GET',
        8000
      )
      const delay = Number(r.delay)
      this.status.lastLatencyMs = Number.isFinite(delay) && delay > 0 ? delay : null
      this.host.onStatusChanged()
      return this.status.lastLatencyMs
    } catch {
      this.status.lastLatencyMs = null
      this.host.onStatusChanged()
      return null
    }
  }

  // ---------------- 出口 IP 检测 ----------------

  async getExitInfo(): Promise<ExitInfo> {
    if (!this.status.running) throw new Error('请先连接代理后再检测出口 IP')
    const started = Date.now()
    const r = await runProcess(
      'curl',
      ['-sS', '-m', '14', '-x', `http://127.0.0.1:${this.status.port}`, 'https://ipwho.is/'],
      { timeoutMs: 18_000 }
    )
    if (r.code !== 0) {
      throw new Error(`出口检测失败：${(r.stderr || '网络请求失败').trim().slice(0, 160)}`)
    }
    try {
      const j = JSON.parse(r.stdout)
      if (j.success === false || !j.ip) throw new Error(j.message || '未获取到出口 IP')
      return {
        ip: String(j.ip),
        country: j.country || undefined,
        countryCode: j.country_code || undefined,
        city: j.city || undefined,
        isp: j.connection?.isp || j.connection?.org || undefined,
        latencyMs: Date.now() - started,
        checkedAt: Date.now()
      }
    } catch (e: any) {
      throw new Error(`出口检测失败：${e?.message || '响应解析失败'}`)
    }
  }

  // ---------------- 临时内核并发测速 ----------------

  async probeNodes(nodes: { id: string; link: string }[]): Promise<ProbeResult[]> {
    const results = new Map<string, ProbeResult>()
    const items: { id: string; tag: string; outbound: Record<string, any> }[] = []
    nodes.forEach((n) => {
      try {
        const parsed = parseNodeLink(n.link)
        items.push({ id: n.id, tag: `probe-${items.length}`, outbound: parsed.outbound })
      } catch (e: any) {
        results.set(n.id, { id: n.id, latencyMs: null, error: `链接无效：${e?.message || e}` })
      }
    })
    if (items.length === 0) return nodes.map((n) => results.get(n.id)!)

    if (this.probing) throw new Error('正在测速中，请稍候…')
    this.probing = true
    const bin = this.host.coreBinary()
    const apiPort = await getFreePort()
    const secret = randomToken(12)
    const configPath = join(this.runtimeDir, 'probe.json')
    const config = buildProbeConfig(
      items.map((it) => ({ tag: it.tag, outbound: it.outbound })),
      apiPort,
      secret
    )
    writeFileSync(configPath, JSON.stringify(config, null, 2), { mode: 0o600 })
    let child: ChildProcessWithoutNullStreams | null = null
    let exited = false
    const tail: string[] = []
    try {
      child = spawn(bin, ['run', '-c', configPath, '-D', this.runtimeDir], { stdio: ['pipe', 'pipe', 'pipe'] })
      try {
        child.stdin.end()
      } catch {
        /* ignore */
      }
      const collect = (d: Buffer): void => {
        const line = stripAnsi(d.toString()).trim()
        if (line) {
          tail.push(line)
          if (tail.length > 12) tail.shift()
        }
      }
      child.stdout.on('data', collect)
      child.stderr.on('data', collect)
      child.on('exit', () => {
        exited = true
      })
      child.on('error', () => {
        exited = true
      })
      const ready = await waitForClashApi(apiPort, secret, () => !exited, 6000)
      if (!ready) {
        const err = `测速内核启动失败${tail.length ? `：${tail.slice(-1)[0].slice(0, 160)}` : ''}`
        for (const it of items) results.set(it.id, { id: it.id, latencyMs: null, error: err })
      } else {
        const url = encodeURIComponent(PROBE_URL)
        let cursor = 0
        const worker = async (): Promise<void> => {
          while (cursor < items.length) {
            const it = items[cursor++]
            try {
              const r = await clashRequest<{ delay: number }>(
                apiPort,
                secret,
                `/proxies/${it.tag}/delay?url=${url}&timeout=6000`,
                'GET',
                8000
              )
              const delay = Number(r.delay)
              if (Number.isFinite(delay) && delay > 0) results.set(it.id, { id: it.id, latencyMs: delay })
              else results.set(it.id, { id: it.id, latencyMs: null, error: '超时' })
            } catch (e: any) {
              const msg = String(e?.message || e)
              results.set(it.id, {
                id: it.id,
                latencyMs: null,
                error: /timeout|deadline|超时/i.test(msg) ? '超时' : '不可达'
              })
            }
          }
        }
        await Promise.all(Array.from({ length: Math.min(4, items.length) }, () => worker()))
      }
    } finally {
      if (child) {
        try {
          child.kill('SIGTERM')
        } catch {
          /* ignore */
        }
        await new Promise((r) => setTimeout(r, 200))
        if (!exited) {
          try {
            child.kill('SIGKILL')
          } catch {
            /* ignore */
          }
        }
      }
      try {
        rmSync(configPath, { force: true })
      } catch {
        /* ignore */
      }
      this.probing = false
    }
    return nodes.map((n) => results.get(n.id) || { id: n.id, latencyMs: null, error: '不可达' })
  }

  // ---------------- macOS 系统代理 ----------------

  private get backupPath(): string {
    return join(this.runtimeDir, 'system-proxy-backup.json')
  }

  private readBackup(): ProxyBackup | null {
    try {
      if (!existsSync(this.backupPath)) return null
      return JSON.parse(readFileSync(this.backupPath, 'utf8')) as ProxyBackup
    } catch {
      return null
    }
  }

  private async networkSetup(args: string[]): Promise<string> {
    const r = await runProcess('/usr/sbin/networksetup', args, { timeoutMs: 8000 })
    if (r.code !== 0 || /\*\* Error:/i.test(r.stdout)) {
      throw new Error((r.stderr || r.stdout).trim().slice(0, 200) || '无法修改 macOS 网络设置')
    }
    return r.stdout
  }

  private async readServiceProxy(name: string): Promise<ProxyBackupEntry> {
    const read = async (flag: string) => {
      const out = await this.networkSetup([flag, name])
      const enabled = out.match(/^Enabled:[ \t]*(Yes|No)/im)?.[1]
      if (!enabled) throw new Error('无法读取 macOS 系统代理设置')
      return {
        enabled: enabled.toLowerCase() === 'yes',
        server: out.match(/^Server:[ \t]*(.*)$/im)?.[1].trim() || '',
        port: Number(out.match(/^Port:[ \t]*(\d+)/im)?.[1] || 0)
      }
    }
    const [web, secure, socks] = await Promise.all([read('-getwebproxy'), read('-getsecurewebproxy'), read('-getsocksfirewallproxy')])
    return { name, web, secure, socks }
  }

  private async matchesProxy(target: ProxyBackup): Promise<boolean> {
    const matches = await Promise.all(target.services.map(async expected => {
      const actual = await this.readServiceProxy(expected.name)
      return (['web', 'secure', 'socks'] as const).every(key => {
        const a = actual[key], b = expected[key]
        return a.enabled === b.enabled && (!b.enabled || (a.server === b.server && a.port === b.port))
      })
    }))
    return matches.every(Boolean)
  }

  private proxyCommands(backup: ProxyBackup): string[][] {
    const cmds: string[][] = []
    for (const e of backup.services) {
      if (e.web.enabled) cmds.push(['-setwebproxy', e.name, e.web.server, String(e.web.port || 80)])
      else cmds.push(['-setwebproxystate', e.name, 'off'])
      if (e.secure.enabled) cmds.push(['-setsecurewebproxy', e.name, e.secure.server, String(e.secure.port || 443)])
      else cmds.push(['-setsecurewebproxystate', e.name, 'off'])
      if (e.socks.enabled) cmds.push(['-setsocksfirewallproxy', e.name, e.socks.server, String(e.socks.port || 1080)])
      else cmds.push(['-setsocksfirewallproxystate', e.name, 'off'])
    }
    return cmds
  }

  // Only for migration from v1.0.15 and earlier. Never request a password.
  private async restoreLegacyProxy(): Promise<void> {
    const backup = this.readBackup()
    if (!backup) throw new Error('旧版系统代理备份无法读取')
    if (!(await this.matchesProxy(backup))) {
      for (const args of this.proxyCommands(backup)) await this.networkSetup(args)
      if (!(await this.matchesProxy(backup))) throw new Error('旧版系统代理设置尚未还原')
    }
    rmSync(this.backupPath, { force: true })
    this.status.systemProxyNeedsRestore = false
  }

  async recoverSystemProxyOnStartup(): Promise<void> {
    if (process.platform !== 'darwin') return
    rmSync(join(this.runtimeDir, 'tun-run.sh'), { force: true })
    if (!existsSync(this.backupPath)) return
    try {
      await this.restoreLegacyProxy()
    } catch {
      this.status.systemProxyNeedsRestore = true
      this.host.log('warn', '请在「概览」点击「立即恢复系统代理」')
    }
  }

  shutdown(): Promise<void> {
    return this.enqueue(() => this.stopInternal(true, '应用退出'))
  }
}

export { CN_DOMAIN_SUFFIXES, emptyStats }
