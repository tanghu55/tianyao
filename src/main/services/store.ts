import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DEFAULT_DEPLOY, DEFAULT_SETTINGS } from '../../shared/constants'
import type { DeploySettings, ProxyNode, Settings, Subscription } from '../../shared/types'
import type { PersistedShape, StoredSecrets, StoredServer } from '../types'

function mergeDeploy(base: DeploySettings, patch?: Partial<DeploySettings>): DeploySettings {
  if (!patch) return JSON.parse(JSON.stringify(base)) as DeploySettings
  const out = JSON.parse(JSON.stringify(base)) as DeploySettings
  if (patch.autoFirewall !== undefined) out.autoFirewall = Boolean(patch.autoFirewall)
  const p = (patch.protocols || {}) as Record<string, Record<string, unknown>>
  for (const key of Object.keys(out.protocols)) {
    const incoming = p[key]
    if (incoming && typeof incoming === 'object') {
      Object.assign((out.protocols as unknown as Record<string, Record<string, unknown>>)[key], incoming)
    }
  }
  return out
}

export class Store {
  readonly dataDir: string
  readonly dataFile: string
  servers: StoredServer[] = []
  nodes: ProxyNode[] = []
  subscriptions: Subscription[] = []
  settings: Settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings

  constructor() {
    this.dataDir = app.getPath('userData')
    this.dataFile = join(this.dataDir, 'tianyao-data.json')
    mkdirSync(this.dataDir, { recursive: true })
  }

  private encryptSecrets(secrets: StoredSecrets): string {
    const json = JSON.stringify(secrets || {})
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return `enc:${safeStorage.encryptString(json).toString('base64')}`
      }
    } catch {
      /* fall through */
    }
    return `b64:${Buffer.from(json, 'utf8').toString('base64')}`
  }

  private decryptSecrets(value: unknown): StoredSecrets {
    if (!value) return {}
    if (typeof value === 'object') return value as StoredSecrets
    if (typeof value !== 'string') return {}
    try {
      if (value.startsWith('enc:')) {
        return JSON.parse(safeStorage.decryptString(Buffer.from(value.slice(4), 'base64')))
      }
      if (value.startsWith('b64:')) {
        return JSON.parse(Buffer.from(value.slice(4), 'base64').toString('utf8'))
      }
    } catch {
      /* 解密失败（如钥匙串变更）时按空凭据处理，用户可重新编辑填写 */
    }
    return {}
  }

  load(): void {
    if (!existsSync(this.dataFile)) return
    try {
      const raw = JSON.parse(readFileSync(this.dataFile, 'utf8')) as any
      const settings: Settings = {
        ...DEFAULT_SETTINGS,
        ...(raw.settings || {}),
        defaultDeploy: mergeDeploy(DEFAULT_DEPLOY, raw.settings?.defaultDeploy)
      }
      this.settings = settings
      this.nodes = Array.isArray(raw.nodes) ? raw.nodes : []
      this.subscriptions = Array.isArray(raw.subscriptions) ? raw.subscriptions : []
      this.servers = (Array.isArray(raw.servers) ? raw.servers : []).map((s: any): StoredServer => {
        const secrets = this.decryptSecrets(s.secrets)
        return {
          id: s.id,
          name: s.name,
          host: s.host,
          port: s.port || 22,
          username: s.username || 'root',
          authType: s.authType || 'password',
          publicHost: s.publicHost || undefined,
          note: s.note || undefined,
          tags: Array.isArray(s.tags) ? s.tags : [],
          createdAt: s.createdAt || Date.now(),
          updatedAt: s.updatedAt || Date.now(),
          status: s.deploy ? 'deployed' : s.status === 'online' ? 'online' : 'idle',
          lastCheckedAt: s.lastCheckedAt,
          lastError: s.lastError,
          info: s.info,
          deploy: s.deploy,
          secrets
        }
      })
      // 上次退出时可能遗留“部署中”状态
      for (const s of this.servers) {
        if (s.status === 'deploying') s.status = s.deploy ? 'deployed' : 'idle'
      }
      this.nodes = this.nodes.filter((n) => n && n.id && n.link)
    } catch {
      // 数据文件损坏时备份后使用空数据启动
      try {
        if (existsSync(this.dataFile)) renameSync(this.dataFile, `${this.dataFile}.corrupt-${Date.now()}`)
      } catch {
        /* ignore */
      }
    }
  }

  save(): void {
    const persisted: any = {
      version: 1,
      servers: this.servers.map((s) => ({ ...s, secrets: this.encryptSecrets(s.secrets) })),
      nodes: this.nodes,
      subscriptions: this.subscriptions,
      settings: this.settings
    } satisfies Record<string, unknown>
    mkdirSync(dirname(this.dataFile), { recursive: true })
    const tmp = `${this.dataFile}.tmp`
    writeFileSync(tmp, JSON.stringify(persisted, null, 2), { mode: 0o600 })
    renameSync(tmp, this.dataFile)
  }
}
