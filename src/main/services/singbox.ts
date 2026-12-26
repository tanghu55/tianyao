import { app } from 'electron'
import { spawn } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SING_BOX_DIGESTS, SING_BOX_VERSION } from '../../shared/constants'
import type { SsMethod } from '../../shared/types'

export interface RunResult {
  code: number
  stdout: string
  stderr: string
}

export function runProcess(
  file: string,
  args: string[],
  opts: { timeoutMs?: number; input?: string; env?: NodeJS.ProcessEnv; cwd?: string } = {}
): Promise<RunResult> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(file, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: opts.env ?? process.env,
        cwd: opts.cwd
      })
    } catch (e: any) {
      resolve({ code: -1, stdout: '', stderr: String(e?.message || e) })
      return
    }
    const finish = (code: number): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve({ code, stdout, stderr })
    }
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          try {
            child.kill('SIGKILL')
          } catch {
            /* ignore */
          }
          stderr += `\n[超时 ${Math.round((opts.timeoutMs || 0) / 1000)}s]`
          finish(-2)
        }, opts.timeoutMs)
      : undefined
    child.stdout?.on('data', (d) => {
      stdout += d.toString()
      if (stdout.length > 2_000_000) stdout = stdout.slice(-1_000_000)
    })
    child.stderr?.on('data', (d) => {
      stderr += d.toString()
      if (stderr.length > 2_000_000) stderr = stderr.slice(-1_000_000)
    })
    child.on('error', (err) => {
      stderr += String(err?.message || err)
      finish(-1)
    })
    child.on('close', (code) => finish(code ?? -1))
    try {
      if (opts.input) child.stdin?.write(opts.input)
      child.stdin?.end()
    } catch {
      /* ignore */
    }
  })
}

function archFolder(arch: NodeJS.Architecture = process.arch): 'arm64' | 'amd64' {
  return arch === 'x64' ? 'amd64' : 'arm64'
}

/** 本机 sing-box 内核路径（打包后位于 Resources/bin，开发时位于 resources/bin） */
export function getCoreBinary(): string {
  const name = `sing-box-darwin-${archFolder()}`
  const candidates = [
    process.resourcesPath ? join(process.resourcesPath, 'bin', name) : '',
    join(app.getAppPath(), 'resources', 'bin', name),
    join(app.getPath('userData'), 'cores', name)
  ].filter(Boolean)
  for (const c of candidates) {
    if (existsSync(c)) return c
  }
  return candidates[candidates.length - 1]
}

export function getTrayDir(): string {
  const candidates = [
    process.resourcesPath ? join(process.resourcesPath, 'tray') : '',
    join(app.getAppPath(), 'resources', 'tray')
  ].filter(Boolean)
  for (const c of candidates) {
    if (existsSync(join(c, 'trayTemplate.png'))) return c
  }
  return candidates[0]
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}

