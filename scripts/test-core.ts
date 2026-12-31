/* eslint-disable no-console */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  buildHy2Link,
  buildSsLink,
  buildTrojanLink,
  buildVlessLink,
  buildVmessLink,
  parseNodeLink,
  renameLink
} from '../src/main/services/links'
import {
  buildClientConfig,
  buildDeployedNodeLinks,
  buildProbeConfig,
  buildServerConfig,
  collectPorts,
  needsCertificate,
  type ServerConfigMaterial
} from '../src/main/services/configs'
import { DEFAULT_DEPLOY, SING_BOX_VERSION } from '../src/shared/constants'
import { carrierScore } from '../src/shared/carrier'
import { parseListeningPorts } from '../src/main/services/ports'
import {
  CARRIER_KEYS,
  CARRIER_TARGETS,
  DETAILS_SCRIPT,
  LIVE_SCRIPT,
  TRAFFIC_SCRIPT,
  applyDetailsToInfo,
  carriersOf,
  computeLiveSample,
  parseLiveBlock,
  parseServerDetails,
  parseTraffic,
  trafficFromRaw
} from '../src/main/services/monitor'
import {
  clearFallbackMemory,
  hostKey,
  pickPhysicalLocalAddress,
  preferredFallbackLocal,
  rememberFallbackLocal,
  shouldFallbackLocal
} from '../src/main/services/ssh-fallback'
import { testAuthorization } from './test-authorization'
import { parseSubscriptionContent, summarizeUnsupported } from '../src/main/services/subscription'

const root = resolve(__dirname, '..')
const sbBin = join(root, 'resources/bin', `sing-box-darwin-${process.arch === 'x64' ? 'amd64' : 'arm64'}`)
let passed = 0
let failed = 0
function ok(cond: unknown, label: string): void {
  if (cond) {
    passed++
    console.log(`  ✓ ${label}`)
  } else {
    failed++
    console.error(`  ✗ ${label}`)
  }
}
function checkConfig(name: string, config: unknown, dir: string): void {
  const file = join(dir, `${name}.json`)
  writeFileSync(file, JSON.stringify(config, null, 2))
  const r = spawnSync(sbBin, ['check', '-c', file], { encoding: 'utf8' })
  ok(r.status === 0, `sing-box check: ${name}${r.status === 0 ? '' : ` -> ${(r.stderr || r.stdout).trim().slice(0, 300)}`}`)
}

console.log(`Tianyao core tests · sing-box ${SING_BOX_VERSION}`)
ok(existsSync(sbBin), `bundled core exists (${sbBin})`)

const tmp = mkdtempSync(join(tmpdir(), 'tianyao-test-'))
const sample = {
  uuid: '2dbdbde1-6fef-4d08-a943-774145a976ca',
  pub: 'NtNrsL78mpxLD1iA-qmF9gP1y5X443tF5I_r14x2l3A',
  ssKey: 'jAYRq6iQ3A3p4fWkRXIcaA=='
}

console.log('\n[1] 分享链接解析与生成')
const links = {
  vless: buildVlessLink({
    uuid: sample.uuid,
    host: '203.0.113.10',
    port: 443,
    name: '东京 · VLESS Reality',
    serverName: 'www.apple.com',
    flow: 'xtls-rprx-vision',
    publicKey: sample.pub,
    shortId: 'a1b2c3d4'
  }),
  vmess: buildVmessLink({ uuid: sample.uuid, host: '203.0.113.10', port: 8080, name: '东京 · VMess WS', path: '/tianyao-ws' }),
  trojan: buildTrojanLink({ password: 'p@ss:w/rd+中文', host: '203.0.113.10', port: 8443, name: '东京 · Trojan', sni: 'www.apple.com' }),
  shadowsocks: buildSsLink({ method: '2022-blake3-aes-128-gcm', password: sample.ssKey, host: '203.0.113.10', port: 8388, name: '东京 · SS 2022' }),
  hysteria2: buildHy2Link({ password: 'hy2-p@ss:中文', host: '203.0.113.10', port: 8443, name: '东京 · Hysteria2', sni: 'www.apple.com' })
}
for (const [proto, link] of Object.entries(links)) {
  try {
    const parsed = parseNodeLink(link)
    ok(parsed.protocol === proto, `${proto}: 协议识别`)
    ok(parsed.port > 0 && parsed.host === '203.0.113.10', `${proto}: 主机端口 ${parsed.host}:${parsed.port}`)
    ok(parsed.outbound.type === proto, `${proto}: outbound.type`)
    ok(parsed.name.startsWith('东京'), `${proto}: 中文名称解析 (${parsed.name})`)
    const renamed = renameLink(link, '新名字 ✨')
    ok(parseNodeLink(renamed).name === '新名字 ✨', `${proto}: 重命名`)
  } catch (e: any) {
    ok(false, `${proto}: 解析异常 ${e.message}`)
  }
}
const vlessParsed = parseNodeLink(links.vless)
ok(vlessParsed.outbound.tls?.reality?.public_key === sample.pub, 'vless: Reality 公钥')
ok(vlessParsed.outbound.flow === 'xtls-rprx-vision', 'vless: flow')
ok(vlessParsed.outbound.tls?.utls?.fingerprint === 'chrome', 'vless: uTLS chrome')
const ssParsed = parseNodeLink(links.shadowsocks)
ok(ssParsed.outbound.password === sample.ssKey, 'ss: 2022 密钥保留 == 填充')
ok(parseNodeLink(links.trojan).outbound.password === 'p@ss:w/rd+中文', 'trojan: 特殊字符密码')
ok(parseNodeLink(links.hysteria2).outbound.password === 'hy2-p@ss:中文', 'hy2: 特殊字符密码')
ok(parseNodeLink(links.vmess).outbound.transport?.path === '/tianyao-ws', 'vmess: ws path')
// 第三方常见格式
const foreignVmess = `vmess://${Buffer.from(JSON.stringify({ v: '2', ps: '外部 VMess', add: 'example.com', port: '443', id: sample.uuid, aid: '0', scy: 'auto', net: 'ws', type: 'none', host: 'cdn.example.com', path: '/ws', tls: 'tls', sni: 'cdn.example.com' })).toString('base64')}`
const fv = parseNodeLink(foreignVmess)
ok(fv.outbound.tls?.enabled === true && fv.outbound.transport?.headers?.Host === 'cdn.example.com', 'vmess: 外部 TLS+WS 链接')
const legacySs = `ss://${Buffer.from('aes-256-gcm:legacy-pass@198.51.100.8:8388').toString('base64')}#Legacy`
const ls = parseNodeLink(legacySs)
ok(ls.outbound.method === 'aes-256-gcm' && ls.outbound.server_port === 8388, 'ss: 旧版整体 Base64 链接')
const vlessTls = 'vless://11111111-2222-3333-4444-555555555555@example.com:443?encryption=none&security=tls&sni=example.com&type=ws&path=%2Fws&host=cdn.example.com&allowInsecure=0#TLS'
const vt = parseNodeLink(vlessTls)
ok(vt.outbound.tls?.enabled === true && vt.outbound.tls.reality === undefined && vt.outbound.transport?.type === 'ws', 'vless: 普通 TLS + WS 链接')
let badRejected = false
try {
  parseNodeLink('vless://abc@host:443?security=reality&type=tcp#bad')
} catch {
  badRejected = true
}
ok(badRejected, 'vless: Reality 缺 pbk 时报错')
const vlessH2 = 'vless://11111111-2222-3333-4444-555555555555@example.com:443?encryption=none&security=tls&type=http&path=%2Fh2&host=a.example.com#H2'
const vh2 = parseNodeLink(vlessH2)
ok(vh2.outbound.transport?.type === 'http' && vh2.outbound.transport?.host?.[0] === 'a.example.com', 'vless: HTTP/2 传输链接')

