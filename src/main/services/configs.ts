import { CN_DOMAIN_SUFFIXES } from '../../shared/constants'
import type { DeployMaterial, DeploySettings, ProxyMode, ProtocolKind, SsMethod } from '../../shared/types'
import { buildHy2Link, buildSsLink, buildTrojanLink, buildVlessLink, buildVmessLink } from './links'

export const REMOTE_CERT_PATH = '/etc/tianyao/cert.pem'
export const REMOTE_KEY_PATH = '/etc/tianyao/key.pem'

export interface ServerConfigMaterial extends DeployMaterial {
  realityPrivateKey?: string
}

/** 生成 VPS 上的 sing-box 服务端配置（1.14.x 格式） */
export function buildServerConfig(
  settings: DeploySettings,
  material: ServerConfigMaterial,
  opts: { certPath?: string; keyPath?: string; listen?: string } = {}
): Record<string, any> {
  const listen = opts.listen ?? '0.0.0.0'
  const certPath = opts.certPath ?? REMOTE_CERT_PATH
  const keyPath = opts.keyPath ?? REMOTE_KEY_PATH
  const inbounds: Record<string, any>[] = []
  const p = settings.protocols

  if (p.vless.enabled) {
    if (!material.vless || !material.realityPrivateKey) throw new Error('缺少 VLESS Reality 密钥材料')
    inbounds.push({
      type: 'vless',
      tag: 'tianyao-vless',
      listen,
      listen_port: p.vless.port,
      users: [{ name: 'tianyao', uuid: material.vless.uuid, flow: p.vless.flow || 'xtls-rprx-vision' }],
      tls: {
        enabled: true,
        server_name: p.vless.serverName,
        reality: {
          enabled: true,
          handshake: { server: p.vless.serverName, server_port: 443 },
          private_key: material.realityPrivateKey,
          short_id: [material.vless.shortId]
        }
      }
    })
  }

  if (p.vmess.enabled) {
    if (!material.vmess) throw new Error('缺少 VMess 材料')
    inbounds.push({
      type: 'vmess',
      tag: 'tianyao-vmess',
      listen,
      listen_port: p.vmess.port,
      users: [{ name: 'tianyao', uuid: material.vmess.uuid }],
      transport: { type: 'ws', path: p.vmess.path || '/tianyao-ws' }
    })
  }

  if (p.trojan.enabled) {
    if (!material.trojan) throw new Error('缺少 Trojan 材料')
    inbounds.push({
      type: 'trojan',
      tag: 'tianyao-trojan',
      listen,
      listen_port: p.trojan.port,
      users: [{ name: 'tianyao', password: material.trojan.password }],
      tls: { enabled: true, certificate_path: certPath, key_path: keyPath }
    })
  }

  if (p.shadowsocks.enabled) {
    if (!material.shadowsocks) throw new Error('缺少 Shadowsocks 材料')
    inbounds.push({
      type: 'shadowsocks',
      tag: 'tianyao-shadowsocks',
      listen,
      listen_port: p.shadowsocks.port,
      method: p.shadowsocks.method,
      password: material.shadowsocks.password
    })
  }

  if (p.hysteria2.enabled) {
    if (!material.hysteria2) throw new Error('缺少 Hysteria2 材料')
    inbounds.push({
      type: 'hysteria2',
      tag: 'tianyao-hysteria2',
      listen,
      listen_port: p.hysteria2.port,
      users: [{ name: 'tianyao', password: material.hysteria2.password }],
      tls: { enabled: true, certificate_path: certPath, key_path: keyPath }
    })
  }

  if (inbounds.length === 0) throw new Error('至少需要启用一种代理协议')
  return {
    log: { level: 'warn', timestamp: true },
    inbounds,
    outbounds: [{ type: 'direct', tag: 'direct' }]
  }
}

/** 需要 certificate / key 文件的协议 */
export function needsCertificate(settings: DeploySettings): boolean {
  return settings.protocols.trojan.enabled || settings.protocols.hysteria2.enabled
}