export function coresCacheDir(): string {
  const dir = join(app.getPath('userData'), 'cores')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** 下载并缓存远端 Linux 版 sing-box（校验 GitHub 发布的 SHA-256） */
export async function ensureLinuxCore(arch: 'amd64' | 'arm64', log?: (msg: string) => void): Promise<string> {
  const key = `linux-${arch}`
  const binPath = join(coresCacheDir(), `sing-box-${SING_BOX_VERSION}-${key}`)
  if (existsSync(binPath) && statSync(binPath).size > 5_000_000) return binPath

  const asset = `sing-box-${SING_BOX_VERSION}-${key}.tar.gz`
  const url = `https://github.com/SagerNet/sing-box/releases/download/v${SING_BOX_VERSION}/${asset}`
  log?.(`下载服务端内核 ${asset}…`)
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(90_000) })
  if (!res.ok) throw new Error(`下载内核失败：HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  const expected = SING_BOX_DIGESTS[key]
  const actual = sha256Hex(buf)
  if (expected && actual !== expected) {
    throw new Error(`内核校验失败（SHA-256 不匹配）：${actual.slice(0, 16)}…`)
  }
  const work = mkdtempSync(join(tmpdir(), 'tianyao-core-'))
  try {
    const archive = join(work, asset)
    writeFileSync(archive, buf)
    const tar = await runProcess('tar', ['-xzf', archive, '-C', work], { timeoutMs: 30_000 })
    if (tar.code !== 0) throw new Error(`解压内核失败：${tar.stderr.slice(0, 200)}`)
    const dirs = readdirSync(work, { withFileTypes: true }).filter((d) => d.isDirectory())
    let found = ''
    for (const d of dirs) {
      const p = join(work, d.name, 'sing-box')
      if (existsSync(p)) {
        found = p
        break
      }
    }
    if (!found) throw new Error('内核压缩包中未找到 sing-box 可执行文件')
    const tmpDest = `${binPath}.downloading`
    writeFileSync(tmpDest, readFileSync(found))
    chmodSync(tmpDest, 0o755)
    renameSync(tmpDest, binPath)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  if (process.platform === 'linux') {
    const ver = await runProcess(binPath, ['version'], { timeoutMs: 10_000 })
    if (ver.code !== 0) throw new Error('下载的内核无法运行')
    log?.(`服务端内核就绪：${ver.stdout.split('\n')[0]}`)
  } else {
    // 非 Linux 宿主机无法直接执行目标内核，以 SHA-256 校验与解压结果为准
    log?.(`服务端内核已就绪（linux-${arch}，SHA-256 校验通过）`)
  }
  return binPath
}

export async function checkCoreConfig(binary: string, config: unknown, workDir?: string): Promise<{ ok: boolean; error?: string }> {
  const dir = workDir || mkdtempSync(join(tmpdir(), 'tianyao-check-'))
  const file = join(dir, `check-${randomBytes(4).toString('hex')}.json`)
  writeFileSync(file, JSON.stringify(config, null, 2))
  const r = await runProcess(binary, ['check', '-c', file], { timeoutMs: 15_000 })
  try {
    rmSync(file, { force: true })
  } catch {
    /* ignore */
  }
  if (r.code === 0) return { ok: true }
  const msg = (r.stderr || r.stdout || '配置校验失败').trim()
  return { ok: false, error: msg.slice(0, 1200) }
}

export async function generateUuid(): Promise<string> {
  return randomUUID()
}

export function randomToken(bytes = 18): string {
  return randomBytes(bytes).toString('base64url')
}

export function randomHex(bytes = 4): string {
  return randomBytes(bytes).toString('hex')
}

export function generateSsPassword(method: SsMethod | string): string {
  const len = method.includes('aes-128') ? 16 : 32
  return randomBytes(len).toString('base64')
}

export async function generateRealityKeypair(binary: string): Promise<{ privateKey: string; publicKey: string }> {
  const r = await runProcess(binary, ['generate', 'reality-keypair'], { timeoutMs: 10_000 })
  if (r.code !== 0) throw new Error(`生成 Reality 密钥失败：${r.stderr.slice(0, 200)}`)
  const priv = r.stdout.match(/PrivateKey:\s*(\S+)/)?.[1]
  const pub = r.stdout.match(/PublicKey:\s*(\S+)/)?.[1]
  if (!priv || !pub) throw new Error('无法解析 Reality 密钥输出')
  return { privateKey: priv, publicKey: pub }
}

export async function generateTlsKeypair(
  binary: string,
  serverName: string
): Promise<{ certPem: string; keyPem: string }> {
  const safeName = /^[a-zA-Z0-9.-]+$/.test(serverName) ? serverName : 'www.apple.com'
  const r = await runProcess(binary, ['generate', 'tls-keypair', safeName, '-m', '120'], { timeoutMs: 15_000 })
  if (r.code !== 0) throw new Error(`生成自签证书失败：${r.stderr.slice(0, 200)}`)
  const certPem = r.stdout.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/)?.[0]
  const keyPem = r.stdout.match(/-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/)?.[0]
  if (!certPem || !keyPem) throw new Error('无法解析自签证书输出')
  return { certPem: certPem + '\n', keyPem: keyPem + '\n' }
}

export async function getCoreVersion(binary: string): Promise<string> {
  try {
    const r = await runProcess(binary, ['version'], { timeoutMs: 8000 })
    return r.stdout.split('\n')[0]?.trim() || 'unknown'
  } catch {
    return 'unknown'
  }
}

/** 检查本机 TCP 端口是否空闲 */
export function isPortFree(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = createServer()
    srv.unref()
    srv.once('error', () => resolve(false))
    srv.listen(port, host, () => {
      srv.close(() => resolve(true))
    })
  })
}

export function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

export async function waitForClashApi(
  port: number,
  secret: string,
  isAlive: () => boolean,
  timeoutMs = 8000
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isAlive()) return false
    try {
      const res = await fetch(`http://127.0.0.1:${port}/version`, {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(800)
      })
      if (res.ok) return true
    } catch {
      /* not ready */
    }
    await new Promise((r) => setTimeout(r, 120))
  }
  return false
}

export async function clashRequest<T = any>(
  port: number,
  secret: string,
  path: string,
  method = 'GET',
  timeoutMs = 8000
): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(timeoutMs)
  })
  const text = await res.text()
  if (!res.ok) {
    let msg = text
    try {
      msg = JSON.parse(text)?.message || text
    } catch {
      /* keep */
    }
    throw new Error(msg || `HTTP ${res.status}`)
  }
  try {
    return JSON.parse(text) as T
  } catch {
    return text as unknown as T
  }
}