console.log('\n[1b] 订阅内容解析（sing-box JSON / Clash YAML / Base64）')
const singboxSub = JSON.stringify({
  outbounds: [
    { type: 'selector', tag: '节点选择', outbounds: ['auto', 'direct'] },
    { type: 'urltest', tag: 'auto', outbounds: ['vless-reality', 'vless-ws'] },
    {
      type: 'vless',
      tag: 'SG Reality',
      server: '203.0.113.21',
      server_port: 443,
      uuid: sample.uuid,
      flow: 'xtls-rprx-vision',
      tls: { enabled: true, server_name: 'www.apple.com', utls: { enabled: true, fingerprint: 'chrome' }, reality: { enabled: true, public_key: sample.pub, short_id: 'a1b2c3d4' } }
    },
    {
      type: 'vless',
      tag: 'JP WS ED',
      server: '203.0.113.22',
      server_port: 8443,
      uuid: sample.uuid,
      tls: { enabled: true, server_name: 'cdn.example.com', insecure: true, utls: { enabled: true, fingerprint: 'safari' } },
      transport: { type: 'ws', path: '/ws', headers: { Host: 'cdn.example.com' }, max_early_data: 2048, early_data_header_name: 'Sec-WebSocket-Protocol' }
    },
    { type: 'hysteria2', tag: 'US HY2', server: '203.0.113.23', server_port: 35000, password: 'hy2-secret', tls: { enabled: true, server_name: 'www.apple.com', insecure: true } },
    { type: 'trojan', tag: 'HK Trojan', server: '203.0.113.24', server_port: 443, password: 'tj-pass', tls: { enabled: true, server_name: 'www.apple.com', insecure: true, alpn: ['h2', 'http/1.1'] } },
    { type: 'shadowsocks', tag: 'TW SS', server: '203.0.113.25', server_port: 8388, method: 'aes-256-gcm', password: 'ss-pass' },
    { type: 'tuic', tag: 'Tuic Node', server: '203.0.113.26', server_port: 443, uuid: sample.uuid, password: 'x' },
    { type: 'direct', tag: 'direct' },
    { type: 'block', tag: 'block' }
  ]
})
const sbRes = parseSubscriptionContent(singboxSub)
ok(sbRes.format === 'singbox' && sbRes.links.length === 5, `sing-box JSON: 解析出 5 个节点（selector/urltest/direct/block 忽略）→ ${sbRes.links.length}`)
ok(sbRes.unsupported.length === 1 && sbRes.unsupported[0].type === 'tuic', 'sing-box JSON: tuic 记为暂不支持')
ok(sbRes.invalid === 0, 'sing-box JSON: 无无效节点')
const sbNodes = sbRes.links.map((l) => parseNodeLink(l))
const sbReality = sbNodes.find((n) => n.name === 'SG Reality')
const sbWs = sbNodes.find((n) => n.name === 'JP WS ED')
const sbHy2 = sbNodes.find((n) => n.name === 'US HY2')
const sbTrojan = sbNodes.find((n) => n.name === 'HK Trojan')
const sbSs = sbNodes.find((n) => n.name === 'TW SS')
ok(
  Boolean(sbReality && sbReality.host === '203.0.113.21' && sbReality.outbound.flow === 'xtls-rprx-vision' && sbReality.outbound.tls?.reality?.public_key === sample.pub && sbReality.outbound.tls?.reality?.short_id === 'a1b2c3d4'),
  'sing-box JSON: VLESS Reality 字段保留'
)
ok(
  Boolean(sbWs && sbWs.outbound.transport?.type === 'ws' && sbWs.outbound.transport?.path === '/ws' && sbWs.outbound.transport?.headers?.Host === 'cdn.example.com' && sbWs.outbound.transport?.max_early_data === 2048 && sbWs.outbound.tls?.insecure === true && sbWs.outbound.tls?.utls?.fingerprint === 'safari'),
  'sing-box JSON: VLESS WS + Early Data + uTLS 字段保留'
)
ok(Boolean(sbHy2 && sbHy2.outbound.password === 'hy2-secret' && sbHy2.port === 35000 && sbHy2.outbound.tls?.insecure === true && sbHy2.outbound.tls?.server_name === 'www.apple.com'), 'sing-box JSON: Hysteria2 字段保留')
ok(Boolean(sbTrojan && sbTrojan.outbound.password === 'tj-pass' && sbTrojan.outbound.tls?.alpn?.includes('h2') && sbTrojan.outbound.tls?.insecure === true), 'sing-box JSON: Trojan 字段保留')
ok(Boolean(sbSs && sbSs.outbound.method === 'aes-256-gcm' && sbSs.outbound.password === 'ss-pass'), 'sing-box JSON: Shadowsocks 字段保留')
const sbOnlyUnsupported = parseSubscriptionContent(JSON.stringify({ outbounds: [{ type: 'anytls', tag: 'A', server: '203.0.113.27', server_port: 443, password: 'x' }] }))
ok(sbOnlyUnsupported.links.length === 0 && sbOnlyUnsupported.unsupported[0]?.type === 'anytls', 'sing-box JSON: 全部不支持时 links 为空且报告协议')
ok(summarizeUnsupported([{ type: 'tuic' }, { type: 'tuic' }, { type: 'anytls' }]) === 'tuic × 2、anytls', '不支持协议汇总文本')

