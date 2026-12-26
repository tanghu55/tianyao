import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { ArrowDownToLine, Download, ScrollText, Search, Trash2, X } from 'lucide-react'
import type { LogLevel, LogSource } from '@shared/types'
import { useApp } from '../context'
import { cls, LEVEL_LABEL, fmtClock, fmtDateTime } from '../lib/format'
import { ConfirmDialog, EmptyState, Segmented, Switch } from '../components/ui'

const SOURCE_LABEL: Record<LogSource, string> = {
  app: '应用',
  ssh: 'SSH',
  deploy: '部署',
  core: '内核',
  proxy: '代理',
  update: '更新'
}
const SOURCES: LogSource[] = ['app', 'ssh', 'deploy', 'core', 'proxy', 'update']
type LevelFilter = 'all' | LogLevel
type SourceFilter = 'all' | LogSource

export function Logs(): JSX.Element {
  const app = useApp()
  const { logs } = app
  const [level, setLevel] = useState<LevelFilter>('all')
  const [source, setSource] = useState<SourceFilter>('all')
  const [query, setQuery] = useState('')
  const [follow, setFollow] = useState(true)
  const [confirmClear, setConfirmClear] = useState(false)
  const [exporting, setExporting] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return logs.filter((e) => {
      if (level !== 'all' && e.level !== level) return false
      if (source !== 'all' && e.source !== source) return false
      if (q && !e.message.toLowerCase().includes(q) && !SOURCE_LABEL[e.source].toLowerCase().includes(q)) return false
      return true
    })
  }, [logs, level, source, query])

  useEffect(() => {
    if (!follow || !bodyRef.current) return
    bodyRef.current.scrollTop = bodyRef.current.scrollHeight
  }, [filtered, follow])

  const counts = useMemo(() => {
    const c = { error: 0, warn: 0 }
    for (const e of logs) {
      if (e.level === 'error') c.error++
      else if (e.level === 'warn') c.warn++
    }
    return c
  }, [logs])

  const doExport = async (): Promise<void> => {
    if (exporting) return
    setExporting(true)
    try {
      const path = await window.tianyao.logs.export()
      if (path) app.notify('success', '日志已导出', path)
    } catch (e: any) {
      app.notify('error', '导出失败', String(e?.message || e))
    } finally {
      setExporting(false)
    }
  }

  const scrollToBottom = (): void => {
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight
  }

  return (
    <div className="page logs-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">运行观测 / OBSERVABILITY</div>
          <h1>事件记录</h1>
          <p className="page-sub">SSH 连接、远程部署、代理内核与应用事件实时汇总，共 {logs.length} 条记录。</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-secondary" onClick={() => void doExport()} disabled={exporting || logs.length === 0}>
            <Download size={15} /> 导出日志
          </button>
          <button className="btn btn-danger-soft" onClick={() => setConfirmClear(true)} disabled={logs.length === 0}>
            <Trash2 size={15} /> 清空
          </button>
        </div>
      </div>

      <div className="card logs-toolbar">
        <div className="logs-search search-box">
          <Search size={15} />
          <input
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索日志内容…"
            spellCheck={false}
          />
          {query && (
            <button className="search-clear" onClick={() => setQuery('')} title="清空搜索">
              <X size={13} />
            </button>
          )}
        </div>
        <Segmented<LevelFilter>
          value={level}
          onChange={setLevel}
          options={[
            { value: 'all', label: `全部 ${logs.length}` },
            { value: 'info', label: '信息' },
            { value: 'success', label: '成功' },
            { value: 'warn', label: `警告${counts.warn ? ` ${counts.warn}` : ''}` },
            { value: 'error', label: `错误${counts.error ? ` ${counts.error}` : ''}` }
          ]}
        />
        <div className="logs-sources">
          <button className={cls('log-source-chip', source === 'all' && 'active')} onClick={() => setSource('all')}>
            全部来源
          </button>
          {SOURCES.map((s) => (
            <button key={s} className={cls('log-source-chip', `src-${s}`, source === s && 'active')} onClick={() => setSource(s)}>
              {SOURCE_LABEL[s]}
            </button>
          ))}
        </div>
        <div className="logs-follow">
          <span className="logs-follow-label">
            <ArrowDownToLine size={13} /> 自动滚动
          </span>
          <Switch small label="自动滚动" checked={follow} onChange={setFollow} />
        </div>
      </div>

      <div className="logs-terminal">
        <div className="logs-term-head">
          <span className="term-dots">
            <i />
            <i />
            <i />
          </span>
          <span className="logs-term-title">
            <ScrollText size={13} /> tianyao.log
          </span>
          <span className="logs-term-meta mono">
            显示 {filtered.length} / 共 {logs.length} 条
          </span>
        </div>
        <div
          className="logs-term-body"
          ref={bodyRef}
          onScroll={(e) => {
            const el = e.currentTarget
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 28
            if (atBottom !== follow) setFollow(atBottom)
          }}
        >
          {filtered.length === 0 ? (
            <div className="logs-empty">
              <EmptyState
                compact
                icon={<ScrollText size={20} />}
                title={logs.length === 0 ? '还没有日志' : '没有匹配的日志'}
                desc={logs.length === 0 ? '部署服务器、连接节点或应用更新后，事件会实时出现在这里。' : '试试调整级别、来源筛选或搜索关键词。'}
                actions={
                  logs.length > 0 ? (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setLevel('all')
                        setSource('all')
                        setQuery('')
                      }}
                    >
                      重置筛选
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            filtered.map((e) => (
              <div className={cls('log-row', `lvl-${e.level}`)} key={e.id} title={fmtDateTime(e.ts)}>
                <span className="log-time mono">{fmtClock(e.ts)}</span>
                <span className={cls('log-level', `lvl-${e.level}`)}>{LEVEL_LABEL[e.level]}</span>
                <span className={cls('log-source', `src-${e.source}`)}>{SOURCE_LABEL[e.source]}</span>
                <span className="log-msg">{e.message}</span>
              </div>
            ))
          )}
        </div>
        {follow && filtered.length > 0 && (
          <button className="logs-jump" onClick={scrollToBottom} title="滚动到底部">
            <ArrowDownToLine size={13} />
          </button>
        )}
      </div>

      {confirmClear && (
        <ConfirmDialog
          title="清空运行日志"
          danger
          confirmLabel="清空日志"
          message={
            <>
              确定要清空当前全部 <b>{logs.length}</b> 条运行日志吗？
              <div className="confirm-hint">清空后无法恢复，但不会影响服务器、节点与代理配置。</div>
            </>
          }
          onClose={() => setConfirmClear(false)}
          onConfirm={async () => {
            try {
              await window.tianyao.logs.clear()
              app.notify('info', '日志已清空')
            } catch (e: any) {
              app.notify('error', '清空失败', String(e?.message || e))
              throw e
            }
          }}
        />
      )}
    </div>
  )
}
