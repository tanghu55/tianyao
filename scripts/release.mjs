#!/usr/bin/env node
/**
 * 天耀 Tianyao · 发布脚本
 *
 *   bump version → 构建 → 打包 macOS 安装包 → 生成 SHA256SUMS →（可选）提交、打标签、推送并创建 GitHub Release
 *
 * 用法：
 *   node scripts/release.mjs <version> [options]
 *
 * 参数：
 *   <version>               目标版本号，如 1.0.1
 *   --notes <text>          更新说明（纯文本 / Markdown）
 *   --notes-file <path>     从文件读取更新说明
 *   --arch arm64|both       打包架构，默认 both（arm64 + x64）
 *   --skip-build            跳过 electron-vite build（仅重新打包）
 *   --skip-package          跳过 electron-builder（复用 release/ 中已有产物）
 *   --draft                 GitHub Release 以草稿创建
 *   --publish               提交版本号变更、推送并创建 GitHub Release（不传则只在本地构建）
 *   --allow-existing        允许覆盖已存在的同名 Release 资源
 *
 * 环境变量：
 *   GITHUB_REPO             默认 tanghu55/tianyao（可通过 --repo owner/name 覆盖）
 */
import { execFileSync, execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)

const argv = process.argv.slice(2)
const version = argv.find((a) => !a.startsWith('--') && /^\d+\.\d+\.\d+/.test(a))
const flag = (name, hasValue = false) => {
  const i = argv.indexOf(name)
  if (i < 0) return null
  return hasValue ? argv[i + 1] || null : true
}

if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('用法: node scripts/release.mjs <version> [--notes "…" | --notes-file path] [--arch arm64|both] [--draft] [--publish]')
  process.exit(1)
}

const repo = flag('--repo', true) || process.env.GITHUB_REPO || 'tanghu55/tianyao'
const archMode = flag('--arch', true) || 'both'
const skipBuild = Boolean(flag('--skip-build'))
const skipPackage = Boolean(flag('--skip-package'))
const draft = Boolean(flag('--draft'))
const publish = Boolean(flag('--publish'))
const allowExisting = Boolean(flag('--allow-existing'))
const notesArg = flag('--notes', true)
const notesFileArg = flag('--notes-file', true)
const tag = `v${version}`

const run = (cmd, args, opts = {}) => {
  console.log(`\n$ ${cmd} ${args.join(' ')}`)
  return execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts })
}
const runOut = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', cwd: root }).trim()
const TAG_EXISTS = () => {
  try {
    runOut('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`])
    return true
  } catch {
    return false
  }
}
// 注意：不能用 trim 后的输出解析 porcelain（首行状态码前的空格会被吃掉）
const VERSION_FILES = new Set(['package.json', 'package-lock.json'])
const porcelainChanges = () =>
  execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8', cwd: root })
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => line.slice(3).replace(/^"|"$/g, '').split(' -> ').pop())

// 发布前：除版本号文件外工作区必须干净（版本号文件允许由中断的发布重跑时残留），且标签未被占用
if (publish) {
  try {
    runOut('git', ['rev-parse', '--is-inside-work-tree'])
  } catch {
    console.error('当前目录不是 Git 仓库，无法发布。请先 git init 并关联 origin。')
    process.exit(1)
  }
  try {
    runOut('git', ['remote', 'get-url', 'origin'])
  } catch {
    console.error('未配置 git remote origin，无法推送。')
    process.exit(1)
  }
  const dirtyBefore = porcelainChanges()
  const unexpectedBefore = dirtyBefore.filter((f) => !VERSION_FILES.has(f))
  if (unexpectedBefore.length > 0) {
    console.error('发布前工作区存在未提交的改动，请先提交或清理：\n  ' + unexpectedBefore.join('\n  '))
    process.exit(1)
  }
  if (TAG_EXISTS()) {
    console.error(`标签 ${tag} 已存在，无法重复发布。请提升版本号。`)
    process.exit(1)
  }
}

/* ------------------------------ 1. bump version ------------------------------ */

const pkgPath = path.join(root, 'package.json')
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
const prev = pkg.version
pkg.version = version
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)
console.log(`version: ${prev} → ${version}`)