const clashSub = `
mixed-port: 7890
proxies:
  - name: "SG Reality"
    type: vless
    server: 203.0.113.31
    port: 443
    uuid: ${sample.uuid}
    udp: true
    tls: true
    flow: xtls-rprx-vision
    servername: www.apple.com
    client-fingerprint: chrome
    reality-opts:
      public-key: ${sample.pub}
      short-id: a1b2c3d4
  - name: "JP WS"
    type: vless
    server: 203.0.113.32
    port: 443
    uuid: ${sample.uuid}
    network: ws
    tls: true
    servername: cdn.example.com
    ws-opts:
      path: /ws
      headers:
        Host: cdn.example.com
  - name: "US HY2"
    type: hysteria2
    server: 203.0.113.33
    port: 35000
    password: hy2-clash
    sni: www.apple.com
    skip-cert-verify: true
  - name: "SS Node"
    type: ss
    server: 203.0.113.34
    port: 8388
    cipher: aes-256-gcm
    password: clash-ss
  - name: "Trojan WS"
    type: trojan
    server: 203.0.113.35
    port: 443
    password: clash-trojan
    sni: www.apple.com
    network: ws
    ws-opts:
      path: /tj
      headers:
        Host: ws.example.com
  - name: "Tuic 不支持"
    type: tuic
    server: 203.0.113.36
    port: 443
proxy-groups:
  - name: Proxy
    type: select
    proxies: [SG Reality, JP WS]
rules:
  - MATCH,Proxy
`
const clashRes = parseSubscriptionContent(clashSub)
ok(clashRes.format === 'clash' && clashRes.links.length === 5, `Clash YAML: 解析出 5 个节点 → ${clashRes.links.length}`)
ok(clashRes.unsupported.length === 1 && clashRes.unsupported[0].type === 'tuic', 'Clash YAML: tuic 记为暂不支持')
const clashNodes = clashRes.links.map((l) => parseNodeLink(l))
const cReality = clashNodes.find((n) => n.name === 'SG Reality')
const cWs = clashNodes.find((n) => n.name === 'JP WS')
const cHy2 = clashNodes.find((n) => n.name === 'US HY2')
const cSs = clashNodes.find((n) => n.name === 'SS Node')
const cTrojan = clashNodes.find((n) => n.name === 'Trojan WS')
ok(
  Boolean(cReality && cReality.host === '203.0.113.31' && cReality.outbound.flow === 'xtls-rprx-vision' && cReality.outbound.tls?.reality?.public_key === sample.pub && cReality.outbound.tls?.reality?.short_id === 'a1b2c3d4' && cReality.outbound.tls?.utls?.fingerprint === 'chrome'),
  'Clash YAML: VLESS Reality 字段保留'
)
ok(Boolean(cWs && cWs.outbound.transport?.type === 'ws' && cWs.outbound.transport?.path === '/ws' && cWs.outbound.transport?.headers?.Host === 'cdn.example.com' && cWs.outbound.tls?.server_name === 'cdn.example.com'), 'Clash YAML: VLESS WS 字段保留')
ok(Boolean(cHy2 && cHy2.outbound.password === 'hy2-clash' && cHy2.port === 35000 && cHy2.outbound.tls?.insecure === true), 'Clash YAML: Hysteria2 字段保留')
ok(Boolean(cSs && cSs.outbound.method === 'aes-256-gcm' && cSs.outbound.password === 'clash-ss'), 'Clash YAML: Shadowsocks 字段保留')
ok(Boolean(cTrojan && cTrojan.outbound.password === 'clash-trojan' && cTrojan.outbound.transport?.type === 'ws' && cTrojan.outbound.transport?.path === '/tj' && cTrojan.outbound.transport?.headers?.Host === 'ws.example.com'), 'Clash YAML: Trojan WS 字段保留')

const providerSub = `
proxies: []
proxy-providers:
  inline:
    type: file
    payload:
      - {name: "Injected", type: ss, server: 203.0.113.37, port: 8388, cipher: aes-256-gcm, password: p}
  remote:
    type: http
    url: https://example.com/sub.yaml
`
const pvRes = parseSubscriptionContent(providerSub)
ok(pvRes.links.length === 1 && parseNodeLink(pvRes.links[0]).name === 'Injected', 'Clash proxy-providers: 内联 payload 节点可导入')
ok(pvRes.providerUrls.length === 1 && pvRes.providerUrls[0] === 'https://example.com/sub.yaml', 'Clash proxy-providers: 远程 url 被收集')

const b64Sub = Buffer.from(`${links.vless}\n${links.hysteria2}\n`, 'utf8').toString('base64')
const b64Res = parseSubscriptionContent(b64Sub)
ok(b64Res.format === 'base64' && b64Res.links.length === 2, 'Base64 链接列表仍可解析')
const plainRes = parseSubscriptionContent(`${links.vless}\n${links.vless}\n${links.trojan}`)
ok(plainRes.format === 'links' && plainRes.links.length === 2, '纯文本链接列表自动去重')
const htmlRes = parseSubscriptionContent('<!doctype html><html><body>login</body></html>')
ok(htmlRes.format === 'unknown' && htmlRes.links.length === 0, 'HTML 页面识别为未知格式')


console.log('\n[2] 服务端配置')
const material: ServerConfigMaterial = {
  vless: { uuid: sample.uuid, flow: 'xtls-rprx-vision', serverName: 'www.apple.com', shortId: 'a1b2c3d4', publicKey: sample.pub },
  vmess: { uuid: sample.uuid, path: '/tianyao-ws' },
  trojan: { password: 'trojan-pass', sni: 'www.apple.com' },
  shadowsocks: { method: '2022-blake3-aes-128-gcm', password: sample.ssKey },
  hysteria2: { password: 'hy2-pass', sni: 'www.apple.com' },
  realityPrivateKey: '2KVo00QLq3AUpMAOlYaR2P2iq2d3f5KPxFEurcQEanM'
}
const keygen = spawnSync(sbBin, ['generate', 'tls-keypair', 'www.apple.com', '-m', '120'], { encoding: 'utf8' })
const cert = (keygen.stdout.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/) || [''])[0]
const key = (keygen.stdout.match(/-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/) || [''])[0]
ok(cert.length > 0 && key.length > 0, '生成自签证书')
const certFile = join(tmp, 'cert.pem')
const keyFile = join(tmp, 'key.pem')
writeFileSync(certFile, cert + '\n')
writeFileSync(keyFile, key + '\n')
const serverConfig = buildServerConfig(DEFAULT_DEPLOY, material, { certPath: certFile, keyPath: keyFile, listen: '127.0.0.1' })
ok((serverConfig.inbounds as any[]).length === 5, '默认启用 5 种协议入站')
checkConfig('server-all', serverConfig, tmp)
const ports = collectPorts(DEFAULT_DEPLOY)
ok(ports.tcp.includes(443) && ports.tcp.includes(8388) && ports.udp.includes(8443) && ports.udp.includes(8388), '端口汇总 TCP/UDP 正确')
ok(needsCertificate(DEFAULT_DEPLOY) === true, '证书需求检测')
const onlyVless = JSON.parse(JSON.stringify(DEFAULT_DEPLOY))
onlyVless.protocols.vmess.enabled = false
onlyVless.protocols.trojan.enabled = false
onlyVless.protocols.shadowsocks.enabled = false
onlyVless.protocols.hysteria2.enabled = false
ok(needsCertificate(onlyVless) === false, '仅 VLESS 时无需证书')
checkConfig('server-vless-only', buildServerConfig(onlyVless, material), tmp)

console.log('\n[3] 客户端与测速配置')
for (const mode of ['rule', 'global', 'direct'] as const) {
  const cfg = buildClientConfig({ outbound: vlessParsed.outbound, mode, port: 27100, controlPort: 29090, secret: 'secret' })
  ok(cfg.inbounds[0].listen_port === 27100 && cfg.experimental.clash_api.secret === 'secret', `client(${mode}): 端口与密钥`)
  ok(cfg.route.final === (mode === 'direct' ? 'direct' : 'proxy'), `client(${mode}): final 出站`)
  checkConfig(`client-${mode}`, cfg, tmp)
}
for (const proto of Object.keys(links) as (keyof typeof links)[]) {
  const p = parseNodeLink(links[proto])
  checkConfig(`client-via-${proto}`, buildClientConfig({ outbound: p.outbound, mode: 'rule', port: 27100, controlPort: 29090, secret: 's' }), tmp)
}
const deployed = buildDeployedNodeLinks('东京节点', '203.0.113.10', DEFAULT_DEPLOY, material)
ok(Object.keys(deployed).length === 5, '部署生成 5 条分享链接')
ok(Object.values(deployed).every((d) => d && parseNodeLink(d.link).outbound.type), '部署生成的链接均可被解析')

