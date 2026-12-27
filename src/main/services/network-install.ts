import { execFile } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { NetworkInstallOutcome } from '../../shared/types'
import { NETWORK_APP, NETWORK_LABEL } from './network-service'

export const NETWORK_INSTALL_PROMPT = '天耀需要管理员权限来安装网络服务'

export interface InstallFailure {
  cancelled: boolean
  message: string
}

function regularFile(path: string): boolean {
  try {
    return lstatSync(path).isFile()
  } catch {
    return false
  }
}

/** Validate the build-generated installer and its bundled payload before asking for authorization. */
export function validateInstaller(script: string, resourcesPath: string, arch: string = process.arch): void {
  if (!script.startsWith('#!/bin/sh\n')) {
    throw new Error('应用内置的网络服务安装文件无效，请重新下载安装包')
  }
  if (/@[A-Z0-9_]+@/.test(script)) {
    throw new Error('应用内置的网络服务安装文件不完整，请重新下载安装包')
  }
  if (!script.includes(`app=${NETWORK_APP}\n`)) {
    throw new Error('应用内置的网络服务安装文件无效，请重新下载安装包')
  }
  const coreName = script.match(/^core="\$app\/Contents\/Resources\/bin\/(sing-box-darwin-(?:arm64|amd64))"$/m)?.[1]
  const expected = arch === 'arm64' ? 'sing-box-darwin-arm64' : arch === 'x64' ? 'sing-box-darwin-amd64' : ''
  if (!expected || coreName !== expected) {
    throw new Error('内置网络服务与当前芯片不匹配，请重新下载对应芯片的 DMG')
  }
  for (const name of ['expected_core', 'expected_service', 'expected_plist']) {
    if (!new RegExp(`^${name}=[0-9a-f]{64}$`, 'm').test(script)) {
      throw new Error('应用内置的网络服务安装文件不完整，请重新下载安装包')
    }
  }
  const payload = [
    join(resourcesPath, 'network', 'service'),
    join(resourcesPath, 'network', `${NETWORK_LABEL}.plist`),
    join(resourcesPath, 'bin', coreName)
  ]
  if (!payload.every(regularFile)) {
    throw new Error('应用内置的网络服务文件缺失，请重新下载安装包')
  }
}

/** Feed the script through stdin so root never executes a file from the writable app bundle. */
export function installerCommand(script: string): string {
  const encoded = Buffer.from(script, 'utf8').toString('base64')
  return `/bin/echo '${encoded}' | /usr/bin/base64 -D | /bin/sh`
}

export function installerAppleScriptArgs(command: string): string[] {
  return [
    '-e', 'on run argv',
    '-e', `do shell script (item 1 of argv) with administrator privileges with prompt "${NETWORK_INSTALL_PROMPT}"`,
    '-e', 'end run',
    command
  ]
}

export function installFailure(stderr: string, message = ''): InstallFailure {
  const text = [stderr, message].filter(Boolean).join('\n').trim()
  if (/\(-128\)/.test(text) || /User canceled|canceled|cancelled|取消|不允许/i.test(text)) {
    return { cancelled: true, message: '已取消安装网络服务' }
  }
  const detailFrom = (value: string): string =>
    (value.trim().match(/execution error:\s*([\s\S]*?)\s*\((-?\d+)\)\s*$/)?.[1] || '')
      .trim()
      .replace(/^(The command exited with a non-zero status\.?|该命令退出时状态为非零。?)$/i, '')
  const detail = detailFrom(stderr) || detailFrom(message)
  if (detail) return { cancelled: false, message: detail }
  return { cancelled: false, message: '安装网络服务失败，请重试；如仍失败请检查系统后台项目权限' }
}

export async function runNetworkInstaller(resourcesPath: string, arch: string = process.arch): Promise<NetworkInstallOutcome> {
  let script: string
  try {
    script = readFileSync(join(resourcesPath, 'network', 'install.sh'), 'utf8')
  } catch {
    throw new Error('应用内置的网络服务安装文件缺失，请重新下载安装包')
  }
  validateInstaller(script, resourcesPath, arch)
  const args = installerAppleScriptArgs(installerCommand(script))
  return await new Promise<NetworkInstallOutcome>((resolve, reject) => {
    execFile('/usr/bin/osascript', args, { maxBuffer: 1024 * 1024 }, (error, _stdout, stderr) => {
      if (!error) {
        resolve('installed')
        return
      }
      const failure = installFailure(String(stderr || ''), String(error.message || ''))
      if (failure.cancelled) resolve('cancelled')
      else reject(new Error(failure.message))
    })
  })
}
