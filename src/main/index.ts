import { app, BrowserWindow, Menu, nativeImage, shell, Tray } from 'electron'
import { join } from 'node:path'
import { AppCore } from './core'
import { registerIpc } from './ipc'
import { getTrayDir } from './services/singbox'
import type { AppState } from '../shared/types'

app.setName('Tianyao')
// 开发调试 / 自动化测试可通过环境变量隔离数据目录，不影响正式数据
if (process.env.TIANYAO_USER_DATA) {
  app.setPath('userData', process.env.TIANYAO_USER_DATA)
}

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let core: AppCore
let quitting = false
let cleanedUp = false

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  app.whenReady().then(async () => {
    // macOS 原地更新后可能沿用旧的 Dock 图标。使用本次构建的 PNG，避免依赖系统的 ICNS 缓存。
    if (app.dock) {
      const path = app.isPackaged ? join(process.resourcesPath, 'dock.png') : join(app.getAppPath(), 'build', 'icon.png')
      const icon = nativeImage.createFromPath(path)
      if (!icon.isEmpty()) app.dock.setIcon(icon)
    }
    core = new AppCore()
    await core.init()
    registerIpc(core)
    createWindow()
    createAppMenu()
    createTray()
    core.onChange(updateTrayMenu)
    core.attachWindow(mainWindow!)
    updateTrayMenu(core.getAppState())

    setTimeout(() => {
      const shouldCheck = core.store.settings.autoCheckUpdates && (app.isPackaged || Boolean(process.env.TIANYAO_UPDATE_FEED))
      if (shouldCheck) void core.checkUpdates(false)
    }, 3500)
  })

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow()
    showWindow()
  })

  app.on('window-all-closed', () => {
    // macOS 应用常驻菜单栏；关闭窗口由 close 事件处理
  })

  app.on('before-quit', (e) => {
    if (cleanedUp) return
    e.preventDefault()
    if (quitting) return
    quitting = true
    void core
      .shutdown()
      .catch(() => undefined)
      .finally(() => {
        cleanedUp = true
        if (tray) {
          tray.destroy()
          tray = null
        }
        app.quit()
      })
  })
}

function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (app.isReady() && core) createWindow()
  }
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
    app.dock?.show()
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    backgroundColor: '#090a0c',
    title: '天耀 Tianyao',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 20, y: 22 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false
    }
  })
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })
  mainWindow.on('close', (e) => {
    if (quitting || cleanedUp) return
    if (core?.store.settings.closeToTray) {
      e.preventDefault()
      mainWindow?.hide()
    } else {
      quitting = true
      e.preventDefault()
      app.quit()
    }
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (e, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    if (url.startsWith('file://')) return
    e.preventDefault()
    if (/^https:\/\//i.test(url)) void shell.openExternal(url)
  })

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
  if (core) core.attachWindow(mainWindow)
}

function createAppMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: '天耀 Tianyao',
      submenu: [
        { label: '关于天耀', role: 'about' },
        { type: 'separator' },
        {
          label: '检查更新…',
          click: () => {
            showWindow()
            void core.checkUpdates(true).then((s) => {
              if (s.phase === 'available' && mainWindow) {
                mainWindow.webContents.send('nav:open', { page: 'settings', focus: 'update' })
              }
            })
          }
        },
        { type: 'separator' },
        { label: '隐藏天耀', role: 'hide' },
        { label: '隐藏其他', role: 'hideOthers' },
        { label: '全部显示', role: 'unhide' },
        { type: 'separator' },
        { label: '退出天耀', accelerator: 'Command+Q', click: () => app.quit() }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销', role: 'undo' },
        { label: '重做', role: 'redo' },
        { type: 'separator' },
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        { label: '全选', role: 'selectAll' }
      ]
    },
    {
      label: '显示',
      submenu: [
        { label: '重新加载', role: 'reload' },
        { label: '切换全屏', role: 'togglefullscreen' },
        ...(app.isPackaged
          ? []
          : ([{ type: 'separator' }, { label: '开发者工具', role: 'toggleDevTools' }] as Electron.MenuItemConstructorOptions[]))
      ]
    },
    {
      label: '窗口',
      submenu: [
        { label: '最小化', role: 'minimize' },
        { label: '缩放', role: 'zoom' },
        { type: 'separator' },
        { label: '前置全部窗口', role: 'front' }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createTray(): void {
  try {
    const dir = getTrayDir()
    const img = nativeImage.createFromPath(join(dir, 'trayTemplate.png'))
    if (img.isEmpty()) return
    img.setTemplateImage(true)
    tray = new Tray(img)
    tray.setToolTip('天耀 Tianyao')
    tray.on('click', () => showWindow())
  } catch {
    tray = null
  }
}

function updateTrayMenu(state: AppState): void {
  if (!tray) return
  const proxy = state.proxy
  const items: Electron.MenuItemConstructorOptions[] = []
  if (proxy.running) {
    items.push({ label: `● 已连接 · ${proxy.nodeName || '代理节点'}`, enabled: false })
    items.push({ label: `本地代理 127.0.0.1:${proxy.port}`, enabled: false })
    items.push({ type: 'separator' })
    items.push({ label: '断开连接', click: () => void core.disconnectProxy().catch(() => undefined) })
  } else {
    items.push({ label: '○ 未连接', enabled: false })
    items.push({ type: 'separator' })
    if (state.nodes.length === 0) {
      items.push({ label: '暂无可用节点', enabled: false })
    } else {
      const quick = [...state.nodes].sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))).slice(0, 8)
      for (const n of quick) {
        items.push({
          label: `${n.favorite ? '★ ' : ''}${n.name}`,
          click: () => {
            void core.connectProxy(n.id).catch(() => undefined)
          }
        })
      }
    }
  }
  items.push({ type: 'separator' })
  items.push({ label: '打开天耀', click: () => showWindow() })
  items.push({
    label: '检查更新…',
    click: () => {
      showWindow()
      void core.checkUpdates(true)
    }
  })
  items.push({ type: 'separator' })
  items.push({ label: '退出天耀', click: () => app.quit() })
  tray.setContextMenu(Menu.buildFromTemplate(items))
}
