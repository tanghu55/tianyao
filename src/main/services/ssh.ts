import { Client, type ConnectConfig, type SFTPWrapper } from 'ssh2'
import type { ServerSecretsInput } from '../../shared/types'
import {
  hostKey,
  pickPhysicalLocalAddress,
  preferredFallbackLocal,
  rememberFallbackLocal,
  shouldFallbackLocal
} from './ssh-fallback'

export interface SshTarget {
  host: string
  port: number
  username: string
  authType: 'password' | 'key'
  publicHost?: string
  secrets: ServerSecretsInput
}

export interface SshExecResult {
  code: number
  stdout: string
  stderr: string
}

export interface SshStreamHandle {
  close(): void
  signal(name: string): void
}

export function friendlySshError(err: any): string {
  const msg = String(err?.message || err || '未知错误')
  const code = err?.code
  if (/All configured authentication methods failed/i.test(msg)) return 'SSH 认证失败：请检查用户名、密码或私钥'
  if (/Timed out while waiting for handshake|Timed out while waiting for protocol|Timed out/i.test(msg) || code === 'ETIMEDOUT') {
    return '连接超时：请检查主机地址、端口与网络连通性'
  }
  if (code === 'ECONNREFUSED') return '连接被拒绝：目标端口未开放 SSH 服务'
  if (code === 'ENOTFOUND') return '无法解析主机名，请检查服务器地址'
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return '网络不可达，请检查本机网络或服务器地址'
  if (code === 'ECONNRESET') return '连接被远端重置，请稍后重试'
  if (/Cannot parse privateKey|Unsupported key format|bad decrypt|Encrypted private key|privateKey/i.test(msg)) {
    return '私钥格式错误或私钥口令不正确'
  }
  return msg
}

export class SshSession {
  private conn: Client
  private hostKeyHex = ''
  connected = false
  latencyMs?: number
  hostFingerprint = ''
  private target: SshTarget

  constructor(target: SshTarget) {
    this.target = target
    this.conn = new Client()
  }

  connect(timeoutMs = 15_000): Promise<void> {
    const key = hostKey(this.target.host, this.target.port)
    const remembered = preferredFallbackLocal(key)
    if (remembered) {
      // 该主机之前经隧道直连失败过：直接绑定物理网卡，省去一次超时等待
      return this.tryConnect(timeoutMs, remembered).catch((err: Error) => {
        if (!shouldFallbackLocal(err)) throw err
        const local = pickPhysicalLocalAddress(undefined, this.target.host)
        if (!local || local === remembered) throw err
        return this.tryConnect(timeoutMs, local).then(() => rememberFallbackLocal(key, local))
      })
    }
    return this.tryConnect(timeoutMs).catch((err: Error) => {
      if (!shouldFallbackLocal(err)) throw err
      const local = pickPhysicalLocalAddress(undefined, this.target.host)
      if (!local) throw err
      return this.tryConnect(timeoutMs, local).then(() => rememberFallbackLocal(key, local))
    })
  }

