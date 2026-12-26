import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const entry = process.argv[2] || 'scripts/test-core.ts'
mkdirSync(resolve(root, '.tmp'), { recursive: true })
const outfile = resolve(root, '.tmp', 'test-bundle.cjs')
await build({
  entryPoints: [resolve(root, entry)],
  bundle: true,
  external: ['electron'],
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile,
  logLevel: 'warning'
})
const r = spawnSync(process.execPath, [outfile], { stdio: 'inherit', cwd: root, env: process.env })
process.exit(r.status ?? 1)
