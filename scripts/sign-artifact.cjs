// Assemble and sign each app before archiving. ZIP carries the signed app inside it.
const { execFileSync } = require('node:child_process')
const { mkdtempSync, renameSync, rmSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')
const { Arch } = require('builder-util')

module.exports = async context => {
  const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' })
  if (context.file) {
    if (!context.file.endsWith('.dmg')) return
    // electron-builder does not expose hdiutil's LZMA format (macOS 10.15+).
    const tmp = mkdtempSync(join(dirname(context.file), '.dmg-'))
    try {
      const image = join(tmp, 'compressed.dmg')
      run('/usr/bin/hdiutil', 'convert', context.file, '-format', 'ULMO', '-o', image)
      run('/bin/bash', join(__dirname, 'self-sign.sh'), 'dmg', image)
      run('/usr/bin/hdiutil', 'verify', image)
      renameSync(image, context.file)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
    return
  }
  if (context.electronPlatformName === 'darwin') {
    const app = resolve(context.appOutDir, context.packager.appInfo.productFilename + '.app')
    run('/bin/bash', join(__dirname, 'build-network.sh'), app, Arch[context.arch])
  }
}
