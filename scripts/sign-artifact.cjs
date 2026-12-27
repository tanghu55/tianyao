// electron-builder hooks. Sign the entire bundle before it is archived,
// then sign the finished disk image. ZIP carries the signed app inside it.
const { execFileSync } = require('node:child_process')
const { join } = require('node:path')
module.exports = async context => {
  const sign = (...args) => execFileSync('/bin/bash', [join(__dirname, 'self-sign.sh'), ...args], { stdio: 'inherit' })
  if (context.file) {
    if (context.file.endsWith('.dmg')) sign('dmg', context.file)
    return
  }
  if (context.electronPlatformName === 'darwin') {
    sign('app', join(context.appOutDir, context.packager.appInfo.productFilename + '.app'))
  }
}