/** 汇总需要放行的防火墙端口 */
export function collectPorts(settings: DeploySettings): { tcp: number[]; udp: number[] } {
  const p = settings.protocols
  const tcp: number[] = []
  const udp: number[] = []
  if (p.vless.enabled) tcp.push(p.vless.port)
  if (p.vmess.enabled) tcp.push(p.vmess.port)
  if (p.trojan.enabled) tcp.push(p.trojan.port)
  if (p.shadowsocks.enabled) {
    tcp.push(p.shadowsocks.port)
    udp.push(p.shadowsocks.port)
  }
  if (p.hysteria2.enabled) udp.push(p.hysteria2.port)
  return { tcp: [...new Set(tcp)], udp: [...new Set(udp)] }
}

/** 基于部署材料 + 接入地址生成各协议的节点名称与分享链接 */
export function buildDeployedNodeLinks(
  serverName: string,
  publicHost: string,
  settings: DeploySettings,
  material: DeployMaterial
): Partial<Record<ProtocolKind, { name: string; link: string }>> {
  const p = settings.protocols
  const out: Partial<Record<ProtocolKind, { name: string; link: string }>> = {}
  const mk = (proto: ProtocolKind, suffix: string) => `${serverName} · ${suffix}`
  if (p.vless.enabled && material.vless) {
    const m = material.vless
    out.vless = {
      name: mk('vless', 'VLESS Reality'),
      link: buildVlessLink({
        uuid: m.uuid,
        host: publicHost,
        port: p.vless.port,
        name: mk('vless', 'VLESS Reality'),
        serverName: m.serverName,
        flow: m.flow,
        publicKey: m.publicKey,
        shortId: m.shortId
      })
    }
  }
  if (p.vmess.enabled && material.vmess) {
    out.vmess = {
      name: mk('vmess', 'VMess WS'),
      link: buildVmessLink({
        uuid: material.vmess.uuid,
        host: publicHost,
        port: p.vmess.port,
        name: mk('vmess', 'VMess WS'),
        path: material.vmess.path
      })
    }
  }
  if (p.trojan.enabled && material.trojan) {
    out.trojan = {
      name: mk('trojan', 'Trojan TLS'),
      link: buildTrojanLink({
        password: material.trojan.password,
        host: publicHost,
        port: p.trojan.port,
        name: mk('trojan', 'Trojan TLS'),
        sni: material.trojan.sni
      })
    }
  }
  if (p.shadowsocks.enabled && material.shadowsocks) {
    out.shadowsocks = {
      name: mk('shadowsocks', 'Shadowsocks 2022'),
      link: buildSsLink({
        method: material.shadowsocks.method as SsMethod,
        password: material.shadowsocks.password,
        host: publicHost,
        port: p.shadowsocks.port,
        name: mk('shadowsocks', 'Shadowsocks 2022')
      })
    }
  }
  if (p.hysteria2.enabled && material.hysteria2) {
    out.hysteria2 = {
      name: mk('hysteria2', 'Hysteria 2'),
      link: buildHy2Link({
        password: material.hysteria2.password,
        host: publicHost,
        port: p.hysteria2.port,
        name: mk('hysteria2', 'Hysteria 2'),
        sni: material.hysteria2.sni
      })
    }
  }
  return out
}

export interface ClientConfigOptions {
  outbound: Record<string, any>
  mode: ProxyMode
  port: number
  controlPort: number
  secret: string
  listen?: string
  /** 开启 TUN 模式：额外创建 utun 虚拟网卡并入站接管整机流量（需要 root 权限运行内核） */
  tun?: boolean
}

/** TUN 入站：macOS 上以 root 运行时自动创建 utun 设备，auto_route 接管默认路由，dns_mode 默认 hijack */
export function buildTunInbound(): Record<string, any> {
  return {
    type: 'tun',
    tag: 'tun-in',
    address: ['172.19.0.1/30', 'fdfe:dcba:9876::1/126'],
    mtu: 9000,
    auto_route: true,
    dns_mode: 'hijack',
    stack: 'mixed'
  }
}

