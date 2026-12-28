import { contextBridge, ipcRenderer } from 'electron'
import type { TianyaoApi } from '../shared/api'
import type { DeploySettings, NetworkInstallOutcome, ProxyMode, ServerInput, Settings, TianyaoEventName } from '../shared/types'

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const res = await ipcRenderer.invoke(channel, ...args)
  if (!res || res.ok !== true) {
    throw new Error(res?.error || '操作失败')
  }
  return res.data as T
}

const EVENT_CHANNELS: TianyaoEventName[] = [
  'state:changed',
  'logs:entry',
  'logs:cleared',
  'proxy:stats',
  'deploy:progress',
  'servers:live',
  'update:status',
  'nav:open'
]

const api: TianyaoApi = {
  bootstrap: () => invoke('app:bootstrap'),
  servers: {
    save: (input: ServerInput) => invoke('servers:save', input),
    remove: (id: string) => invoke('servers:remove', id),
    test: (input: ServerInput) => invoke('servers:test', input),
    inspect: (id: string) => invoke('servers:inspect', id),
    deploy: (id: string, settings: DeploySettings) => invoke('servers:deploy', id, settings),
    undeploy: (id: string) => invoke('servers:undeploy', id),
    restart: (id: string) => invoke('servers:restart', id),
    logs: (id: string, lines?: number) => invoke('servers:logs', id, lines),
    monitorStart: (id: string) => invoke('servers:monitorStart', id),
    monitorStop: (id: string) => invoke('servers:monitorStop', id)
  },
  nodes: {
    importText: (text: string, subscriptionName?: string) => invoke('nodes:import', text, subscriptionName),
    update: (id: string, patch: { name?: string; favorite?: boolean }) => invoke('nodes:update', id, patch),
    remove: (id: string) => invoke('nodes:remove', id),
    test: (id: string) => invoke('nodes:test', id),
    testAll: () => invoke('nodes:testAll')
  },
  subscriptions: {
    add: (url: string, name?: string) => invoke('subscriptions:add', url, name),
    refresh: (id: string) => invoke('subscriptions:refresh', id),
    remove: (id: string) => invoke('subscriptions:remove', id)
  },
  proxy: {
    connect: (nodeId: string, opts?: { mode?: ProxyMode; port?: number }) => invoke('proxy:connect', nodeId, opts),
    disconnect: () => invoke('proxy:disconnect'),
    setMode: (mode: ProxyMode) => invoke('proxy:setMode', mode),
    installNetwork: () => invoke<NetworkInstallOutcome>('proxy:installNetwork'),
    setSystemProxy: (enabled: boolean) => invoke('proxy:setSystemProxy', enabled),
    setTunMode: (enabled: boolean) => invoke('proxy:setTunMode', enabled),
    testLatency: () => invoke('proxy:testLatency'),
    exitInfo: () => invoke('proxy:exitInfo')
  },
  settings: {
    update: (patch: Partial<Settings>) => invoke('settings:update', patch)
  },
  logs: {
    clear: () => invoke('logs:clear'),
    export: () => invoke('logs:export')
  },
  updates: {
    check: (manual?: boolean) => invoke('updates:check', manual),
    download: () => invoke('updates:download'),
    install: () => invoke('updates:install')
  },
  app: {
    openExternal: (url: string) => invoke('app:openExternal', url),
    revealDataDir: () => invoke('app:revealDataDir'),
    qr: (text: string, size?: number) => invoke('app:qr', text, size),
    openLogsDir: () => invoke('app:openLogsDir')
  },
  on: (channel, listener) => {
    if (!EVENT_CHANNELS.includes(channel)) return () => undefined
    const wrapped = (_event: Electron.IpcRendererEvent, payload: unknown): void => {
      ;(listener as (p: unknown) => void)(payload)
    }
    ipcRenderer.on(channel, wrapped)
    return () => ipcRenderer.removeListener(channel, wrapped)
  }
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('tianyao', api)
} else {
  ;(globalThis as unknown as { tianyao: TianyaoApi }).tianyao = api
}
