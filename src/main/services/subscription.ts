import { load as loadYaml } from 'js-yaml'
import type { ProtocolKind } from '../../shared/types'
import { extractLinkLines, linkCore } from './links'

export type SubscriptionFormat = 'links' | 'base64' | 'clash' | 'singbox' | 'unknown'

export interface UnsupportedNode {
  /** 协议或「协议/传输」，例如 tuic、anytls、vless/xhttp */
  type: string
  name?: string
}

export interface SubscriptionParseResult {
  links: string[]
  /** 已识别但天耀暂不支持导入的节点（协议或传输不支持） */
  unsupported: UnsupportedNode[]
  /** 字段不完整、无法转换的节点数量 */
  invalid: number
  format: SubscriptionFormat
  /** Clash proxy-providers 中声明的远程节点列表地址 */
  providerUrls: string[]
}

type LinkBuild = { link: string; protocol: ProtocolKind } | { unsupported: string } | { invalid: string }

const SINGBOX_SKIP_TYPES = new Set(['direct', 'block', 'dns', 'selector', 'urltest', 'load_balance', 'tor'])
const SINGBOX_PROXY_TYPES = new Set(['vless', 'vmess', 'trojan', 'shadowsocks', 'hysteria2'])
const CLASH_SKIP_TYPES = new Set(['direct', 'reject', 'reject-drop', 'dns', 'pass', 'compatible'])
const CLASH_PROXY_TYPES = new Set(['vless', 'vmess', 'trojan', 'ss', 'shadowsocks', 'hysteria2', 'hy2'])

function formatHost(h: string): string {
  return h.includes(':') && !h.startsWith('[') ? `[${h}]` : h
}

function headerHost(headers: unknown): string {
  if (!headers || typeof headers !== 'object') return ''
  for (const key of Object.keys(headers as Record<string, unknown>)) {
    if (key.toLowerCase() === 'host') {
      const v = (headers as Record<string, unknown>)[key]
      if (Array.isArray(v)) return String(v[0] ?? '')
      return v === undefined || v === null ? '' : String(v)
    }
  }
  return ''
}

type TransportQuery = { type: string; params: [string, string][] } | { unsupported: string }

/** 把 sing-box 风格的 transport 对象转成分享链接的查询参数（type / path / host / serviceName / ed / eh） */
function buildTransportQuery(t: any): TransportQuery {
  if (!t) return { type: 'tcp', params: [] }
  if (typeof t === 'string') t = { type: t }
  if (typeof t !== 'object' || !t.type) return { type: 'tcp', params: [] }
  const kind = String(t.type).toLowerCase()
  if (kind === 'tcp' || kind === 'raw') return { type: 'tcp', params: [] }
  if (kind === 'ws') {
    const params: [string, string][] = [
      ['type', 'ws'],
      ['path', String(t.path || '/')]
    ]
    const host = headerHost(t.headers) || (typeof t.host === 'string' ? t.host : Array.isArray(t.host) ? String(t.host[0] ?? '') : '')
    if (host) params.push(['host', host])
    const ed = Number(t.max_early_data || 0)
    if (ed > 0) {
      params.push(['ed', String(Math.min(ed, 4096))])
      params.push(['eh', String(t.early_data_header_name || 'Sec-WebSocket-Protocol')])
    }
    return { type: 'ws', params }
  }
  if (kind === 'grpc') {
    const params: [string, string][] = [['type', 'grpc']]
    if (t.service_name) params.push(['serviceName', String(t.service_name)])
    return { type: 'grpc', params }
  }
  if (kind === 'http' || kind === 'h2') {
    const params: [string, string][] = [
      ['type', 'http'],
      ['path', String(t.path || '/')]
    ]
    const host = Array.isArray(t.host) ? t.host[0] : t.host
    if (host) params.push(['host', String(host)])
    return { type: 'http', params }
  }
  if (kind === 'httpupgrade') {
    const params: [string, string][] = [
      ['type', 'httpupgrade'],
      ['path', String(t.path || '/')]
    ]
    const host =
      typeof t.host === 'string' ? t.host : Array.isArray(t.host) ? String(t.host[0] ?? '') : headerHost(t.headers)
    if (host) params.push(['host', host])
    return { type: 'httpupgrade', params }
  }
  return { unsupported: kind }
}