  private tryConnect(timeoutMs: number, localAddress?: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const conn = new Client()
      this.conn = conn
      this.hostKeyHex = ''
      this.connected = false
      const started = Date.now()
      let settled = false
      const cfg: ConnectConfig = {
        host: this.target.host,
        port: this.target.port || 22,
        username: this.target.username,
        readyTimeout: timeoutMs,
        keepaliveInterval: 8000,
        keepaliveCountMax: 3,
        hostHash: 'sha256',
        hostVerifier: (hash: string | Buffer) => {
          this.hostKeyHex = Buffer.isBuffer(hash) ? hash.toString('hex') : String(hash)
          return true
        }
      }
      if (localAddress) cfg.localAddress = localAddress
      if (this.target.authType === 'key') {
        cfg.privateKey = this.target.secrets.privateKey
        if (this.target.secrets.passphrase) cfg.passphrase = this.target.secrets.passphrase
      } else {
        cfg.password = this.target.secrets.password
      }
      const fail = (err: any): void => {
        if (settled) return
        settled = true
        try {
          conn.end()
        } catch {
          /* ignore */
        }
        const out = new Error(friendlySshError(err)) as Error & { level?: string; code?: string }
        out.level = err?.level
        out.code = err?.code
        reject(out)
      }
      conn.once('ready', () => {
        if (settled) return
        settled = true
        this.connected = true
        this.latencyMs = Date.now() - started
        try {
          this.hostFingerprint = `SHA256:${Buffer.from(this.hostKeyHex, 'hex').toString('base64').replace(/=+$/, '')}`
        } catch {
          this.hostFingerprint = ''
        }
        resolve()
      })
      conn.once('error', fail)
      conn.once('close', () => {
        if (this.conn === conn) this.connected = false
      })
      try {
        conn.connect(cfg)
      } catch (e) {
        fail(e)
      }
    })
  }

  exec(command: string, opts: { input?: string; timeoutMs?: number } = {}): Promise<SshExecResult> {
    const timeoutMs = opts.timeoutMs ?? 60_000
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        reject(new Error('SSH 连接已断开'))
        return
      }
      let settled = false
      this.conn.exec(command, (err, stream) => {
        if (err) {
          reject(new Error(friendlySshError(err)))
          return
        }
        let stdout = ''
        let stderr = ''
        const timer = setTimeout(() => {
          if (settled) return
          settled = true
          try {
            stream.close()
          } catch {
            /* ignore */
          }
          resolve({ code: -2, stdout, stderr: `${stderr}\n[远程命令执行超时 ${Math.round(timeoutMs / 1000)}s]` })
        }, timeoutMs)
        stream.on('data', (d: Buffer) => {
          stdout += d.toString()
          if (stdout.length > 1_500_000) stdout = stdout.slice(-800_000)
        })
        stream.stderr.on('data', (d: Buffer) => {
          stderr += d.toString()
          if (stderr.length > 1_500_000) stderr = stderr.slice(-800_000)
        })
        stream.on('close', (code: number | null) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          resolve({ code: typeof code === 'number' ? code : -1, stdout, stderr })
        })
        stream.on('error', (e: Error) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          reject(new Error(friendlySshError(e)))
        })
        try {
          if (opts.input) stream.write(opts.input)
          stream.end()
        } catch {
          /* ignore */
        }
      })
    })
  }

  /** 启动一个持续输出数据的远端命令（如实时监控循环），数据按块回调 */
  stream(command: string, handlers: { onData(chunk: string): void; onClose(): void }): SshStreamHandle {
    let finished = false
    let remote: any = null
    const finish = (): void => {
      if (finished) return
      finished = true
      handlers.onClose()
    }
    try {
      this.conn.exec(command, (err, s) => {
        if (err || finished) {
          if (err) finish()
          return
        }
        remote = s
        s.on('data', (d: Buffer) => {
          if (!finished) handlers.onData(d.toString())
        })
        s.stderr.on('data', () => {
          /* 远端 stderr 忽略，避免阻塞通道 */
        })
        s.on('close', () => finish())
        s.on('error', () => finish())
      })
    } catch {
      finish()
    }
    return {
      close: () => {
        finished = true
        try {
          remote?.close()
        } catch {
          /* ignore */
        }
      },
      signal: (name: string) => {
        try {
          remote?.signal(name)
        } catch {
          /* ignore */
        }
      }
    }
  }

  private getSftp(): Promise<SFTPWrapper> {
    return new Promise((resolve, reject) => {
      this.conn.sftp((err, sftp) => {
        if (err) reject(new Error(friendlySshError(err)))
        else resolve(sftp)
      })
    })
  }

  async upload(remotePath: string, data: Buffer, mode = 0o600): Promise<void> {
    const sftp = await this.getSftp()
    await new Promise<void>((resolve, reject) => {
      sftp.writeFile(remotePath, data, { mode }, (err) => {
        sftp.end()
        if (err) reject(new Error(`上传 ${remotePath} 失败：${friendlySshError(err)}`))
        else resolve()
      })
    })
  }

  end(): void {
    this.connected = false
    try {
      this.conn.end()
    } catch {
      /* ignore */
    }
  }
}
