import type { Stats } from '../productivity/statistics.js'
import { dialog } from 'electron'
import type { Companion } from '../companion/profile.js'
import type { MenuItemConstructorOptions } from 'electron'
import { existsSync } from 'node:fs'
import { findCodexExecutable, sharedServer } from '../codex/app-server.js'
import { join } from 'node:path'
import { TaskBook } from './task-book.js'
import type { TaskInfo } from '../codex/integration.js'
import { installCodexIntegration, resolveTurn, waitForTurnOutcome } from '../codex/integration.js'
import { queryQuota } from '../codex/quota.js'
import { monitorQuota, type QuotaState } from '../codex/quota-monitor.js'
import type { Event } from '../bridge/events.js'

export function createCodexMenu(directory: string, resources: string, ingestOutcome: (event: Event) => void,
    openSettings: () => void, showQuota: (state: QuotaState) => void,
    log: (message: string) => void, profile:Companion, stats:Stats) {
  const lifetime = new AbortController()
  let executable: Promise<string> | undefined
  let connecting = false

  async function codex() {
    if (executable && !existsSync(await executable)) executable = undefined
    return executable ??= findCodexExecutable().catch((error: unknown) => {
      executable = undefined
      throw error
    })
  }

  async function connect() {
    if (connecting || lifetime.signal.aborted) return
    connecting = true
    try {
      const { response } = await dialog.showMessageBox({
        type: 'question', title: '连接 Codex',
        message: '安装桌宠的本地 Codex 插件？',
        detail: '会先备份 Codex 配置。安装后重开 Codex Desktop，在设置 → Hooks 审阅并信任桌宠钩子。',
        buttons: ['安装插件', '取消'], defaultId: 0, cancelId: 1, noLink: true,
      })
      if (response !== 0 || lifetime.signal.aborted) return
      await installCodexIntegration(await codex(), resources, directory, lifetime.signal)
      if (!lifetime.signal.aborted) await dialog.showMessageBox({
        type: 'info', title: 'Codex 插件已安装', message: '还需在 Codex 中信任钩子',
        detail: '重开 Codex Desktop，在设置 → Hooks 找到 codex-closure-pet 并审阅信任。可以在新对话中验证思考、工作和完成提醒。',
      })
    } catch (error) {
      if (!lifetime.signal.aborted) dialog.showErrorBox('无法连接 Codex',
        error instanceof Error ? error.message : '无法安装 Codex 插件。')
    } finally { connecting = false }
  }

  const active = new Map<string, number>()
  const server = sharedServer(codex, directory, (thread, turn) => {
    const key = JSON.stringify([thread, turn])
    if (active.has(key)) ingestOutcome({ kind: 'talking', session: thread, turn, sentAt: Date.now() })
  }, log)
  const quota = monitorQuota(() => server.run(queryQuota), showQuota, lifetime.signal)

  const tasks = new TaskBook(join(directory, 'tasks.json'), (task, stop, signal) => server.run(async call => {
    signal.throwIfAborted()
    if (!stop) return resolveTurn(call, task.session, task.turn, signal, task.thread)
    let result: TaskInfo | undefined
    const start = Date.now()
    await waitForTurnOutcome(call, task.session, task.turn, signal, info => { result = info }, task.thread)
    if (result) log('Codex 终态核对 ' + (Date.now() - start) + 'ms')
    return result
  }), (event, stopped) => {
    if ('turn' in event) active.delete(JSON.stringify([event.session, event.turn]))
    ingestOutcome(event)
    if (!stopped) quota.afterTurn()
  }, log, Date.now(), profile.record, stats.confirm)

  function observe(event: Event) {
    tasks.observe(event)
    if (!('turn' in event)) {
      for (const key of active.keys()) if (JSON.parse(key)[0] === event.session) {
        active.delete(key)
        quota.afterTurn()
      }
      return
    }
    const key = JSON.stringify([event.session, event.turn])
    if (event.kind === 'start' || event.kind === 'model-start') {
      if (!active.has(key)) void server.run(async () => {}).catch(() => {})
      active.set(key, event.sentAt)
      if (active.size > 128) active.delete(active.keys().next().value!)
    }
    if (event.kind === 'stop' && event.sentAt < (active.get(key) ?? 0)) return
    if (['completed','interrupted','error','stop'].includes(event.kind)) {
      active.delete(key)
      quota.afterTurn()
    }
  }

  const entries: MenuItemConstructorOptions[] = [
    { label: '连接 Codex…', click: () => void connect() },
    { label: '查看 Codex 额度…', click: () => openSettings() },
  ]
  return { entries, observe, tasks, refresh: quota.refresh, setActive: quota.setActive, close() {
    tasks.close()
    lifetime.abort()
    server.close()
  } }
}
