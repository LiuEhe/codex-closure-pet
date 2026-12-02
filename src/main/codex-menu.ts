import { dialog } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { existsSync } from 'node:fs'
import { findCodexExecutable, withAppServer } from '../codex/app-server.js'
import { installCodexIntegration, waitForTurnOutcome } from '../codex/integration.js'
import { formatQuota, queryQuota } from '../codex/quota.js'
import type { Event } from '../bridge/events.js'

export function createCodexMenu(directory: string, resources: string, ingestOutcome: (event: Event) => void) {
  const lifetime = new AbortController()
  const checks = new Map<string, AbortController>()
  let executable: Promise<string> | undefined
  let connecting = false
  let querying = false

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

  async function quota() {
    if (querying || lifetime.signal.aborted) return
    querying = true
    try {
      const result = await withAppServer(await codex(), directory, queryQuota, lifetime.signal)
      if (!lifetime.signal.aborted) await dialog.showMessageBox({
        type: 'info', title: 'Codex 额度', message: 'Codex 剩余额度', detail: formatQuota(result),
      })
    } catch (error) {
      if (!lifetime.signal.aborted) dialog.showErrorBox('无法读取 Codex 额度',
        error instanceof Error ? error.message : 'Codex 此次没有返回额度。')
    } finally { querying = false }
  }

  async function confirm(session: string, turn: string, check: AbortSignal) {
    const signal = AbortSignal.any([lifetime.signal, check, AbortSignal.timeout(12000)])
    try {
      const outcome = await withAppServer(await codex(), directory,
        (call) => waitForTurnOutcome(call, session, turn, signal), signal)
      if (outcome && !signal.aborted) ingestOutcome({ kind: outcome, session, turn, sentAt: Date.now() })
    } catch { /* Unverified outcomes do not produce feedback. */ }
  }

  function observe(event: Event) {
    if (!('turn' in event)) return
    const key = JSON.stringify([event.session, event.turn])
    const pending = checks.get(key)
    const terminal = event.kind === 'completed' || event.kind === 'interrupted' || event.kind === 'error'
    if (terminal) {
      pending?.abort()
      checks.delete(key)
      return
    }
    if (event.kind !== 'stop' || pending || checks.size >= 3) return
    const entry = new AbortController()
    checks.set(key, entry)
    void confirm(event.session, event.turn, entry.signal).finally(() => {
      if (checks.get(key) === entry) checks.delete(key)
    })
  }

  const entries: MenuItemConstructorOptions[] = [
    { label: '连接 Codex…', click: () => void connect() },
    { label: '查看 Codex 额度…', click: () => void quota() },
  ]
  return { entries, observe, close: () => lifetime.abort() }
}
