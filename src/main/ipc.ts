import { ipcMain } from 'electron'
import type { AppCore } from './core'
import type { IpcResult } from '../shared/types'
import type { DeploySettings, ProxyMode, ServerInput, Settings } from '../shared/types'

function handle<T>(channel: string, fn: (...args: any[]) => Promise<T> | T): void {
  ipcMain.handle(channel, async (_event, ...args: any[]): Promise<IpcResult<T>> => {
    try {
      const data = await fn(...args)
      return { ok: true, data }
    } catch (e: any) {
      return { ok: false, error: String(e?.message || e || '操作失败') }
    }
  })
}

export function registerIpc(core: AppCore): void {
  handle('app:bootstrap', () => core.bootstrap())
  handle('app:openExternal', (url: string) => core.openExternal(url))
  handle('app:revealDataDir', () => core.revealDataDir())
  handle('app:openLogsDir', () => core.openLogsDir())
  handle('app:qr', (text: string, size?: number) => core.renderQr(text, size))

  handle('servers:save', (input: ServerInput) => core.saveServer(input))
  handle('servers:remove', (id: string) => core.removeServer(id))
  handle('servers:test', (input: ServerInput) => core.testServer(input))
  handle('servers:inspect', (id: string) => core.inspectServerById(id))
  handle('servers:deploy', (id: string, settings: DeploySettings) => core.deployServer(id, settings))
  handle('servers:undeploy', (id: string) => core.undeployServer(id))
  handle('servers:restart', (id: string) => core.restartServerService(id))
  handle('servers:logs', (id: string, lines?: number) => core.serviceLogs(id, lines))
  handle('servers:monitorStart', (id: string) => core.startServerMonitor(id))
  handle('servers:monitorStop', (id: string) => core.stopServerMonitor(id))

  handle('nodes:import', (text: string, subscriptionName?: string) => core.importNodes(text, subscriptionName))
  handle('nodes:update', (id: string, patch: { name?: string; favorite?: boolean }) => core.updateNode(id, patch))
  handle('nodes:remove', (id: string) => core.removeNode(id))
  handle('nodes:test', (id: string) => core.testNode(id))
  handle('nodes:testAll', () => core.testAllNodes())

  handle('subscriptions:add', (url: string, name?: string) => core.addSubscription(url, name))
  handle('subscriptions:refresh', (id: string) => core.refreshSubscription(id))
  handle('subscriptions:remove', (id: string) => core.removeSubscription(id))

  handle('proxy:connect', (nodeId: string, opts?: { mode?: ProxyMode; port?: number }) => core.connectProxy(nodeId, opts))
  handle('proxy:disconnect', () => core.disconnectProxy())
  handle('proxy:setMode', (mode: ProxyMode) => core.setMode(mode))
  handle('proxy:installNetwork', () => core.installNetwork())
  handle('proxy:setSystemProxy', (enabled: boolean) => core.setSystemProxy(enabled))
  handle('proxy:setTunMode', (enabled: boolean) => core.setTunMode(enabled))
  handle('proxy:testLatency', () => core.testActiveLatency())
  handle('proxy:exitInfo', () => core.exitInfo())

  handle('settings:update', (patch: Partial<Settings>) => core.updateSettings(patch))

  handle('logs:clear', () => core.clearLogs())
  handle('logs:export', () => core.exportLogs())

  handle('updates:check', (manual?: boolean) => core.checkUpdates(manual))
  handle('updates:download', () => core.downloadUpdate())
  handle('updates:install', () => core.installUpdate())
}
