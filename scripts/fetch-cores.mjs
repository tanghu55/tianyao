#!/usr/bin/env node
/**
 * Download and verify the pinned sing-box binaries used by 天耀.
 *
 *   darwin-arm64, darwin-amd64  → bundled into the macOS app (resources/bin)
 *   linux-amd64,  linux-arm64   → cached locally, uploaded to VPS on deploy
 *
 * Usage:
 *   node scripts/fetch-cores.mjs              # all four
 *   node scripts/fetch-cores.mjs darwin-arm64 # only selected targets
 *
 * Keep SING_BOX_VERSION / SING_BOX_DIGESTS in sync with src/shared/constants.ts.
 */
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = '1.14.11'
const DIGESTS = {
  'darwin-arm64': 'd0a70b99f597a6c8fdda1e74f3d378f534dea04c2ca43517f25717545b33f01a',
  'darwin-amd64': 'b279108c39f7ad7c5c949e41abf451277df2ef6b09c5561739d2df63eb53607b',
  'linux-amd64': '4ee312005becc6cdb9315508f42238d2908eac62cde895d2000aa278ec7feeec',
  'linux-arm64': 'ec4d676f4f92b6f75065eb9b8e5ea9a3f4181d0624ba1517b5bebd4409bf4182'
}

// Release checksums identify the archives. These identify the extracted macOS executables.
const MAC_BINARIES = {
  'darwin-amd64': '471d3d1b8c4b3491331f2f57ffdefdcf23a140bb8b99ab1f149f08a586e5eb7e',
  'darwin-arm64': '80e165694161a24acdd538dfe456a8036f19fbb4f19d3e62dbc6860a9dd05e6d'
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const binDir = path.join(root, 'resources', 'bin')
fs.mkdirSync(binDir, { recursive: true })

const targets = process.argv.slice(2).filter((a) => !a.startsWith('-'))
const selected = targets.length ? targets : Object.keys(DIGESTS)
for (const t of selected) {
  if (!DIGESTS[t]) {
    console.error(`Unknown target "${t}". Valid: ${Object.keys(DIGESTS).join(', ')}`)
    process.exit(1)
  }
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

async function download(url, redirects = 5) {
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'tianyao-fetch-cores' } })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  return Buffer.from(await res.arrayBuffer())
}

for (const target of selected) {
  const outFile = path.join(binDir, `sing-box-${target}`)
  const expected = DIGESTS[target]
  if (MAC_BINARIES[target] && fs.existsSync(outFile) && sha256(fs.readFileSync(outFile)) === MAC_BINARIES[target]) {
    console.log(`✓ ${target} already present and verified`)
    continue
  }
  const name = `sing-box-${VERSION}-${target}`
  const url = `https://github.com/SagerNet/sing-box/releases/download/v${VERSION}/${name}.tar.gz`
  console.log(`↓ ${url}`)
  const archive = await download(url)
  if (sha256(archive) !== expected) throw new Error(`Archive checksum mismatch for ${target}`)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tianyao-core-'))
  try {
    const tarPath = path.join(tmp, `${name}.tar.gz`)
    fs.writeFileSync(tarPath, archive)
    execFileSync('tar', ['-xzf', tarPath, '-C', tmp])
    const extracted = path.join(tmp, name, 'sing-box')
    if (!fs.existsSync(extracted)) throw new Error(`sing-box binary not found inside ${name}.tar.gz`)
    const buf = fs.readFileSync(extracted)
    const actual = sha256(buf)
    if (MAC_BINARIES[target] && actual !== MAC_BINARIES[target]) {
      throw new Error(`SHA-256 mismatch for ${target}: expected ${MAC_BINARIES[target]}, got ${actual}`)
    }
    fs.writeFileSync(outFile, buf, { mode: 0o755 })
    fs.chmodSync(outFile, 0o755)
    console.log(`✓ ${target} → ${path.relative(root, outFile)} (${(buf.length / 1024 / 1024).toFixed(1)} MB, sha256 verified)`)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
console.log('All cores ready.')
