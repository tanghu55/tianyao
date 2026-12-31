import { readFileSync } from 'node:fs'
import { REMOTE_BIN, REMOTE_DIR, REMOTE_SERVICE, SING_BOX_VERSION } from '../../shared/constants'
import type { DeployMaterial, DeploySettings, LiveTraffic, LogLevel, ServerDetails, ServerInfo } from '../../shared/types'
import type { StoredServer } from '../types'
import { buildServerConfig, collectPorts, needsCertificate } from './configs'
import { DETAILS_SCRIPT, TRAFFIC_SCRIPT, parseServerDetails, parseTraffic, trafficFromRaw } from './monitor'
import { emptyListeningPorts, parseListeningPorts, type ListeningPorts } from './ports'
import {
  ensureLinuxCore,
  getCoreBinary,
  generateRealityKeypair,
  generateSsPassword,
  generateTlsKeypair,
  generateUuid,
  randomHex,
  randomToken
} from './singbox'
import { SshSession } from './ssh'

export const DEPLOY_STEPS = [
  { step: 'connect', label: '连接服务器' },
  { step: 'inspect', label: '检测系统环境' },
  { step: 'core', label: '准备 sing-box 内核' },
  { step: 'config', label: '生成节点配置与证书' },
  { step: 'upload', label: '上传节点文件' },
  { step: 'install', label: '写入 systemd 并启动服务' },
  { step: 'verify', label: '验证节点运行状态' }
] as const

export interface DeployProgressInfo {
  index: number
  total: number
  step: string
  label: string
  status: 'running' | 'done' | 'error'
  detail?: string
}

export interface DeployHooks {
  onProgress(p: DeployProgressInfo): void
  log(level: LogLevel, message: string): void
}

export interface DeployOutcome {
  info: ServerInfo
  material: DeployMaterial
  realityPrivateKey?: string
  coreVersion: string
}

export function makeSession(server: Pick<StoredServer, 'host' | 'port' | 'username' | 'authType' | 'secrets'>): SshSession {
  return new SshSession({
    host: server.host,
    port: server.port,
    username: server.username,
    authType: server.authType,
    secrets: server.secrets
  })
}

/** 校验部署参数，返回错误文案；合法时返回 null */
export function validateDeploySettings(s: DeploySettings): string | null {
  const p = s.protocols
  const enabled = (Object.keys(p) as (keyof typeof p)[]).filter((k) => p[k].enabled)
  if (enabled.length === 0) return '请至少启用一种代理协议'
  const portEntries: { name: string; port: number }[] = []
  if (p.vless.enabled) portEntries.push({ name: 'VLESS Reality', port: Number(p.vless.port) })
  if (p.vmess.enabled) portEntries.push({ name: 'VMess WS', port: Number(p.vmess.port) })
  if (p.trojan.enabled) portEntries.push({ name: 'Trojan', port: Number(p.trojan.port) })
  if (p.shadowsocks.enabled) portEntries.push({ name: 'Shadowsocks', port: Number(p.shadowsocks.port) })
  if (p.hysteria2.enabled) portEntries.push({ name: 'Hysteria2', port: Number(p.hysteria2.port) })
  for (const e of portEntries) {
    if (!Number.isInteger(e.port) || e.port < 1 || e.port > 65535) return `${e.name} 端口无效（应为 1–65535）`
  }
  const tcp: { name: string; port: number }[] = []
  if (p.vless.enabled) tcp.push({ name: 'VLESS Reality', port: p.vless.port })
  if (p.vmess.enabled) tcp.push({ name: 'VMess WS', port: p.vmess.port })
  if (p.trojan.enabled) tcp.push({ name: 'Trojan', port: p.trojan.port })
  if (p.shadowsocks.enabled) tcp.push({ name: 'Shadowsocks', port: p.shadowsocks.port })
  for (let i = 0; i < tcp.length; i++) {
    for (let j = i + 1; j < tcp.length; j++) {
      if (tcp[i].port === tcp[j].port) {
        return `TCP 端口 ${tcp[i].port} 冲突：${tcp[i].name} 与 ${tcp[j].name} 不能共用同一端口`
      }
    }
  }
  const udp: { name: string; port: number }[] = []
  if (p.shadowsocks.enabled) udp.push({ name: 'Shadowsocks', port: p.shadowsocks.port })
  if (p.hysteria2.enabled) udp.push({ name: 'Hysteria2', port: p.hysteria2.port })
  if (udp.length === 2 && udp[0].port === udp[1].port) {
    return `UDP 端口 ${udp[0].port} 冲突：Shadowsocks 与 Hysteria2 不能共用同一 UDP 端口`
  }
  if (p.vless.enabled && !/^[a-zA-Z0-9.-]+$/.test(p.vless.serverName || '')) return 'Reality 伪装域名格式无效'
  if (p.vmess.enabled && !/^\/[A-Za-z0-9_\-./]*$/.test(p.vmess.path || '')) return 'VMess WebSocket 路径需以 / 开头，且仅含字母数字与 _ - . /'
  if (p.trojan.enabled && !/^[a-zA-Z0-9.-]+$/.test(p.trojan.sni || '')) return 'Trojan SNI 域名格式无效'
  if (p.hysteria2.enabled && !/^[a-zA-Z0-9.-]+$/.test(p.hysteria2.sni || '')) return 'Hysteria2 SNI 域名格式无效'
  return null
}