/** 把 sing-box 风格的代理 outbound 转成天耀支持的分享链接 */
function outboundToLink(o: Record<string, any>): LinkBuild {
  const type = String(o.type || '').toLowerCase()
  const server = String(o.server ?? '').trim()
  const port = Number(o.server_port ?? 0)
  const name = String(o.tag ?? '').trim() || (server && port ? `${server}:${port}` : '节点')
  if (!server || !Number.isInteger(port) || port < 1 || port > 65535) return { invalid: '缺少主机或端口' }

  if (type === 'vless') {
    const uuid = String(o.uuid || '').trim()
    if (!uuid) return { invalid: '缺少 UUID' }
    const q = new URLSearchParams()
    q.set('encryption', 'none')
    const tls = o.tls && o.tls.enabled ? o.tls : null
    if (tls?.reality?.enabled) {
      const pbk = String(tls.reality.public_key || '').trim()
      if (!pbk) return { invalid: '缺少 Reality 公钥' }
      q.set('security', 'reality')
      q.set('pbk', pbk)
      if (tls.reality.short_id) q.set('sid', String(tls.reality.short_id))
    } else if (tls) {
      q.set('security', 'tls')
    } else {
      q.set('security', 'none')
    }
    if (tls) {
      if (tls.server_name) q.set('sni', String(tls.server_name))
      q.set('fp', String(tls.utls?.fingerprint || 'chrome'))
      if (tls.insecure) q.set('allowInsecure', '1')
      if (Array.isArray(tls.alpn) && tls.alpn.length) q.set('alpn', tls.alpn.map(String).join(','))
    }
    if (o.flow) q.set('flow', String(o.flow))
    const tr = buildTransportQuery(o.transport)
    if ('unsupported' in tr) return { unsupported: `vless/${tr.unsupported}` }
    for (const [k, v] of tr.params) q.set(k, v)
    return {
      protocol: 'vless',
      link: `vless://${encodeURIComponent(uuid)}@${formatHost(server)}:${port}?${q.toString()}#${encodeURIComponent(name)}`
    }
  }

  if (type === 'hysteria2') {
    const password = String(o.password || '').trim()
    if (!password) return { invalid: '缺少密码' }
    const q = new URLSearchParams()
    const tls = o.tls && typeof o.tls === 'object' ? o.tls : {}
    if (tls.server_name) q.set('sni', String(tls.server_name))
    if (tls.insecure) q.set('insecure', '1')
    if (o.obfs && o.obfs.type && o.obfs.type !== 'none') {
      q.set('obfs', String(o.obfs.type))
      if (o.obfs.password) q.set('obfs-password', String(o.obfs.password))
    }
    const qs = q.toString()
    return {
      protocol: 'hysteria2',
      link: `hy2://${encodeURIComponent(password)}@${formatHost(server)}:${port}${qs ? `?${qs}` : ''}#${encodeURIComponent(name)}`
    }
  }

  if (type === 'trojan') {
    const password = String(o.password || '')
    if (!password) return { invalid: '缺少密码' }
    const q = new URLSearchParams()
    q.set('security', 'tls')
    const tls = o.tls && typeof o.tls === 'object' ? o.tls : {}
    if (tls.server_name) q.set('sni', String(tls.server_name))
    q.set('fp', String(tls.utls?.fingerprint || 'chrome'))
    if (tls.insecure) q.set('allowInsecure', '1')
    if (Array.isArray(tls.alpn) && tls.alpn.length) q.set('alpn', tls.alpn.map(String).join(','))
    const tr = buildTransportQuery(o.transport)
    if ('unsupported' in tr) return { unsupported: `trojan/${tr.unsupported}` }
    for (const [k, v] of tr.params) q.set(k, v)
    return {
      protocol: 'trojan',
      link: `trojan://${encodeURIComponent(password)}@${formatHost(server)}:${port}?${q.toString()}#${encodeURIComponent(name)}`
    }
  }

  if (type === 'shadowsocks' || type === 'ss') {
    if (o.plugin) return { unsupported: `shadowsocks/${String(o.plugin)}` }
    const method = String(o.method ?? o.cipher ?? '').trim()
    const password = String(o.password ?? '')
    if (!method || !password) return { invalid: '缺少加密方式或密码' }
    const userinfo = Buffer.from(`${method}:${password}`, 'utf8').toString('base64url')
    return {
      protocol: 'shadowsocks',
      link: `ss://${userinfo}@${formatHost(server)}:${port}#${encodeURIComponent(name)}`
    }
  }

  if (type === 'vmess') {
    const uuid = String(o.uuid || '').trim()
    if (!uuid) return { invalid: '缺少 UUID' }
    const tls = o.tls && o.tls.enabled ? o.tls : null
    const tr = buildTransportQuery(o.transport)
    if ('unsupported' in tr) return { unsupported: `vmess/${tr.unsupported}` }
    const payload: Record<string, any> = {
      v: '2',
      ps: name,
      add: server,
      port: String(port),
      id: uuid,
      aid: String(Number(o.alter_id ?? o.alterId ?? 0) || 0),
      scy: String(o.security || o.cipher || 'auto'),
      net: tr.type,
      type: 'none',
      host: '',
      path: '',
      tls: tls ? 'tls' : '',
      sni: tls?.server_name ? String(tls.server_name) : ''
    }
    if (tls) {
      if (tls.insecure) payload.allowInsecure = true
      if (tls.utls?.fingerprint) payload.fp = String(tls.utls.fingerprint)
      if (Array.isArray(tls.alpn) && tls.alpn.length) payload.alpn = tls.alpn.map(String).join(',')
    }
    for (const [k, v] of tr.params) {
      if (k === 'type') payload.net = v
      else if (k === 'path' || k === 'serviceName') payload.path = v
      else if (k === 'host') payload.host = v
      else if (k === 'ed' || k === 'eh') payload[k] = v
    }
    return {
      protocol: 'vmess',
      link: `vmess://${Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')}`
    }
  }

  return { unsupported: type || 'unknown' }
}

