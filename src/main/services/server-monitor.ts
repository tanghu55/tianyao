import type { LogLevel, LiveTraffic, ServerDetails, ServerLiveEvent, ServerMonitorState, ServerProcess } from '../../shared/types'
import type { StoredServer } from '../types'
import { LIVE_SCRIPT, TRAFFIC_SCRIPT, carriersOf, computeLiveSample, parseLiveBlock, parseTraffic, trafficFromRaw, type LiveRaw } from './monitor'
import { collectServerDetails, makeSession } from './remote'
import type { SshSession, SshStreamHandle } from './ssh'

export interface ServerMonitorHooks {
  emit(event: ServerLiveEvent): void
  onConnected(info: { latencyMs?: number; hostFingerprint?: string }): void
  onDisconnected(message: string): void
  onDetails(details: ServerDetails, latencyMs?: number): void
  log(level: LogLevel, message: string): void
}

const DETAILS_TTL_MS = 60_000
const DETAILS_REFRESH_MS = 10 * 60_000
const TRAFFIC_REFRESH_MS = 30_000
const PING_INTERVAL_MS = 30_000
const STALE_MS = 9_000
const RETRY_DELAYS = [600, 1500, 3000, 6000, 10_000]

/**
 * 单台服务器的实时监控：保持一条 SSH 连接，持续读取远端采样循环的输出并换算为 LiveSample。
 * 连接断开后自动重连；同时负责在连接时刷新一次完整的系统详情。
 */
export class ServerMonitor {
  private stopped = false
  private session: SshSession | null = null
  private stream: SshStreamHandle | null = null
  private buffer = ''
  private block: string[] = []
  private prev: LiveRaw | null = null
  private prevAt: number | null = null
  private lastTop: ServerProcess[] | undefined
  private latencyMs: number | undefined
  private connectedAt: number | undefined
  private lastDataAt = 0
  private announced = false
  private offlineReported = false
  private retry = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private watchdog: ReturnType<typeof setInterval> | null = null
  private detailsBusy = false
  private lastDetailsAt = 0
  private lastPingAt = 0
  private traffic: LiveTraffic | undefined
  private trafficBusy = false
  private lastTrafficAt = 0
  /** ICMP 探测不可用的原因（missing / denied）；一旦确认本轮连接内不再变化 */
  private carrierUnavailable: string | undefined

  constructor(
    private readonly server: StoredServer,
    private readonly hooks: ServerMonitorHooks
  ) {}

  start(): void {
    if (this.stopped || this.session) return
    void this.connect()
  }

  stop(): void {
    if (this.stopped) return
    this.stopped = true
    if (this.retryTimer) clearTimeout(this.retryTimer)
    if (this.watchdog) clearInterval(this.watchdog)
    this.retryTimer = null
    this.watchdog = null
    this.closeStream()
    this.session?.end()
    this.session = null
  }

  private closeStream(): void {
    const s = this.stream
    this.stream = null
    if (!s) return
    try {
      s.signal('TERM')
    } catch {
      /* ignore */
    }
    try {
      s.close()
    } catch {
      /* ignore */
    }
  }

  private emit(state: ServerMonitorState, extra?: Partial<ServerLiveEvent>): void {
    if (this.stopped) return
    this.hooks.emit({ serverId: this.server.id, state, latencyMs: this.latencyMs, since: this.connectedAt, ...extra })
  }

  private async connect(): Promise<void> {
    if (this.stopped || this.session) return
    this.emit(this.announced ? 'reconnecting' : 'connecting')
    const session = makeSession(this.server)
    this.session = session
    try {
      await session.connect(20_000)
    } catch (e: any) {
      if (this.stopped || this.session !== session) return
      this.session = null
      const msg = String(e?.message || e)
      this.emit('error', { error: msg })
      if (!this.offlineReported) {
        this.offlineReported = true
        this.hooks.onDisconnected(msg)
      }
      this.scheduleRetry()
      return
    }
    if (this.stopped || this.session !== session) {
      session.end()
      return
    }
    this.retry = 0
    this.offlineReported = false
    this.announced = true
    this.latencyMs = session.latencyMs
    this.connectedAt = Date.now()
    this.lastPingAt = Date.now()
    this.prev = null
    this.prevAt = null
    this.buffer = ''
    this.block = []
    this.lastTop = undefined
    this.traffic = undefined
    this.lastTrafficAt = 0
    this.carrierUnavailable = undefined
    this.hooks.onConnected({ latencyMs: session.latencyMs, hostFingerprint: session.hostFingerprint || undefined })
    this.emit('live', { latencyMs: session.latencyMs })

    const details = this.server.info?.details
    if (!details || Date.now() - details.collectedAt > DETAILS_TTL_MS) void this.refreshDetails(session)
    else this.lastDetailsAt = details.collectedAt

    this.lastDataAt = Date.now()
    try {
      this.stream = session.stream(LIVE_SCRIPT, {
        onData: (chunk) => {
          if (this.session === session) this.onData(chunk, session)
        },
        onClose: () => {
          if (this.session === session) this.onStreamEnded(session, 'SSH 数据流已中断')
        }
      })
    } catch {
      this.onStreamEnded(session, '无法启动实时数据流')
      return
    }
    void this.refreshTraffic(session)
    this.watchdog = setInterval(() => this.tick(session), 1000)
  }

