import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os'

const LOOPBACK_HOST = /^(localhost|127\.\d+\.\d+\.\d+|::1|\[::1\])$/i

/**
 * 选择物理网卡（en0 优先）的 IPv4 地址作为本地源地址。
 * 开启 TUN 时系统默认路由会被隧道接管，部分节点不允许转发 SSH 流量，
 * 此时把 SSH 套接字绑定到物理网卡地址即可绕过隧道直连 VPS。
 */
export function pickPhysicalLocalAddress(ifaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(), host = ''): string | undefined {
  if (LOOPBACK_HOST.test(host.trim())) return undefined
  const names = Object.keys(ifaces).filter((n) => /^en\d+$/.test(n))
  names.sort((a, b) => {
    if (a === 'en0') return -1
    if (b === 'en0') return 1
    return Number(a.slice(2)) - Number(b.slice(2))
  })
  for (const name of names) {
    for (const info of ifaces[name] || []) {
      const family = String(info.family)
      if ((family === 'IPv4' || family === '4') && !info.internal && info.address) return info.address
    }
  }
  return undefined
}

/** 认证失败等业务错误不做网卡回退，只有连接层失败才尝试绕过隧道 */
export function shouldFallbackLocal(err: unknown): boolean {
  const e = err as { level?: string; message?: string } | undefined
  if (e?.level === 'client-authentication') return false
  const msg = String(e?.message || err || '')
  return !/认证失败|私钥格式错误|口令不正确|All configured authentication methods failed/i.test(msg)
}

// 记住哪些主机经隧道直连失败、需要绑定物理网卡：后续连接（刷新、重连、部署）不再先等一次超时。
const fallbackHosts = new Map<string, string>()

export function hostKey(host: string, port?: number): string {
  return `${host.trim().toLowerCase()}:${port || 22}`
}

export function rememberFallbackLocal(key: string, localAddress: string): void {
  fallbackHosts.set(key, localAddress)
}

export function preferredFallbackLocal(key: string): string | undefined {
  return fallbackHosts.get(key)
}

/** 仅测试用：清空已记住的回退记录 */
export function clearFallbackMemory(): void {
  fallbackHosts.clear()
}