/** 生成 / 复用部署凭据材料（重部署时保持节点链接不变） */
export async function prepareMaterial(
  existing: DeployMaterial | undefined,
  existingRealityKey: string | undefined,
  settings: DeploySettings,
  binary: string
): Promise<{ material: DeployMaterial; realityPrivateKey?: string }> {
  const p = settings.protocols
  const material: DeployMaterial = {}
  let realityPrivateKey: string | undefined

  if (p.vless.enabled) {
    let privateKey = existingRealityKey
    let publicKey = existing?.vless?.publicKey
    if (!privateKey || !publicKey) {
      const kp = await generateRealityKeypair(binary)
      privateKey = kp.privateKey
      publicKey = kp.publicKey
    }
    realityPrivateKey = privateKey
    material.vless = {
      uuid: existing?.vless?.uuid || (await generateUuid()),
      flow: p.vless.flow || 'xtls-rprx-vision',
      serverName: p.vless.serverName.trim() || 'www.apple.com',
      shortId: existing?.vless?.shortId || randomHex(4),
      publicKey: publicKey!
    }
  }
  if (p.vmess.enabled) {
    let path = (p.vmess.path || '/tianyao-ws').trim()
    if (!path.startsWith('/')) path = `/${path}`
    material.vmess = { uuid: existing?.vmess?.uuid || (await generateUuid()), path }
  }
  if (p.trojan.enabled) {
    material.trojan = {
      password: existing?.trojan?.password || randomToken(18),
      sni: p.trojan.sni.trim() || 'www.apple.com'
    }
  }
  if (p.shadowsocks.enabled) {
    const method = p.shadowsocks.method
    material.shadowsocks = {
      method,
      password:
        existing?.shadowsocks && existing.shadowsocks.method === method && existing.shadowsocks.password
          ? existing.shadowsocks.password
          : generateSsPassword(method)
    }
  }
  if (p.hysteria2.enabled) {
    material.hysteria2 = {
      password: existing?.hysteria2?.password || randomToken(18),
      sni: p.hysteria2.sni.trim() || 'www.apple.com'
    }
  }
  return { material, realityPrivateKey }
}

