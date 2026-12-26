import type { ProtocolKind, SsMethod } from '../../shared/types'

export interface ParsedNodeLink {
  protocol: ProtocolKind
  name: string
  host: string
  port: number
  outbound: Record<string, any>
  core: string
}

function isTruthy(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'True'
}

function cleanHost(h: string): string {
  return h.replace(/^\[/, '').replace(/\]$/, '')
}

function formatHost(h: string): string {
  return h.includes(':') && !h.startsWith('[') ? `[${h}]` : h
}

function decodeBase64Loose(input: string): string {
  const s = input.replace(/-/g, '+').replace(/_/g, '/').trim()
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4))
  return Buffer.from(s + pad, 'base64').toString('utf8')
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function nameFromHash(hash: string, fallback: string): string {
  const raw = hash.replace(/^#/, '')
  if (!raw) return fallback
  const name = safeDecode(raw).trim()
  return name || fallback
}

function wsTransport(path: string, host?: string, ed?: number, eh?: string): Record<string, any> {
  const t: Record<string, any> = { type: 'ws', path: path || '/' }
  if (host) t.headers = { Host: host }
  if (ed && ed > 0) {
    t.max_early_data = Math.min(ed, 4096)
    t.early_data_header_name = eh || 'Sec-WebSocket-Protocol'
  }
  return t
}

function parseVless(link: string): ParsedNodeLink {
  const u = new URL(link)
  const uuid = safeDecode(u.username)
  if (!uuid) throw new Error('VLESS 链接缺少 UUID')
  const host = cleanHost(u.hostname)
  const port = Number(u.port) || 443
  const q = u.searchParams
  const security = (q.get('security') || 'none').toLowerCase()
  const netType = (q.get('type') || 'tcp').toLowerCase()
  const sni = q.get('sni') || q.get('peer') || ''
  const fp = q.get('fp') || 'chrome'
  const flow = q.get('flow') || ''
  const outbound: Record<string, any> = { type: 'vless', server: host, server_port: port, uuid }
  if (flow) outbound.flow = flow

  if (security === 'reality') {
    const pbk = q.get('pbk')
    if (!pbk) throw new Error('VLESS Reality 链接缺少 pbk（公钥）参数')
    outbound.tls = {
      enabled: true,
      server_name: sni || host,
      utls: { enabled: true, fingerprint: fp },
      reality: { enabled: true, public_key: pbk, short_id: q.get('sid') || '' }
    }
  } else if (security === 'tls' || security === 'xtls') {
    outbound.tls = {
      enabled: true,
      server_name: sni || host,
      insecure: isTruthy(q.get('allowInsecure') || q.get('insecure')),
      utls: { enabled: true, fingerprint: fp }
    }
    const alpn = q.get('alpn')
    if (alpn) outbound.tls.alpn = alpn.split(',').map((s) => s.trim()).filter(Boolean)
  }

  if (netType === 'ws') {
    outbound.transport = wsTransport(q.get('path') || '/', q.get('host') || undefined, Number(q.get('ed') || 0), q.get('eh') || undefined)
  } else if (netType === 'grpc') {
    outbound.transport = { type: 'grpc', service_name: q.get('serviceName') || q.get('path') || '' }
  } else if (netType === 'httpupgrade') {
    outbound.transport = { type: 'httpupgrade', path: q.get('path') || '/', ...(q.get('host') ? { host: q.get('host') } : {}) }
  } else if (netType === 'http' || netType === 'h2') {
    const hosts = q.get('host')
    outbound.transport = {
      type: 'http',
      path: q.get('path') || '/',
      ...(hosts ? { host: hosts.split(',').map((s) => s.trim()).filter(Boolean) } : {})
    }
  }
  return {
    protocol: 'vless',
    name: nameFromHash(u.hash, `${host}:${port}`),
    host,
    port,
    outbound,
    core: JSON.stringify(outbound)
  }
}

function parseVmess(link: string): ParsedNodeLink {
  let j: any
  try {
    j = JSON.parse(decodeBase64Loose(link.slice('vmess://'.length)))
  } catch {
    throw new Error('VMess 链接内容不是有效的 Base64 JSON')
  }
  const host = cleanHost(String(j.add || ''))
  const port = Number(j.port)
  const uuid = String(j.id || '')
  if (!host || !port || !uuid) throw new Error('VMess 链接缺少 add / port / id 字段')
  const outbound: Record<string, any> = {
    type: 'vmess',
    server: host,
    server_port: port,
    uuid,
    security: j.scy || 'auto',
    alter_id: Number(j.aid || 0)
  }
  const netType = String(j.net || 'tcp').toLowerCase()
  if (netType === 'ws') {
    outbound.transport = wsTransport(j.path || '/', j.host || undefined, Number(j.ed || 0), j.eh || undefined)
  } else if (netType === 'grpc') {
    outbound.transport = { type: 'grpc', service_name: j.path || '' }
  } else if (netType === 'httpupgrade') {
    outbound.transport = { type: 'httpupgrade', path: j.path || '/', ...(j.host ? { host: j.host } : {}) }
  } else if (netType === 'http' || netType === 'h2') {
    outbound.transport = { type: 'http', path: j.path || '/', ...(j.host ? { host: [String(j.host)] } : {}) }
  }
  if (j.tls === 'tls' || j.tls === true || j.tls === '1') {
    outbound.tls = {
      enabled: true,
      server_name: j.sni || j.host || host,
      insecure: isTruthy(j.allowInsecure ?? j.insecure),
      utls: { enabled: true, fingerprint: j.fp || 'chrome' }
    }
    if (j.alpn) {
      outbound.tls.alpn = String(j.alpn)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    }
  }
  return {
    protocol: 'vmess',
    name: String(j.ps || `${host}:${port}`),
    host,
    port,
    outbound,
    core: JSON.stringify(outbound)
  }
}

function parseTrojan(link: string): ParsedNodeLink {
  const u = new URL(link)
  const password = safeDecode(u.username)
  if (!password) throw new Error('Trojan 链接缺少密码')
  const host = cleanHost(u.hostname)
  const port = Number(u.port) || 443
  const q = u.searchParams
  const netType = (q.get('type') || 'tcp').toLowerCase()
  const outbound: Record<string, any> = {
    type: 'trojan',
    server: host,
    server_port: port,
    password,
    tls: {
      enabled: true,
      server_name: q.get('sni') || q.get('peer') || host,
      insecure: isTruthy(q.get('allowInsecure') || q.get('insecure')),
      utls: { enabled: true, fingerprint: q.get('fp') || 'chrome' }
    }
  }
  const alpn = q.get('alpn')
  if (alpn) outbound.tls.alpn = alpn.split(',').map((s) => s.trim()).filter(Boolean)
  if (netType === 'ws') {
    outbound.transport = wsTransport(q.get('path') || '/', q.get('host') || undefined)
  } else if (netType === 'grpc') {
    outbound.transport = { type: 'grpc', service_name: q.get('serviceName') || q.get('path') || '' }
  } else if (netType === 'httpupgrade') {
    outbound.transport = { type: 'httpupgrade', path: q.get('path') || '/', ...(q.get('host') ? { host: q.get('host') } : {}) }
  } else if (netType === 'http' || netType === 'h2') {
    const hosts = q.get('host')
    outbound.transport = {
      type: 'http',
      path: q.get('path') || '/',
      ...(hosts ? { host: hosts.split(',').map((s) => s.trim()).filter(Boolean) } : {})
    }
  }
  return {
    protocol: 'trojan',
    name: nameFromHash(u.hash, `${host}:${port}`),
    host,
    port,
    outbound,
    core: JSON.stringify(outbound)
  }
}

function parseHysteria2(link: string): ParsedNodeLink {
  const normalized = link.replace(/^hysteria2:\/\//i, 'hy2://')
  const u = new URL(normalized)
  const password = safeDecode(u.username) + (u.password ? `:${safeDecode(u.password)}` : '')
  if (!password) throw new Error('Hysteria2 链接缺少认证密码')
  const host = cleanHost(u.hostname)
  const port = Number(u.port) || 443
  const q = u.searchParams
  const outbound: Record<string, any> = {
    type: 'hysteria2',
    server: host,
    server_port: port,
    password,
    tls: {
      enabled: true,
      server_name: q.get('sni') || q.get('peer') || host,
      insecure: isTruthy(q.get('insecure') || q.get('allowInsecure'))
    }
  }
  const obfs = q.get('obfs')
  if (obfs && obfs !== 'none') {
    outbound.obfs = { type: obfs, password: q.get('obfs-password') || q.get('obfs_password') || '' }
  }
  return {
    protocol: 'hysteria2',
    name: nameFromHash(u.hash, `${host}:${port}`),
    host,
    port,
    outbound,
    core: JSON.stringify(outbound)
  }
}

function parseShadowsocks(link: string): ParsedNodeLink {
  const bodyWithHash = link.slice('ss://'.length)
  const hashIdx = bodyWithHash.indexOf('#')
  let body = hashIdx >= 0 ? bodyWithHash.slice(0, hashIdx) : bodyWithHash
  const hash = hashIdx >= 0 ? bodyWithHash.slice(hashIdx) : ''
  const qIdx = body.indexOf('?')
  if (qIdx >= 0) {
    const query = body.slice(qIdx + 1)
    if (/plugin=/i.test(query)) throw new Error('暂不支持带 SIP003 插件的 Shadowsocks 链接')
    body = body.slice(0, qIdx)
  }
  body = body.replace(/\/$/, '')

  let method = ''
  let password = ''
  let hostPort = ''
  if (body.includes('@')) {
    const at = body.lastIndexOf('@')
    let userinfo = body.slice(0, at)
    hostPort = body.slice(at + 1)
    try {
      userinfo = safeDecode(userinfo)
    } catch {
      /* ignore */
    }
    if (!userinfo.includes(':')) {
      try {
        userinfo = decodeBase64Loose(userinfo)
      } catch {
        /* ignore */
      }
    }
    const colon = userinfo.indexOf(':')
    if (colon < 0) throw new Error('Shadowsocks 链接凭据格式无效')
    method = userinfo.slice(0, colon)
    password = userinfo.slice(colon + 1)
  } else {
    let decoded = ''
    try {
      decoded = decodeBase64Loose(body)
    } catch {
      throw new Error('Shadowsocks 链接无法解码')
    }
    const at = decoded.lastIndexOf('@')
    if (at < 0) throw new Error('Shadowsocks 链接格式无效')
    const cred = decoded.slice(0, at)
    hostPort = decoded.slice(at + 1)
    const colon = cred.indexOf(':')
    if (colon < 0) throw new Error('Shadowsocks 链接凭据格式无效')
    method = cred.slice(0, colon)
    password = cred.slice(colon + 1)
  }
  let host = ''
  let port = 0
  const v6 = hostPort.match(/^\[([^\]]+)\]:(\d+)$/)
  if (v6) {
    host = v6[1]
    port = Number(v6[2])
  } else {
    const idx = hostPort.lastIndexOf(':')
    if (idx < 0) throw new Error('Shadowsocks 链接缺少端口')
    host = cleanHost(hostPort.slice(0, idx))
    port = Number(hostPort.slice(idx + 1))
  }
  if (!method || !password || !host || !port) throw new Error('Shadowsocks 链接字段不完整')
  const outbound: Record<string, any> = { type: 'shadowsocks', server: host, server_port: port, method, password }
  return {
    protocol: 'shadowsocks',
    name: nameFromHash(hash, `${host}:${port}`),
    host,
    port,
    outbound,
    core: JSON.stringify(outbound)
  }
}

/** 解析 vless:// vmess:// trojan:// ss:// hy2:// hysteria2:// 分享链接 */
export function parseNodeLink(rawLink: string): ParsedNodeLink {
  const link = rawLink.replace(/[​-‍﻿]/g, '').trim()
  if (/^vless:\/\//i.test(link)) return parseVless(link)
  if (/^vmess:\/\//i.test(link)) return parseVmess(link)
  if (/^trojan:\/\//i.test(link)) return parseTrojan(link)
  if (/^(hy2|hysteria2):\/\//i.test(link)) return parseHysteria2(link)
  if (/^ss:\/\//i.test(link)) return parseShadowsocks(link)
  const scheme = link.split('://')[0] || '未知'
  throw new Error(`不支持的链接类型：${scheme}`)
}

/** 修改分享链接中的节点显示名称 */
export function renameLink(link: string, name: string): string {
  if (/^vmess:\/\//i.test(link)) {
    try {
      const j = JSON.parse(decodeBase64Loose(link.slice('vmess://'.length)))
      j.ps = name
      return `vmess://${Buffer.from(JSON.stringify(j), 'utf8').toString('base64')}`
    } catch {
      return link
    }
  }
  const base = link.split('#')[0]
  return `${base}#${encodeURIComponent(name)}`
}

/** 去掉链接中的名称片段，用于去重比较 */
export function linkCore(link: string): string {
  if (/^vmess:\/\//i.test(link)) {
    try {
      const j = JSON.parse(decodeBase64Loose(link.slice('vmess://'.length)))
      delete j.ps
      return `vmess://${Buffer.from(JSON.stringify(j), 'utf8').toString('base64')}`
    } catch {
      return link
    }
  }
  return link.split('#')[0]
}

export function buildVlessLink(o: {
  uuid: string
  host: string
  port: number
  name: string
  serverName: string
  flow: string
  publicKey: string
  shortId: string
}): string {
  const q = new URLSearchParams({
    encryption: 'none',
    flow: o.flow,
    security: 'reality',
    sni: o.serverName,
    fp: 'chrome',
    pbk: o.publicKey,
    sid: o.shortId,
    type: 'tcp',
    headerType: 'none'
  })
  return `vless://${encodeURIComponent(o.uuid)}@${formatHost(o.host)}:${o.port}?${q.toString()}#${encodeURIComponent(o.name)}`
}

export function buildVmessLink(o: { uuid: string; host: string; port: number; name: string; path: string }): string {
  const payload = {
    v: '2',
    ps: o.name,
    add: o.host,
    port: String(o.port),
    id: o.uuid,
    aid: '0',
    scy: 'auto',
    net: 'ws',
    type: 'none',
    host: '',
    path: o.path,
    tls: '',
    sni: ''
  }
  return `vmess://${Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')}`
}

export function buildTrojanLink(o: { password: string; host: string; port: number; name: string; sni: string }): string {
  const q = new URLSearchParams({
    security: 'tls',
    sni: o.sni,
    type: 'tcp',
    allowInsecure: '1',
    fp: 'chrome'
  })
  return `trojan://${encodeURIComponent(o.password)}@${formatHost(o.host)}:${o.port}?${q.toString()}#${encodeURIComponent(o.name)}`
}

export function buildSsLink(o: { method: SsMethod | string; password: string; host: string; port: number; name: string }): string {
  const userinfo = Buffer.from(`${o.method}:${o.password}`, 'utf8').toString('base64url')
  return `ss://${userinfo}@${formatHost(o.host)}:${o.port}#${encodeURIComponent(o.name)}`
}

export function buildHy2Link(o: { password: string; host: string; port: number; name: string; sni: string }): string {
  const q = new URLSearchParams({
    sni: o.sni,
    insecure: '1',
    type: 'tcp'
  })
  return `hy2://${encodeURIComponent(o.password)}@${formatHost(o.host)}:${o.port}?${q.toString()}#${encodeURIComponent(o.name)}`
}

/** 从任意文本中提取可能的节点链接（每行一条） */
export function extractLinkLines(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (/^(vless|vmess|trojan|ss|hy2|hysteria2):\/\//i.test(line)) out.push(line)
  }
  return out
}
