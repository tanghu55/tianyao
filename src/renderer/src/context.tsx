import { createContext, useContext } from 'react'
import type { AppState, Bootstrap, LogEntry, ProxyMode, ProxyNode, ProxyStats, Settings } from '@shared/types'

export type PageId = 'dashboard' | 'servers' | 'nodes' | 'logs' | 'settings'
export type ToastKind = 'success' | 'error' | 'info' | 'warn'
export type Intent = { type: 'add-server' | 'import-nodes' | 'open-update'; nonce: number } | null

export interface AppCtxValue {
  selected: ProxyNode | null
  setSelectedId: (id: string) => void
  history: ReadonlyMap<string, { t: number; values: number[] }>
  reduced: boolean
  systemQuiet: boolean
  setQuiet: (value: boolean) => void
  state: AppState
  boot: Bootstrap
  logs: LogEntry[]
  stats: ProxyStats
  notify: (kind: ToastKind, title: string, message?: string) => void
  navigate: (page: PageId) => void
  intent: Intent
  consumeIntent: () => void
  openAddServer: () => void
  openImportNodes: () => void
  openUpdateModal: () => void
  connectNode: (nodeId: string, opts?: { mode?: ProxyMode; port?: number }) => Promise<boolean>
  disconnectProxy: () => Promise<void>
  setProxyMode: (mode: ProxyMode) => Promise<void>
  setSystemProxy: (enabled: boolean) => Promise<void>
  setTunMode: (enabled: boolean) => Promise<void>
  updateSettings: (patch: Partial<Settings>) => Promise<boolean>
  checkUpdates: (manual?: boolean) => Promise<void>
  downloadUpdate: () => Promise<void>
  installUpdate: () => Promise<void>
}

export const AppCtx = createContext<AppCtxValue | null>(null)

export function useApp(): AppCtxValue {
  const ctx = useContext(AppCtx)
  if (!ctx) throw new Error('AppCtx missing')
  return ctx
}
