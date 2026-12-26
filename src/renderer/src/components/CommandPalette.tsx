import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import {
  Cable,
  CornerDownLeft,
  Download,
  LayoutDashboard,
  Play,
  Plus,
  Power,
  RefreshCw,
  ScrollText,
  Search,
  Server,
  Settings2,
  ShieldCheck,
  Sparkles,
  Waypoints
} from 'lucide-react'
import { MODE_META, PROTOCOL_META } from '@shared/constants'
import { useApp, type PageId } from '../context'
import { cls } from '../lib/format'
import { ProtocolBadge } from './ui'

interface PaletteItem {
  id: string
  group: string
  label: string
  hint?: string
  icon: ReactNode
  keywords?: string
  run: () => void
}

export function CommandPalette(props: { onClose: () => void }): JSX.Element {
  const app = useApp()
  const { state } = app
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const items = useMemo<PaletteItem[]>(() => {
    const go = (page: PageId, label: string, icon: ReactNode, keywords: string): PaletteItem => ({
      id: `page-${page}`,
      group: '页面',
      label,
      hint: '前往',
      icon,
      keywords,
      run: () => {
        props.onClose()
        app.navigate(page)
      }
    })
    const list: PaletteItem[] = [
      go('dashboard', '仪表盘', <LayoutDashboard size={16} />, 'dashboard 首页 概览'),
      go('servers', 'VPS 服务器', <Server size={16} />, 'servers vps ssh 部署'),
      go('nodes', '代理节点', <Waypoints size={16} />, 'nodes 节点 订阅 导入'),
      go('client', '连接控制台', <Cable size={16} />, 'client 代理 连接 客户端 模式'),
      go('logs', '运行日志', <ScrollText size={16} />, 'logs 日志'),
      go('settings', '设置', <Settings2 size={16} />, 'settings 设置 更新 主题 端口')
    ]

    const quick: PaletteItem[] = [
      {
        id: 'act-add-server',
        group: '快捷操作',
        label: '添加 VPS 服务器',
        hint: 'SSH 连接',
        icon: <Plus size={16} />,
        keywords: 'add server vps 添加 服务器',
        run: () => {
          props.onClose()
          app.openAddServer()
        }
      },
      {
        id: 'act-import',
        group: '快捷操作',
        label: '导入节点 / 添加订阅',
        icon: <Download size={16} />,
        keywords: 'import 导入 订阅 链接 subscription',
        run: () => {
          props.onClose()
          app.openImportNodes()
        }
      },
      {
        id: 'act-update',
        group: '快捷操作',
        label: '检查应用更新',
        icon: <RefreshCw size={16} />,
        keywords: 'update 更新 升级 github',
        run: () => {
          props.onClose()
          app.openUpdateModal()
          void app.checkUpdates(true)
        }
      },
      {
        id: 'act-update-modal',
        group: '快捷操作',
        label: '打开更新窗口',
        icon: <Sparkles size={16} />,
        keywords: 'update 更新 版本',
        run: () => {
          props.onClose()
          app.openUpdateModal()
        }
      }
    ]
    if (state.proxy.running) {
      quick.push(
        {
          id: 'act-latency',
          group: '快捷操作',
          label: '测试当前节点真实延迟',
          icon: <Play size={16} />,
          keywords: 'latency 延迟 测速 ping',
          run: () => {
            props.onClose()
            void window.tianyao.proxy
              .testLatency()
              .then((ms) => {
                if (ms) app.notify('success', '延迟测试完成', `${ms} ms`)
                else app.notify('warn', '延迟测试超时', '当前节点可能不可达')
              })
              .catch((e: any) => app.notify('error', '延迟测试失败', String(e?.message || e)))
          }
        },
        {
          id: 'act-disconnect',
          group: '快捷操作',
          label: '断开代理连接',
          hint: '当前节点：' + (state.proxy.nodeName || ''),
          icon: <Power size={16} />,
          keywords: 'disconnect 断开 停止 关闭 代理',
          run: () => {
            props.onClose()
            void app.disconnectProxy()
          }
        },
        {
          id: 'act-tun',
          group: '快捷操作',
          label: state.proxy.tunActive ? '关闭 TUN 模式' : '开启 TUN 模式',
          hint: state.proxy.tunActive ? '虚拟网卡正在接管全局流量' : '虚拟网卡全局接管 · 需要管理员授权',
          icon: <Waypoints size={16} />,
          keywords: 'tun utun 虚拟网卡 全局 vpn 模式',
          run: () => {
            props.onClose()
            void app.setTunMode(!state.proxy.tunActive)
          }
        },
        {
          id: 'act-sysproxy',
          group: '快捷操作',
          label: state.proxy.systemProxyActive ? '关闭 macOS 系统代理' : '开启 macOS 系统代理',
          icon: <ShieldCheck size={16} />,
          keywords: 'system proxy 系统代理 macos',
          run: () => {
            props.onClose()
            void app.setSystemProxy(!state.proxy.systemProxyActive)
          }
        }
      )
    }

    const modeList: PaletteItem[] = (['rule', 'global', 'direct'] as const).map((m) => ({
      id: `mode-${m}`,
      group: '路由模式',
      label: `切换为${MODE_META[m].label}`,
      hint: MODE_META[m].desc,
      icon: <Cable size={16} />,
      keywords: `mode 模式 ${MODE_META[m].label} ${m}`,
      run: () => {
        props.onClose()
        void app.setProxyMode(m)
      }
    }))

    const nodeList: PaletteItem[] = [...state.nodes]
      .sort((a, b) => {
        const fav = Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))
        return fav !== 0 ? fav : (a.latencyMs ?? 99999) - (b.latencyMs ?? 99999)
      })
      .slice(0, 40)
      .map((n) => ({
        id: `node-${n.id}`,
        group: '连接节点',
        label: n.name,
        hint: `${PROTOCOL_META[n.protocol]?.short || n.protocol} · ${n.host}:${n.port}${n.latencyMs ? ` · ${Math.round(n.latencyMs)} ms` : ''}`,
        icon: <ProtocolBadge protocol={n.protocol} size="sm" />,
        keywords: `node 节点 ${n.name} ${n.host} ${PROTOCOL_META[n.protocol]?.label || ''}`,
        run: () => {
          props.onClose()
          void app.connectNode(n.id).then((ok) => {
            if (ok) app.notify('success', '代理已连接', n.name)
          })
        }
      }))

    return [...list, ...quick, ...modeList, ...nodeList]
  }, [state, app, props])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter((it) => `${it.label} ${it.hint || ''} ${it.keywords || ''} ${it.group}`.toLowerCase().includes(q))
  }, [items, query])

  useEffect(() => {
    setIndex(0)
  }, [query])

  useEffect(() => {
    if (index >= filtered.length) setIndex(Math.max(0, filtered.length - 1))
  }, [filtered, index])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${index}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const runAt = (i: number): void => {
    const it = filtered[i]
    if (it) it.run()
  }

  const groups: { name: string; entries: { item: PaletteItem; i: number }[] }[] = []
  filtered.forEach((item, i) => {
    let g = groups.find((x) => x.name === item.group)
    if (!g) {
      g = { name: item.group, entries: [] }
      groups.push(g)
    }
    g.entries.push({ item, i })
  })

  return (
    <div
      className="palette-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div className="palette" role="dialog" aria-modal="true">
        <div className="palette-input-row">
          <Search size={17} />
          <input
            ref={inputRef}
            className="palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索页面、节点、操作…"
            spellCheck={false}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setIndex((i) => Math.min(filtered.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setIndex((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                runAt(index)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                props.onClose()
              }
            }}
          />
          <kbd className="kbd">ESC</kbd>
        </div>
        <div className="palette-list" ref={listRef}>
          {filtered.length === 0 && (
            <div className="palette-empty">
              <Search size={20} />
              <span>没有找到与「{query}」相关的结果</span>
            </div>
          )}
          {groups.map((g) => (
            <div className="palette-group" key={g.name}>
              <div className="palette-group-title">{g.name}</div>
              {g.entries.map(({ item, i }) => (
                <button
                  key={item.id}
                  type="button"
                  data-idx={i}
                  className={cls('palette-item', i === index && 'selected')}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => runAt(i)}
                >
                  <span className="palette-item-icon">{item.icon}</span>
                  <span className="palette-item-label">{item.label}</span>
                  {item.hint && <span className="palette-item-hint">{item.hint}</span>}
                  {i === index && <CornerDownLeft size={13} className="palette-item-enter" />}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="palette-foot">
          <span>
            <kbd className="kbd">↑</kbd>
            <kbd className="kbd">↓</kbd> 选择
          </span>
          <span>
            <kbd className="kbd">↵</kbd> 执行
          </span>
          <span>
            <kbd className="kbd">esc</kbd> 关闭
          </span>
          <span className="palette-foot-right">天耀 · 命令面板</span>
        </div>
      </div>
    </div>
  )
}
