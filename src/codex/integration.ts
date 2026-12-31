import { execFile, type ExecFileException } from 'node:child_process'
import { constants } from 'node:fs'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { setTimeout as pause } from 'node:timers/promises'
import { isRecord, writeJson } from '../main/settings.js'
import { findOnPath } from './app-server.js'
import type { Call } from './app-server.js'

const exec = promisify(execFile)
const pluginId = 'codex-closure-pet@closure-pet-local'

export async function installCodexIntegration(executable: string, resources: string, directory: string,
    signal?: AbortSignal) {
  const mac = process.platform === 'darwin'
  const node = findOnPath(mac ? 'node' : 'node.exe')
  if (!node) throw new Error(mac
    ? 'Codex Hooks 需要 Node.js。请在安装 Node.js 后从可以运行 node 的终端启动桌宠。'
    : 'Codex Hooks 需要 Node.js。请将 node.exe 加入 Windows PATH 后重启 Codex。')
  const config = resolve(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml')
  const backup = config + '.closure-pet-' + new Date().toISOString().replace(/[:.]/g, '-') + '.bak'
  try { await copyFile(config, backup, constants.COPYFILE_EXCL) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error('备份 Codex 配置失败，未安装插件。')
    }
  }

  const marketplace = join(directory, 'marketplace')
  const sourceFiles = [
    ['codex-plugin/.codex-plugin/plugin.json', 'codex-plugin/.codex-plugin/plugin.json'],
    ['codex-plugin/hooks/hooks.json', 'codex-plugin/hooks/hooks.json'],
    ['codex-plugin/hooks/send.cjs', 'codex-plugin/hooks/send.cjs'],
    ['scripts/marketplace.json', '.agents/plugins/marketplace.json'],
  ]
  for (const [source, destination] of sourceFiles) {
    const target = join(marketplace, destination)
    await mkdir(dirname(target), { recursive: true })
    await copyFile(join(resources, source), target)
  }
  if (mac) {
    // Finder-launched Codex may not inherit the terminal's Node.js PATH.
    const file = join(marketplace, 'codex-plugin', 'hooks', 'hooks.json')
    const config = JSON.parse(await readFile(file, 'utf8')) as {
      hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>
    }
    const shellNode = "'" + node.replaceAll("'", "'\\''") + "'"
    for (const groups of Object.values(config.hooks)) {
      for (const group of groups) {
        for (const hook of group.hooks) hook.command = hook.command.replace(/^node /, () => shellNode + ' ')
      }
    }
    writeJson(file, config)
  }

  const options = { cwd: directory, windowsHide: true, timeout: 15000, maxBuffer: 128 * 1024, signal }
  let stage = '注册本地插件市场'
  try {
    await exec(executable, ['plugin', 'marketplace', 'add', marketplace], options)
    stage = '安装桌宠插件'
    await exec(executable, ['plugin', 'add', pluginId], options)
  } catch (error) {
    signal?.throwIfAborted()
    // Never expose the command, configuration paths or CLI diagnostics in the dialog.
    const { code, killed } = error as ExecFileException
    if (code === 'EPERM' || code === 'EACCES' || code === 'ENOENT') {
      throw new Error(`${stage}时无法启动 Codex CLI（${code}）。请确认 Codex CLI 可运行后重试。`)
    }
    if (killed) throw new Error(`Codex ${stage}超时，请稍后重试。`)
    const status = typeof code === 'number' ? `（退出码 ${code}）` : ''
    throw new Error(`Codex ${stage}失败${status}。请检查 Codex CLI 版本、配置和本地插件安装权限。`)
  }
}

export interface TaskInfo {
  thread: string
  title?: string
  running?: boolean
  outcome?: 'completed' | 'error' | 'interrupted'
  started?: number
  ended?: number
  duration?: number
}

function millis(value: unknown, scale = 1) {
  if (typeof value !== 'number' || value < 0 || !Number.isFinite(value) || value * scale > 8.64e15) return
  return Math.round(value * scale)
}

async function readHeader(call: Call, threadId: string, turnId: string, signal?: AbortSignal): Promise<TaskInfo | undefined> {
  let cursor: string | undefined
  for (let page = 0; page < 5; page++) {
    signal?.throwIfAborted()
    const result = await call('thread/turns/list', { threadId, itemsView: 'notLoaded', limit: 10, ...(cursor ? { cursor } : {}) })
    if (!isRecord(result) || !Array.isArray(result.data)) return
    const turn = result.data.find((entry: unknown) => isRecord(entry) && entry.id === turnId)
    if (isRecord(turn)) {
      const ended = millis(turn.completedAt, 1000)
      const duration = millis(turn.durationMs)
      // A separate App Server can label another client's live turn "interrupted"
      // until its end is persisted. Keep the metadata, but don't end live work
      // on that provisional status. The Interrupt hook is authoritative on its own.
      const outcome = turn.status === 'failed' ? 'error' : turn.status === 'completed' ? 'completed'
        : turn.status === 'interrupted' && (ended !== undefined || duration !== undefined) ? 'interrupted' : undefined
      return { thread: threadId, outcome, ...(turn.status === 'inProgress' ? { running:true } : {}), started: millis(turn.startedAt, 1000),
        ended, duration }
    }
    if (typeof result.nextCursor !== 'string' || !result.nextCursor) return
    cursor = result.nextCursor
  }
}

export async function readTurnOutcome(call: Call, threadId: string, turnId: string) {
  return (await readHeader(call, threadId, turnId))?.outcome
}

// A fork can share its parent's session id. Never infer the title from the
// latest thread, a message preview, or the working directory.
export async function resolveTurn(call: Call, session: string, turn: string, signal: AbortSignal,
    knownThread?: string): Promise<TaskInfo | undefined> {
  const ids = new Set([knownThread ?? session])
  let certain = true
  if (!knownThread) {
    const recent = await call('thread/list', { limit: 25 }).catch(() => undefined)
    if (isRecord(recent) && Array.isArray(recent.data)) {
      for (const candidate of recent.data) {
        if (isRecord(candidate) && candidate.sessionId === session && typeof candidate.id === 'string') ids.add(candidate.id)
      }
    } else certain = false
  }
  let match: TaskInfo | undefined
  for (const id of ids) {
    signal.throwIfAborted()
    const row = await readHeader(call, id, turn, signal).catch(() => { certain = false; return undefined })
    if (!row) continue
    if (match) return
    match = row
  }
  if (!match) return
  signal.throwIfAborted()
  if (certain) {
    const detail = await call('thread/read', { threadId: match.thread, includeTurns: false }).catch(() => undefined)
    const thread = isRecord(detail) ? detail.thread : undefined
    if (isRecord(thread) && thread.id === match.thread && typeof thread.name === 'string') {
      match.title = thread.name.trim().slice(0, 256) || undefined
    }
  }
  return match
}

export async function waitForTurnOutcome(call: Call, sessionId: string, turnId: string, signal: AbortSignal,
    found?: (info: TaskInfo) => void, knownThread?: string) {
  for (const delay of [0, 100, 250, 500, 850, 1250, 2000, 3000]) {
    signal.throwIfAborted()
    if (delay) await pause(delay, undefined, { signal })
    const row = await resolveTurn(call, sessionId, turnId, signal, knownThread)
    if (row?.title) knownThread = row.thread
    if (row?.outcome) {
      found?.(row)
      return row.outcome
    }
  }
}
