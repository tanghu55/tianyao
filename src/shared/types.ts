export type ProtocolKind = 'vless' | 'vmess' | 'trojan' | 'shadowsocks' | 'hysteria2'
export type ProxyMode = 'rule' | 'global' | 'direct'
export type AccentTheme = 'aurora' | 'ember' | 'glacier' | 'orchid'
export type AuthType = 'password' | 'key'
export type ServerStatus = 'idle' | 'online' | 'offline' | 'deploying' | 'deployed' | 'error'
export type NodeSource = 'deployed' | 'imported' | 'subscription'
export type LogLevel = 'info' | 'success' | 'warn' | 'error'
export type LogSource = 'app' | 'ssh' | 'deploy' | 'core' | 'proxy' | 'update'

export type SsMethod =
  | '2022-blake3-aes-128-gcm'
  | '2022-blake3-aes-256-gcm'
  | '2022-blake3-chacha20-poly1305'

export interface ProtocolMeta {
  kind: ProtocolKind
  label: string
  short: string
  transport: 'TCP' | 'UDP' | 'TCP + UDP'
  color: string
  desc: string
  badge: string
}

export interface DeploySettings {
  protocols: {
    vless: { enabled: boolean; port: number; serverName: string; flow: string }
    vmess: { enabled: boolean; port: number; path: string }
    trojan: { enabled: boolean; port: number; sni: string }
    shadowsocks: { enabled: boolean; port: number; method: SsMethod }
    hysteria2: { enabled: boolean; port: number; sni: string }
  }
  autoFirewall: boolean
}

export interface ServerSecretsInput {
  password?: string
  privateKey?: string
  passphrase?: string
  sudoPassword?: string
}

export interface ServerInput {
  id?: string
  name: string
  host: string
  port: number
  username: string
  authType: AuthType
  publicHost?: string
  note?: string
  tags: string[]
  secrets?: ServerSecretsInput
}

export interface ServerProcess {
  pid: number
  user: string
  cpu: number
  mem: number
  rssKb: number
  command: string
}

export interface ServerDisk {
  device: string
  type: string
  sizeKb: number
  usedKb: number
  availKb: number
  usePct: number
  mount: string
}

export interface ServerBlockDevice {
  name: string
  sizeBytes?: number
  type?: string
  fstype?: string
  mount?: string
  model?: string
}

export interface ServerNetIface {
  name: string
  state?: string
  mac?: string
  mtu?: number
  speedMbps?: number
  addresses: string[]
}

export interface ServerListening {
  proto: 'tcp' | 'udp'
  address: string
  port: number
  process?: string
  pid?: number
}

export interface ServerLogin {
  name: string
  tty?: string
  from?: string
  since?: string
}

export interface ServerCpuDetails {
  model?: string
  mhz?: number
  maxMhz?: number
  cache?: string
  physicalCores?: number
  threads?: number
  governor?: string
  flags?: string[]
}

export interface ServerMemoryDetails {
  totalKb?: number
  freeKb?: number
  availableKb?: number
  buffersKb?: number
  cachedKb?: number
  swapTotalKb?: number
  swapFreeKb?: number
}

/** 通过 SSH 一次性采集的完整系统详情（随服务器记录持久化） */
export interface ServerDetails {
  collectedAt: number
  hostname?: string
  osName?: string
  osId?: string
  osVersion?: string
  osVersionId?: string
  osCodename?: string
  kernel?: string
  kernelBuild?: string
  arch?: string
  virtualization?: string
  dmiVendor?: string
  dmiProduct?: string
  dmiBios?: string
  cpu?: ServerCpuDetails
  memory?: ServerMemoryDetails
  disks?: ServerDisk[]
  inodes?: { used: number; total: number }
  blockDevices?: ServerBlockDevice[]
  interfaces?: ServerNetIface[]
  gateway?: string
  gatewayDev?: string
  dns?: string[]
  publicIp?: string
  listening?: ServerListening[]
  topCpu?: ServerProcess[]
  topMem?: ServerProcess[]
  users?: ServerLogin[]
  timezone?: string
  ntpSync?: boolean
  remoteTime?: string
  bootTime?: string
  failedUnits?: string[]
  firewall?: string[]
  selinux?: string
  apparmor?: boolean
  packageManager?: string
  packageCount?: number
  rebootRequired?: boolean
  sshUser?: string
  sshUid?: number
  sshGroups?: string[]
  sshShell?: string
  sshHome?: string
  sudo?: boolean
  serviceActive?: boolean
  coreVersion?: string
}

