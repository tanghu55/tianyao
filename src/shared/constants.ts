import type { DeploySettings, ProtocolKind, ProtocolMeta, Settings } from './types'

export const APP_NAME = '天耀'
export const APP_NAME_EN = 'Tianyao'
export const APP_TAGLINE = '把世界连成一条线'
export const GITHUB_REPO = 'tanghu55/tianyao'
export const GITHUB_URL = `https://github.com/${GITHUB_REPO}`
export const SING_BOX_VERSION = '1.14.11'
export const SING_BOX_DIGESTS: Record<string, string> = {
  'darwin-arm64': 'd0a70b99f597a6c8fdda1e74f3d378f534dea04c2ca43517f25717545b33f01a',
  'darwin-amd64': 'b279108c39f7ad7c5c949e41abf451277df2ef6b09c5561739d2df63eb53607b',
  'linux-amd64': '4ee312005becc6cdb9315508f42238d2908eac62cde895d2000aa278ec7feeec',
  'linux-arm64': 'ec4d676f4f92b6f75065eb9b8e5ea9a3f4181d0624ba1517b5bebd4409bf4182'
}

export const DEFAULT_MIXED_PORT = 7890
export const DEFAULT_CONTROL_PORT = 19090
export const UPDATE_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`
export const RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`
export const REMOTE_BIN = '/usr/local/bin/tianyao-sing-box'
export const REMOTE_DIR = '/etc/tianyao'
export const REMOTE_SERVICE = 'tianyao.service'

/** 三网探测：每轮发送的包数与丢包率滚动统计的轮数 */
export const CARRIER_PING_COUNT = 3
export const CARRIER_WINDOW_ROUNDS = 10

export const PROTOCOL_META: Record<ProtocolKind, ProtocolMeta> = {
  vless: {
    kind: 'vless',
    label: 'VLESS · Reality',
    short: 'VLESS',
    transport: 'TCP',
    color: '#5eead4',
    desc: 'XTLS Vision + Reality，复用真实 TLS 握手，低开销、抗探测。',
    badge: 'VR'
  },
  vmess: {
    kind: 'vmess',
    label: 'VMess · WebSocket',
    short: 'VMess',
    transport: 'TCP',
    color: '#8b8cff',
    desc: 'WebSocket 传输，易于经由反向代理与 CDN 转发。',
    badge: 'VM'
  },
  trojan: {
    kind: 'trojan',
    label: 'Trojan · TLS',
    short: 'Trojan',
    transport: 'TCP',
    color: '#fbbf77',
    desc: '标准 TLS 隧道，自签证书开箱即用，伪装为普通 HTTPS。',
    badge: 'TR'
  },
  shadowsocks: {
    kind: 'shadowsocks',
    label: 'Shadowsocks 2022',
    short: 'SS-2022',
    transport: 'TCP + UDP',
    color: '#7dd3fc',
    desc: 'AEAD-2022 新一代协议，轻量高速，兼容性出色。',
    badge: 'SS'
  },
  hysteria2: {
    kind: 'hysteria2',
    label: 'Hysteria 2',
    short: 'Hysteria2',
    transport: 'UDP',
    color: '#fb7185',
    desc: '基于 QUIC 的 UDP 协议，在丢包与高延迟链路上表现强劲。',
    badge: 'HY'
  }
}

export const PROTOCOL_ORDER: ProtocolKind[] = ['vless', 'vmess', 'trojan', 'shadowsocks', 'hysteria2']

export const ACCENTS: { id: 'aurora' | 'ember' | 'glacier' | 'orchid'; label: string; colors: [string, string, string] }[] = [
  { id: 'aurora', label: '初照', colors: ['#FF8A5C', '#F45B22', '#C2400F'] },
  { id: 'ember', label: '熔金', colors: ['#F5C15A', '#E39A12', '#B47408'] },
  { id: 'glacier', label: '冰川', colors: ['#8FCBFA', '#4E9FE0', '#2F6FA8'] },
  { id: 'orchid', label: '紫兰', colors: ['#C6B2F7', '#9478E6', '#6E52C4'] }
]

export const MODE_META = {
  rule: { label: '规则分流', desc: '国内域名直连，其余流量走代理', icon: 'route' },
  global: { label: '全局代理', desc: '所有流量都通过代理节点', icon: 'globe' },
  direct: { label: '直连模式', desc: '仅启动本地代理端口，不转发节点', icon: 'zap' }
} as const

export const DEFAULT_DEPLOY: DeploySettings = {
  protocols: {
    vless: { enabled: true, port: 443, serverName: 'www.apple.com', flow: 'xtls-rprx-vision' },
    vmess: { enabled: true, port: 8080, path: '/tianyao-ws' },
    trojan: { enabled: true, port: 8443, sni: 'www.apple.com' },
    shadowsocks: { enabled: true, port: 8388, method: '2022-blake3-aes-128-gcm' },
    hysteria2: { enabled: true, port: 8443, sni: 'www.apple.com' }
  },
  autoFirewall: true
}

export const DEFAULT_SETTINGS: Settings = {
  mixedPort: DEFAULT_MIXED_PORT,
  mode: 'rule',
  systemProxy: false,
  tunMode: false,
  launchAtLogin: false,
  closeToTray: true,
  autoCheckUpdates: true,
  accent: 'aurora',
  defaultDeploy: DEFAULT_DEPLOY,
  onboarded: false
}

export function cloneDeploy(src: DeploySettings): DeploySettings {
  return JSON.parse(JSON.stringify(src)) as DeploySettings
}

export function protocolLabel(protocol: ProtocolKind): string {
  return PROTOCOL_META[protocol]?.label ?? protocol
}

/** 国内常见域名后缀，用于规则模式直连与本地 DNS 解析 */
export const CN_DOMAIN_SUFFIXES: string[] = [
  'cn',
  'qq.com',
  'weixin.qq.com',
  'wechat.com',
  'baidu.com',
  'bdstatic.com',
  'bilibili.com',
  'hdslb.com',
  'taobao.com',
  'tmall.com',
  'alipay.com',
  'alicdn.com',
  'aliyun.com',
  'alibaba.com',
  'jd.com',
  '360buyimg.com',
  'douyin.com',
  'douyinpic.com',
  'bytedance.com',
  'byteimg.com',
  'feishu.cn',
  'dingtalk.com',
  'tencent.com',
  'gtimg.com',
  'qpic.cn',
  '163.com',
  '126.com',
  'sina.com.cn',
  'weibo.com',
  'weibo.cn',
  'xiaohongshu.com',
  'xhscdn.com',
  'meituan.com',
  'dianping.com',
  '12306.cn',
  'gov.cn',
  'huawei.com',
  'xiaomi.com',
  'mi.com',
  'zhihu.com',
  'douban.com',
  'iqiyi.com',
  'youku.com',
  'ctrip.com',
  'amap.com',
  'pinduoduo.com',
  'kuaishou.com',
  'netease.com',
  'miui.com'
].filter((d) => !d.includes(' '))
