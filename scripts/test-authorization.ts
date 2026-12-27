import { spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AUTH_SCRIPT, MacAuthorization } from '../src/main/services/mac-authorization'
import { getFreePort } from '../src/main/services/singbox'
import type { ProxyNode } from '../src/shared/types'
import { ProxyRuntime } from '../src/main/services/proxy'

type Check = (value: unknown, description: string) => void

export async function testAuthorization(tmp: string, ok: Check, bin: string): Promise<void> {
  // Run the real JXA message loop, replacing the privileged call with a harmless local command.
  const script = AUTH_SCRIPT.replace('administratorPrivileges: true', 'administratorPrivileges: false')
  if (script.includes('administratorPrivileges: true') || !script.includes('administratorPrivileges: false')) {
    throw new Error('授权测试仅允许普通用户权限')
  }
  const session = new MacAuthorization()
  let launches = 0
  session['launch'] = commands => {
    launches++
    return spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, ...commands])
  }
  try {
    const pair = ['echo on', 'echo off'] as const
    await session.run(pair, 0)
    const deadline = session['expiresAt']
    await session.run(pair, 1)
    await session.run(pair, 0)
    ok(launches === 1 && deadline === session['expiresAt'], '开关复用同一脚本，连续操作不延长授权窗口')
    session['expiresAt'] = Date.now() - 1
    await session.run(pair, 0)
    ok(launches === 2, '授权窗口到期后重建脚本')
    const failed = await session.run(['exit 3', 'echo off'], 0).then(() => false, () => true)
    ok(failed && launches === 3 && !session['child'], '指令变化时更换脚本，失败后释放会话')
  } finally {
    session.close()
  }

  const runtime = new ProxyRuntime({
    dataDir: tmp, coreBinary: () => '', log: () => {}, onStatusChanged: () => {}, emitStats: () => {}
  }, { mode: 'rule', port: 7890 })
  runtime['status'].running = true
  const backup = join(tmp, 'runtime', 'system-proxy-backup.json')
  const initial = { webproxy: 'localhost:4321', securewebproxy: '', socksfirewallproxy: '' }
  let current: Record<string, string> = { ...initial }
  let writes = 0
  let auth = 0
  let deny = false
  let partial = false
  runtime['networkSetup'] = async ([flag, , server, port]) => {
    if (flag === '-listallnetworkservices') return "Header\nOffice's Wi-Fi\n*Inactive"
    const key = flag.slice(4).replace(/state$/, '')
    if (flag.startsWith('-get')) {
      const [host, value] = current[key].split(':')
      return 'Enabled: ' + (host ? 'Yes' : 'No') + '\nServer: ' + host + '\nPort: ' + (value || 0)
    }
    writes++
    if (partial && key === 'securewebproxy' && port) throw new Error('denied')
    if (!deny) current[key] = port ? server + ':' + port : ''
    return ''
  }
  runtime['proxyAuthorization'].run = async (commands, op) => {
    auth++
    ok(commands[op].includes('/usr/sbin/networksetup') && !commands[op].includes('tun-run'), '系统代理授权范围独立')
    if (partial) throw new Error('User canceled (-128)')
    current = op ? { ...initial } : Object.fromEntries(Object.keys(initial).map(k => [k, '127.0.0.1:7890']))
  }
  await runtime.setSystemProxy(true)
  await runtime.setSystemProxy(true)
  ok(writes === 3 && auth === 0 && existsSync(backup), '普通权限生效后不弹窗，不重复写入')
  await runtime.setSystemProxy(false)
  const restored = () => JSON.stringify(initial) === JSON.stringify(current)
  ok(restored() && auth === 0 && !existsSync(backup), '直接还原原有代理和关闭状态')
  deny = true
  await runtime.setSystemProxy(true)
  await runtime.setSystemProxy(false)
  ok(restored() && auth === 2, '系统忽略设置时回读并请求授权')
  deny = false
  partial = true
  const error = await runtime.setSystemProxy(true).then(() => '', e => e.message)
  ok(error.includes('取消') && restored() && !existsSync(backup), '部分写入后取消授权，自动恢复已变更项')
  partial = false
  await Promise.all([runtime.setSystemProxy(true), runtime.setSystemProxy(false)])
  ok(restored() && !runtime.getStatus().systemProxyActive && !existsSync(backup), '快速开关按顺序执行，不遗留代理')
  await runtime.shutdown()

  // Exercise the wrapper using only a loopback API in place of the privileged TUN core.
  const fake = join(tmp, 'loopback.cjs')
  writeFileSync(fake, `#!${process.execPath}
const config = JSON.parse(require('node:fs').readFileSync(process.argv[4]))
const [host, port] = config.experimental.clash_api.external_controller.split(':')
if (host !== '127.0.0.1' || !config.inbounds.some(i => i.type === 'tun')) process.exit(2)
require('node:http').createServer((req, res) => {
  res.end(JSON.stringify({ version: 'test', connections: [] }))
}).listen(+port, host)
`, { mode: 0o700 })
  const port = await getFreePort()
  const node: ProxyNode = {
    id: 'first', name: '本地测试', protocol: 'trojan', host: '127.0.0.1', port: 1,
    link: 'trojan://test@127.0.0.1:1#local', source: 'imported', createdAt: Date.now()
  }
  const tun = new ProxyRuntime({
    dataDir: tmp, coreBinary: () => bin, log: () => {}, onStatusChanged: () => {}, emitStats: () => {}
  }, { mode: 'rule', port })
  tun.nodeLookup = id => ({ ...node, id })
  tun.testLatency = async () => null
  tun['networkSetup'] = runtime['networkSetup']
  tun['proxyAuthorization'].run = async () => { throw new Error('测试不应请求管理员权限') }
  let starts = 0
  tun['tunAuthorization']['launch'] = ([cmd]) => {
    const safe = cmd.replace(bin, fake)
    if (safe === cmd || safe.includes('networksetup') || safe.includes(bin) || process.getuid?.() === 0) {
      throw new Error('测试仅允许普通权限运行模拟内核')
    }
    starts++
    return spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, safe, 'exit 1'])
  }
  try {
    await tun.connect(node)
    await tun.setTunMode(true)
    await tun.setTunMode(false)
    ok(!existsSync(join(tmp, 'runtime', 'tun-run')) && tun.getStatus().port === port, '关闭 TUN 后清理守护进程并恢复本地端口')
    await tun.setTunMode(true)
    const pid = tun['tunAuthorization']['child']?.pid
    await tun.connect({ ...node, id: 'second', link: 'trojan://test@127.0.0.1:2#other' })
    await tun.restart('global')
    const status = tun.getStatus()
    ok(status.tunActive && status.nodeId === 'second' && status.mode === 'global', 'TUN 运行时切换节点和模式均可重载')
    ok(starts === 1 && pid && tun['tunAuthorization']['child']?.pid === pid, '重复启动 TUN 和重载节点只使用一个授权脚本')
    await tun.setSystemProxy(true)
    ok(tun.getStatus().systemProxyActive && !tun.getStatus().tunActive, '切回系统代理时自动关闭 TUN')
  } finally {
    await tun.shutdown()
  }
  ok(restored() && !tun['tunAuthorization']['child'], '退出应用时还原代理并关闭授权会话')
}
