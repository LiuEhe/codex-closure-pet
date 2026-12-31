import { execFile, spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, delimiter, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { isRecord } from '../main/settings.js'

const exec = promisify(execFile)

function isExecutable(path: string) {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch { return false }
}

export function findOnPath(name: string) {
  const entries = (process.env.PATH ?? '').split(delimiter)
  if (process.platform === 'darwin') entries.push('/opt/homebrew/bin', '/usr/local/bin')
  for (const entry of entries) {
    const directory = entry.trim().replace(/^"|"$/g, '')
    if (!isAbsolute(directory)) continue
    const executable = join(directory, name)
    if (isExecutable(executable)) return executable
  }
}

// Desktop keeps several builds here, including directories containing only helpers.
async function desktopExecutables() {
  const local = process.env.LOCALAPPDATA
  if (!local || !isAbsolute(local)) return []
  const bin = join(local, 'OpenAI', 'Codex', 'bin')
  const entries = await readdir(bin, { withFileTypes: true }).catch(() => [])
  const candidates: { path: string; modified: number }[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^[0-9a-f]{16}$/i.test(entry.name)) continue
    const path = join(bin, entry.name, 'codex.exe')
    const info = await lstat(path).catch(() => undefined)
    if (info?.isFile()) candidates.push({ path, modified: info.mtimeMs })
  }
  return candidates.sort((a, b) => b.modified - a.modified)
}

export async function findCodexExecutable() {
  if (process.platform === 'darwin') {
    const executable = findOnPath('codex')
    if (executable) return executable
    for (const applications of ['/Applications', join(homedir(), 'Applications')]) {
      const bundled = join(applications, 'Codex.app', 'Contents', 'Resources', 'codex')
      if (isExecutable(bundled)) return bundled
    }
    throw new Error('找不到本机 Codex。请将 Codex.app 放入「应用程序」，或在终端安装 Codex CLI 后从该终端启动桌宠。')
  }
  // WindowsApps can pass an access check but still reject process creation.
  let denied = false
  const tried = new Set<string>()
  async function runnable(path: string) {
    const key = path.toLowerCase()
    if (tried.has(key)) return false
    tried.add(key)
    try {
      const { stdout } = await exec(path, ['--version'], { windowsHide: true, timeout: 3000, maxBuffer: 16384 })
      return /^codex-cli\s/i.test(stdout.trim())
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'EPERM' || code === 'EACCES') denied = true
      return false
    }
  }
  const pathExecutable = findOnPath('codex.exe')
  if (pathExecutable && await runnable(pathExecutable)) return pathExecutable
  for (const { path } of await desktopExecutables()) {
    if (await runnable(path)) return path
  }

  // Explorer does not always inherit the PATH of an interactive terminal.
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  try {
    const { stdout } = await exec(powershell, [
      '-NoProfile', '-NonInteractive', '-Command',
      "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); " +
      "Get-AppxPackage -Name 'OpenAI.Codex' | ForEach-Object { Join-Path $_.InstallLocation 'app\\resources\\codex.exe' }",
    ], { windowsHide: true, timeout: 4000, maxBuffer: 16384 })
    for (const line of stdout.split(/\r?\n/)) {
      const bundled = line.trim()
      if (isAbsolute(bundled) && basename(bundled).toLowerCase() === 'codex.exe' && await runnable(bundled)) return bundled
    }
  } catch { /* Store discovery is optional. */ }
  if (denied) throw new Error('Windows 拒绝启动 codex.exe。请先打开一次 Codex Desktop，或将可运行的 Codex CLI 所在目录加入 PATH 后重启桌宠。')
  throw new Error('找不到可运行的 Codex CLI。请启动 Codex Desktop，或将 codex.exe 所在目录加入 PATH 后重启桌宠。')
}

export type Call = (method: string, params?: object) => Promise<unknown>

type Stream = (thread: string, turn: string) => void