/** 客户端运行时配置：本机混合代理 +（可选）TUN 入站 + Clash API + 分流规则 */
export function buildClientConfig(o: ClientConfigOptions): Record<string, any> {
  const cn = CN_DOMAIN_SUFFIXES
  const tun = Boolean(o.tun)
  const localDns = { type: 'udp', tag: 'local-dns', server: '223.5.5.5' }
  const remoteDns = { type: 'https', tag: 'remote-dns', server: '1.1.1.1', detour: 'proxy' }

  let dns: Record<string, any>
  if (o.mode === 'direct') {
    dns = { servers: [localDns], rules: [], final: 'local-dns' }
  } else if (o.mode === 'global') {
    dns = { servers: [localDns, remoteDns], rules: [], final: 'remote-dns' }
  } else {
    dns = {
      servers: [localDns, remoteDns],
      rules: [{ domain_suffix: cn, action: 'route', server: 'local-dns' }],
      final: 'remote-dns'
    }
  }

  const rules: Record<string, any>[] = []
  // TUN 模式下即使直连模式也要嗅探并劫持 DNS，否则系统 DNS 会经虚拟网卡发往原服务器再被当作普通流量处理
  if (tun || o.mode !== 'direct') {
    rules.push({ action: 'sniff' })
    rules.push({ protocol: 'dns', action: 'hijack-dns' })
  }
  rules.push({ ip_is_private: true, action: 'route', outbound: 'direct' })
  if (o.mode === 'rule') {
    rules.push({ domain_suffix: cn, action: 'route', outbound: 'direct' })
  }
  const final = o.mode === 'direct' ? 'direct' : 'proxy'
  rules.push({ action: 'route', outbound: final })

  const proxy: Record<string, any> = { ...o.outbound, tag: 'proxy' }
  // 节点地址为域名时，让内核用本地 DNS 解析，避免解析节点域名时回环走代理
  if (/[a-zA-Z]/.test(String(proxy.server)) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(String(proxy.server)) && !String(proxy.server).includes(':')) {
    proxy.domain_resolver = 'local-dns'
  }

  const route: Record<string, any> = {
    rules,
    final,
    default_domain_resolver: { server: 'local-dns' }
  }
  // TUN 下把出站连接绑定到物理网卡，避免内核访问代理服务器 / 本地 DNS 的流量再次被虚拟网卡捕获形成回环
  if (tun) route.auto_detect_interface = true

  return {
    log: { level: 'warn', timestamp: true },
    dns,
    inbounds: [
      {
        type: 'mixed',
        tag: 'mixed-in',
        listen: o.listen ?? '127.0.0.1',
        listen_port: o.port
      },
      ...(tun ? [buildTunInbound()] : [])
    ],
    outbounds: [proxy, { type: 'direct', tag: 'direct' }],
    route,
    experimental: {
      clash_api: {
        external_controller: `127.0.0.1:${o.controlPort}`,
        secret: o.secret
      }
    }
  }
}

/** 并发测速用的临时内核配置：只带出站与 Clash API，不监听入站端口 */
export function buildProbeConfig(
  items: { tag: string; outbound: Record<string, any> }[],
  controlPort: number,
  secret: string
): Record<string, any> {
  const outbounds = items.map((it) => {
    const ob: Record<string, any> = { ...it.outbound, tag: it.tag }
    if (/[a-zA-Z]/.test(String(ob.server)) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(String(ob.server)) && !String(ob.server).includes(':')) {
      ob.domain_resolver = 'local-dns'
    }
    return ob
  })
  outbounds.push({ type: 'direct', tag: 'direct' } as any)
  return {
    log: { level: 'error', timestamp: false },
    dns: {
      servers: [{ type: 'udp', tag: 'local-dns', server: '223.5.5.5' }],
      rules: [],
      final: 'local-dns'
    },
    outbounds,
    route: {
      final: 'direct',
      // 测速内核直连节点，绑定物理网卡以避免在 TUN 模式下被虚拟网卡再次捕获
      auto_detect_interface: true,
      default_domain_resolver: { server: 'local-dns' }
    },
    experimental: {
      clash_api: {
        external_controller: `127.0.0.1:${controlPort}`,
        secret
      }
    }
  }
}