  /** 手动刷新等外部流程拿到的最新流量统计，直接带入下一次实时采样 */
  applyTraffic(traffic: LiveTraffic | undefined): void {
    if (!traffic) return
    this.traffic = traffic
    this.lastTrafficAt = Date.now()
  }

  private onStreamEnded(session: SshSession, reason: string): void {
    if (this.session !== session) return
    if (this.watchdog) clearInterval(this.watchdog)
    this.watchdog = null
    this.closeStream()
    session.end()
    this.session = null
    if (this.stopped) return
    this.emit('reconnecting', { error: reason })
    this.scheduleRetry()
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retryTimer) return
    const delay = RETRY_DELAYS[Math.min(this.retry, RETRY_DELAYS.length - 1)]
    this.retry++
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.connect()
    }, delay)
  }

  private tick(session: SshSession): void {
    if (this.stopped || this.session !== session) return
    if (!session.connected || Date.now() - this.lastDataAt > STALE_MS) {
      this.onStreamEnded(session, '与服务器的实时连接已断开')
      return
    }
    const now = Date.now()
    if (now - this.lastPingAt > PING_INTERVAL_MS) void this.ping(session)
    if (now - this.lastDetailsAt > DETAILS_REFRESH_MS) void this.refreshDetails(session)
    if (now - this.lastTrafficAt > TRAFFIC_REFRESH_MS) void this.refreshTraffic(session)
  }

  private async refreshTraffic(session: SshSession): Promise<void> {
    if (this.trafficBusy) return
    this.trafficBusy = true
    this.lastTrafficAt = Date.now()
    try {
      const r = await session.exec(TRAFFIC_SCRIPT, { timeoutMs: 15_000 })
      if (this.stopped || this.session !== session) return
      const traffic = trafficFromRaw(parseTraffic(r.stdout))
      if (traffic) this.traffic = traffic
    } catch {
      /* 流量统计失败不影响实时监控，30 秒后再试 */
    } finally {
      this.trafficBusy = false
    }
  }

  private async ping(session: SshSession): Promise<void> {
    this.lastPingAt = Date.now()
    const started = Date.now()
    try {
      const r = await session.exec('echo @@PING', { timeoutMs: 5000 })
      if (this.session === session && r.stdout.includes('@@PING')) this.latencyMs = Date.now() - started
    } catch {
      /* 忽略单次探测失败，由看门狗判断连接状态 */
    }
  }

  private async refreshDetails(session: SshSession): Promise<void> {
    if (this.detailsBusy) return
    this.detailsBusy = true
    this.lastDetailsAt = Date.now()
    try {
      const details = await collectServerDetails(session)
      if (this.stopped || this.session !== session) return
      this.hooks.onDetails(details, this.latencyMs)
    } catch {
      /* 详情采集失败不影响实时监控，10 分钟后再试 */
    } finally {
      this.detailsBusy = false
    }
  }

  private onData(chunk: string, session: SshSession): void {
    if (this.stopped || this.session !== session) return
    this.lastDataAt = Date.now()
    this.buffer += chunk
    if (this.buffer.length > 4_000_000) this.buffer = ''
    let idx: number
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '')
      this.buffer = this.buffer.slice(idx + 1)
      if (line === '@@END') {
        const block = this.block
        this.block = []
        this.flush(block)
      } else if (line.startsWith('@@')) {
        this.block.push(line)
        if (this.block.length > 4000) this.block = []
      }
    }
  }

  private flush(lines: string[]): void {
    if (!lines.length) return
    const raw = parseLiveBlock(lines)
    if (!raw) return
    if (raw.top?.length) this.lastTop = raw.top
    const now = Date.now()
    const unavail = Object.values(raw.carriers).find((c) => c.unavailable)?.unavailable
    if (unavail) this.carrierUnavailable = unavail
    const carriers = carriersOf(raw.carriers, now)
    if (this.carrierUnavailable) {
      for (const c of carriers) {
        c.unavailable = this.carrierUnavailable
        c.at = 0
      }
    }
    const sample = computeLiveSample(this.prev, this.prevAt, raw, now, {
      latencyMs: this.latencyMs,
      top: this.lastTop,
      traffic: this.traffic,
      carriers
    })
    this.prev = raw
    this.prevAt = now
    this.emit('live', { sample, latencyMs: this.latencyMs })
  }
}