export function createConnection(executable: string, cwd: string, stream?: Stream) {
  const child = spawn(executable, ['app-server', '--stdio'], {
    cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  })
  const output = createInterface({ input: child.stdout, crlfDelay: Infinity })
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>()
  let id = 0
  let failed: Error | undefined

  function fail(error: Error) {
    failed ??= error
    for (const request of pending.values()) {
      clearTimeout(request.timer)
      request.reject(error)
    }
    pending.clear()
  }
  const closed = new Promise<void>((resolve) => child.once('close', () => {
    fail(new Error('本机 Codex App Server 已关闭。'))
    resolve()
  }))
  child.on('error', () => fail(new Error('无法启动本机 Codex App Server。')))
  child.stdin.on('error', () => fail(new Error('无法连接本机 Codex App Server。')))
  output.on('line', (line) => {
    if (!line || line.length > 4 * 1024 * 1024) return
    let reply: unknown
    try { reply = JSON.parse(line) } catch { return }
    if (!isRecord(reply)) return
    if (reply.method === 'item/agentMessage/delta' && isRecord(reply.params)) {
      const { threadId, turnId, delta } = reply.params
      if (typeof threadId === 'string' && typeof turnId === 'string' && typeof delta === 'string' && delta) {
        stream?.(threadId, turnId)
      }
      return
    }
    if (typeof reply.id !== 'number' || reply.method !== undefined) return
    const request = pending.get(reply.id)
    if (!request) return
    pending.delete(reply.id)
    clearTimeout(request.timer)
    if (reply.error) request.reject(new Error('Codex 未能执行请求。'))
    else request.resolve(reply.result)
  })

  const call: Call = (method, params) => new Promise((resolve, reject) => {
    if (failed) { reject(failed); return }
    const requestId = ++id
    const timer = setTimeout(() => {
      pending.delete(requestId)
      reject(new Error('等待 Codex 响应超时。'))
    }, method === 'account/rateLimits/read' ? 25000 : 10000)
    pending.set(requestId, { resolve, reject, timer })
    child.stdin.write(JSON.stringify({ id: requestId, method, params }) + '\n')
  })

  const ready = call('initialize', { clientInfo: { name: 'codex_closure_pet', version: '1.2.1' } }).then(() => {
    child.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n')
    return call
  })
  let closing = false
  async function close() {
    if (closing) return closed
    closing = true
    fail(new Error('Codex 操作已取消。'))
    child.stdin.end()
    const stop = setTimeout(() => child.kill(), 750)
    await closed
    clearTimeout(stop)
    output.close()
  }
  return { ready, close, closed }
}

export async function withAppServer<T>(executable: string, cwd: string, work: (call: Call) => Promise<T>,
    signal?: AbortSignal): Promise<T> {
  const server = createConnection(executable, cwd)
  const abort = () => void server.close()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  try { return await work(await server.ready) }
  finally {
    signal?.removeEventListener('abort', abort)
    await server.close()
  }
}

// The process is owned by the pet. Never resume, inject into, or interrupt
// another client's thread to obtain notifications.
export function sharedServer(executable: () => Promise<string>, cwd: string, stream: Stream,
    log: (message: string) => void) {
  let current: ReturnType<typeof createConnection> | undefined
  let idle: NodeJS.Timeout | undefined
  let users = 0
  let closed = false
  function release() {
    clearTimeout(idle)
    void current?.close()
    current = undefined
  }
  async function run<T>(work: (call: Call) => Promise<T>) {
    const path = await executable()
    if (closed) throw new Error('桌宠已退出')
    clearTimeout(idle)
    users++
    if (!current) {
      const started = Date.now()
      const connection = current = createConnection(path, cwd, stream)
      connection.closed.then(() => { if (current === connection) current = undefined })
      connection.ready.then(() => log('Codex 连接启动 ' + (Date.now() - started) + 'ms'),
        () => { if (current === connection) release() })
    }
    try { return await work(await current.ready) }
    finally {
      if (!--users && !closed) idle = setTimeout(release, 120000)
    }
  }
  return { run, close() { closed = true; release() } }
}