/** Clash / Mihomo 代理字段 → sing-box 风格 outbound，便于复用 outboundToLink */
function clashTls(p: Record<string, any>, realityOpts?: Record<string, any>, force = false): Record<string, any> | undefined {
  const pbk = realityOpts ? String(realityOpts['public-key'] ?? realityOpts.public_key ?? '') : ''
  const hasReality = pbk.length > 0
  if (!force && !p.tls && !hasReality) return undefined
  const tls: Record<string, any> = { enabled: true }
  const sni = p.servername || p.sni || p['server-name'] || ''
  if (sni) tls.server_name = String(sni)
  if (p['skip-cert-verify']) tls.insecure = true
  const fp = p['client-fingerprint'] || p.fingerprint
  if (fp) tls.utls = { enabled: true, fingerprint: String(fp) }
  if (Array.isArray(p.alpn) && p.alpn.length) tls.alpn = p.alpn.map(String)
  if (hasReality) {
    tls.reality = {
      enabled: true,
      public_key: pbk,
      short_id: String(realityOpts?.['short-id'] ?? realityOpts?.short_id ?? '')
    }
  }
  return tls
}

function clashTransport(p: Record<string, any>): Record<string, any> | undefined {
  const net = String(p.network || '').toLowerCase()
  if (!net || net === 'tcp') return undefined
  if (net === 'ws') {
    const opts = (p['ws-opts'] || {}) as Record<string, any>
    const host = headerHost(opts.headers)
    if (opts['v2ray-http-upgrade']) {
      return { type: 'httpupgrade', path: String(opts.path || '/'), ...(host ? { host } : {}) }
    }
    const t: Record<string, any> = { type: 'ws', path: String(opts.path || '/') }
    if (host) t.headers = { Host: host }
    const ed = Number(opts['max-early-data'] || 0)
    if (ed > 0) {
      t.max_early_data = ed
      t.early_data_header_name = String(opts['early-data-header-name'] || 'Sec-WebSocket-Protocol')
    }
    return t
  }
  if (net === 'grpc') {
    const opts = (p['grpc-opts'] || {}) as Record<string, any>
    return { type: 'grpc', service_name: String(opts['grpc-service-name'] || '') }
  }
  if (net === 'h2' || net === 'http') {
    const opts = (p['h2-opts'] || {}) as Record<string, any>
    const host = Array.isArray(opts.host) ? opts.host.map(String) : opts.host ? [String(opts.host)] : undefined
    return { type: 'http', path: String(opts.path || '/'), ...(host ? { host } : {}) }
  }
  // 其他传输（xhttp / kcp / quic 等）交给 buildTransportQuery 判定为 unsupported
  return { type: net }
}

