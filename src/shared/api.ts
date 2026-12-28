import type {
  AppState,
  Bootstrap,
  DeployProgress,
  ExitInfo,
  ImportResult,
  LogEntry,
  NetworkInstallOutcome,
  ProbeResult,
  ProxyNode,
  ProxyMode,
  ServerInput,
  ServerPublic,
  ServerTestResult,
  Settings,
  Subscription,
  TianyaoEventName,
  TianyaoEvents,
  UpdateStatus
} from './types'

export interface TianyaoApi {
  bootstrap(): Promise<Bootstrap>
  servers: {
    save(input: ServerInput): Promise<ServerPublic>
    remove(id: string): Promise<void>
    test(input: ServerInput): Promise<ServerTestResult>
    inspect(id: string): Promise<ServerPublic>
    deploy(id: string, settings: AppState['settings']['defaultDeploy']): Promise<ServerPublic>
    undeploy(id: string): Promise<void>
    restart(id: string): Promise<void>
    logs(id: string, lines?: number): Promise<string>
    monitorStart(id: string): Promise<void>
    monitorStop(id: string): Promise<void>
  }
  nodes: {
    importText(text: string, subscriptionName?: string): Promise<ImportResult>
    update(id: string, patch: { name?: string; favorite?: boolean }): Promise<ProxyNode>
    remove(id: string): Promise<void>
    test(id: string): Promise<ProbeResult>
    testAll(): Promise<ProbeResult[]>
  }
  subscriptions: {
    add(url: string, name?: string): Promise<Subscription>
    refresh(id: string): Promise<Subscription>
    remove(id: string): Promise<void>
  }
  proxy: {
    connect(nodeId: string, opts?: { mode?: ProxyMode; port?: number }): Promise<void>
    disconnect(): Promise<void>
    setMode(mode: ProxyMode): Promise<void>
    installNetwork(): Promise<NetworkInstallOutcome>
    setSystemProxy(enabled: boolean): Promise<void>
    setTunMode(enabled: boolean): Promise<void>
    testLatency(): Promise<number | null>
    exitInfo(): Promise<ExitInfo>
  }
  settings: {
    update(patch: Partial<Settings>): Promise<Settings>
  }
  logs: {
    clear(): Promise<void>
    export(): Promise<string | null>
  }
  updates: {
    check(manual?: boolean): Promise<UpdateStatus>
    download(): Promise<UpdateStatus>
    install(): Promise<void>
  }
  app: {
    openExternal(url: string): Promise<void>
    revealDataDir(): Promise<void>
    qr(text: string, size?: number): Promise<string>
    openLogsDir(): Promise<void>
  }
  on<K extends TianyaoEventName>(channel: K, listener: (payload: TianyaoEvents[K]) => void): () => void
}

export type { DeployProgress, LogEntry, UpdateStatus, ProxyMode, NetworkInstallOutcome }
