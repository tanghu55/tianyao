#!/usr/bin/env node
/**
 * Generate all raster assets for 天耀 Tianyao:
 *   resources/tray/trayTemplate.png (+@2x)  — macOS menu bar template icon
 *   build/icon.png (1024) + build/icon.icns  — application icon
 *   build/dmg-bg.png                         — DMG installer background
 *
 * Usage: node scripts/build-icons.mjs
 */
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
<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18" fill="none">
  <ellipse cx="9" cy="9" rx="7.6" ry="3.5" stroke="#000" stroke-width="1.35" transform="rotate(-28 9 9)"/>
  <ellipse cx="9" cy="9" rx="7.6" ry="3.5" stroke="#000" stroke-width="0.9" opacity="0.55" transform="rotate(46 9 9)"/>
  <circle cx="9" cy="9" r="3.1" fill="#000"/>
  <circle cx="9" cy="9" r="1.25" fill="#fff"/>
  <circle cx="15.4" cy="4.7" r="1.2" fill="#000"/>
</svg>`

/* ------------------------------ App icon ------------------------------ */

const appIconSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024" fill="none">
  <defs>
    <linearGradient id="bg" x1="160" y1="110" x2="880" y2="930" gradientUnits="userSpaceOnUse">
      <stop stop-color="#1c2c52"/>
      <stop offset="0.5" stop-color="#0d1730"/>
      <stop offset="1" stop-color="#070c18"/>
    </linearGradient>
    <radialGradient id="glowA" cx="0.5" cy="0.5" r="0.5">
      <stop stop-color="#5eead4" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#5eead4" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowB" cx="0.5" cy="0.5" r="0.5">
      <stop stop-color="#8b8cff" stop-opacity="0.6"/>
      <stop offset="1" stop-color="#8b8cff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowC" cx="0.5" cy="0.5" r="0.5">
      <stop stop-color="#fbbf77" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#fbbf77" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ring" x1="190" y1="250" x2="840" y2="790" gradientUnits="userSpaceOnUse">
      <stop stop-color="#5eead4"/>
      <stop offset="0.52" stop-color="#8b8cff"/>
      <stop offset="1" stop-color="#fbbf77"/>
    </linearGradient>
    <radialGradient id="core" cx="0.34" cy="0.28" r="0.9">
      <stop stop-color="#ffffff"/>
      <stop offset="0.38" stop-color="#a9f7ec"/>
      <stop offset="0.78" stop-color="#5eead4"/>
      <stop offset="1" stop-color="#7c8cff"/>
    </radialGradient>
    <radialGradient id="coreHalo" cx="0.5" cy="0.5" r="0.5">
      <stop stop-color="#5eead4" stop-opacity="0.45"/>
      <stop offset="1" stop-color="#5eead4" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="edge" x1="100" y1="100" x2="924" y2="924" gradientUnits="userSpaceOnUse">
      <stop stop-color="#ffffff" stop-opacity="0.32"/>
      <stop offset="0.4" stop-color="#ffffff" stop-opacity="0.06"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.14"/>
    </linearGradient>
    <clipPath id="clip">
      <rect x="92" y="92" width="840" height="840" rx="196"/>
    </clipPath>
  </defs>

  <!-- macOS-style drop shadow plate -->
  <rect x="98" y="110" width="828" height="834" rx="196" fill="#02040a" opacity="0.55"/>

  <g clip-path="url(#clip)">
    <rect x="92" y="92" width="840" height="840" fill="url(#bg)"/>
    <circle cx="250" cy="210" r="360" fill="url(#glowA)"/>
    <circle cx="820" cy="830" r="420" fill="url(#glowB)"/>
    <circle cx="820" cy="200" r="260" fill="url(#glowC)"/>

    <!-- faint latitude lines -->
    <g stroke="#ffffff" stroke-opacity="0.045" stroke-width="2">
      <line x1="92" y1="332" x2="932" y2="332"/>
      <line x1="92" y1="512" x2="932" y2="512"/>
      <line x1="92" y1="692" x2="932" y2="692"/>
      <line x1="332" y1="92" x2="332" y2="932"/>
      <line x1="512" y1="92" x2="512" y2="932"/>
      <line x1="692" y1="92" x2="692" y2="932"/>
    </g>

    <!-- orbital rings -->
    <ellipse cx="512" cy="512" rx="338" ry="152" stroke="url(#ring)" stroke-width="22" transform="rotate(-28 512 512)"/>
    <ellipse cx="512" cy="512" rx="338" ry="152" stroke="url(#ring)" stroke-width="10" opacity="0.5" transform="rotate(46 512 512)"/>
    <ellipse cx="512" cy="512" rx="410" ry="196" stroke="#ffffff" stroke-opacity="0.07" stroke-width="4" transform="rotate(8 512 512)"/>

    <!-- core -->
    <circle cx="512" cy="512" r="230" fill="url(#coreHalo)"/>
    <circle cx="512" cy="512" r="136" fill="#5eead4" opacity="0.2"/>
    <circle cx="512" cy="512" r="96" fill="url(#core)"/>
    <circle cx="512" cy="512" r="118" stroke="#ffffff" stroke-opacity="0.28" stroke-width="4"/>

    <!-- satellites -->
    <circle cx="770" cy="300" r="30" fill="#fbbf77"/>
    <circle cx="770" cy="300" r="48" stroke="#fbbf77" stroke-opacity="0.35" stroke-width="6"/>
    <circle cx="262" cy="704" r="22" fill="#8b8cff"/>
    <circle cx="262" cy="704" r="38" stroke="#8b8cff" stroke-opacity="0.35" stroke-width="6"/>
    <circle cx="300" cy="352" r="10" fill="#ffffff" fill-opacity="0.7"/>
    <circle cx="726" cy="726" r="12" fill="#ffffff" fill-opacity="0.55"/>
  </g>

  <rect x="93" y="93" width="838" height="838" rx="195" stroke="url(#edge)" stroke-width="4"/>
</svg>`