const lockPath = path.join(root, 'package-lock.json')
if (fs.existsSync(lockPath)) {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  lock.version = version
  if (lock.packages && lock.packages['']) lock.packages[''].version = version
  fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)
}

/* ------------------------------ 2. build ------------------------------ */

if (!skipBuild) run('npm', ['run', 'build'])

/* ------------------------------ 3. package ------------------------------ */

if (!skipPackage) {
  run('npm', ['run', 'signing:init'])
  const args = ['electron-builder', '--mac', '--arm64', '--publish', 'never']
  if (archMode === 'both') args.push('--x64')
  run('npx', args)
}

/* ------------------------------ 4. checksums ------------------------------ */

const releaseDir = path.join(root, 'release')
const architectures = archMode === 'both' ? ['arm64', 'x64'] : ['arm64']
const artifacts = ['dmg', 'zip'].flatMap(ext => architectures.map(arch => `Tianyao-${version}-${arch}.${ext}`))
for (const file of artifacts) {
  if (!fs.existsSync(path.join(releaseDir, file))) throw new Error(`缺少发布文件 ${file}`)
}

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(path.join(releaseDir, file))).digest('hex')
const signer = runOut('bash', ['scripts/self-sign.sh', 'fingerprint'])
for (const file of artifacts) {
  if (file.endsWith('.dmg')) run('bash', ['scripts/self-sign.sh', 'verify-code', path.join(releaseDir, file)])
  if (file.endsWith('.zip')) {
    const tmp = fs.mkdtempSync(path.join(root, '.tmp', 'zip-verify-'))
    try {
      run('ditto', ['-x', '-k', path.join(releaseDir, file), tmp])
      const app = path.join(tmp, 'Tianyao.app')
      const resources = path.join(app, 'Contents', 'Resources')
      const arm = file.endsWith('-arm64.zip')
      const arch = arm ? 'arm64' : 'x86_64'
      const coreName = 'sing-box-darwin-' + (arm ? 'arm64' : 'amd64')
      const bin = path.join(resources, 'bin')
      const core = path.join(bin, coreName)
      const component = path.join(resources, 'TianyaoNetwork.pkg')
      const expanded = path.join(tmp, 'network')
      run('bash', ['scripts/self-sign.sh', 'verify-code', app])
      run('bash', ['scripts/self-sign.sh', 'verify-pkg', component])
      run('pkgutil', ['--expand-full', component, expanded])
      const helper = path.join(expanded, 'Payload/Library/PrivilegedHelperTools/com.tanghu55.tianyao.network')
      if (fs.readdirSync(bin).join() !== coreName || fs.existsSync(path.join(helper, 'bridge'))) {
        throw new Error(`${file} 的内核重复或架构不匹配`)
      }
      for (const binary of [path.join(app, 'Contents/MacOS/Tianyao'), core, path.join(helper, 'service')]) {
        if (runOut('lipo', ['-archs', binary]) !== arch) throw new Error(`架构不匹配 ${binary}`)
        run('bash', ['scripts/self-sign.sh', 'verify-code', binary])
      }
      const digest = createHash('sha256').update(fs.readFileSync(core)).digest('hex')
      for (const script of ['preinstall', 'postinstall']) {
        const source = fs.readFileSync(path.join(expanded, 'Scripts', script), 'utf8')
        if (!source.includes(digest) || !source.includes(coreName)) throw new Error(`${script} 内核校验信息不匹配`)
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  }
}
const sums = artifacts.map((f) => `${sha256(f)}  ${f}`)
const sumsFile = path.join(releaseDir, 'SHA256SUMS.txt')
fs.writeFileSync(sumsFile, `${sums.join('\n')}\n`)
console.log('\nArtifacts:')
for (const f of artifacts) {
  console.log(`  ${f}  (${(fs.statSync(path.join(releaseDir, f)).size / 1024 / 1024).toFixed(1)} MB)  sha256=${sha256(f).slice(0, 16)}…`)
}
console.log(`  SHA256SUMS.txt (${artifacts.length} entries)`)

/* ------------------------------ 5. release notes ------------------------------ */

let notes = ''
if (notesFileArg) notes = fs.readFileSync(path.resolve(root, notesFileArg), 'utf8').trim()
else if (typeof notesArg === 'string') notes = notesArg.trim()
if (!notes) notes = `天耀 Tianyao ${tag}\n\n- 应用内更新支持\n- 更新包 SHA-256 完整性校验与失败自动回滚\n- 详细变更请查看提交记录`

const installHelp = [
  '',
  '### 安装说明',
  '',
  '- Apple Silicon 选择 arm64，Intel 选择 x64。打开 DMG，把天耀拖入「应用程序」。已有用户可以直接在应用内更新。',
  '- 如需系统代理或 TUN，从「应用程序」启动天耀，进入「设置 → 网络接管 → 安装网络服务」并在 macOS 安装器中授权一次。从 v1.0.19 起网络服务包含 TUN 下的 DNS 接管，仍在使用 v1.0.18 及更早版本服务的用户请按更新说明重新安装一次。',
  '- 网络服务仅供安装时登录的本机用户使用。本版使用天耀自签证书，未经过 Apple 公证。macOS 可能提示证书未受信任或阻止安装。',
  `- 天耀签名证书的 SHA-256 指纹为 \`${signer}\`。`,
  '',
  '### SHA-256',
  '',
  '```',
  ...sums,
  '```'
].join('\n')

const finalNotes = `${notes}\n${installHelp}`
const notesOut = path.join(releaseDir, `RELEASE_NOTES-${tag}.md`)
fs.writeFileSync(notesOut, `${finalNotes}\n`)

if (!publish) {
  console.log(`\n本地构建完成（未发布）。`);
  console.log(`  安装包目录: release/`);
  console.log(`  更新说明:   ${path.relative(root, notesOut)}`);
  console.log(`  发布命令:   node scripts/release.mjs ${version} --skip-build --skip-package --publish --notes-file ${path.relative(root, notesOut)}`);
  process.exit(0)
}

/* ------------------------------ 6. git commit / push ------------------------------ */

const changed = porcelainChanges()
const unexpected = changed.filter((f) => !VERSION_FILES.has(f))
if (unexpected.length > 0) {
  console.error('工作区出现版本号文件之外的改动，已中止发布：\n  ' + unexpected.join('\n  '))
  process.exit(1)
}
if (changed.length > 0) {
  run('git', ['add', '--', ...changed])
  run('git', ['commit', '-m', `chore(release): ${tag}`, '-m', 'Co-Authored-By: Claude Code <noreply@anthropic.com>'])
} else {
  console.log('版本号未变化，跳过发布提交。')
}
if (TAG_EXISTS()) {
  console.error(`标签 ${tag} 已存在，无法重复发布。请提升版本号。`)
  process.exit(1)
}

run('git', ['tag', '-a', tag, '-m', `天耀 Tianyao ${tag}`])
run('git', ['push', 'origin', 'HEAD'])
run('git', ['push', 'origin', tag])

/* ------------------------------ 7. GitHub Release ------------------------------ */

const assets = [sumsFile, ...artifacts.map((f) => path.join('release', f))]
let releaseExists = false
try {
  runOut('gh', ['release', 'view', tag, '--repo', repo])
  releaseExists = true
} catch {
  releaseExists = false
}
if (releaseExists) {
  if (!allowExisting) {
    console.error(`Release ${tag} 已存在。如需覆盖其中同名安装包，请追加 --allow-existing。`)
    process.exit(1)
  }
  console.log(`\nRelease ${tag} 已存在，覆盖上传安装包…`)
  run('gh', ['release', 'upload', tag, ...assets, '--repo', repo, '--clobber'])
} else {
  const createArgs = ['release', 'create', tag, ...assets, '--repo', repo, '--title', `天耀 Tianyao ${tag}`, '--notes-file', notesOut]
  if (draft) createArgs.push('--draft')
  run('gh', createArgs)
}
const url = runOut('gh', ['release', 'view', tag, '--repo', repo, '--json', 'url', '--jq', '.url'])
console.log(`\n✓ 发布完成: ${url}`)
