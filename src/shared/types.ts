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
  'update:status': UpdateStatus
  'nav:open': { page: string }
}

export type TianyaoEventName = keyof TianyaoEvents