console.log('\n[2b] TUN 模式客户端配置')
{
  const plain = buildClientConfig({ outbound: vlessParsed.outbound, mode: 'rule', port: 27100, controlPort: 29090, secret: 'secret' })
  ok(plain.inbounds.length === 1 && plain.inbounds[0].type === 'mixed', '未开启 TUN 时不生成 tun 入站')
  ok(!('auto_detect_interface' in plain.route), '未开启 TUN 时不启用 auto_detect_interface')
  for (const mode of ['rule', 'global', 'direct'] as const) {
    const cfg = buildClientConfig({ outbound: vlessParsed.outbound, mode, port: 27100, controlPort: 29090, secret: 'secret', relay: { port: 27101, key: 'test' } })
    const relay = cfg.inbounds[1]
    ok(relay.type === 'socks' && relay.listen === '127.0.0.1' && relay.users.length === 1, `TUN(${mode}): 本机认证转发`)
    ok(!cfg.inbounds.some((i: any) => i.type === 'tun') && cfg.route.auto_detect_interface, `TUN(${mode}): 仅启动普通内核`)
    ok(
      cfg.route.rules[0]?.action === 'sniff' && cfg.route.rules[1]?.action === 'hijack-dns' && cfg.route.final === (mode === 'direct' ? 'direct' : 'proxy'),
      `TUN(${mode}): 置顶嗅探与 DNS 劫持规则`
    )
    checkConfig(`client-tun-${mode}`, cfg, tmp)
  }
}
for (const d of Object.values(deployed)) {
  if (d) checkConfig(`deployed-${parseNodeLink(d.link).protocol}`, buildClientConfig({ outbound: parseNodeLink(d.link).outbound, mode: 'rule', port: 27100, controlPort: 29090, secret: 's' }), tmp)
}
const probeCfg = buildProbeConfig(
  Object.values(deployed).map((d, i) => ({ tag: `probe-${i}`, outbound: parseNodeLink(d!.link).outbound })),
  29191,
  'probe-secret'
)
ok(probeCfg.inbounds === undefined && probeCfg.outbounds.length === 6, 'probe 配置无入站、5 出站 + direct')
checkConfig('probe', probeCfg, tmp)

console.log('\n[4] 远端端口预检解析')
{
  const sample = [
    'Netid State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process',
    'tcp   LISTEN 0      4096   0.0.0.0:443        0.0.0.0:*         users:(("tianyao-sing-b",pid=3471000,fd=5))',
    'tcp   LISTEN 0      4096   0.0.0.0:8443       0.0.0.0:*         users:(("caddy",pid=812,fd=7))',
    'tcp   LISTEN 0      4096   [::]:8080          [::]:*            users:(("nginx",pid=100,fd=6))',
    'tcp   ESTAB  0      0      10.0.0.1:443       10.0.0.2:51000    users:(("tianyao-sing-b",pid=3471000,fd=9))',
    'udp   UNCONN 0      0      0.0.0.0:8443       0.0.0.0:*         users:(("tianyao-sing-b",pid=3471000,fd=8))',
    'udp   UNCONN 0      0      127.0.0.53:53      0.0.0.0:*         users:(("systemd-resolve",pid=500,fd=12))',
    'udp   UNCONN 0      0      0.0.0.0:8388       0.0.0.0:*'
  ].join('\n')
  const r = parseListeningPorts(sample)
  ok(r.tcp.has(443) && r.tcp.has(8443) && r.tcp.has(8080) && r.tcp.size === 3, 'TCP：仅统计 LISTEN 行')
  ok(r.ownTcp.has(443) && !r.ownTcp.has(8443), 'TCP：识别天耀自有进程端口')
  ok(r.udp.has(8443) && r.udp.has(53) && r.udp.has(8388) && r.udp.size === 3, 'UDP：统计所有未连接套接字')
  ok(r.ownUdp.has(8443) && !r.ownUdp.has(8388) && !r.ownUdp.has(53), 'UDP：识别天耀自有进程端口')
  const netstat = parseListeningPorts(
    [
      'Active Internet connections (only servers)',
      'Proto Recv-Q Send-Q Local Address           Foreign Address         State       PID/Program name',
      'tcp        0      0 0.0.0.0:9443            0.0.0.0:*               LISTEN      1234/tianyao-sing-',
      'tcp        0      0 0.0.0.0:80              0.0.0.0:*               LISTEN      100/nginx',
      'tcp        0      0 127.0.0.1:5000          0.0.0.0:*               ESTABLISHED 200/app',
      'udp        0      0 0.0.0.0:8443            0.0.0.0:*                           1234/tianyao-sing-',
      'udp        0      0 0.0.0.0:53              0.0.0.0:*                           500/dnsmasq'
    ].join('\n')
  )
  ok(netstat.tcp.has(9443) && netstat.tcp.has(80) && !netstat.tcp.has(5000) && netstat.tcp.size === 2, 'netstat 输出：TCP 仅统计 LISTEN')
  ok(netstat.ownTcp.has(9443) && !netstat.ownTcp.has(80), 'netstat 输出：识别天耀自有进程（TCP）')
  ok(netstat.udp.has(8443) && netstat.udp.has(53) && netstat.ownUdp.has(8443) && !netstat.ownUdp.has(53), 'netstat 输出：识别天耀自有进程（UDP）')
}