/** 解析远端系统信息 */
export async function inspectServer(session: SshSession): Promise<ServerInfo> {
  const cmd = [
    'echo "@@ARCH=$(uname -m 2>/dev/null)"',
    'echo "@@KERNEL=$(uname -r 2>/dev/null)"',
    'echo "@@OS=$(. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME" || uname -s)"',
    'echo "@@CORES=$(getconf _NPROCESSORS_ONLN 2>/dev/null || nproc 2>/dev/null || echo 1)"',
    'echo "@@CPU=$(grep -m1 \'model name\' /proc/cpuinfo 2>/dev/null | cut -d: -f2- | sed \'s/^ *//\')"',
    'echo "@@MEMTOTAL=$(awk \'/^MemTotal:/{print int($2/1024)}\' /proc/meminfo 2>/dev/null)"',
    'echo "@@MEMAVAIL=$(awk \'/^MemAvailable:/{print int($2/1024)}\' /proc/meminfo 2>/dev/null)"',
    'echo "@@DISKTOTAL=$(df -Pm / 2>/dev/null | awk \'NR==2{print $2}\')"',
    'echo "@@DISKUSED=$(df -Pm / 2>/dev/null | awk \'NR==2{print $3}\')"',
    'echo "@@UPTIME=$(cut -d. -f1 /proc/uptime 2>/dev/null)"',
    'echo "@@LOAD=$(cut -d\' \' -f1-3 /proc/loadavg 2>/dev/null)"',
    'echo "@@UID=$(id -u)"',
    `echo "@@SVC=$(systemctl is-active ${REMOTE_SERVICE} 2>/dev/null || true)"`,
    `echo "@@AV=$(${REMOTE_BIN} version 2>/dev/null | head -n 1 || true)"`
  ].join('\n')
  const r = await session.exec(cmd, { timeoutMs: 25_000 })
  if (r.code !== 0 && !r.stdout.includes('@@ARCH=')) {
    throw new Error(`读取服务器信息失败：${(r.stderr || r.stdout).trim().slice(0, 200)}`)
  }
  const kv: Record<string, string> = {}
  for (const line of r.stdout.split(/\r?\n/)) {
    const idx = line.indexOf('=')
    if (!line.startsWith('@@') || idx < 0) continue
    kv[line.slice(2, idx)] = line.slice(idx + 1).trim()
  }
  const num = (v?: string): number | undefined => {
    if (v === undefined || v === '') return undefined
    const n = Number(v)
    return Number.isFinite(n) ? n : undefined
  }
  const memTotal = num(kv.MEMTOTAL)
  const memAvail = num(kv.MEMAVAIL)
  const info: ServerInfo = {
    arch: kv.ARCH || undefined,
    kernel: kv.KERNEL || undefined,
    os: kv.OS || undefined,
    cpuCores: num(kv.CORES),
    cpuModel: kv.CPU || undefined,
    memTotalMb: memTotal,
    memUsedMb: memTotal !== undefined && memAvail !== undefined ? Math.max(0, memTotal - memAvail) : undefined,
    diskTotalMb: num(kv.DISKTOTAL),
    diskUsedMb: num(kv.DISKUSED),
    uptimeSec: num(kv.UPTIME),
    load: kv.LOAD ? kv.LOAD.split(/\s+/).map(Number).filter((n) => Number.isFinite(n)) : undefined,
    uid: num(kv.UID),
    serviceActive: (kv.SVC || '').trim() === 'active',
    coreVersion: kv.AV ? kv.AV.replace(/^sing-box version\s*/i, '').trim() : undefined,
    latencyMs: session.latencyMs,
    hostFingerprint: session.hostFingerprint || undefined
  }
  return info
}

/** 通过 SSH 一次性采集完整的系统详情（硬件、磁盘、网络、进程、服务等） */
export async function collectServerDetails(session: SshSession): Promise<ServerDetails> {
  const r = await session.exec(DETAILS_SCRIPT, { timeoutMs: 30_000 })
  const details = parseServerDetails(r.stdout, Date.now())
  if (!details.hostname && !details.osName && !details.kernel) {
    throw new Error(`读取服务器详细信息失败：${(r.stderr || r.stdout).trim().slice(0, 200) || '无输出'}`)
  }
  return details
}

/** 采集流量统计（开机累计，以及 vnstat 的今日 / 本月 / 累计）；失败时返回 undefined */
export async function collectServerTraffic(session: SshSession): Promise<LiveTraffic | undefined> {
  try {
    const r = await session.exec(TRAFFIC_SCRIPT, { timeoutMs: 15_000 })
    return trafficFromRaw(parseTraffic(r.stdout))
  } catch {
    return undefined
  }
}