export interface ServerInfo {
  os?: string
  kernel?: string
  arch?: string
  cpuModel?: string
  cpuCores?: number
  memTotalMb?: number
  memUsedMb?: number
  diskTotalMb?: number
  diskUsedMb?: number
  uptimeSec?: number
  load?: number[]
  serviceActive?: boolean
  coreVersion?: string
  uid?: number
  hostFingerprint?: string
  latencyMs?: number
  details?: ServerDetails
}

export interface LiveNetIface {
  name: string
  rxBps: number
  txBps: number
}

/** 三网运营商：ct = 电信，cu = 联通，cm = 移动 */
export type CarrierKey = 'ct' | 'cu' | 'cm'

/** 从服务器向国内三网节点探测的实时质量（每轮输出一次，丢包为滚动窗口统计） */
export interface LiveCarrier {
  key: CarrierKey
  /** 实际响应的探测目标 IP */
  target?: string
  /** 最近一轮平均延迟（ms）；最近一轮无响应时为空 */
  latencyMs?: number
  /** 最近一轮抖动（ping mdev，ms） */
  jitterMs?: number
  /** 滚动窗口丢包率（%） */
  lossPct?: number
  /** 最近一轮发送 / 收到的包数 */
  lastSent: number
  lastRecv: number
  /** 滚动窗口内发送 / 收到的包数 */
  sent: number
  recv: number
  /** 窗口内的探测轮数 */
  rounds: number
  /** 最近一轮结果的本地时间戳（0 表示尚无结果） */
  at: number
  /** 服务器上无法进行 ICMP 探测时的原因（missing / denied） */
  unavailable?: string
}

/** 服务器流量：本次开机以来的网卡累计计数，以及 vnstat（如已安装）的今日 / 本月 / 累计统计 */
export interface LiveTraffic {
  bootRxBytes?: number
  bootTxBytes?: number
  todayRx?: number
  todayTx?: number
  monthRx?: number
  monthTx?: number
  totalRx?: number
  totalTx?: number
  /** vnstat 数据库创建时间戳（毫秒），即累计流量的起始时间 */
  totalSince?: number
  /** 服务器本地日期（YYYY-MM-DD），用于标识「今日」 */
  today?: string
  /** 服务器本地月份（YYYY-MM） */
  month?: string
}

/** 实时监控的单次采样（默认每 1 秒一次） */
export interface LiveSample {
  t: number
  /** 总体 CPU 使用率 0–100；首个采样（缺少上一次计数）时为 null */
  cpu: number | null
  cores: number[]
  load: number[]
  procsRunning?: number
  procsTotal?: number
  procCount?: number
  uptimeSec: number
  memTotalMb: number
  memUsedMb: number
  memAvailMb?: number
  memFreeMb?: number
  buffersMb?: number
  cachedMb?: number
  swapTotalMb?: number
  swapUsedMb?: number
  diskUsedMb?: number
  diskTotalMb?: number
  diskReadBps?: number
  diskWriteBps?: number
  diskUtilPct?: number
  netRxBps?: number
  netTxBps?: number
  netRxPps?: number
  netTxPps?: number
  netIfaces?: LiveNetIface[]
  tcpEstablished?: number
  tempC?: number
  top?: ServerProcess[]
  latencyMs?: number
  /** 三网实时质量（按 电信 / 联通 / 移动 顺序，始终包含三项） */
  carriers?: LiveCarrier[]
  /** 流量统计（开机累计，以及 vnstat 可用时的今日 / 本月 / 累计） */
  traffic?: LiveTraffic
}

export type ServerMonitorState = 'connecting' | 'live' | 'reconnecting' | 'error' | 'stopped'

export interface ServerLiveEvent {
  serverId: string
  state: ServerMonitorState
  sample?: LiveSample
  error?: string
  latencyMs?: number
  /** 本轮实时连接建立的时间（本地毫秒时间戳） */
  since?: number
}

export interface DeployMaterial {
  vless?: { uuid: string; flow: string; serverName: string; shortId: string; publicKey: string }
  vmess?: { uuid: string; path: string }
  trojan?: { password: string; sni: string }
  shadowsocks?: { method: SsMethod; password: string }
  hysteria2?: { password: string; sni: string }
}

export interface DeploymentState {
  deployedAt: number
  coreVersion: string
  settings: DeploySettings
  material: DeployMaterial
  status: 'deployed' | 'error'
  lastError?: string
  nodeIds: string[]
}