console.log('\n[6] 服务器实时监控与详情解析')
{
  const shCheck = (script: string): boolean => spawnSync('/bin/sh', ['-n'], { input: script, encoding: 'utf8' }).status === 0
  ok(shCheck(LIVE_SCRIPT), '实时采样脚本通过 POSIX sh 语法检查')
  ok(shCheck(DETAILS_SCRIPT), '详情采集脚本通过 POSIX sh 语法检查')
  ok(shCheck(TRAFFIC_SCRIPT), '流量统计脚本通过 POSIX sh 语法检查')
  ok(!/@[A-Z0-9_]+@/.test(LIVE_SCRIPT + DETAILS_SCRIPT + TRAFFIC_SCRIPT), '远端脚本模板占位符已全部替换')
  ok(CARRIER_TARGETS.ct.every((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip)) && CARRIER_KEYS.join(',') === 'ct,cu,cm', '三网探测目标与顺序固定')
  ok(LIVE_SCRIPT.includes('carrier_worker ct') && LIVE_SCRIPT.includes('carrier_worker cu') && LIVE_SCRIPT.includes('carrier_worker cm') && LIVE_SCRIPT.includes('PIDS="$PIDS $!"'), '实时采样脚本为三网各启动一个后台探测进程并记录 PID 以便清理')

  const prevBlock = [
    '@@BEGIN 1735300000',
    '@@PROC 120',
    '@@CPU - 100 0 50 850 0 0 0 0 0 0',
    '@@CPU 0 60 0 30 410 0 0 0 0 0 0',
    '@@CPU 1 40 0 20 440 0 0 0 0 0 0',
    '@@CTXT 5000',
    '@@FORKS 300',
    '@@MEM MemTotal 2000000',
    '@@MEM MemAvailable 1200000',
    '@@MEM MemFree 400000',
    '@@MEM Buffers 50000',
    '@@MEM Cached 700000',
    '@@MEM SReclaimable 50000',
    '@@MEM SwapTotal 524288',
    '@@MEM SwapFree 262144',
    '@@LOAD 0.58 0.42 0.37 1/203 4567',
    '@@UP 4181735.20 12345.00',
    '@@NET eth0 1000 10 0 0 2000 20 0 0',
    '@@NET docker0 500 5 0 0 500 5 0 0',
    '@@TCP 4',
    '@@DISKIO sda 100 200 1000 0',
    '@@DISK / 7000000 30000000',
    '@@TEMP 45000',
    '@@TOP 1 root 3.8 0.7 13980 systemd',
    '@@TOP 417620 root 2.7 0.5 10992 sshd'
  ]
  const curBlock = [
    '@@BEGIN 1735300001',
    '@@PROC 121',
    '@@CPU - 130 0 70 900 0 0 0 0 0 0',
    '@@CPU 0 78 0 42 430 0 0 0 0 0 0',
    '@@CPU 1 52 0 28 470 0 0 0 0 0 0',
    '@@MEM MemTotal 2000000',
    '@@MEM MemAvailable 1100000',
    '@@MEM MemFree 300000',
    '@@MEM Buffers 50000',
    '@@MEM Cached 700000',
    '@@MEM SReclaimable 50000',
    '@@MEM SwapTotal 524288',
    '@@MEM SwapFree 200000',
    '@@LOAD 0.61 0.43 0.37 2/204 4568',
    '@@UP 4181736.20 12345.00',
    '@@NET eth0 1124 12 0 0 2500 25 0 0',
    '@@NET docker0 600 6 0 0 600 6 0 0',
    '@@TCP 6',
    '@@DISKIO sda 110 220 1050 0',
    '@@DISK / 7001000 30000000',
    '@@TEMP 46000'
  ]
  const prev = parseLiveBlock(prevBlock)
  const cur = parseLiveBlock(curBlock)
  ok(Boolean(prev && cur), '解析实时采样块')
  ok(prev?.cpu?.length === 10 && prev.cores[0]?.[0] === 60 && prev.cores[1]?.[3] === 440, '解析总体与每核 CPU 累计计数')
  ok(prev?.procsRunning === 1 && prev.procsTotal === 203 && prev.procCount === 120, '解析运行队列与进程总数')
  ok(prev?.net.length === 2 && prev.net[0].name === 'eth0' && prev.net[0].rxBytes === 1000 && prev.net[0].txPackets === 20, '解析网卡累计计数')
  ok(prev?.diskIo[0]?.sectorsWritten === 200 && prev?.diskUsedMb === 7000000 && prev?.tempMilliC === 45000, '解析磁盘 IO、根分区与温度')
  ok(prev?.top?.length === 2 && prev.top[1].command === 'sshd' && prev.top[0].rssKb === 13980, '解析进程快照')

  const first = computeLiveSample(null, null, prev!, 1000)
  ok(first.cpu === null && first.cores.length === 0 && first.netRxBps === undefined && first.diskReadBps === undefined, '首个采样不计算速率')
  ok(first.memTotalMb === 1953 && first.memUsedMb === 781 && first.swapTotalMb === 512 && first.swapUsedMb === 256, '首个采样即可得到内存与 Swap')

  const top = prev!.top
  const s = computeLiveSample(prev, 1000, cur!, 2000, { latencyMs: 42, top })
  ok(s.cpu === 50, `CPU 使用率按计数差值计算（${s.cpu}）`)
  ok(s.cores.length === 2 && Math.abs(s.cores[0] - 60) < 0.01 && Math.abs(s.cores[1] - 40) < 0.01, `每核使用率（${s.cores.join(', ')}）`)
  ok(s.memTotalMb === 1953 && s.memUsedMb === 879 && s.memAvailMb === 1074 && s.swapUsedMb === 317 && s.cachedMb === 732, '内存、缓存与 Swap 换算')
  ok(s.diskUsedMb === 7001000 && s.diskTotalMb === 30000000, '根分区用量')
  ok(s.netRxBps === 124 && s.netTxBps === 500 && s.netRxPps === 2 && s.netTxPps === 5, `网络速率按差值计算并排除 docker0（${s.netRxBps}/${s.netTxBps} B/s）`)
  ok(s.netIfaces?.length === 1 && s.netIfaces[0].name === 'eth0', '网卡速率仅保留物理网卡')
  ok(s.diskReadBps === 5120 && s.diskWriteBps === 10240 && s.diskUtilPct === 5, `磁盘 IO 速率与利用率（${s.diskReadBps}/${s.diskWriteBps}/${s.diskUtilPct}）`)
  ok(s.tcpEstablished === 6 && s.procCount === 121 && s.tempC === 46 && s.procsRunning === 2 && s.procsTotal === 204, 'TCP、进程数、温度与运行队列')
  ok(s.top?.length === 2 && s.latencyMs === 42 && Math.round(s.uptimeSec) === 4181736, '进程快照沿用与延迟、运行时间')
  ok(s.load.length === 3 && s.load[0] === 0.61, '负载均值')

  const reset = computeLiveSample(cur, 2000, prev!, 3000)
  ok(reset.cpu === null, '计数器回绕时不输出错误的使用率')
  const empty = parseLiveBlock(['@@BEGIN 1', '@@LOAD 0.1 0.2 0.3'])
  ok(empty === null, '缺少 CPU 计数时忽略该数据块')

  // 三网探测：一轮正常 + 一轮 2/3 收到 + 超时一轮（avg/mdev 为 -），以及不支持的服务器
  const carrierLines = [
    '@@BEGIN 1735300001',
    '@@CPU - 130 0 70 900 0 0 0 0 0 0',
    '@@UP 4181736.20 12345.00',
    '@@CARRIER ct 202.102.152.3 3 3 175.12 0.047 30 30 10',
    '@@CARRIER cu 202.106.50.1 3 2 174.5 0.3 30 28 10',
    '@@CARRIER cm - 1 0 - - 30 27 10',
    '@@CARRIER xx 1.2.3.4 3 3 1 1 3 3 1'
  ]
  const crow = parseLiveBlock(carrierLines)
  ok(Boolean(crow) && crow!.carriers.ct?.target === '202.102.152.3' && crow!.carriers.ct.latencyMs === 175.12 && crow!.carriers.ct.jitterMs === 0.047 && crow!.carriers.cu?.recv === 28, '解析三网探测结果')
  ok(crow!.carriers.cu?.lastSent === 3 && crow!.carriers.cu.lastRecv === 2 && crow!.carriers.cm?.latencyMs === undefined && crow!.carriers.xx === undefined, '解析部分丢包与超时轮次，忽略未知运营商')
  const cs = computeLiveSample(prev, 1000, crow!, 5000).carriers
  ok(cs?.length === 3 && cs.map((c) => c.key).join(',') === 'ct,cu,cm', '三网结果始终按 电信 / 联通 / 移动 顺序给出三项')
  ok(cs![0].latencyMs === 175.1 && cs![0].jitterMs === 0.05 && cs![0].lossPct === 0 && cs![0].rounds === 10 && cs![0].at === 5000, '电信延迟、抖动与丢包换算（保留 1 位小数）')
  ok(cs![1].latencyMs === 174.5 && cs![1].lossPct === 6.7 && cs![1].lastRecv === 2 && cs![1].lastSent === 3, `联通丢包率按滚动窗口计算（${cs![1].lossPct}%）`)
  ok(cs![2].latencyMs === undefined && cs![2].jitterMs === undefined && cs![2].lossPct === 10 && cs![2].target === undefined && cs![2].rounds === 10, '最近一轮全部超时时不显示延迟，但保留丢包率')
  const cUn = computeLiveSample(prev, 1000, parseLiveBlock([...carrierLines.slice(0, 3), '@@CARRIER ct - 0 0 - - 0 0 0 denied', '@@CARRIER cu - 0 0 - - 0 0 0 denied', '@@CARRIER cm - 0 0 - - 0 0 0 denied'])!, 5000).carriers
  ok(cUn?.every((c) => c.unavailable === 'denied' && c.at === 0 && c.lossPct === undefined && c.latencyMs === undefined), '服务器不允许 ICMP 时标记为不可用而不是丢包 100%')
  const cWait = computeLiveSample(prev, 1000, parseLiveBlock(['@@BEGIN 1735300001', '@@CPU - 130 0 70 900 0 0 0 0 0 0', '@@UP 4181736.20 12345.00'])!, 5000).carriers
  ok(cWait?.length === 3 && cWait.every((c) => c.rounds === 0 && c.at === 0 && c.latencyMs === undefined && c.lossPct === undefined), '尚无探测结果时给出占位项')
  ok(carriersOf(undefined, 1).length === 3 && carriersOf({ cu: { key: 'cu', lastSent: 3, lastRecv: 3, latencyMs: 10, sent: 3, recv: 3, rounds: 1 } }, 9)[1].at === 9, '缺失的运营商以占位项补齐')

  // 卡片质量条：质量分按最近一轮延迟（100–400 ms 线性）与近 10 轮丢包率（25% 归零）折算
  const scoreOk = (c: Parameters<typeof carrierScore>[0], want: number) => carrierScore(c) === want
  ok(scoreOk(cs![0], 75), `电信 175 ms、0% 丢包 → 质量分 75（${carrierScore(cs![0])}）`)
  ok(scoreOk(cs![1], 55), `联通 174.5 ms、6.7% 丢包 → 质量分 55（${carrierScore(cs![1])}）`)
  ok(scoreOk({ latencyMs: 100, lossPct: 0, rounds: 10, at: 1 }, 100) && scoreOk({ latencyMs: 60, lossPct: 0, rounds: 10, at: 1 }, 100) && scoreOk({ latencyMs: 400, lossPct: 0, rounds: 10, at: 1 }, 3) && scoreOk({ latencyMs: 900, lossPct: 0, rounds: 10, at: 1 }, 3), '延迟 ≤100 ms 满分，≥400 ms 仍保留 1 段（3 分）与全暗条区分')
  ok(scoreOk({ latencyMs: 150, lossPct: 25, rounds: 10, at: 1 }, 3) && scoreOk({ latencyMs: 150, lossPct: 100, rounds: 10, at: 1 }, 3) && scoreOk({ latencyMs: 150, lossPct: 5, rounds: 10, at: 1 }, 67) && scoreOk({ latencyMs: 150, lossPct: 10, rounds: 10, at: 1 }, 50), '丢包按 25% 归零线性扣减（150 ms 时 0/5/10/25% → 83/67/50/0%）')
  ok(scoreOk({ latencyMs: undefined, lossPct: 10, rounds: 10, at: 1 }, 0) && scoreOk({ latencyMs: 120, lossPct: undefined, rounds: 10, at: 1 }, 93), '最近一轮超时为 0；缺丢包数据时只按延迟计')
  ok(scoreOk(undefined, 0) && scoreOk({ latencyMs: 120, lossPct: 0, rounds: 0, at: 0 }, 0) && scoreOk({ latencyMs: 120, lossPct: 0, rounds: 10, at: 0 }, 0) && scoreOk({ latencyMs: 120, lossPct: 0, rounds: 10, at: 1, unavailable: 'denied' }, 0) && scoreOk({ latencyMs: NaN, lossPct: 0, rounds: 10, at: 1 }, 0), '测速中、不可用或无效数据均为 0 分')
  ok(scoreOk(cUn![0], 0) && scoreOk(cWait![0], 0) && scoreOk({ latencyMs: 150, lossPct: 0, rounds: 10, at: 1 }, 83), '不可用/占位项不点亮质量条，150 ms 正常探测点亮 83%')

  // 流量统计
  const trafficOut = [
    '@@IFACE ens3',
    '@@BOOT 406000068196 384422963607',
    '@@TRAFFIC_CREATED 1795265048',
    '@@TRAFFIC_TOTAL 361342382163 343028019601',
    '@@TRAFFIC_DAY 2026-12-29 3358378852 3003437840',
    '@@TRAFFIC_DAY 2026-12-30 7886897053 7580119612',
    '@@TRAFFIC_MONTH 2026-11 49020554447 46111777849',
    '@@TRAFFIC_MONTH 2026-12 313821116670 298373427743',
    '@@TODAY 2026-12-30',
    '@@MONTH 2026-12',
    '@@DONE'
  ].join('\n')
  const tr = parseTraffic(trafficOut)
  ok(tr.iface === 'ens3' && tr.bootRxBytes === 406000068196 && tr.bootTxBytes === 384422963607, '解析默认网卡本次开机累计流量')
  ok(tr.hasVnstat && tr.createdTs === 1795265048 && tr.totalRx === 361342382163 && tr.totalTx === 343028019601 && tr.days.length === 2 && tr.months.length === 2, '解析 vnstat 累计、每日与每月流量')
  const tf = trafficFromRaw(tr)
  ok(tf?.todayRx === 7886897053 && tf.todayTx === 7580119612 && tf.today === '2026-12-30' && tf.monthRx === 313821116670 && tf.monthTx === 298373427743 && tf.month === '2026-12', '流量今日 / 本月按服务器本地日期匹配')
  ok(tf?.totalRx === 361342382163 && tf.totalSince === 1795265048000 && tf.bootRxBytes === 406000068196, '流量累计与起始时间、开机累计并存')
  const noVn = trafficFromRaw(parseTraffic('@@IFACE eth0\n@@BOOT 1000 2000\n@@TODAY 2026-12-30\n@@MONTH 2026-12\n@@DONE'))
  ok(noVn?.bootRxBytes === 1000 && noVn.bootTxBytes === 2000 && noVn.todayRx === undefined && noVn.monthRx === undefined && noVn.totalRx === undefined, '未安装 vnstat 时仅保留开机累计流量')
  ok(trafficFromRaw(parseTraffic('@@IFACE eth0\n@@DONE')) === undefined, '没有任何流量数据时返回空')
  const withTr = computeLiveSample(prev, 1000, cur!, 2000, { traffic: tf })
  ok(withTr.traffic === tf && withTr.carriers?.every((c) => c.rounds === 0), '实时采样携带流量统计；没有探测行时仍给出三网占位项')

  const detailsOut = [
    '@@HOSTNAME vps',
    '@@OS_PRETTY_NAME Ubuntu 24.04.5 LTS',
    '@@OS_NAME Ubuntu',
    '@@OS_VERSION_ID 24.04',
    '@@OS_VERSION 24.04.5 LTS (Noble Numbat)',
    '@@OS_VERSION_CODENAME noble',
    '@@OS_ID ubuntu',
    '@@KERNEL 6.8.0-147-generic',
    '@@KERNEL_BUILD #147-Ubuntu SMP PREEMPT_DYNAMIC',
    '@@ARCH x86_64',
    '@@VIRT kvm',
    '@@DMI_sys_vendor QEMU',
    '@@DMI_product_name Standard PC (i440FX + PIIX, 1996)',
    '@@DMI_bios_version 1.16.2-debian-1.16.2-1',
    '@@THREADS 1',
    '@@CPU_MODEL Intel(R) Xeon(R) Gold 6138 CPU @ 2.00GHz',
    '@@CPU_MHZ 1995.312',
    '@@CPU_CACHE 28160 KB',
    '@@CPU_PHYS 1',
    '@@CPU_FLAGS aes avx avx2 hypervisor',
    '@@CPU_cpuinfo_max_freq 3200000',
    '@@CPU_scaling_governor performance',
    '@@MEM MemTotal 1965852',
    '@@MEM MemFree 299572',
    '@@MEM MemAvailable 1323972',
    '@@MEM Buffers 56368',
    '@@MEM Cached 1061588',
    '@@MEM SReclaimable 94832',
    '@@MEM SwapTotal 524284',
    '@@MEM SwapFree 438808',
    '@@DF /dev/sda1      ext4     29378688 7093060  22269244      25% /',
    '@@DF /dev/sda16     ext4       901520  119536    718856      15% /boot',
    '@@DF /dev/sda15     vfat       106832    6250    100582       6% /boot/efi',
    '@@INODES 123143 3801088',
    '@@BLK NAME="sda" SIZE="32212254720" TYPE="disk" FSTYPE="" MOUNTPOINT="" MODEL="QEMU HARDDISK"',
    '@@BLK NAME="sda1" SIZE="31137447424" TYPE="part" FSTYPE="ext4" MOUNTPOINT="/" MODEL=""',
    '@@BLK NAME="sr0" SIZE="1073741312" TYPE="rom" FSTYPE="" MOUNTPOINT="" MODEL="QEMU DVD-ROM"',
    '@@IP 1: lo    inet 127.0.0.1/8 scope host lo\\       valid_lft forever preferred_lft forever',
    '@@IP 2: ens3    inet 38.49.54.135/24 brd 38.49.54.255 scope global ens3\\       valid_lft forever preferred_lft forever',
    '@@IP 2: ens3    inet6 fe80::252:dbff:fea0:fb35/64 scope link \\       valid_lft forever preferred_lft forever',
    '@@LINK 1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN mode DEFAULT group default qlen 1000\\    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00',
    '@@LINK 2: ens3: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc fq state UP mode DEFAULT group default qlen 1000\\    link/ether 00:52:db:a0:fb:35 brd ff:ff:ff:ff:ff:ff\\    altname enp0s3',
    '@@LINKSPEED ens3 10000',
    '@@ROUTE default via 38.49.54.1 dev ens3 proto static ',
    '@@DNS 127.0.0.53',
    '@@DNSLINK Global:',
    '@@DNSLINK Link 2 (ens3): 8.8.8.8 1.1.1.1',
    '@@PUBIP 38.49.54.135',
    '@@TZ America/Los_Angeles',
    '@@NTP yes',
    '@@REMOTE_TIME 2026-12-27 04:15:24 -0800',
    '@@BOOT_TIME 2026-11-08 18:38:44',
    '@@SS udp UNCONN 0      0                  *:29015       *:* users:(("sing-box",pid=642808,fd=9))',
    '@@SS tcp LISTEN 0      4096         0.0.0.0:22    0.0.0.0:* users:(("sshd",pid=3737500,fd=3),("systemd",pid=1,fd=247))',
    '@@SS tcp LISTEN 0      4096            [::]:22       [::]:* users:(("sshd",pid=3737500,fd=4))',
    '@@SS tcp LISTEN 0      4096   127.0.0.53%lo:53    0.0.0.0:* users:(("systemd-resolve",pid=3737518,fd=15))',
    '@@TOPC  419449 root     33.3  1.5 30248 cloudflared',
    '@@TOPM 3737491 root      0.1  7.5 148384 systemd-journal',
    '@@FAILED xray-vless-443.service',
    '@@FW ufw active',
    '@@FW firewalld inactive',
    '@@SELINUX ',
    '@@APPARMOR Y',
    '@@PKGMGR apt',
    '@@PKGS 743',
    '@@REBOOT yes',
    '@@USER root',
    '@@UID 0',
    '@@GROUPS root adm',
    '@@SHELL /bin/bash',
    '@@HOME /root',
    '@@SUDO yes',
    '@@SVC inactive',
    '@@AV ',
    '@@DONE'
  ].join('\n')
  const d = parseServerDetails(detailsOut, 123456)
  ok(d.collectedAt === 123456 && d.hostname === 'vps' && d.osName === 'Ubuntu 24.04.5 LTS' && d.osVersionId === '24.04' && d.osCodename === 'noble', '解析主机名与操作系统')
  ok(d.kernel === '6.8.0-147-generic' && d.arch === 'x86_64' && d.virtualization === 'kvm' && d.dmiVendor === 'QEMU' && d.dmiBios === '1.16.2-debian-1.16.2-1', '解析内核、架构、虚拟化与 DMI')
  ok(d.cpu?.model?.includes('Xeon') && d.cpu.mhz === 1995 && d.cpu.maxMhz === 3200 && d.cpu.cache === '28160 KB' && d.cpu.physicalCores === 1 && d.cpu.threads === 1, '解析处理器详情')
  ok(d.cpu?.flags?.join(' ') === 'aes avx avx2 hypervisor' && d.cpu.governor === 'performance', '解析 CPU 特性与调度策略')
  ok(d.memory?.totalKb === 1965852 && d.memory.availableKb === 1323972 && d.memory.cachedKb === 1156420 && d.memory.swapTotalKb === 524284, '解析内存与 Swap 详情')
  ok(d.disks?.length === 3 && d.disks[0].mount === '/' && d.disks[0].sizeKb === 29378688 && d.disks[0].usePct === 25 && d.disks[2].mount === '/boot/efi' && d.disks[2].type === 'vfat', '解析挂载点（df -PkT）')
  ok(d.inodes?.used === 123143 && d.inodes.total === 3801088, '解析根分区 inode')
  ok(d.blockDevices?.length === 3 && d.blockDevices[0].model === 'QEMU HARDDISK' && d.blockDevices[1].fstype === 'ext4' && d.blockDevices[1].mount === '/', '解析块设备（lsblk -P）')
  const ens3 = d.interfaces?.find((i) => i.name === 'ens3')
  ok(Boolean(ens3) && d.interfaces?.length === 1 && ens3!.state === 'UP' && ens3!.mac === '00:52:db:a0:fb:35' && ens3!.mtu === 1500 && ens3!.speedMbps === 10000, '解析网卡状态、MAC、MTU 与速率')
  ok(ens3!.addresses.length === 2 && ens3!.addresses[0] === '38.49.54.135/24' && ens3!.addresses[1].startsWith('fe80::'), '解析网卡 IPv4 / IPv6 地址')
  ok(d.gateway === '38.49.54.1' && d.gatewayDev === 'ens3' && d.dns?.join(',') === '8.8.8.8,1.1.1.1' && d.publicIp === '38.49.54.135', '解析网关、DNS 与公网出口 IP')
  ok(d.timezone === 'America/Los_Angeles' && d.ntpSync === true && d.bootTime === '2026-11-08 18:38:44', '解析时区、NTP 与启动时间')
  const sshd = d.listening?.find((l) => l.proto === 'tcp' && l.port === 22 && l.address === '0.0.0.0')
  const udp = d.listening?.find((l) => l.proto === 'udp' && l.port === 29015)
  ok(Boolean(sshd) && sshd!.process === 'sshd' && sshd!.pid === 3737500 && Boolean(udp) && udp!.process === 'sing-box', '解析监听端口与进程')
  ok(d.listening?.some((l) => l.port === 53 && l.address === '127.0.0.53'), '解析带接口后缀的监听地址（127.0.0.53%lo）')
  ok(d.topCpu?.[0]?.command === 'cloudflared' && d.topCpu[0].cpu === 33.3 && d.topMem?.[0]?.command === 'systemd-journal' && d.topMem[0].rssKb === 148384, '解析 CPU / 内存进程榜')
  ok(d.failedUnits?.join(',') === 'xray-vless-443.service' && d.firewall?.join(',') === 'ufw' && d.apparmor === true && d.selinux === undefined, '解析失败单元、防火墙与 AppArmor')
  ok(d.packageManager === 'apt' && d.packageCount === 743 && d.rebootRequired === true, '解析软件包数量与重启标记')
  ok(d.sshUser === 'root' && d.sshUid === 0 && d.sshGroups?.join(' ') === 'root adm' && d.sshShell === '/bin/bash' && d.sudo === true, '解析 SSH 会话用户信息')
  ok(d.serviceActive === false && d.coreVersion === undefined, '解析天耀服务状态')
  const badIp = parseServerDetails('@@HOSTNAME x\n@@PUBIP <html>error</html>\n@@DNS 1.1.1.1\n@@DONE', 1)
  ok(badIp.publicIp === undefined && badIp.dns?.join(',') === '1.1.1.1', '公网 IP 非法时忽略，DNS 回退到 resolv.conf')
  const memFallback = parseServerDetails('@@HOSTNAME x\n@@MEM MemTotal 1000000\n@@MEM MemFree 200000\n@@MEM Buffers 50000\n@@MEM Cached 150000\n@@MEM SwapTotal 0\n@@DONE', 1)
  ok(memFallback.memory?.availableKb === 400000, '缺少 MemAvailable 时用 Free+Buffers+Cached 估算')

  const merged = applyDetailsToInfo({ latencyMs: 88, hostFingerprint: 'SHA256:abc' }, d)
  ok(merged.os === 'Ubuntu 24.04.5 LTS' && merged.kernel === '6.8.0-147-generic' && merged.arch === 'x86_64' && merged.cpuModel?.includes('Xeon') && merged.cpuCores === 1, '详情合并进 ServerInfo：系统与处理器')
  ok(merged.memTotalMb === 1920 && merged.memUsedMb === 627 && merged.diskTotalMb === 29378688 && merged.diskUsedMb === 7093060, '详情合并进 ServerInfo：内存与磁盘')
  ok(merged.uid === 0 && merged.serviceActive === false && merged.latencyMs === 88 && merged.hostFingerprint === 'SHA256:abc' && merged.details === d, '详情合并保留延迟与指纹，并附带完整详情')

  const ifaces = {
    lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    utun4: [{ address: '172.28.241.2', family: 'IPv4', internal: false }],
    en1: [{ address: '10.0.0.5', family: 'IPv4', internal: false }],
    en0: [
      { address: 'fe80::1', family: 'IPv6', internal: false },
      { address: '192.168.31.128', family: 'IPv4', internal: false }
    ]
  } as unknown as NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]>
  ok(pickPhysicalLocalAddress(ifaces, '38.49.54.135') === '192.168.31.128', '物理网卡回退地址优先选择 en0 的 IPv4')
  ok(pickPhysicalLocalAddress(ifaces, '127.0.0.1') === undefined && pickPhysicalLocalAddress(ifaces, 'localhost') === undefined, '回环地址不做网卡回退')
  ok(pickPhysicalLocalAddress({ lo0: ifaces.lo0, utun4: ifaces.utun4 }, '38.49.54.135') === undefined, '没有物理网卡时不回退')
  ok(shouldFallbackLocal({ level: 'client-authentication', message: 'All configured authentication methods failed' }) === false, '认证失败不做网卡回退')
  ok(shouldFallbackLocal(new Error('SSH 认证失败：请检查用户名、密码或私钥')) === false && shouldFallbackLocal(new Error('私钥格式错误或私钥口令不正确')) === false, '认证类错误文案不做回退')
  ok(shouldFallbackLocal(new Error('Connection lost before handshake')) === true && shouldFallbackLocal(new Error('连接超时：请检查主机地址、端口与网络连通性')) === true, '连接层失败时回退到物理网卡直连')

  clearFallbackMemory()
  ok(hostKey('38.49.54.135', undefined) === '38.49.54.135:22' && hostKey(' VPS.Example ', 2222) === 'vps.example:2222', '回退记录按 主机:端口 归一化')
  ok(preferredFallbackLocal(hostKey('38.49.54.135', 22)) === undefined, '未回退过的主机没有记住的本地地址')
  rememberFallbackLocal(hostKey('38.49.54.135', 22), '192.168.31.128')
  ok(preferredFallbackLocal(hostKey('38.49.54.135', 22)) === '192.168.31.128' && preferredFallbackLocal(hostKey('38.49.54.135', 2222)) === undefined, '记住回退地址后，同一主机的后续连接直接使用物理网卡')
  clearFallbackMemory()
  ok(preferredFallbackLocal(hostKey('38.49.54.135', 22)) === undefined, '清空后不再记住回退地址')
}

async function finish(): Promise<void> {
  if (process.platform === 'darwin') {
    console.log('\n[5] macOS 网络服务')
    await testAuthorization(tmp, ok, sbBin)
  }
  if (failed > 0) throw new Error(`${failed} 项失败，${passed} 项通过`)
  console.log(`\n全部通过：${passed} 项测试`)
}

finish().catch(error => {
  console.error(error)
  process.exitCode = 1
})