export function normalizeLinuxArch(raw?: string): 'amd64' | 'arm64' | null {
  const v = (raw || '').toLowerCase()
  if (v === 'x86_64' || v === 'amd64' || v.includes('x86_64')) return 'amd64'
  if (v === 'aarch64' || v === 'arm64') return 'arm64'
  return null
}

/** 读取远端当前处于监听状态的 TCP / UDP 端口（优先 ss，回退 netstat） */
export async function inspectListeningPorts(session: SshSession): Promise<ListeningPorts> {
  try {
    const r = await session.exec(
      'ss -lntup 2>/dev/null || ss -lntu 2>/dev/null || netstat -lntup 2>/dev/null || netstat -lntu 2>/dev/null || true',
      { timeoutMs: 10_000 }
    )
    return parseListeningPorts(r.stdout)
  } catch {
    /* 端口探测失败时跳过冲突检查，由后续启动校验兜底 */
    return emptyListeningPorts()
  }
}

function buildInstallScript(opts: { tcp: number[]; udp: number[]; autoFirewall: boolean }): string {
  const tcpList = opts.tcp.join(' ')
  const udpList = opts.udp.join(' ')
  return `#!/bin/bash
set -euo pipefail
BASE=/tmp/tianyao-install
BIN=${REMOTE_BIN}
DIR=${REMOTE_DIR}
UNIT=/etc/systemd/system/${REMOTE_SERVICE}

if ! command -v systemctl >/dev/null 2>&1; then
  echo "TIANYAO_ERROR: 远程主机未找到 systemd（当前仅支持使用 systemd 的 Linux 发行版）" >&2
  exit 3
fi

mkdir -p "$DIR"
chmod 700 "$DIR"

if [ -f "$BASE/cert.pem" ] && [ -f "$BASE/key.pem" ]; then
  install -m 600 "$BASE/cert.pem" "$DIR/cert.pem"
  install -m 600 "$BASE/key.pem" "$DIR/key.pem"
fi

# 先校验新配置（此时证书已就位），再改动正在运行的配置
"$BASE/sing-box" check -c "$BASE/config.json"

install -m 755 "$BASE/sing-box" "$BIN.new"
mv -f "$BIN.new" "$BIN"

HAS_OLD=0
if [ -f "$DIR/config.json" ]; then
  cp -p "$DIR/config.json" "$DIR/config.json.bak"
  HAS_OLD=1
fi
install -m 600 "$BASE/config.json" "$DIR/config.json"

cat > "$UNIT" <<'UNIT_EOF'
[Unit]
Description=Tianyao Proxy Node (sing-box)
Documentation=https://github.com/tanghu55/tianyao
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=${REMOTE_BIN} run -c ${REMOTE_DIR}/config.json
Restart=always
RestartSec=3
LimitNOFILE=1048576

[Install]
WantedBy=multi-user.target
UNIT_EOF

systemctl daemon-reload
systemctl enable ${REMOTE_SERVICE} >/dev/null 2>&1 || true
systemctl restart ${REMOTE_SERVICE}

OK=0
for i in 1 2 3 4 5 6; do
  if systemctl is-active --quiet ${REMOTE_SERVICE}; then OK=1; break; fi
  sleep 1
done

if [ "$OK" != "1" ]; then
  echo "TIANYAO_ERROR: 服务启动失败，最近日志如下：" >&2
  journalctl -u ${REMOTE_SERVICE} -n 40 --no-pager -o cat >&2 || true
  if [ "$HAS_OLD" = "1" ] && [ -f "$DIR/config.json.bak" ]; then
    cp -p "$DIR/config.json.bak" "$DIR/config.json"
    systemctl restart ${REMOTE_SERVICE} >/dev/null 2>&1 || true
    echo "TIANYAO_INFO: 已回滚到上一份可用配置" >&2
  fi
  exit 1
fi

if [ "${opts.autoFirewall ? '1' : '0'}" = "1" ]; then
  if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
    for port in ${tcpList}; do ufw allow "$port/tcp" >/dev/null 2>&1 || true; done
    for port in ${udpList}; do ufw allow "$port/udp" >/dev/null 2>&1 || true; done
    echo "TIANYAO_INFO: 已通过 ufw 放行节点端口"
  fi
  if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
    for port in ${tcpList}; do firewall-cmd --permanent --add-port="$port/tcp" >/dev/null 2>&1 || true; done
    for port in ${udpList}; do firewall-cmd --permanent --add-port="$port/udp" >/dev/null 2>&1 || true; done
    firewall-cmd --reload >/dev/null 2>&1 || true
    echo "TIANYAO_INFO: 已通过 firewalld 放行节点端口"
  fi
fi

rm -rf "$BASE"
echo "TIANYAO_DEPLOY_OK $("$BIN" version | head -n 1)"
`
}