/* ------------------------------ DMG background ------------------------------ */

const dmgBgSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="660" height="420" viewBox="0 0 660 420" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="660" y2="420" gradientUnits="userSpaceOnUse">
      <stop stop-color="#0d1529"/>
      <stop offset="0.55" stop-color="#0a1020"/>
      <stop offset="1" stop-color="#070b15"/>
    </linearGradient>
    <radialGradient id="ga" cx="0.5" cy="0.5" r="0.5">
      <stop stop-color="#8b8cff" stop-opacity="0.34"/>
      <stop offset="1" stop-color="#8b8cff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="gb" cx="0.5" cy="0.5" r="0.5">
      <stop stop-color="#5eead4" stop-opacity="0.26"/>
      <stop offset="1" stop-color="#5eead4" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="txt" x1="0" y1="0" x2="1" y2="0">
      <stop stop-color="#5eead4"/>
      <stop offset="0.55" stop-color="#8b8cff"/>
      <stop offset="1" stop-color="#fbbf77"/>
    </linearGradient>
    <linearGradient id="arrow" x1="0" y1="0" x2="1" y2="0">
      <stop stop-color="#5eead4" stop-opacity="0.25"/>
      <stop offset="1" stop-color="#8b8cff" stop-opacity="0.9"/>
    </linearGradient>
  </defs>
  <rect width="660" height="420" fill="url(#bg)"/>
  <circle cx="560" cy="40" r="280" fill="url(#ga)"/>
  <circle cx="70" cy="400" r="240" fill="url(#gb)"/>
  <g stroke="#ffffff" stroke-opacity="0.035" stroke-width="1">
    <path d="M0 60H660M0 120H660M0 180H660M0 240H660M0 300H660M0 360H660"/>
    <path d="M60 0V420M120 0V420M180 0V420M240 0V420M300 0V420M360 0V420M420 0V420M480 0V420M540 0V420M600 0V420"/>
  </g>

  <!-- rings motif -->
  <g transform="translate(80 58)">
    <ellipse cx="34" cy="34" rx="30" ry="13" stroke="url(#txt)" stroke-width="2.4" transform="rotate(-28 34 34)"/>
    <circle cx="34" cy="34" r="12" fill="#5eead4" opacity="0.9"/>
    <circle cx="34" cy="34" r="5" fill="#ffffff"/>
  </g>
  <text x="128" y="86" font-family="PingFang SC" font-size="30" font-weight="800" fill="#ffffff" letter-spacing="4">天耀</text>
  <text x="204" y="84" font-family="Helvetica Neue" font-size="16" font-weight="700" fill="#6f7a96" letter-spacing="6">TIANYAO</text>
  <text x="80" y="132" font-family="PingFang SC" font-size="15" fill="#a7b1c9">把世界连成一条线 · VPS 一键部署代理节点与本机代理客户端</text>

  <!-- drag arrow -->
  <line x1="262" y1="212" x2="398" y2="212" stroke="url(#arrow)" stroke-width="3" stroke-dasharray="7 7" stroke-linecap="round"/>
  <path d="M384 200L400 212L384 224" stroke="#8b8cff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>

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
