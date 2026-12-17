import { execFile } from 'node:child_process'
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
  try {
    await exec(executable, ['plugin', 'marketplace', 'add', marketplace], options)
    await exec(executable, ['plugin', 'add', pluginId], options)
  } catch {
    throw new Error('Codex 安装本地插件失败。请检查当前工作区是否允许安装本地插件。')
  }
}

export async function readTurnOutcome(call: Call, threadId: string, turnId: string) {
  const result = await call('thread/turns/list', { threadId, itemsView: 'notLoaded', limit: 10 })
  if (!isRecord(result) || !Array.isArray(result.data)) return
  const turn = result.data.find((entry: unknown) => isRecord(entry) && entry.id === turnId)
  if (!isRecord(turn)) return
  if (turn.status === 'completed' || turn.status === 'interrupted') return turn.status
  if (turn.status === 'failed') return 'error'
}

export async function waitForTurnOutcome(call: Call, sessionId: string, turnId: string, signal: AbortSignal) {
  let threadIds = [sessionId]
  const delays = [0, 100, 250, 500, 850, 1250, 2000, 3000]
  for (const [attempt, delay] of delays.entries()) {
    signal.throwIfAborted()
    if (delay) await pause(delay, undefined, { signal })
    for (const threadId of threadIds) {
      try {
        const outcome = await readTurnOutcome(call, threadId, turnId)
        if (outcome) return outcome
      } catch {
        if (signal.aborted) return
      }
    }
    // Forks share the original session ID, but their turn history uses the fork's thread ID.
    if (attempt !== 1 && attempt !== 4) continue
    const recent = await call('thread/list', { limit: 25 }).catch(() => undefined)
    if (!isRecord(recent) || !Array.isArray(recent.data)) continue
    const related = recent.data.flatMap((thread: unknown) => isRecord(thread) &&
      thread.sessionId === sessionId && typeof thread.id === 'string' && thread.id !== sessionId ? [thread.id] : [])
    threadIds = [sessionId, ...new Set(related.slice(0, 4))]
  }
}
