import type { DeploymentState, ServerInfo, ServerPublic, ServerSecretsInput, ServerStatus, Settings } from '../shared/types'

export interface StoredSecrets extends ServerSecretsInput {
  realityPrivateKey?: string
}

export interface StoredServer {
  id: string
  name: string
  host: string
  port: number
  username: string
  authType: 'password' | 'key'
  publicHost?: string
  note?: string
  tags: string[]
  createdAt: number
  updatedAt: number
  status: ServerStatus
  lastCheckedAt?: number
  lastError?: string
  info?: ServerInfo
  deploy?: DeploymentState
  /** 内存中为明文；落盘时整体加密 */
  secrets: StoredSecrets
}

export interface PersistedShape {
  version: 1
  servers: StoredServer[]
  nodes: import('../shared/types').ProxyNode[]
  subscriptions: import('../shared/types').Subscription[]
  settings: Settings
}

export function toPublicServer(s: StoredServer): ServerPublic {
  const { secrets, ...rest } = s
  return {
    ...rest,
    hasPassword: Boolean(secrets.password),
    hasPrivateKey: Boolean(secrets.privateKey),
    hasPassphrase: Boolean(secrets.passphrase),
    hasSudoPassword: Boolean(secrets.sudoPassword)
  }
}
