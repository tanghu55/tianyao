/* eslint-disable no-console */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  NETWORK_INSTALL_PROMPT,
  installFailure,
  installerAppleScriptArgs,
  installerCommand,
  runNetworkInstaller,
  validateInstaller
} from '../src/main/services/network-install'

const root = resolve(__dirname, '..')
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
async function rejects(fn: () => Promise<unknown> | unknown, pattern: RegExp, label: string): Promise<void> {
  try {
    await fn()
    ok(false, `${label}（未报错）`)
  } catch (error: any) {
    ok(pattern.test(String(error?.message || error)), `${label}（${String(error?.message || error)}）`)
  }
}

async function main(): Promise<void> {
  const hashes = {
    core: 'a'.repeat(64),
    service: 'b'.repeat(64),
    plist: 'c'.repeat(64)
  }
  const template = readFileSync(join(root, 'scripts/network-install.sh'), 'utf8')
  const fill = (core = 'sing-box-darwin-arm64') =>
    template
      .replaceAll('@CORE@', core)
      .replaceAll('@CORE_SHA256@', hashes.core)
      .replaceAll('@SERVICE_SHA256@', hashes.service)
      .replaceAll('@PLIST_SHA256@', hashes.plist)

  console.log('Tianyao network installer tests')
  console.log('\n[1] 安装脚本模板')
  ok(
    ['@CORE@', '@CORE_SHA256@', '@SERVICE_SHA256@', '@PLIST_SHA256@'].every((token) => template.includes(token)),
    '模板包含构建占位符'
  )
  ok(!/vps|password|passwd|--user\b/i.test(template), '模板不包含凭据读取或密码参数')
  ok(!/\bpkgutil\b|\bpkgbuild\b|TianyaoNetwork\.pkg/.test(template), '模板不依赖 PKG 工具')
  const generated = fill()
  const tmp = mkdtempSync(join(tmpdir(), 'tianyao-network-install-'))
  try {
    const scriptFile = join(tmp, 'install.sh')
    writeFileSync(scriptFile, generated)
    const syntax = spawnSync('/bin/sh', ['-n', scriptFile], { encoding: 'utf8' })
    ok(syntax.status === 0, `生成的安装脚本语法正确${syntax.status === 0 ? '' : '：' + syntax.stderr.trim()}`)

    console.log('\n[2] 安装前校验')
    mkdirSync(join(tmp, 'network'), { recursive: true })
    mkdirSync(join(tmp, 'bin'), { recursive: true })
    writeFileSync(join(tmp, 'network', 'service'), 'service')
    writeFileSync(join(tmp, 'network', 'com.tanghu55.tianyao.network.plist'), 'plist')
    writeFileSync(join(tmp, 'bin', 'sing-box-darwin-arm64'), 'core')
    let accepted = true
    try {
      validateInstaller(generated, tmp, 'arm64')
    } catch {
      accepted = false
    }
    ok(accepted, '有效脚本与内置文件通过校验')
    await rejects(() => validateInstaller(fill('sing-box-darwin-amd64'), tmp, 'arm64'), /芯片不匹配/, '拒绝架构不匹配的内核')
    await rejects(() => validateInstaller(fill(), tmp, 'x64'), /芯片不匹配/, '拒绝错误运行架构')
    await rejects(() => validateInstaller(template, tmp, 'arm64'), /不完整/, '拒绝未替换占位符的模板')
    await rejects(() => validateInstaller(`#!/bin/bash\n${generated.slice(10)}`, tmp, 'arm64'), /无效/, '拒绝非 sh 脚本')
    const missing = join(tmp, 'missing')
    mkdirSync(join(missing, 'network'), { recursive: true })
    mkdirSync(join(missing, 'bin'), { recursive: true })
    writeFileSync(join(missing, 'network', 'service'), 'service')
    writeFileSync(join(missing, 'network', 'com.tanghu55.tianyao.network.plist'), 'plist')
    await rejects(() => validateInstaller(generated, missing, 'arm64'), /文件缺失/, '拒绝缺少内核或服务文件')
    await rejects(() => runNetworkInstaller(missing, 'arm64'), /文件缺失/, '运行前拒绝不完整的安装文件')

    console.log('\n[3] 单次管理员授权')
    const command = installerCommand(generated)
    ok(command.startsWith("/bin/echo '") && command.endsWith("' | /usr/bin/base64 -D | /bin/sh"), '安装脚本经 base64 通过 stdin 交给 sh')
    const encoded = command.slice(command.indexOf("'") + 1, command.lastIndexOf("'"))
    ok(Buffer.from(encoded, 'base64').toString('utf8') === generated, 'base64 内容与安装脚本一致')
    ok(!/[\r\n"'\\]/.test(encoded), '编码内容不含引号或换行')
    const args = installerAppleScriptArgs(command)
    ok(args.at(-1) === command, '命令作为独立参数传给 osascript')
    const appleScript = args.slice(0, -1).join('\n')
    ok(appleScript.includes('with administrator privileges'), '请求管理员授权')
    ok(appleScript.includes(`with prompt "${NETWORK_INSTALL_PROMPT}"`), '授权弹窗显示天耀安装提示')
    ok(!/user name|password/i.test(appleScript), 'AppleScript 不携带用户名或密码')
    ok(!appleScript.includes('set -eu') && !appleScript.includes('codesign'), '脚本正文不拼接到 AppleScript 源码')

    console.log('\n[4] 授权与失败信息')
    const cancelZh = installFailure('0:41: execution error: 用户已取消。 (-128)', 'Command failed')
    ok(cancelZh.cancelled && cancelZh.message.includes('取消'), '识别中文取消授权')
    const cancelEn = installFailure('execution error: User canceled. (-128)', 'Command failed')
    ok(cancelEn.cancelled, '识别英文取消授权')
    const detail = installFailure('0:41: execution error: 内置 sing-box 内核校验失败，请重新下载对应芯片的安装包 (1)', 'Command failed')
    ok(!detail.cancelled && detail.message === '内置 sing-box 内核校验失败，请重新下载对应芯片的安装包', '保留安装脚本的失败原因')
    const generic = installFailure('0:24: execution error: 该命令退出时状态为非零。 (3)', 'Command failed')
    ok(!generic.cancelled && generic.message.includes('安装网络服务失败'), '通用非零退出转为可读提示')
    ok(!/vps|password/i.test(detail.message + generic.message), '错误信息不包含凭据内容')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }

  if (failed > 0) throw new Error(`${failed} 项失败，${passed} 项通过`)
  console.log(`\n全部通过：${passed} 项测试`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
