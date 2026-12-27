import { app } from 'electron'
import { verifyUpdateSignature } from './update-signature'
import { createHash } from 'node:crypto'
import { chmodSync, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { LogLevel, UpdateStatus } from '../../shared/types'
import { GITHUB_REPO, UPDATE_URL } from '../../shared/constants'
import { runProcess, sha256Hex } from './singbox'

export interface UpdaterHost {
  log(level: LogLevel, message: string): void
  emit(status: UpdateStatus): void
  quitForUpdate(): void
}

interface ReleaseAsset {
  name: string
  browser_download_url: string
  size: number
}

interface ReleaseInfo {
  version: string
  notes: string
  publishedAt: string
  htmlUrl: string
  assetName?: string
  assetUrl?: string
  assetSize?: number
  checksumsUrl?: string
}

function parseVersion(v: string): { parts: number[]; pre: string } {
  const clean = String(v || '').trim().replace(/^v/i, '')
  const [core, pre = ''] = clean.split('-', 2)
  const parts = core.split('.').map((n) => parseInt(n, 10) || 0)
  while (parts.length < 3) parts.push(0)
  return { parts, pre }
}

export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseVersion(latest)
  const b = parseVersion(current)
  for (let i = 0; i < 3; i++) {
    if (a.parts[i] !== b.parts[i]) return a.parts[i] > b.parts[i]
  }
  if (!a.pre && b.pre) return true
  if (a.pre && !b.pre) return false
  if (a.pre !== b.pre) return a.pre > b.pre
  return false
}

function archName(): string {
  return process.arch === 'x64' ? 'x64' : 'arm64'
}

function selectAsset(assets: ReleaseAsset[], version: string): { zip?: ReleaseAsset; sums?: ReleaseAsset } {
  const arch = archName()
  const otherArch = arch === 'arm64' ? 'x64' : 'arm64'
  const zips = assets.filter((a) => /\.zip$/i.test(a.name) && !/blockmap/i.test(a.name))
  const preferred =
    zips.find((a) => a.name === `Tianyao-${version}-${arch}.zip`) ||
    zips.find((a) => a.name.includes(`-${arch}`) && !a.name.includes(otherArch)) ||
    zips.find((a) => !a.name.includes(otherArch) && /mac|darwin|Tianyao/i.test(a.name))
  const sums = assets.find((a) => /^sha256sums\.txt$/i.test(a.name))
  return { zip: preferred, sums }
}

export class Updater {
  private host: UpdaterHost
  private status: UpdateStatus
  private release: ReleaseInfo | null = null
  private zipPath = ''
  private busy = false

  constructor(host: UpdaterHost) {
    this.host = host
    this.status = {
      phase: 'idle',
      currentVersion: app.getVersion(),
      canInstall: app.isPackaged || Boolean(process.env.TIANYAO_UPDATE_TARGET_APP)
    }
  }

  getStatus(): UpdateStatus {
    return { ...this.status }
  }

  private patch(patch: Partial<UpdateStatus>): UpdateStatus {
    this.status = { ...this.status, ...patch }
    this.host.emit(this.getStatus())
    return this.getStatus()
  }

  private feedUrl(): string {
    return process.env.TIANYAO_UPDATE_FEED || UPDATE_URL
  }

