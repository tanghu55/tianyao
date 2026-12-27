/* eslint-disable no-console */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
import { parseListeningPorts } from '../src/main/services/ports'
import { testAuthorization } from './test-authorization'
import { ProxyRuntime } from '../src/main/services/proxy'
import { getFreePort } from '../src/main/services/singbox'
import type { ProxyNode } from '../src/shared/types'
import { TUN_RUNNER_SCRIPT } from '../src/main/services/tun-runner'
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
    const cfg = buildClientConfig({ outbound: vlessParsed.outbound, mode, port: 27100, controlPort: 29090, secret: 'secret', tun: true })
    const tunIn = cfg.inbounds.find((i: any) => i.type === 'tun')
    ok(
      Boolean(tunIn) && cfg.inbounds.length === 2 && tunIn.auto_route === true && cfg.route.auto_detect_interface === true,
      `TUN(${mode}): 含 tun 入站、auto_route 与 auto_detect_interface`
    )
    ok(Array.isArray(tunIn.address) && tunIn.address.length === 2 && tunIn.stack === 'mixed' && tunIn.dns_mode === 'hijack', `TUN(${mode}): 地址 / 协议栈 / DNS 模式`)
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

console.log('\n[5] TUN 守护脚本（tun-runner）生命周期')
{
  const sleepSync = (ms: number): void => {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  }
  // 同步等待会阻塞事件循环，子进程退出后可能暂时是僵尸（Z），用 ps 状态判断真实存活
  const alive = (pid: number): boolean => {
    if (!Number.isInteger(pid) || pid <= 0) return false
    const r = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' })
    const st = (r.stdout || '').trim()
    return st.length > 0 && !st.startsWith('Z')
  }
  const readNum = (f: string): number => {
    try {
      return Number(readFileSync(f, 'utf8').trim()) || 0
    } catch {
      return 0
    }
  }
  const waitFor = (fn: () => boolean, ms: number): boolean => {
    const t = Date.now()
    while (Date.now() - t < ms) {
      if (fn()) return true
      sleepSync(50)
    }
    return fn()
  }
  const dir = join(tmp, 'tun-run')
  mkdirSync(dir, { recursive: true })
  const script = join(tmp, 'tun-run.sh')
  writeFileSync(script, TUN_RUNNER_SCRIPT, { mode: 0o755 })
  const fakeCore = join(tmp, 'fake-core.sh')
  writeFileSync(fakeCore, '#!/bin/bash\nexec /bin/sleep 60\n', { mode: 0o755 })
  const cfg = join(tmp, 'fake.json')
  writeFileSync(cfg, '{}')
  const wp = join(dir, 'wrapper.pid')
  const cp = join(dir, 'child.pid')
  const wrapper = spawn('/bin/bash', [script, String(process.pid), fakeCore, cfg, dir, join(dir, 'core.log'), tmp], { stdio: 'ignore' })
  ok(waitFor(() => readNum(wp) > 0 && readNum(cp) > 0, 3000), '守护脚本启动并写入 wrapper.pid / child.pid')
  const wpid = readNum(wp)
  const c1 = readNum(cp)
  ok(alive(wpid) && alive(c1) && c1 !== wpid, '守护进程与内核进程均在运行')
  writeFileSync(join(dir, 'reload'), '1')
  const reloaded = waitFor(() => {
    const c = readNum(cp)
    return c > 0 && c !== c1
  }, 5000)
  const c2 = readNum(cp)
  ok(reloaded && alive(c2) && !alive(c1), 'reload 触发内核重启（新子进程替换旧子进程）')
  writeFileSync(join(dir, 'stop'), '1')
  ok(
    waitFor(
      () => !alive(wpid) && !alive(c2) && readNum(wp) === 0 && readNum(cp) === 0 && !existsSync(join(dir, 'stop')) && !existsSync(join(dir, 'reload')),
      6000
    ),
    'stop 结束全部进程并清理状态文件'
  )
  wrapper.kill()

  // 父进程（应用）消失后守护进程自动清理
  const dir2 = join(tmp, 'tun-run2')
  mkdirSync(dir2, { recursive: true })
  // 用孤儿进程模拟“应用进程”：其父进程为 launchd，退出后会被立即回收（不会变成僵尸）
  const orphanPid = Number(spawnSync('/bin/sh', ['-c', '/bin/sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).stdout.trim())
  const w2 = spawn('/bin/bash', [script, String(orphanPid), fakeCore, cfg, dir2, join(dir2, 'core.log'), tmp], { stdio: 'ignore' })
  ok(waitFor(() => readNum(join(dir2, 'wrapper.pid')) > 0 && readNum(join(dir2, 'child.pid')) > 0, 3000), '第二实例：守护进程就绪')
  const w2pid = readNum(join(dir2, 'wrapper.pid'))
  const c2pid = readNum(join(dir2, 'child.pid'))
  try {
    process.kill(orphanPid, 'SIGKILL')
  } catch {
    /* ignore */
  }
  ok(waitFor(() => !alive(w2pid) && !alive(c2pid), 5000), '父进程退出后守护进程自动结束内核并退出')
  if (alive(c2pid)) {
    try {
      process.kill(c2pid, 'SIGKILL')
    } catch {
      /* ignore */
    }
  }
  w2.kill()
}

// 用真实本地内核测试回退，仅替换需要管理员权限的启动步骤，不改动网卡和系统代理。
async function testTunFallback(): Promise<void> {
  const port = await getFreePort()
  const node: ProxyNode = {
    id: 'test', name: '本地测试', protocol: 'trojan', host: '127.0.0.1', port: 1,
    link: 'trojan://test@127.0.0.1:1#local', source: 'imported', createdAt: Date.now()
  }
  const logs: string[] = []
  const runtime = new ProxyRuntime({
    dataDir: tmp, coreBinary: () => sbBin, log: (_, message) => logs.push(message),
    onStatusChanged: () => {}, emitStats: () => {}
  }, { port, mode: 'direct' })
  runtime.nodeLookup = () => node
  runtime.testLatency = async () => null
  const failure = '已取消管理员授权'
  runtime['launchRootCore'] = async (_, config) => {
    ok(config.inbounds.some((i: any) => i.type === 'tun'), '管理员内核收到 TUN 配置')
    throw new Error(failure)
  }
  try {
    await runtime.connect(node)
    const switching = runtime.setTunMode(true).then(() => '', e => e.message)
    const changeMode = runtime.restart('global')
    const [error] = await Promise.all([switching, changeMode])
    ok(runtime.getStatus().mode === 'global', 'TUN 切换期间请求的新路由模式未被旧配置覆盖')
    ok(error === failure, '手动开启 TUN 失败时保留原始授权错误')
    const status = runtime.getStatus()
    ok(status.running && !status.tunActive && status.port === port && status.nodeId === node.id, '取消授权后原节点和本地端口可用')
    runtime.syncSettings({ tunMode: true })
    await runtime.connect(node)
    const cfg = JSON.parse(readFileSync(join(tmp, 'runtime', 'client.json'), 'utf8'))
    ok(cfg.inbounds.length === 1 && cfg.inbounds[0].type === 'mixed' && !cfg.route.auto_detect_interface,
      '自动连接回退时不保留虚拟网卡和自动路由')
    ok(runtime.getStatus().running && !runtime.getStatus().tunActive && !logs.some(line => line.includes('FATAL')),
      '自动连接回退后普通内核就绪，无二次权限错误')
  } finally {
    await runtime.shutdown()
  }
}

async function finish(): Promise<void> {
  if (process.platform === 'darwin') {
    console.log('\n[6] TUN 授权失败回退')
    await testTunFallback()
    console.log('\n[7] macOS 网络授权')
    await testAuthorization(tmp, ok, sbBin)
  }
  if (failed > 0) throw new Error(`${failed} 项失败，${passed} 项通过`)
  console.log(`\n全部通过：${passed} 项测试`)
}

finish().catch(error => {
  console.error(error)
  process.exitCode = 1
})
