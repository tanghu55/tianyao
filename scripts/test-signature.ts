import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyUpdateSignature } from '../src/main/services/update-signature'

// Run after packaging. Never modify the staged application or a live installation.
async function test(): Promise<void> {
  const temp = mkdtempSync(join(tmpdir(), 'tianyao-signature-test-'))
  const source = process.argv[2] || 'release/mac-arm64/Tianyao.app'
  const copy = join(temp, 'Tianyao.app')
  try {
    execFileSync('/usr/bin/ditto', [source, copy])
    await verifyUpdateSignature(source, copy)
    console.log('Signed application and matching certificate accepted')
    await assert.rejects(verifyUpdateSignature('/bin/ls', copy), /签名与本机版本不一致/)
    console.log('Different signing certificate rejected')
    appendFileSync(join(copy, 'Contents', 'Resources', 'dock.png'), 'test')
    await assert.rejects(verifyUpdateSignature(source, copy), /签名或应用标识校验失败/)
    console.log('Modified application resource rejected')
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

test().catch(error => {
  console.error(error)
  process.exitCode = 1
})