function clashProxyToOutbound(p: Record<string, any>): Record<string, any> | null {
  const type = String(p.type || '').toLowerCase()
  const base: Record<string, any> = {
    type,
    tag: String(p.name ?? ''),
    server: String(p.server ?? ''),
    server_port: Number(p.port ?? 0)
  }
  if (type === 'vless') {
    base.uuid = p.uuid
    base.flow = p.flow
    base.tls = clashTls(p, p['reality-opts'])
    base.transport = clashTransport(p)
  } else if (type === 'vmess') {
    base.uuid = p.uuid
    base.alter_id = p.alterId ?? p.alter_id ?? 0
    base.security = p.cipher || 'auto'
    base.tls = clashTls(p)
    base.transport = clashTransport(p)
  } else if (type === 'trojan') {
    base.password = p.password
    base.tls = clashTls(p, undefined, true)
    base.transport = clashTransport(p)
  } else if (type === 'ss' || type === 'shadowsocks') {
    base.type = 'shadowsocks'
    base.method = p.cipher || p.method
    base.password = p.password
    if (p.plugin) base.plugin = p.plugin
  } else if (type === 'hysteria2' || type === 'hy2') {
    base.type = 'hysteria2'
    base.password = p.password
    base.tls = clashTls(p, undefined, true)
    if (p.obfs) base.obfs = { type: p.obfs, password: p['obfs-password'] || '' }
  }
  return base
}

function pushBuilt(built: LinkBuild, links: string[], unsupported: UnsupportedNode[], name: string | undefined, onInvalid: () => void): void {
  if ('link' in built) links.push(built.link)
  else if ('unsupported' in built) unsupported.push({ type: built.unsupported, name: name || undefined })
  else onInvalid()
}

function dedupeLinks(links: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of links) {
    const link = raw.trim()
    if (!link) continue
    let core = link
    try {
      core = linkCore(link)
    } catch {
      /* ignore */
    }
    if (seen.has(core)) continue
    seen.add(core)
    out.push(link)
  }
  return out
}

function parseSingboxOutbounds(outbounds: unknown[]): SubscriptionParseResult {
  const links: string[] = []
  const unsupported: UnsupportedNode[] = []
  let invalid = 0
  for (const o of outbounds) {
    if (!o || typeof o !== 'object') continue
    const ob = o as Record<string, any>
    const type = String(ob.type || '').toLowerCase()
    if (!type) continue
    if (Array.isArray(ob.outbounds) || SINGBOX_SKIP_TYPES.has(type)) continue
    const name = ob.tag !== undefined ? String(ob.tag) : undefined
    if (!SINGBOX_PROXY_TYPES.has(type)) {
      unsupported.push({ type, name })
      continue
    }
    pushBuilt(outboundToLink(ob), links, unsupported, name, () => invalid++)
  }
  return { links: dedupeLinks(links), unsupported, invalid, format: 'singbox', providerUrls: [] }
}

