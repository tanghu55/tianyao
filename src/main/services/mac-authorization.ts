import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'

// Apple TN2065: the authorization window belongs to one running script.
// The parent writes only an operation index. No passwords or shell input on the pipe.
export const AUTH_SCRIPT = `
ObjC.import('Foundation')
function run(commands) {
  const app = Application.currentApplication()
  app.includeStandardAdditions = true
  const input = $.NSFileHandle.fileHandleWithStandardInput
  const output = $.NSFileHandle.fileHandleWithStandardOutput
  while (true) {
    const op = $.NSString.alloc.initWithDataEncoding(input.readDataOfLength(1), $.NSUTF8StringEncoding).js
    if ((op !== '0' && op !== '1') || !commands[op]) return
    let error = ''
    try {
      app.doShellScript(commands[op], { administratorPrivileges: true })
    } catch (e) {
      error = String(e) + ' (' + e.errorNumber + ')'
    }
    output.writeData($(JSON.stringify(error) + '\\n').dataUsingEncoding($.NSUTF8StringEncoding))
    if (error) return
  }
}`

/** Non-root osascript process. macOS decides whether each request needs a prompt. */
export class MacAuthorization {
  private child?: ChildProcessWithoutNullStreams
  private commands?: readonly [string, string]
  private expiresAt = 0
  private expiry?: NodeJS.Timeout
  private pending?: (error: string) => void

  private launch(commands: readonly [string, string]): ChildProcessWithoutNullStreams {
    return spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', AUTH_SCRIPT, ...commands])
  }

  close(): void {
    clearTimeout(this.expiry)
    this.expiry = undefined
    const child = this.child
    this.child = undefined
    this.commands = undefined
    this.expiresAt = 0
    child?.stdin.end()
    this.pending?.('授权会话已结束')
  }

  async run(commands: readonly [string, string], op: 0 | 1): Promise<void> {
    if (this.pending) throw new Error('正在等待系统授权')
    if (!this.child || this.commands?.[op] !== commands[op] || Date.now() >= this.expiresAt) {
      this.close()
      const child = this.launch(commands)
      this.child = child
      this.commands = commands
      let stderr = ''
      child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-400) })
      const failed = (): void => {
        if (this.child !== child) return
        this.pending?.(stderr.trim() || '系统授权进程已退出')
        this.close()
      }
      child.once('error', failed)
      child.stdin.on('error', failed)
      child.once('close', failed)
      createInterface({ input: child.stdout }).on('line', line => {
        if (this.child !== child) return
        try {
          const result = JSON.parse(line)
          if (typeof result !== 'string') return failed()
          this.pending?.(result)
        } catch {
          failed()
        }
      })
    }
    const child = this.child
    clearTimeout(this.expiry)
    this.expiry = undefined
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        child.kill()
        this.pending?.('系统授权超时')
      }, 120_000)
      this.pending = error => {
        this.pending = undefined
        clearTimeout(timeout)
        if (error) {
          this.close()
          reject(new Error(error))
        } else {
          // Never extend the session on repeated requests.
          this.expiresAt ||= Date.now() + 300_000
          this.expiry = setTimeout(() => this.close(), Math.max(0, this.expiresAt - Date.now()))
          resolve()
        }
      }
      child.stdin.write(String(op))
    })
  }
}
