import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs'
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
  runProcess,
  waitForClashApi
} from './singbox'
import { stripAnsi } from './logger'
import { MacAuthorization } from './mac-authorization'
import { TUN_RUNNER_SCRIPT } from './tun-runner'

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

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

function isAdminCancel(msg: string): boolean {
  return /cancel|取消|User canceled|-128/i.test(msg)
}

function modeLabel(mode: ProxyMode): string {
  return mode === 'rule' ? '规则分流' : mode === 'global' ? '全局代理' : '直连模式'
}

/** 读取脚本写入的 pid 文件（不存在或内容无效时返回 0） */
function readPidFile(path: string): number {
  try {
    if (!existsSync(path)) return 0
    const n = Number(readFileSync(path, 'utf8').trim())
    return Number.isInteger(n) && n > 0 ? n : 0
  } catch {
    return 0
  }
}

/** 判断进程是否存在；对 root 进程（EPERM）同样视为存活 */
function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e: any) {
    return e?.code === 'EPERM'
  }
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
  private readonly tunAuthorization = new MacAuthorization()
  private readonly proxyAuthorization = new MacAuthorization()
  private desiredTun = false
  private tunActive = false
  private tunReloading = false
  private tunHbFails = 0
  private tunLogTimer: NodeJS.Timeout | null = null
  private tunLogOffset = 0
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
    return { ...this.status }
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
      // 持续连接时切换节点可复用已有内核的重载机制，无需重新请求系统授权。
      if (this.tunActive && this.desiredTun && (opts.port ?? this.status.port) === this.status.port) {
        await this.reloadTunInternal(node, opts.mode ?? this.status.mode, this.status.port)
        return
      }
      // 若设置里期望 TUN，但管理员授权被取消或 TUN 启动失败，则回退为普通模式继续连接（不抛错）
      await this.startInternal(node, opts.mode ?? this.status.mode, opts.port ?? this.status.port, { tolerateTunFailure: true })
    })
  }

  disconnect(): Promise<void> {
    return this.enqueue(() => this.stopInternal(true, '用户断开连接'))
  }

  restart(mode?: ProxyMode): Promise<void> {
    return this.enqueue(async () => {
      // 等待前一次 TUN 切换结束后再应用新模式，避免被启动完成时的旧状态覆盖。
      if (mode) this.status.mode = mode
      const nodeId = this.status.nodeId
      if (!this.status.running || !nodeId) return
      const node = this.nodeLookup?.(nodeId)
      if (this.tunActive) {
        // TUN 模式：由 root 守护脚本热重启内核，无需再次输入管理员密码
        if (!node) {
          await this.stopInternal(true, '当前节点已不存在')
          this.host.log('warn', '当前节点已不存在，已断开连接')
          return
        }
        await this.reloadTunInternal(node, this.status.mode, this.status.port)
        return
      }
      await this.stopInternal(false, '重新加载配置')
      if (!node) {
        this.host.log('warn', '当前节点已不存在，已断开连接')
        return
      }
      await this.startInternal(node, this.status.mode, this.status.port)
    })
  }

  /**
   * 开启 / 关闭 TUN 模式（虚拟网卡全局接管）。
   * 开启：以管理员权限启动 root 守护内核；若系统代理处于开启状态，会在同一次授权中一并还原。
   * 关闭：结束 root 内核并切回普通本地内核；连接保持不断开。
   */
  setTunMode(enabled: boolean): Promise<void> {
    return this.enqueue(async () => {
      if (enabled) {
        if (process.platform !== 'darwin') throw new Error('TUN 模式目前仅支持 macOS')
        if (!this.status.running || !this.status.nodeId) throw new Error('请先连接代理节点，再开启 TUN 模式')
        if (this.tunActive) return
        const node = this.nodeLookup?.(this.status.nodeId)
        if (!node) throw new Error('当前节点不存在')
        let preScript = ''
        const backup = this.readBackup()
        if ((this.status.systemProxyActive || this.status.systemProxyNeedsRestore) && backup) {
          preScript = this.proxyScript(backup)
          this.desiredSystemProxy = false
        }
        this.desiredTun = true
        try {
          await this.startInternal(node, this.status.mode, this.status.port, { preScript })
        } catch (e) {
          // startInternal 已回退到普通本地内核；若连本地内核都没能拉起，则先恢复普通连接再抛出原错误
          this.desiredTun = false
          if (!this.child && !this.tunActive) {
            try {
              await this.startInternal(node, this.status.mode, this.status.port)
            } catch {
              /* 忽略二次失败，向上抛出原始错误 */
            }
          }
          throw e
        }
        if (preScript && this.tunActive) this.host.log('info', '已同时关闭 macOS 系统代理，由 TUN 模式接管全局流量')
      } else {
        await this.disableTunInternal()
      }
    })
  }

  private async disableTunInternal(): Promise<void> {
    this.desiredTun = false
    if (!this.tunActive) return
    const nodeId = this.status.nodeId
    const node = nodeId ? this.nodeLookup?.(nodeId) : undefined
    const mode = this.status.mode
    const port = this.status.port
    this.stopping = true
    this.closeTraffic()
    await this.stopRootCore()
    this.stopping = false
    if (!node) {
      this.setStatusFromIdle()
      this.emitStats()
      this.host.onStatusChanged()
      return
    }
    await this.startInternal(node, mode, port)
    this.host.log('info', 'TUN 模式已关闭，代理已切回本地混合端口')
    this.host.onStatusChanged()
  }

  nodeLookup?: (id: string) => ProxyNode | undefined

  private setStatusFromIdle(error?: string): void {
    const keepMode = this.status.mode
    const keepPort = this.status.port
    this.tunActive = false
    this.tunHbFails = 0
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
    port: number,
    tun: boolean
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
    if (!(await isPortFree(controlPort))) controlPort = await getFreePort()
    this.status.controlPort = controlPort
    this.secret = randomToken(18)
    const config = buildClientConfig({ outbound, mode, port, controlPort, secret: this.secret, tun })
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

  private async startInternal(
    node: ProxyNode,
    mode: ProxyMode,
    port: number,
    opts: { preScript?: string; tolerateTunFailure?: boolean } = {}
  ): Promise<void> {
    // 停止旧实例；保留系统代理（重启场景），稍后按需重新应用
    if (this.child || this.tunActive) await this.stopInternal(false, '切换配置')

    const wantTun = this.desiredTun && process.platform === 'darwin'
    let runtime = await this.prepareRuntime(node, mode, port, wantTun)

    this.logTail = []
    this.lineBuf = ''
    this.exited = false
    this.stopping = false
    this.tunHbFails = 0

    let tunError: string | null = null
    let startedTun = false
    if (wantTun) {
      try {
        await this.launchRootCore(runtime.bin, runtime.config, opts.preScript || '')
        // 守护脚本写入 wrapper.pid 后才会拉起内核并开放 Clash API
        const tW = Date.now()
        while (Date.now() - tW < 3000 && !this.tunWrapperAlive()) await new Promise((r) => setTimeout(r, 80))
        // 仅在授权命令执行成功后清除系统代理备份，取消或拒绝授权时仍需保留。
        if (opts.preScript) {
          const backup = this.readBackup()
          if (!backup || !(await this.matchesProxy(backup).catch(() => false))) {
            this.status.systemProxyNeedsRestore = true
            throw new Error('系统代理尚未成功还原，请点击「立即恢复系统代理」')
          }
          this.removeBackup()
          this.status.systemProxyActive = false
          this.status.systemProxyNeedsRestore = false
          this.desiredSystemProxy = false
        }
        startedTun = true
      } catch (e: any) {
        tunError = String(e?.message || e)
        this.desiredTun = false
        this.host.log('warn', `TUN 模式启动失败：${tunError}`)
        await this.stopRootCore()
      }
    }

    if (startedTun) {
      const ready = await waitForClashApi(runtime.controlPort, this.secret, () => this.tunWrapperAlive(), 8000)
      if (ready) {
        this.tunActive = true
        this.startTunLogTail()
      } else {
        const tail = this.readTunCoreLog(1200).trim().split(/\r?\n/).slice(-4).join('\n')
        await this.stopRootCore()
        this.desiredTun = false
        tunError = `TUN 模式内核启动失败${tail ? `：${tail.slice(0, 400)}` : '（启动超时）'}`
        this.host.log('warn', tunError)
        startedTun = false
      }
    }

    // 不能把带 tun-in 的配置交给普通用户进程，否则二次权限错误会掩盖真正的失败原因。
    if (wantTun && !startedTun) {
      runtime = await this.prepareRuntime(node, mode, port, false)
    }
    const { bin, controlPort, config } = runtime
    if (!startedTun) await this.spawnLocalCore(bin, controlPort, config)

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
      tunActive: startedTun,
      mixedListen: '127.0.0.1',
      lastLatencyMs: null
    }
    this.host.log('success', `代理已启动${startedTun ? ' · TUN 全局接管' : ''} · ${node.name} · ${modeLabel(mode)} · 本地端口 ${port}`)
    this.openTraffic()
    this.scheduleConnPoll()
    this.emitStats()
    this.host.onStatusChanged()

    if (startedTun) {
      if (this.status.systemProxyActive || this.status.systemProxyNeedsRestore) {
        try {
          await this.disableSystemProxy()
        } catch (e: any) {
          this.host.log('warn', `关闭系统代理失败：${e?.message || e}`)
        }
      }
      this.desiredSystemProxy = false
      this.host.onStatusChanged()
    } else if (this.desiredSystemProxy) {
      try {
        await this.enableSystemProxy(port)
        this.status.systemProxyActive = true
        this.status.systemProxyNeedsRestore = false
        this.host.log('success', '已自动将 macOS 系统代理指向天耀')
      } catch (e: any) {
        this.host.log('warn', `自动设置系统代理失败：${e?.message || e}`)
        this.status.systemProxyActive = false
      }
      this.host.onStatusChanged()
    }

    setTimeout(() => {
      if (this.status.running) void this.testLatency().catch(() => null)
    }, 450)

    // 本地内核已就绪；若调用方要求必须开启 TUN（如用户主动点开关），把失败原因抛给界面
    if (tunError && !opts.tolerateTunFailure) {
      if (isAdminCancel(tunError)) throw new Error(tunError)
      let reason = tunError
      if (tunError.endsWith('授权被拒绝')) {
        reason = '未获得管理员权限，请重新开启 TUN 并完成系统授权'
      } else if (/operation not permitted|permission denied/i.test(tunError)) {
        reason = 'macOS 拒绝创建虚拟网卡，请检查系统权限'
      }
      throw new Error(reason + '。已恢复普通代理连接。')
    }
  }

  // ---------------- TUN 模式（root 守护内核） ----------------

  private get tunDirPath(): string {
    return join(this.runtimeDir, 'tun-run')
  }

  private tunWrapperAlive(): boolean {
    return pidAlive(readPidFile(join(this.tunDirPath, 'wrapper.pid')))
  }

  private readTunCoreLog(maxBytes = 4096): string {
    const file = join(this.tunDirPath, 'core.log')
    try {
      if (!existsSync(file)) return ''
      const size = statSync(file).size
      const start = Math.max(0, size - maxBytes)
      const len = size - start
      if (len <= 0) return ''
      const fd = openSync(file, 'r')
      try {
        const buf = Buffer.alloc(len)
        readSync(fd, buf, 0, len, start)
        return buf.toString('utf8')
      } finally {
        closeSync(fd)
      }
    } catch {
      return ''
    }
  }

  private startTunLogTail(): void {
    this.stopTunLogTail()
    const file = join(this.tunDirPath, 'core.log')
    this.tunLogOffset = 0
    const tick = (): void => {
      this.tunLogTimer = null
      if (!this.tunActive) return
      try {
        if (existsSync(file)) {
          const size = statSync(file).size
          if (size > this.tunLogOffset) {
            const len = Math.min(size - this.tunLogOffset, 256 * 1024)
            const fd = openSync(file, 'r')
            try {
              const buf = Buffer.alloc(len)
              readSync(fd, buf, 0, len, this.tunLogOffset)
              this.tunLogOffset += len
              this.ingestCoreOutput(buf.toString('utf8'))
            } finally {
              closeSync(fd)
            }
          }
        }
      } catch {
        /* 日志读取失败不影响代理 */
      }
      if (this.tunActive) this.tunLogTimer = setTimeout(tick, 700)
    }
    this.tunLogTimer = setTimeout(tick, 150)
  }

  private stopTunLogTail(): void {
    if (this.tunLogTimer) {
      clearTimeout(this.tunLogTimer)
      this.tunLogTimer = null
    }
  }

  /** 通过 macOS 管理员授权启动 root 守护内核；preScript 会在同一授权会话中先执行（用于还原系统代理） */
  private async launchRootCore(bin: string, config: Record<string, any>, preScript: string): Promise<void> {
    const dir = this.tunDirPath
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const configPath = join(dir, 'client.json')
    writeFileSync(configPath, JSON.stringify(config, null, 2), { mode: 0o600 })
    // 由应用创建状态文件，避免管理员进程的 umask 导致当前用户无法读取 PID 和日志。
    for (const name of ['wrapper.pid', 'child.pid', 'core.log']) {
      writeFileSync(join(dir, name), '', { mode: 0o600, flag: 'wx' })
    }
    const logFile = join(dir, 'core.log')
    const cmd =
      `/usr/bin/nohup /bin/bash -c ${shellQuote(TUN_RUNNER_SCRIPT)} tun-run ${process.pid} ${shellQuote(bin)} ${shellQuote(configPath)} ` +
      `${shellQuote(dir)} ${shellQuote(logFile)} ${shellQuote(this.runtimeDir)} </dev/null >/dev/null 2>&1 &`
    // 两个固定操作分别是直接启动，以及先还原系统代理再启动。备份变化会重新授权。
    const restore = preScript || this.proxyScript(await this.snapshotProxy().catch(() => null))
    try {
      await this.tunAuthorization.run([cmd, restore ? `set -e\n${restore}\n${cmd}` : ''], preScript ? 1 : 0)
    } catch (e: any) {
      const msg = stripAnsi(String(e?.message || e)).trim()
      if (isAdminCancel(msg)) throw new Error('已取消管理员授权')
      if (/not authorized|authorization denied|-60005/i.test(msg)) throw new Error('无法以管理员权限启动 TUN 内核：授权被拒绝')
      throw new Error(`无法以管理员权限启动 TUN 内核：${msg.slice(0, 160) || '未知错误'}`)
    }
  }

  /** 请求 root 守护内核退出并等待其完成清理（内核退出后 utun 与路由由系统自动回收） */
  private async stopRootCore(): Promise<void> {
    this.stopTunLogTail()
    const dir = this.tunDirPath
    try {
      if (existsSync(dir)) writeFileSync(join(dir, 'stop'), '1')
    } catch {
      /* ignore */
    }
    const deadline = Date.now() + 6000
    while (Date.now() < deadline) {
      if (!pidAlive(readPidFile(join(dir, 'wrapper.pid'))) && !pidAlive(readPidFile(join(dir, 'child.pid')))) break
      await new Promise((r) => setTimeout(r, 150))
    }
    if (pidAlive(readPidFile(join(dir, 'wrapper.pid'))) || pidAlive(readPidFile(join(dir, 'child.pid')))) {
      this.host.log('warn', 'TUN 内核仍在退出中，守护进程会在检测到应用退出后自动清理')
    }
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
    this.tunActive = false
  }

  /** 应用启动时清理上次异常退出可能残留的 TUN 守护进程（守护脚本检测到父进程消失会自行退出） */
  async cleanupStaleTun(): Promise<void> {
    // 启动完成前清理旧目录，避免延迟任务误删新会话的配置、PID 和日志。
    if (existsSync(this.tunDirPath)) await this.stopRootCore()
    try {
      rmSync(join(this.runtimeDir, 'tun-run.sh'), { force: true })
    } catch {
      /* ignore */
    }
  }

  /** TUN 模式下热重载配置：写新配置 → 通知 root 守护进程重启内核 → 等待新内核 API 就绪（全程无需再次授权） */
  private async reloadTunInternal(node: ProxyNode, mode: ProxyMode, port: number): Promise<void> {
    let outbound: Record<string, any>
    try {
      outbound = parseNodeLink(node.link).outbound
    } catch (e: any) {
      throw new Error(`节点配置无效：${e?.message || e}`)
    }
    const controlPort = this.status.controlPort
    const config = buildClientConfig({ outbound, mode, port, controlPort, secret: this.secret, tun: true })
    const chk = await checkCoreConfig(this.host.coreBinary(), config, this.runtimeDir)
    if (!chk.ok) throw new Error(`客户端配置校验失败：${chk.error || '未知错误'}`)
    const dir = this.tunDirPath
    writeFileSync(join(dir, 'client.json'), JSON.stringify(config, null, 2), { mode: 0o600 })
    this.stopping = true
    this.closeTraffic()
    this.tunReloading = true
    this.tunHbFails = 0
    const oldChild = readPidFile(join(dir, 'child.pid'))
    let ready = false
    try {
      writeFileSync(join(dir, 'reload'), '1')
      const t0 = Date.now()
      let replaced = false
      while (Date.now() - t0 < 15000) {
        const cur = readPidFile(join(dir, 'child.pid'))
        if (cur && cur !== oldChild) {
          replaced = true
          break
        }
        if (!this.tunWrapperAlive()) break
        await new Promise((r) => setTimeout(r, 200))
      }
      ready = replaced && (await waitForClashApi(controlPort, this.secret, () => this.tunWrapperAlive(), 10000))
    } catch {
      ready = false
    }
    if (!ready) {
      this.tunReloading = false
      this.stopping = false
      const tail = this.readTunCoreLog(800).trim().split(/\r?\n/).slice(-2).join(' | ')
      await this.stopRootCore()
      this.setStatusFromIdle(`TUN 配置重载失败${tail ? `：${tail.slice(0, 160)}` : ''}`)
      this.emitStats()
      this.host.onStatusChanged()
      throw new Error(`TUN 配置重载失败${tail ? `：${tail.slice(0, 200)}` : ''}`)
    }
    this.tunReloading = false
    this.stopping = false
    this.tunActive = true
    this.status = {
      running: true,
      nodeId: node.id,
      nodeName: node.name,
      mode,
      port,
      controlPort,
      startedAt: this.status.startedAt,
      systemProxyActive: false,
      systemProxyNeedsRestore: false,
      tunActive: true,
      mixedListen: '127.0.0.1',
      lastLatencyMs: null
    }
    this.host.log('success', `TUN 配置已热重载 · ${node.name} · ${modeLabel(mode)}`)
    this.openTraffic()
    this.scheduleConnPoll()
    this.emitStats()
    this.host.onStatusChanged()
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
    if (this.tunActive || existsSync(this.tunDirPath)) {
      await this.stopRootCore()
    }
    if (restoreProxy && (this.status.systemProxyActive || this.status.systemProxyNeedsRestore)) {
      try {
        await this.disableSystemProxy()
      } catch (e: any) {
        this.host.log('warn', `恢复系统代理失败：${e?.message || e}`)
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
        this.tunHbFails = 0
        this.emitStats()
      } catch {
        /* 内核重启期间或 API 暂不可用时忽略；TUN 模式下持续无响应则判定内核已退出 */
        if (this.tunActive && !this.tunReloading && !this.stopping && this.status.running) {
          this.tunHbFails++
          if (this.tunHbFails >= 10) {
            this.host.log('error', 'TUN 内核长时间无响应，已断开代理')
            void this.stopRootCore()
            this.closeTraffic()
            this.setStatusFromIdle('TUN 内核意外退出')
            this.emitStats()
            this.host.onStatusChanged()
            return
          }
        }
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

  private writeBackup(backup: ProxyBackup): void {
    writeFileSync(this.backupPath, JSON.stringify(backup, null, 2), { mode: 0o600 })
  }

  private removeBackup(): void {
    try {
      rmSync(this.backupPath, { force: true })
    } catch {
      /* ignore */
    }
  }

  private async networkSetup(args: string[]): Promise<string> {
    const r = await runProcess('/usr/sbin/networksetup', args, { timeoutMs: 8000 })
    if (r.code !== 0 || /\*\* Error:/i.test(r.stdout)) {
      throw new Error((r.stderr || r.stdout).trim().slice(0, 200) || '无法修改 macOS 网络设置')
    }
    return r.stdout
  }

  private async snapshotProxy(): Promise<ProxyBackup> {
    const output = await this.networkSetup(['-listallnetworkservices'])
    const names = output.split(/\r?\n/).slice(1).map(s => s.trim()).filter(s => s && !s.startsWith('*'))
    if (!names.length) throw new Error('未找到可用的网络服务')
    return { createdAt: Date.now(), services: await Promise.all(names.map(name => this.readServiceProxy(name))) }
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

  private proxyScript(backup: ProxyBackup | null): string {
    if (!backup) return ''
    return this.proxyCommands(backup)
      .map(args => `/usr/sbin/networksetup ${args.map(shellQuote).join(' ')}`)
      .join('\n')
  }

  /** 当前用户已有权限时直接操作。部分系统会返回成功但忽略更改，因此还需要回读。 */
  private async applyProxy(backup: ProxyBackup, enable: boolean, port: number, interactive = true): Promise<void> {
    const local = { enabled: true, server: '127.0.0.1', port }
    const active = {
      createdAt: backup.createdAt,
      services: backup.services.map(({ name }) => ({ name, web: local, secure: local, socks: local }))
    }
    const target = enable ? active : backup
    if (await this.matchesProxy(target)) return
    try {
      for (const args of this.proxyCommands(target)) await this.networkSetup(args)
      if (await this.matchesProxy(target)) return
    } catch (error) {
      // 服务已移除、参数错误等故障不应触发额外的管理员弹窗。
      if (!interactive || !/admin|authoriz|permission|privilege|denied|not permitted|权限|授权|管理员/i.test(String(error))) {
        throw error
      }
    }
    if (!interactive) throw new Error('系统代理设置需要管理员授权')
    const commands = [`set -e\n${this.proxyScript(active)}`, `set -e\n${this.proxyScript(backup)}`] as const
    try {
      await this.proxyAuthorization.run(commands, enable ? 0 : 1)
    } catch (e: any) {
      if (isAdminCancel(String(e?.message || e))) throw new Error('已取消管理员授权')
      throw e
    }
    if (!(await this.matchesProxy(target))) throw new Error('macOS 未应用系统代理设置，请检查网络权限')
  }

  async enableSystemProxy(port: number): Promise<void> {
    if (process.platform !== 'darwin') throw new Error('系统代理自动设置仅支持 macOS')
    if (!this.status.running) throw new Error('请先连接代理节点')
    const existing = this.readBackup()
    const backup = existing ?? (await this.snapshotProxy())
    // 在首次写入前备份，以便部分网络服务修改成功后仍可还原。
    if (!existing) this.writeBackup(backup)
    try {
      await this.applyProxy(backup, true, port)
    } catch (error) {
      if (!existing) {
        try {
          await this.applyProxy(backup, false, port, false)
          this.removeBackup()
        } catch {
          this.status.systemProxyNeedsRestore = true
          this.host.onStatusChanged()
          throw new Error('系统代理只完成了部分设置，请点击「立即恢复系统代理」')
        }
      }
      throw error
    }
    this.host.log('success', `macOS 系统代理已指向 127.0.0.1:${port}`)
  }

  async disableSystemProxy(): Promise<void> {
    if (process.platform !== 'darwin') return
    const backup = this.readBackup()
    if (!backup) {
      this.status.systemProxyActive = false
      this.status.systemProxyNeedsRestore = false
      return
    }
    try {
      await this.applyProxy(backup, false, this.status.port)
    } catch (error) {
      this.status.systemProxyNeedsRestore = true
      this.host.onStatusChanged()
      throw error
    }
    this.removeBackup()
    this.status.systemProxyActive = false
    this.status.systemProxyNeedsRestore = false
    this.host.log('info', '已恢复 macOS 系统代理设置')
  }

  /** 应用启动时尝试静默恢复上次异常退出遗留的系统代理；失败则标记待恢复 */
  async recoverSystemProxyOnStartup(): Promise<void> {
    if (process.platform !== 'darwin') return
    if (!existsSync(this.backupPath)) return
    const backup = this.readBackup()
    if (!backup) {
      this.removeBackup()
      return
    }
    try {
      await this.applyProxy(backup, false, this.status.port, false)
      this.removeBackup()
      this.status.systemProxyActive = false
      this.status.systemProxyNeedsRestore = false
      this.host.log('info', '已自动恢复上次退出时遗留的系统代理设置')
    } catch {
      this.status.systemProxyNeedsRestore = true
      this.host.log('warn', '检测到系统代理可能仍指向本机代理端口，请在「概览」点击「立即恢复系统代理」')
    }
  }

  setSystemProxy(enabled: boolean): Promise<void> {
    return this.enqueue(() => this.setSystemProxyInternal(enabled))
  }

  private async setSystemProxyInternal(enabled: boolean): Promise<void> {
    if (enabled) {
      if (!this.status.running) throw new Error('请先连接代理节点，再开启系统代理')
      // 系统代理与 TUN 互斥：先关闭 TUN（切回本地内核，不弹授权），再设置系统代理
      if (this.tunActive) {
        await this.disableTunInternal()
        this.host.log('info', '已关闭 TUN 模式，改用系统代理接管流量')
      }
      await this.enableSystemProxy(this.status.port)
      this.desiredSystemProxy = true
      this.status.systemProxyActive = true
      this.status.systemProxyNeedsRestore = false
    } else {
      await this.disableSystemProxy()
      this.desiredSystemProxy = false
      this.status.systemProxyActive = false
      this.status.systemProxyNeedsRestore = false
    }
    this.host.onStatusChanged()
  }

  /** 应用退出时调用：恢复系统代理并结束后台内核 */
  async shutdown(): Promise<void> {
    await this.enqueue(async () => {
      try {
        await this.stopInternal(true, '应用退出')
      } finally {
        this.tunAuthorization.close()
        this.proxyAuthorization.close()
      }
    })
  }
}

export { CN_DOMAIN_SUFFIXES, emptyStats }