function parseClashConfig(doc: Record<string, any>): SubscriptionParseResult {
  const proxies: unknown[] = []
  if (Array.isArray(doc.proxies)) proxies.push(...doc.proxies)
  const providerUrls: string[] = []
  const providers = doc['proxy-providers']
  if (providers && typeof providers === 'object' && !Array.isArray(providers)) {
    for (const key of Object.keys(providers)) {
      const pv = (providers as Record<string, any>)[key]
      if (!pv || typeof pv !== 'object') continue
      if (Array.isArray(pv.payload)) proxies.push(...pv.payload)
      else if (typeof pv.url === 'string' && /^https?:\/\//i.test(pv.url)) providerUrls.push(pv.url)
    }
  }
  const links: string[] = []
  const unsupported: UnsupportedNode[] = []
  let invalid = 0
  for (const item of proxies) {
    if (!item || typeof item !== 'object') continue
    const p = item as Record<string, any>
    const type = String(p.type || '').toLowerCase()
    if (!type) continue
    if (CLASH_SKIP_TYPES.has(type)) continue
    const name = p.name !== undefined ? String(p.name) : undefined
    if (!CLASH_PROXY_TYPES.has(type)) {
      unsupported.push({ type, name })
      continue
    }
    const ob = clashProxyToOutbound(p)
    if (!ob) {
      invalid++
      continue
    }
    pushBuilt(outboundToLink(ob), links, unsupported, name, () => invalid++)
  }
  return { links: dedupeLinks(links), unsupported, invalid, format: 'clash', providerUrls }
}

function tryDecodeBase64(raw: string): string | null {
  const compact = raw.replace(/\s+/g, '')
  if (compact.length < 16) return null
  if (!/^[A-Za-z0-9+/=_-]+$/.test(compact)) return null
  try {
    const normalized = compact.replace(/-/g, '+').replace(/_/g, '/')
    const text = Buffer.from(normalized, 'base64').toString('utf8')
    if (text.length < 8) return null
    // 不是合法 Base64 文本时会出现大量替换字符
    if (text.slice(0, 8192).includes('�')) return null
    return text
  } catch {
    return null
  }
}

/**
 * 解析订阅 / 导入文本，自动识别：
 *  1. 纯文本分享链接列表（每行一条）
 *  2. Base64 编码的分享链接列表
 *  3. sing-box JSON 配置（outbounds）
 *  4. Clash / Mihomo YAML（proxies / proxy-providers）
 */
export function parseSubscriptionContent(text: string): SubscriptionParseResult {
  const empty = (format: SubscriptionFormat): SubscriptionParseResult => ({
    links: [],
    unsupported: [],
    invalid: 0,
    format,
    providerUrls: []
  })
  if (!text || !text.trim()) return empty('unknown')
  const raw = text.replace(/^﻿/, '')

  const direct = extractLinkLines(raw)
  if (direct.length > 0) return { ...empty('links'), links: dedupeLinks(direct) }

  const decoded = tryDecodeBase64(raw)
  if (decoded) {
    const lines = extractLinkLines(decoded)
    if (lines.length > 0) return { ...empty('base64'), links: dedupeLinks(lines) }
  }

  const trimmed = raw.trim()
  let doc: unknown
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      doc = JSON.parse(trimmed)
    } catch {
      doc = undefined
    }
  }
  if (doc === undefined) {
    try {
      doc = loadYaml(raw)
    } catch {
      doc = undefined
    }
  }
  if (doc && typeof doc === 'object' && !Array.isArray(doc)) {
    const obj = doc as Record<string, any>
    if (Array.isArray(obj.outbounds)) return parseSingboxOutbounds(obj.outbounds)
    if (Array.isArray(obj.proxies) || (obj['proxy-providers'] && typeof obj['proxy-providers'] === 'object')) {
      return parseClashConfig(obj)
    }
  }
  return empty('unknown')
}

/** 把不支持的类型汇总成「tuic × 3、anytls」这样的可读文本 */
export function summarizeUnsupported(list: UnsupportedNode[]): string {
  const counts = new Map<string, number>()
  for (const item of list) counts.set(item.type, (counts.get(item.type) || 0) + 1)
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([type, n]) => (n > 1 ? `${type} × ${n}` : type))
    .join('、')
}
