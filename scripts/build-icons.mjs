#!/usr/bin/env node
/**
 * Generate all raster assets for 天耀 Tianyao:
 *   resources/tray/trayTemplate.png (+@2x)  — macOS menu bar template icon
 *   build/icon.png (1024) + build/icon.icns  — application icon
 *   build/dmg-bg.png                         — DMG installer background
 *
 * Usage: node scripts/build-icons.mjs
 */
import 'tsx/esm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Resvg } from '@resvg/resvg-js'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const buildDir = path.join(root, 'build')
const trayDir = path.join(root, 'resources', 'tray')
fs.mkdirSync(buildDir, { recursive: true })
fs.mkdirSync(trayDir, { recursive: true })

function render(svg, width, outFile) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: { loadSystemFonts: true, defaultFontFamily: 'PingFang SC' }
  })
  const png = resvg.render().asPng()
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, png)
  console.log(`  ✓ ${path.relative(root, outFile)} (${width}px, ${(png.length / 1024).toFixed(1)} KB)`)
}

/* ------------------------------ Tray template ------------------------------ */

const traySvg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="18" height="18">
  <g transform="translate(50 50) rotate(-32)" fill="black">
    <path d="M-32 0a32 32 0 0 1 64 0Q0 9-32 0M-20 25Q0 29 20 25A32 32 0 0 1-20 25"/>
    <path d="M-36-12C-98 32 98 32 36-12C68 16-68 16-36-12Z"/>
  </g>
</svg>`

/* ------------------------------ App icon ------------------------------ */

// Render the same artwork as the window, without its CSS animation.
const { Logo } = await import('../src/renderer/src/components/Logo.tsx')
const mark = (size) => renderToStaticMarkup(createElement(Logo, { size }))
const appIconSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="plate" x1="0" y1="0" x2=".35" y2="1">
      <stop stop-color="#39363a"/>
      <stop offset=".48" stop-color="#19191d"/>
      <stop offset="1" stop-color="#0a0a0d"/>
    </linearGradient>
    <linearGradient id="edge" x1="0" y1="0" x2=".15" y2="1">
      <stop stop-color="#686365"/>
      <stop offset=".58" stop-color="#242328"/>
      <stop offset="1" stop-color="#393131"/>
    </linearGradient>
    <radialGradient id="halo">
      <stop stop-color="#ff730e" stop-opacity=".6"/>
      <stop offset="1" stop-color="#f94406" stop-opacity="0"/>
    </radialGradient>
    <filter id="shadow" x="-15%" y="-15%" width="130%" height="135%">
      <feGaussianBlur stdDeviation="15"/>
    </filter>
  </defs>
  <rect x="105" y="125" width="814" height="814" rx="192" opacity=".45" filter="url(#shadow)"/>
  <rect x="102" y="102" width="820" height="820" rx="192" fill="url(#plate)" stroke="url(#edge)" stroke-width="6"/>
  <circle cx="512" cy="512" r="400" fill="url(#halo)"/>
  <g transform="translate(160 160)">${mark(704)}</g>
</svg>`

/* ------------------------------ DMG background ------------------------------ */

const dmgBgSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="660" height="420" viewBox="0 0 660 420" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="660" y2="420" gradientUnits="userSpaceOnUse">
      <stop stop-color="#251d1c"/>
      <stop offset="0.55" stop-color="#141417"/>
      <stop offset="1" stop-color="#0c0c0f"/>
    </linearGradient>
    <radialGradient id="ga" cx="0.5" cy="0.5" r="0.5">
      <stop stop-color="#fc782b" stop-opacity="0.34"/>
      <stop offset="1" stop-color="#fc782b" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="gb" cx="0.5" cy="0.5" r="0.5">
      <stop stop-color="#ffbb65" stop-opacity="0.26"/>
      <stop offset="1" stop-color="#ffbb65" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="arrow" x1="0" y1="0" x2="1" y2="0">
      <stop stop-color="#ffbb65" stop-opacity="0.25"/>
      <stop offset="1" stop-color="#fc782b" stop-opacity="0.9"/>
    </linearGradient>
  </defs>
  <rect width="660" height="420" fill="url(#bg)"/>
  <circle cx="560" cy="40" r="280" fill="url(#ga)"/>
  <circle cx="70" cy="400" r="240" fill="url(#gb)"/>
  <g stroke="#ffffff" stroke-opacity="0.035" stroke-width="1">
    <path d="M0 60H660M0 120H660M0 180H660M0 240H660M0 300H660M0 360H660"/>
    <path d="M60 0V420M120 0V420M180 0V420M240 0V420M300 0V420M360 0V420M420 0V420M480 0V420M540 0V420M600 0V420"/>
  </g>

  <g transform="translate(76 54)">${mark(44)}</g>
  <text x="128" y="86" font-family="PingFang SC" font-size="30" font-weight="800" fill="#ffffff" letter-spacing="4">天耀</text>
  <text x="204" y="84" font-family="Helvetica Neue" font-size="16" font-weight="700" fill="#6f7a96" letter-spacing="6">TIANYAO</text>
  <text x="80" y="132" font-family="PingFang SC" font-size="15" fill="#a7b1c9">把世界连成一条线 · VPS 一键部署代理节点与本机代理客户端</text>

  <!-- drag arrow -->
  <line x1="262" y1="212" x2="398" y2="212" stroke="url(#arrow)" stroke-width="3" stroke-dasharray="7 7" stroke-linecap="round"/>
  <path d="M384 200L400 212L384 224" stroke="#fc782b" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>

  <text x="330" y="340" text-anchor="middle" font-family="PingFang SC" font-size="13.5" fill="#8b95ad">将 天耀 拖入「应用程序」文件夹即可完成安装</text>
  <text x="330" y="380" text-anchor="middle" font-family="Helvetica Neue" font-size="11" fill="#55607a" letter-spacing="1.5">SING-BOX POWERED  ·  BUILT FOR macOS</text>
</svg>`

console.log('Rendering icons…')
render(traySvg, 18, path.join(trayDir, 'trayTemplate.png'))
render(traySvg, 36, path.join(trayDir, 'trayTemplate@2x.png'))
render(appIconSvg, 1024, path.join(buildDir, 'icon.png'))
render(dmgBgSvg, 660, path.join(buildDir, 'dmg-bg.png'))

/* ------------------------------ icon.icns ------------------------------ */

const iconset = path.join(os.tmpdir(), `tianyao-icon-${process.pid}.iconset`)
fs.rmSync(iconset, { recursive: true, force: true })
fs.mkdirSync(iconset, { recursive: true })
const variants = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024]
]
for (const [name, size] of variants) {
  render(appIconSvg, size, path.join(iconset, name))
}
const icnsPath = path.join(buildDir, 'icon.icns')
execFileSync('iconutil', ['-c', 'icns', iconset, '-o', icnsPath])
fs.rmSync(iconset, { recursive: true, force: true })
console.log(`  ✓ build/icon.icns (${(fs.statSync(icnsPath).size / 1024).toFixed(1)} KB)`)
console.log('Done.')
