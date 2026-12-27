import { lstatSync } from 'node:fs'
import { createConnection, type Socket } from 'node:net'
import { stripAnsi } from './logger'

const endpoint = '/var/run/com.tanghu55.tianyao.network.sock'
const setup = '请先在「设置 → 网络接管」安装天耀网络服务，并从「应用程序」打开天耀'

export function installed(): boolean {
  try {
    const file = lstatSync(endpoint)
    return file.isSocket() && file.uid === 0
  } catch { return false }
}

export type NetworkMode = 'off' | 'proxy' | 'tun'
export interface Relay { port: number; key: string }

// The connection is the lifetime of the network settings. Closing the socket also
// requests cleanup if the renderer, main process or the entire application exits.
export class NetworkService {
  private socket?: Socket
  private pending?: (error?: Error) => void

  constructor(private readonly lost: () => void) {}

  close(): void {
    const socket = this.socket
    this.socket = undefined
    socket?.destroy()
    this.pending?.(new Error('天耀网络服务已断开，请确认当前账户是安装用户，并检查系统后台项目'))
  }

  private connect(): Socket {
    if (!installed()) throw new Error(setup)
    if (process.execPath !== '/Applications/Tianyao.app/Contents/MacOS/Tianyao') {
      throw new Error('请从「应用程序」文件夹启动天耀后再开启网络接管')
    }
    return createConnection(endpoint)
  }

  private open(): Socket {
    const socket = this.connect()
    this.socket = socket
    let buffer = ''
    socket.setEncoding('utf8')
    socket.on('data', chunk => {
      if (this.socket !== socket) return
      buffer += chunk
      if (buffer.length > 2048) return socket.destroy()
      if (!buffer.endsWith('\n')) return
      const reply = stripAnsi(buffer.trim())
      buffer = ''
      this.pending?.(reply === 'ok' ? undefined : new Error(reply.replace(/^(error|restore) /, '')))
    })
    socket.on('error', () => socket.destroy())
    socket.once('close', () => {
      if (this.socket !== socket) return
      this.close()
      this.lost()
    })
    return socket
  }

  async apply(mode: NetworkMode, port: number, relay?: Relay): Promise<void> {
    if (this.pending) throw new Error('正在切换网络接管方式')
    if (mode === 'tun' && !relay) throw new Error('本地转发端口尚未就绪')
    const socket = this.socket ?? this.open()
    const line = mode === 'off' ? 'off' : mode === 'proxy' ? `proxy ${port}` : `tun ${relay!.port} ${relay!.key}`
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending?.(new Error('网络服务超时，请检查 macOS 后台项目是否允许天耀运行'))
        this.close()
      }, 15000)
      this.pending = error => {
        this.pending = undefined
        clearTimeout(timeout)
        if (error) reject(error)
        else resolve()
      }
      socket.write(line + '\n')
    })
  }
}