  private async fetchFeed(): Promise<any> {
    const feed = this.feedUrl()
    if (feed.startsWith('http://') || feed.startsWith('https://')) {
      let res: Response
      try {
        res = await fetch(feed, {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': `Tianyao/${this.status.currentVersion}`,
            'X-GitHub-Api-Version': '2022-11-28'
          },
          signal: AbortSignal.timeout(20_000)
        })
      } catch (e: any) {
        throw new Error(`无法连接更新服务：${e?.message || e}`)
      }
      if (res.status === 404) throw new Error('更新源暂未发布可用版本')
      if (res.status === 403 || res.status === 429) throw new Error('GitHub API 请求过于频繁，请稍后再试')
      if (!res.ok) throw new Error(`检查更新失败：HTTP ${res.status}`)
      return res.json()
    }
    // 本地文件源（用于开发/测试）
    const { readFileSync } = await import('node:fs')
    return JSON.parse(readFileSync(feed, 'utf8'))
  }

  async check(manual = false): Promise<UpdateStatus> {
    if (this.busy) return this.getStatus()
    if (this.status.phase === 'downloading' || this.status.phase === 'installing' || this.status.phase === 'ready') {
      return this.getStatus()
    }
    this.busy = true
    this.patch({ phase: 'checking', error: undefined })
    try {
      const data = await this.fetchFeed()
      const latestVersion = String(data.tag_name || data.version || '').replace(/^v/i, '')
      if (!latestVersion) throw new Error('更新源返回的数据格式无效')
      const assets: ReleaseAsset[] = Array.isArray(data.assets)
        ? data.assets.map((a: any) => ({ name: String(a.name), browser_download_url: String(a.browser_download_url), size: Number(a.size) || 0 }))
        : []
      const { zip, sums } = selectAsset(assets, latestVersion)
      const notes = String(data.body || '').trim()
      if (isNewerVersion(latestVersion, this.status.currentVersion)) {
        if (!zip) {
          this.release = null
          return this.patch({
            phase: 'error',
            latestVersion,
            releaseNotes: notes,
            publishedAt: data.published_at,
            htmlUrl: data.html_url,
            checkedAt: Date.now(),
            error: `发现 v${latestVersion}，但没有适用于 ${archName()} 架构的安装包`
          })
        }
        this.release = {
          version: latestVersion,
          notes,
          publishedAt: String(data.published_at || ''),
          htmlUrl: String(data.html_url || ''),
          assetName: zip.name,
          assetUrl: zip.browser_download_url,
          assetSize: zip.size,
          checksumsUrl: sums?.browser_download_url
        }
        this.host.log('info', `发现新版本 v${latestVersion}（当前 v${this.status.currentVersion}）`)
        return this.patch({
          phase: 'available',
          latestVersion,
          releaseNotes: notes,
          publishedAt: this.release.publishedAt,
          htmlUrl: this.release.htmlUrl,
          assetName: zip.name,
          assetSize: zip.size,
          transferred: 0,
          progress: 0,
          error: undefined,
          checkedAt: Date.now()
        })
      }
      this.release = null
      if (manual) this.host.log('info', `当前已是最新版本 v${this.status.currentVersion}`)
      return this.patch({
        phase: 'not-available',
        latestVersion,
        releaseNotes: notes,
        publishedAt: data.published_at,
        htmlUrl: data.html_url,
        checkedAt: Date.now(),
        error: undefined,
        assetName: undefined,
        assetSize: undefined,
        progress: 0,
        transferred: 0
      })
    } catch (e: any) {
      const msg = String(e?.message || e)
      this.host.log('warn', `检查更新失败：${msg}`)
      return this.patch({ phase: 'error', error: msg, checkedAt: Date.now() })
    } finally {
      this.busy = false
    }
  }

  async download(): Promise<UpdateStatus> {
    if (this.busy) return this.getStatus()
    if (!this.release?.assetUrl || !this.release.assetName) {
      return this.patch({ phase: 'error', error: '请先检查更新，再下载新版本' })
    }
    if (this.status.phase === 'ready' || this.status.phase === 'installing') return this.getStatus()
    this.busy = true
    const rel = this.release
    try {
      const dir = join(app.getPath('userData'), 'updates', rel.version)
      mkdirSync(dir, { recursive: true })
      const zipPath = join(dir, rel.assetName!)
      this.patch({ phase: 'downloading', progress: 0, transferred: 0, error: undefined })
      const res = await fetch(rel.assetUrl!, {
        headers: { 'User-Agent': `Tianyao/${this.status.currentVersion}` },
        redirect: 'follow',
        signal: AbortSignal.timeout(10 * 60_000)
      })
      if (!res.ok || !res.body) throw new Error(`下载失败：HTTP ${res.status}`)
      const total = Number(res.headers.get('content-length')) || rel.assetSize || 0
      const hash = createHash('sha256')
      let transferred = 0
      let lastEmit = 0
      const out = createWriteStream(zipPath)
      const reader = res.body.getReader()
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          const chunk = Buffer.from(value)
          hash.update(chunk)
          transferred += chunk.length
          if (!out.write(chunk)) {
            await new Promise<void>((r) => out.once('drain', () => r()))
          }
          const now = Date.now()
          if (now - lastEmit > 140) {
            lastEmit = now
            this.patch({
              transferred,
              assetSize: total || rel.assetSize,
              progress: total ? Math.min(99, Math.round((transferred / total) * 1000) / 10) : undefined
            })
          }
        }
      } finally {
        await new Promise<void>((r, j) => out.end((err?: Error | null) => (err ? j(err) : r())))
      }
      const actual = hash.digest('hex')
      // 校验 SHA-256（优先使用发布包中的 SHA256SUMS.txt）
      if (rel.checksumsUrl) {
        try {
          const sumsRes = await fetch(rel.checksumsUrl, {
            headers: { 'User-Agent': `Tianyao/${this.status.currentVersion}` },
            signal: AbortSignal.timeout(20_000)
          })
          if (sumsRes.ok) {
            const text = await sumsRes.text()
            const line = text.split(/\r?\n/).find((l) => l.toLowerCase().includes(rel.assetName!.toLowerCase()))
            const expected = line?.trim().split(/\s+/)[0]?.toLowerCase()
            if (expected && /^[a-f0-9]{64}$/.test(expected) && expected !== actual) {
              rmSync(zipPath, { force: true })
              throw new Error('安装包 SHA-256 校验失败，已删除下载文件')
            }
            if (expected) this.host.log('info', '安装包 SHA-256 校验通过')
          }
        } catch (e: any) {
          if (String(e?.message || '').includes('校验失败')) throw e
          this.host.log('warn', `无法获取校验文件，跳过哈希比对：${e?.message || e}`)
        }
      } else {
        this.host.log('warn', '发布包未附带 SHA256SUMS.txt，跳过哈希比对')
      }
      this.zipPath = zipPath
      this.host.log('success', `新版本 v${rel.version} 下载完成（${(transferred / 1024 / 1024).toFixed(1)} MB）`)
      return this.patch({
        phase: 'ready',
        progress: 100,
        transferred,
        assetSize: total || transferred,
        error: undefined
      })
    } catch (e: any) {
      const msg = String(e?.message || e)
      this.host.log('error', `下载更新失败：${msg}`)
      return this.patch({ phase: 'error', error: msg })
    } finally {
      this.busy = false
    }
  }

  private async stageApp(newApp: string, staging: string): Promise<void> {
    const local = await runProcess('ditto', [newApp, staging], { timeoutMs: 60_000 })
    if (local.code === 0) return
    // 目标目录无写入权限时尝试管理员授权
    this.host.log('info', '目标目录需要管理员权限，正在请求授权以放置更新…')
    const q = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`
    const r = await runProcess(
      'osascript',
      [
        '-e',
        'on run argv',
        '-e',
        'do shell script (item 1 of argv) with administrator privileges',
        '-e',
        'end run',
        `/usr/bin/ditto ${q(newApp)} ${q(staging)}`
      ],
      { timeoutMs: 120_000 }
    )
    if (r.code !== 0) {
      throw new Error('无法写入应用所在目录，请将「天耀」移动到「应用程序」文件夹后重试')
    }
  }

  async install(): Promise<void> {
    if (this.status.phase === 'installing') return
    if (this.status.phase !== 'ready' || !this.release || !this.zipPath || !existsSync(this.zipPath)) {
      throw new Error('更新包尚未准备好，请先下载更新')
    }
    if (!app.isPackaged && !process.env.TIANYAO_UPDATE_TARGET_APP) {
      throw new Error('开发模式下不支持自动安装更新，请使用打包后的应用')
    }
    const rel = this.release
    this.busy = true
    try {
      this.patch({ phase: 'installing', error: undefined })
      const workDir = join(dirname(this.zipPath), 'extracted')
      rmSync(workDir, { recursive: true, force: true })
      mkdirSync(workDir, { recursive: true })
      const unzip = await runProcess('ditto', ['-x', '-k', this.zipPath, workDir], { timeoutMs: 90_000 })
      if (unzip.code !== 0) throw new Error(`解压更新包失败：${(unzip.stderr || '').slice(0, 200)}`)
      const entries = readdirSync(workDir)
      const appName = entries.find((n) => n.endsWith('.app'))
      if (!appName) throw new Error('更新包中未找到 .app 应用')
      const newApp = join(workDir, appName)
      const plist = await runProcess('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(newApp, 'Contents', 'Info.plist')], {
        timeoutMs: 10_000
      })
      const foundVersion = plist.stdout.trim()
      if (plist.code !== 0 || foundVersion !== rel.version) {
        throw new Error(`更新包版本校验失败（期望 ${rel.version}，实际 ${foundVersion || '未知'}）`)
      }
      const targetApp = process.env.TIANYAO_UPDATE_TARGET_APP
        ? resolve(process.env.TIANYAO_UPDATE_TARGET_APP)
        : resolve(process.execPath, '../../..')
      if (!existsSync(targetApp)) throw new Error('未找到当前应用所在位置，无法安装更新')
      await verifyUpdateSignature(targetApp, newApp)
      this.host.log('info', '更新应用的签名和证书校验通过')
      const targetDir = dirname(targetApp)
      const staging = join(targetDir, `.${appName}.update-${Date.now()}`)
      await this.stageApp(newApp, staging)

      const logDir = join(app.getPath('userData'), 'updates')
      mkdirSync(logDir, { recursive: true })
      const installLog = join(logDir, 'install.log')
      const tmpRoot = process.env.TIANYAO_UPDATE_TMPDIR || '/tmp'
      const scriptPath = join(tmpRoot, `tianyao-update-${Date.now()}.sh`)
      const script = `#!/bin/bash
LOG=${JSON.stringify(installLog)}
exec >> "$LOG" 2>&1
echo "=== $(date '+%Y-%m-%d %H:%M:%S') install v${rel.version} ==="
PID="$1"; TARGET="$2"; STAGED="$3"
for i in $(seq 1 160); do
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  sleep 0.25
done
sleep 1
BACKUP="\${TARGET}.old-$(date +%s)"
if [ ! -d "$STAGED" ]; then echo "staged app missing: $STAGED"; exit 1; fi
if mv "$TARGET" "$BACKUP"; then
  if mv "$STAGED" "$TARGET"; then
    rm -rf "$BACKUP"
    echo "updated to v${rel.version}, relaunching"
    open "$TARGET"
    exit 0
  else
    echo "failed to move staged app, rolling back"
    mv "$BACKUP" "$TARGET"
    open "$TARGET"
    exit 1
  fi
else
  echo "failed to backup old app"
  open "$TARGET"
  exit 1
fi
`
      writeFileSync(scriptPath, script, { mode: 0o755 })
      chmodSync(scriptPath, 0o755)
      const { spawn } = await import('node:child_process')
      const child = spawn('/bin/bash', [scriptPath, String(process.pid), targetApp, staging], {
        detached: true,
        stdio: 'ignore'
      })
      child.unref()
      this.host.log('info', `正在安装 v${rel.version}，应用即将重启…`)
      setTimeout(() => {
        try {
          this.host.quitForUpdate()
        } catch {
          app.exit(0)
        }
      }, 650)
    } catch (e: any) {
      this.busy = false
      const msg = String(e?.message || e)
      this.host.log('error', `安装更新失败：${msg}`)
      this.patch({ phase: 'error', error: msg })
      throw new Error(msg)
    }
  }
}

export { GITHUB_REPO, sha256Hex }
