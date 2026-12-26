import { randomUUID } from 'node:crypto'
import type { LogEntry, LogLevel, LogSource } from '../../shared/types'

export type LogListener = (entry: LogEntry) => void

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g

export function stripAnsi(text: string): string {
  return text.replace(ANSI_RE, '')
}

export class Logger {
  private entries: LogEntry[] = []
  private listeners = new Set<LogListener>()
  private readonly max = 1200

  add(level: LogLevel, source: LogSource, message: string): LogEntry {
    const clean = stripAnsi(String(message)).replace(/\r/g, '').trimEnd()
    const entry: LogEntry = {
      id: randomUUID(),
      ts: Date.now(),
      level,
      source,
      message: clean.length > 4000 ? `${clean.slice(0, 4000)}…` : clean
    }
    this.entries.push(entry)
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max)
    for (const l of this.listeners) {
      try {
        l(entry)
      } catch {
        /* ignore */
      }
    }
    return entry
  }

  info(source: LogSource, message: string): LogEntry {
    return this.add('info', source, message)
  }
  success(source: LogSource, message: string): LogEntry {
    return this.add('success', source, message)
  }
  warn(source: LogSource, message: string): LogEntry {
    return this.add('warn', source, message)
  }
  error(source: LogSource, message: string): LogEntry {
    return this.add('error', source, message)
  }

  recent(limit = 400): LogEntry[] {
    return this.entries.slice(-limit)
  }

  all(): LogEntry[] {
    return [...this.entries]
  }

  clear(): void {
    this.entries = []
  }

  subscribe(listener: LogListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