export interface ServerPublic {
  id: string
  name: string
  host: string
  port: number
  username: string
  authType: AuthType
  publicHost?: string
  note?: string
  tags: string[]
  createdAt: number
  updatedAt: number
  hasPassword: boolean
  hasPrivateKey: boolean
  hasPassphrase: boolean
  hasSudoPassword: boolean
  status: ServerStatus
  lastCheckedAt?: number
  lastError?: string
  info?: ServerInfo
  deploy?: DeploymentState
}

export interface ProxyNode {
  id: string
  name: string
  protocol: ProtocolKind
  host: string
  port: number
  link: string
  source: NodeSource
  serverId?: string
  subscriptionId?: string
  createdAt: number
  favorite?: boolean
  latencyMs?: number | null
  latencyAt?: number | null
  latencyError?: string
}

export interface Subscription {
  id: string
  name: string
  url: string
  createdAt: number
  updatedAt: number
  nodeCount: number
  lastError?: string
}

export interface Settings {
  mixedPort: number
  mode: ProxyMode
  systemProxy: boolean
  tunMode: boolean
  launchAtLogin: boolean
  closeToTray: boolean
  autoCheckUpdates: boolean
  accent: AccentTheme
  defaultDeploy: DeploySettings
  lastNodeId?: string
  onboarded: boolean
}

export interface LogEntry {
  id: string
  ts: number
  level: LogLevel
  source: LogSource
  message: string
}

export type NetworkInstallOutcome = 'installed' | 'cancelled'

export interface ProxyStatus {
  networkInstalled?: boolean
  running: boolean
  nodeId?: string
  nodeName?: string
  mode: ProxyMode
  port: number
  controlPort: number
  startedAt?: number
  systemProxyActive: boolean
  systemProxyNeedsRestore?: boolean
  /** TUN 模式（utun 虚拟网卡以 root 运行）当前是否生效 */
  tunActive: boolean
  mixedListen: '127.0.0.1' | '0.0.0.0'
  lastLatencyMs?: number | null
  error?: string
}

export interface ConnectionInfo {
  id: string
  host: string
  ip: string
  port: number
  network: string
  rule: string
  chains: string[]
  upload: number
  download: number
  start: string
}

export interface TrafficSample {
  t: number
  up: number
  down: number
}

export interface ProxyStats {
  at: number
  up: number
  down: number
  upTotal: number
  downTotal: number
  connections: ConnectionInfo[]
  samples: TrafficSample[]
  running: boolean
}

export interface ExitInfo {
  ip: string
  country?: string
  countryCode?: string
  city?: string
  isp?: string
  latencyMs?: number
  checkedAt: number
}

export interface DeployProgress {
  serverId: string
  index: number
  total: number
  step: string
  label: string
  status: 'running' | 'done' | 'error'
  detail?: string
}

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error'

export interface UpdateStatus {
  phase: UpdatePhase
  currentVersion: string
  latestVersion?: string
  releaseNotes?: string
  publishedAt?: string
  htmlUrl?: string
  assetName?: string
  assetSize?: number
  transferred?: number
  progress?: number
  error?: string
  checkedAt?: number
  canInstall: boolean
}

export interface AppState {
  servers: ServerPublic[]
  nodes: ProxyNode[]
  subscriptions: Subscription[]
  settings: Settings
  proxy: ProxyStatus
  update: UpdateStatus
}

export interface Bootstrap {
  appVersion: string
  platform: string
  arch: string
  isPackaged: boolean
  dataDir: string
  singBoxVersion: string
  githubRepo: string
  logs: LogEntry[]
  state: AppState
}

export interface ImportResult {
  added: number
  updated: number
  skipped: number
  failed: { line: string; reason: string }[]
}

export interface ServerTestResult {
  ok: boolean
  info?: ServerInfo
  error?: string
  latencyMs?: number
}

export interface ProbeResult {
  id: string
  latencyMs: number | null
  error?: string
}

export interface IpcResult<T> {
  ok: boolean
  data?: T
  error?: string
}

export interface TianyaoEvents {
  'state:changed': AppState
  'logs:entry': LogEntry
  'logs:cleared': null
  'proxy:stats': ProxyStats
  'deploy:progress': DeployProgress
  'servers:live': ServerLiveEvent
  'update:status': UpdateStatus
  'nav:open': { page: string }
}

export type TianyaoEventName = keyof TianyaoEvents