function tailOutput(r: { stdout: string; stderr: string }, max = 700): string {
  const text = [r.stderr, r.stdout]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n')
  return text.length > max ? text.slice(-max) : text
}

function sanitizeRemoteError(text: string, passwords: (string | undefined)[]): string {
  let out = text
  for (const p of passwords) {
    if (p && p.length >= 3) out = out.split(p).join('••••••')
  }
  out = out.replace(/\[sudo\][^\n]*/g, '').trim()
  if (/Sorry, try again|incorrect password|not in the sudoers/i.test(text)) {
    return 'sudo 授权失败：请确认 SSH 用户具有 root/sudo 权限，并在服务器设置中填写正确的 sudo 密码'
  }
  return out || '远程命令执行失败'
}

async function privilegedExec(session: SshSession, server: StoredServer, command: string, timeoutMs = 60_000) {
  const who = await session.exec('id -u', { timeoutMs: 10_000 })
  if (who.stdout.trim() === '0') {
    return session.exec(command, { timeoutMs })
  }
  const sudoPass = server.secrets.sudoPassword || server.secrets.password || ''
  if (!sudoPass) {
    throw new Error('当前 SSH 用户不是 root，请编辑服务器并填写 sudo 密码')
  }
  return session.exec(`sudo -S -p '' bash -c ${shellQuote(command)}`, { input: `${sudoPass}\n`, timeoutMs })
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

/** 通过 SSH 把节点部署到 VPS */
export async function deployToServer(
  server: StoredServer,
  settings: DeploySettings,
  hooks: DeployHooks
): Promise<DeployOutcome> {
  const invalid = validateDeploySettings(settings)
  if (invalid) throw new Error(invalid)
  const total = DEPLOY_STEPS.length
  let currentIndex = 0
  const runStep = async <T>(index: number, fn: () => Promise<T>): Promise<T> => {
    currentIndex = index
    const meta = DEPLOY_STEPS[index - 1]
    hooks.onProgress({ index, total, step: meta.step, label: meta.label, status: 'running' })
    try {
      const res = await fn()
      hooks.onProgress({ index, total, step: meta.step, label: meta.label, status: 'done' })
      return res
    } catch (e: any) {
      const detail = String(e?.message || e).slice(0, 500)
      hooks.onProgress({ index, total, step: meta.step, label: meta.label, status: 'error', detail })
      throw e
    }
  }

  if (!server.secrets.password && !server.secrets.privateKey) {
    throw new Error('该服务器尚未保存登录凭据，请先编辑服务器填写密码或私钥')
  }

  const session = makeSession(server)
  try {
    await runStep(1, async () => {
      hooks.log('info', `连接 ${server.username}@${server.host}:${server.port} …`)
      await session.connect()
      hooks.log('success', `SSH 已连接（${session.latencyMs ?? 0} ms）`)
    })

    const infoBefore = await runStep(2, async () => {
      const info = await inspectServer(session)
      hooks.log('info', `系统：${info.os || 'Linux'} · ${info.arch || '未知架构'} · ${info.cpuCores || '?'} 核 / ${info.memTotalMb || '?'} MB`)
      const linuxArch = normalizeLinuxArch(info.arch)
      if (!linuxArch) throw new Error(`不支持的服务器架构：${info.arch || '未知'}（仅支持 x86_64 / arm64）`)
      // 端口占用预检：避免与服务器上已有业务（nginx、其他代理等）冲突
      const want = collectPorts(settings)
      const busy = await inspectListeningPorts(session)
      const own = info.serviceActive && server.deploy ? collectPorts(server.deploy.settings) : { tcp: [] as number[], udp: [] as number[] }
      const ownsPort = (p: number, kind: 'tcp' | 'udp'): boolean =>
        kind === 'tcp' ? own.tcp.includes(p) || busy.ownTcp.has(p) : own.udp.includes(p) || busy.ownUdp.has(p)
      const conflicts = [
        ...want.tcp.filter((p) => busy.tcp.has(p) && !ownsPort(p, 'tcp')).map((p) => `TCP ${p}`),
        ...want.udp.filter((p) => busy.udp.has(p) && !ownsPort(p, 'udp')).map((p) => `UDP ${p}`)
      ]
      if (conflicts.length > 0) {
        throw new Error(`端口被占用：${conflicts.join('、')} 已被服务器上的其他服务监听。请在部署设置中更换端口后重试，服务器上现有服务不会受到影响。`)
      }
      hooks.log('info', `端口预检通过：TCP ${want.tcp.join(', ') || '—'} · UDP ${want.udp.join(', ') || '—'}`)
      return info
    })

    const linuxArch = normalizeLinuxArch(infoBefore.arch)!

    await runStep(3, async () => {
      const bin = await ensureLinuxCore(linuxArch, (m) => hooks.log('info', m))
      hooks.log('success', `服务端内核准备完成：${bin.split('/').pop()}`)
    })
    const linuxCorePath = await ensureLinuxCore(linuxArch)

    const configStep = await runStep(4, async () => {
      const prepared = await prepareMaterial(server.deploy?.material, server.secrets.realityPrivateKey, settings, getCoreBinary())
      let certPem = ''
      let keyPem = ''
      if (needsCertificate(settings)) {
        const tlsName = settings.protocols.hysteria2.enabled
          ? settings.protocols.hysteria2.sni
          : settings.protocols.trojan.sni
        const kp = await generateTlsKeypair(getCoreBinary(), tlsName || 'www.apple.com')
        certPem = kp.certPem
        keyPem = kp.keyPem
        hooks.log('info', `已签发自签 TLS 证书（${tlsName || 'www.apple.com'}，有效期 120 个月）`)
      }
      const config = buildServerConfig(settings, { ...prepared.material, realityPrivateKey: prepared.realityPrivateKey })
      const ports = collectPorts(settings)
      const script = buildInstallScript({ tcp: ports.tcp, udp: ports.udp, autoFirewall: settings.autoFirewall })
      hooks.log('info', `已生成配置：${(config.inbounds as any[]).map((i) => i.type).join(' / ')}`)
      return { material: prepared.material, realityPrivateKey: prepared.realityPrivateKey, certPem, keyPem, config, script, ports }
    })

    await runStep(5, async () => {
      const prep = await session.exec('rm -rf /tmp/tianyao-install && mkdir -p /tmp/tianyao-install && chmod 700 /tmp/tianyao-install', {
        timeoutMs: 15_000
      })
      if (prep.code !== 0) throw new Error(`创建临时目录失败：${tailOutput(prep, 200)}`)
      const base = '/tmp/tianyao-install'
      await session.upload(`${base}/sing-box`, readFileSync(linuxCorePath), 0o755)
      await session.upload(`${base}/config.json`, Buffer.from(JSON.stringify(configStep.config, null, 2), 'utf8'), 0o600)
      if (configStep.certPem) {
        await session.upload(`${base}/cert.pem`, Buffer.from(configStep.certPem, 'utf8'), 0o600)
        await session.upload(`${base}/key.pem`, Buffer.from(configStep.keyPem, 'utf8'), 0o600)
      }
      await session.upload(`${base}/install.sh`, Buffer.from(configStep.script, 'utf8'), 0o755)
      hooks.log('success', '内核、配置与安装脚本已上传')
    })

    await runStep(6, async () => {
      const isRoot = infoBefore.uid === 0
      const cmd = isRoot ? 'bash /tmp/tianyao-install/install.sh' : "sudo -S -p '' bash /tmp/tianyao-install/install.sh"
      const sudoPass = server.secrets.sudoPassword || server.secrets.password || ''
      hooks.log('info', isRoot ? '以 root 身份写入 systemd 服务…' : '通过 sudo 写入 systemd 服务…')
      const r = await session.exec(cmd, { input: isRoot ? undefined : `${sudoPass}\n`, timeoutMs: 150_000 })
      const out = tailOutput(r, 4000)
      if (out.trim()) hooks.log(r.code === 0 ? 'info' : 'error', out.trim())
      if (r.code !== 0 || !r.stdout.includes('TIANYAO_DEPLOY_OK')) {
        throw new Error(sanitizeRemoteError(tailOutput(r, 700), [sudoPass, server.secrets.password]))
      }
      hooks.log('success', `${REMOTE_SERVICE} 已启动并设为开机自启`)
    })

    const infoAfter = await runStep(7, async () => {
      const info = await inspectServer(session)
      if (!info.serviceActive) throw new Error('部署脚本执行完成，但服务未处于 active 状态')
      hooks.log('success', `节点已上线：${info.coreVersion || SING_BOX_VERSION} · 监听端口已就绪`)
      return info
    })

    return {
      info: infoAfter,
      material: configStep.material,
      realityPrivateKey: configStep.realityPrivateKey,
      coreVersion: infoAfter.coreVersion || SING_BOX_VERSION
    }
  } catch (e) {
    if (currentIndex === 0) throw e
    throw e
  } finally {
    session.end()
  }
}

/** 卸载远端节点服务并清理文件 */
export async function undeployRemote(server: StoredServer): Promise<void> {
  const session = makeSession(server)
  try {
    await session.connect()
    const cmd = [
      `systemctl disable --now ${REMOTE_SERVICE} >/dev/null 2>&1 || true`,
      `rm -f /etc/systemd/system/${REMOTE_SERVICE} ${REMOTE_BIN}`,
      `rm -rf ${REMOTE_DIR}`,
      'systemctl daemon-reload >/dev/null 2>&1 || true',
      'echo TIANYAO_UNDEPLOY_OK'
    ].join(' && ')
    const r = await privilegedExec(session, server, cmd, 40_000)
    if (r.code !== 0 || !r.stdout.includes('TIANYAO_UNDEPLOY_OK')) {
      throw new Error(sanitizeRemoteError(tailOutput(r, 300), [server.secrets.password, server.secrets.sudoPassword]))
    }
  } finally {
    session.end()
  }
}

/** 重启远端节点服务并返回最新状态 */
export async function restartRemote(server: StoredServer): Promise<ServerInfo> {
  const session = makeSession(server)
  try {
    await session.connect()
    const r = await privilegedExec(
      session,
      server,
      `systemctl restart ${REMOTE_SERVICE} && sleep 1 && systemctl is-active ${REMOTE_SERVICE}`,
      40_000
    )
    if (r.code !== 0 || !r.stdout.includes('active')) {
      const logs = await fetchRemoteLogsWithSession(session, 30)
      throw new Error(
        `${sanitizeRemoteError(tailOutput(r, 300), [server.secrets.password, server.secrets.sudoPassword])}${logs ? `\n${logs.slice(-500)}` : ''}`
      )
    }
    return await inspectServer(session)
  } finally {
    session.end()
  }
}

/** 去掉终端颜色 / 光标控制等 ANSI 转义序列，便于在界面中直接阅读 */
export function stripAnsi(input: string): string {
  return input
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '')
    .replace(/\r/g, '')
}

async function fetchRemoteLogsWithSession(session: SshSession, lines: number): Promise<string> {
  try {
    const r = await session.exec(`journalctl -u ${REMOTE_SERVICE} -n ${lines} --no-pager -o cat 2>&1 || true`, { timeoutMs: 20_000 })
    return stripAnsi(r.stdout).trim()
  } catch {
    return ''
  }
}

export async function fetchRemoteLogs(server: StoredServer, lines = 80): Promise<string> {
  const session = makeSession(server)
  try {
    await session.connect()
    return await fetchRemoteLogsWithSession(session, lines)
  } finally {
    session.end()
  }
}
