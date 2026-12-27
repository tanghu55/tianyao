import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createServer as httpServer } from 'node:http'
import { createServer, createConnection, type Socket } from 'node:net'
import { join } from 'node:path'
import { getFreePort, runProcess } from '../src/main/services/singbox'
import { ProxyRuntime } from '../src/main/services/proxy'
import type { ProxyNode } from '../src/shared/types'

type Check = (value: unknown, description: string) => void

export async function testAuthorization(tmp: string, ok: Check, bin: string): Promise<void> {
  const native = join(tmp, 'native-tests')
  const swift = spawnSync('xcrun', ['swiftc', 'native/network/Proxy.swift', 'native/network/Tunnel.swift',
    'native/network/Tests.swift', '-o', native], { encoding: 'utf8' })
  if (swift.status !== 0) throw new Error(swift.stderr)
  const result = spawnSync(native, [], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(result.stderr)
  const config = JSON.parse(result.stdout)
  ok(config.inbounds.length === 1 && config.inbounds[0].type === 'tun' && !config.experimental, '原生服务仅启动虚拟网卡，无管理接口')
  ok(config.outbounds.length === 1 && config.outbounds[0].server === '127.0.0.1', 'TUN 仅转发到本机')
  const validation = await runProcess(bin, ['check', '-c', 'stdin'], { input: result.stdout })
  ok(validation.code === 0, '内置 sing-box 校验原生服务配置 ' + validation.stderr)

  // Real local cores and socket protocol. No administrator dialog or network changes.
  const port = await getFreePort()
  const node: ProxyNode = {
    id: 'first', name: '本地测试', protocol: 'trojan', host: '127.0.0.1', port: 1,
    link: 'trojan://test@127.0.0.1:1#local', source: 'imported', createdAt: Date.now()
  }
  const runtime = new ProxyRuntime({
    dataDir: tmp, coreBinary: () => bin, log: () => {}, onStatusChanged: () => {}, emitStats: () => {}
  }, { mode: 'rule', port })
  runtime.nodeLookup = id => ({ ...node, id })
  runtime.testLatency = async () => null
  const requests: string[] = []
  let refuse = false
  let peer: Socket | undefined
  const socketPath = join(tmp, 'control')
  const service = createServer(client => {
    peer = client
    client.on('data', data => {
      const line = data.toString().trim()
      requests.push(line)
      client.write(refuse ? 'error 模拟虚拟网卡启动失败\n' : 'ok\n')
    })
  })
  await new Promise<void>(resolve => service.listen(socketPath, resolve))
  runtime['network']['connect'] = () => createConnection(socketPath)
  const local = httpServer((_, res) => res.end('ok'))
  const webPort = await getFreePort()
  await new Promise<void>(resolve => local.listen(webPort, '127.0.0.1', resolve))
  let relay: ReturnType<typeof spawn> | undefined
  try {
    await runtime.connect(node)
    const core = () => JSON.parse(readFileSync(join(tmp, 'runtime', 'client.json'), 'utf8'))
    ok(!core().inbounds.some((i: any) => i.type === 'tun'), '普通内核永不创建虚拟网卡')
    await runtime.setSystemProxy(true)
    await runtime.setSystemProxy(true)
    await runtime.connect({ ...node, id: 'second' })
    ok(requests.length === 1 && requests[0] === 'proxy ' + port, '系统代理重复开启和切换节点不重新申请')
    await runtime.setTunMode(true)
    const [, relayPort, key] = requests[1].split(' ')
    ok(runtime.getStatus().tunActive && !runtime.getStatus().systemProxyActive, 'TUN 与系统代理互斥')
    ok(/^tun \d+ [a-f0-9]{32}$/.test(requests[1]), '仅将本机转发参数交给系统服务')
    await runtime.connect({ ...node, id: 'third' })
    await runtime.restart('direct')
    ok(runtime.getStatus().nodeId === 'third' && runtime.getStatus().mode === 'direct', 'TUN 下切换节点和路由模式')
    ok(requests.length === 2 && core().inbounds[1].listen_port === +relayPort, '切节点和模式时不重启 TUN')
    // Stand in for the utun device with a loopback-only HTTP listener.
    const ingress = await getFreePort()
    config.inbounds = [{ type: 'mixed', listen: '127.0.0.1', listen_port: ingress }]
    config.outbounds[0].server_port = +relayPort
    config.outbounds[0].password = key
    relay = spawn(bin, ['run', '-c', 'stdin'], { stdio: ['pipe', 'ignore', 'ignore'] })
    relay.stdin!.end(JSON.stringify(config))
    const response = await runProcess('/usr/bin/curl', ['-sS', '--retry', '2', '--retry-connrefused', '--noproxy', '',
      '-x', 'http://127.0.0.1:' + ingress, 'http://127.0.0.1:' + webPort], { timeoutMs: 6000 })
    ok(response.stdout === 'ok', '真实双内核通过认证 SOCKS 完成本机请求 ' + (response.code ? response.stderr : ''))
    relay.kill()
    await Promise.all([runtime.setTunMode(false), runtime.setSystemProxy(true), runtime.setSystemProxy(false)])
    ok(requests.slice(-3).join(',') === 'off,proxy ' + port + ',off', '连续开关按顺序执行')
    refuse = true
    const failure = await runtime.setTunMode(true).then(() => '', e => e.message)
    ok(failure.includes('模拟虚拟网卡启动失败'), '保留网卡启动错误')
    ok(!runtime.getStatus().tunActive && runtime.getStatus().running && runtime.getStatus().port === port, 'TUN 失败后本地连接继续工作')
    refuse = false
    await runtime.setTunMode(true)
    peer!.destroy()
    await new Promise(resolve => setTimeout(resolve, 100))
    ok(!runtime.getStatus().tunActive && runtime.getStatus().running, '服务断开时更新状态')
    await runtime.setTunMode(true)
    await runtime.disconnect()
    ok(requests.at(-1) === 'off' && !runtime.getStatus().running, '断开连接还原网络')
    await runtime.connect(node)
    await runtime.setSystemProxy(true)
    await runtime.shutdown()
    ok(requests.at(-1) === 'off', '退出时通知服务恢复代理')

    const path = join(tmp, 'runtime', 'system-proxy-backup.json')
    const off = { enabled: false, server: '', port: 0 }
    writeFileSync(path, JSON.stringify({ services: [{ name: 'Test', web: off, secure: off, socks: off }] }))
    let writes = 0
    runtime['networkSetup'] = async args => {
      if (args[0].startsWith('-set')) writes++
      return 'Enabled: ' + (writes === 3 ? 'No' : 'Yes')
    }
    await runtime.recoverSystemProxyOnStartup()
    ok(writes === 3 && !existsSync(path), '旧版备份还原成功后清理')
  } finally {
    relay?.kill()
    await runtime.shutdown()
    service.close()
    local.close()
  }
}
