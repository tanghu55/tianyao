import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from './singbox'

/** Pin upgrades to the installed copy's leaf certificate, without changing system trust. */
export async function verifyUpdateSignature(installed: string, candidate: string): Promise<void> {
  const tool = '/usr/bin/codesign'
  const validation = await runProcess(tool, [
    '--verify', '--strict', '--deep', '--all-architectures', '-R=identifier "com.tanghu55.tianyao"', candidate
  ], { timeoutMs: 60_000 })
  if (validation.code !== 0) throw new Error('更新包签名或应用标识校验失败，已停止安装')
  const folder = mkdtempSync(join(tmpdir(), 'tianyao-signature-'))
  try {
    const certificate = async (bundle: string, label: string) => {
      const prefix = join(folder, label)
      const r = await runProcess(tool, ['-d', '--extract-certificates=' + prefix, bundle], { timeoutMs: 15_000 })
      if (r.code !== 0 || !existsSync(prefix + '0')) throw new Error('未找到应用签名证书，已停止安装')
      return readFileSync(prefix + '0')
    }
    const original = await certificate(installed, 'installed')
    const next = await certificate(candidate, 'candidate')
    if (!original.length || !original.equals(next)) throw new Error('更新签名与本机版本不一致，已停止安装。请核对发布来源。')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
