import { dialog } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { existsSync } from 'node:fs'
import { findCodexExecutable, sharedServer } from '../codex/app-server.js'
import { installCodexIntegration, waitForTurnOutcome } from '../codex/integration.js'
import { queryQuota, type Quota } from '../codex/quota.js'
import type { Event } from '../bridge/events.js'

export function createCodexMenu(directory: string, resources: string, ingestOutcome: (event: Event) => void,
    openSettings: () => void, showQuota: (state: { loading: boolean; error?: string; quota?: Quota }) => void,
    log: (message: string) => void) {
  const lifetime = new AbortController()
  const checks = new Map<string, AbortController>()
  const stopTimes = new Map<string, number>()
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

  const active = new Map<string, number>()
  const server = sharedServer(codex, directory, (thread, turn) => {
    const key = JSON.stringify([thread, turn])
    if (active.has(key)) ingestOutcome({ kind: 'talking', session: thread, turn, sentAt: Date.now() })
  }, log)
  let cached: Quota | undefined
  let refreshTimer: NodeJS.Timeout | undefined
  function afterTurn() {
    if (refreshTimer) return
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined
      void refresh()
    }, 1800)
  }
  async function refresh() {
    if (lifetime.signal.aborted) return
    if (querying) { showQuota({ loading: true, quota: cached }); return }
    if (cached && Date.now() - cached.updatedAt < 1500) {
      showQuota({ loading: false, quota: cached })
      return
    }
    querying = true
    showQuota({ loading: true, quota: cached })
    try {
      cached = await server.run(queryQuota)
      if (!lifetime.signal.aborted) showQuota({ loading: false, quota: cached })
    } catch (error) {
      cached = undefined
      const message = error instanceof Error ? error.message : ''
      const reason = message.includes('登录方式') ? '登录方式不支持' : message.includes('登录') ? '请先登录 Codex'
        : message.includes('找不到') ? '找不到 Codex' : message.includes('此次未返回') ? '暂无额度数据' : '查询失败，请重试'
      if (!lifetime.signal.aborted) showQuota({ loading: false, error: reason })
    } finally { querying = false }
  }
  const poll = setInterval(refresh, 300000)

  async function confirm(session: string, turn: string, check: AbortSignal) {
    const signal = AbortSignal.any([lifetime.signal, check, AbortSignal.timeout(12000)])
    try {
      const start = Date.now()
      const outcome = await server.run(call => waitForTurnOutcome(call, session, turn, signal))
      if (outcome && !signal.aborted) {
        log('Codex 终态核对 ' + (Date.now() - start) + 'ms')
        ingestOutcome({ kind: outcome, session, turn, sentAt: Date.now() })
        afterTurn()
      }
    } catch { /* Unverified outcomes do not produce feedback. */ }
  }

  function observe(event: Event) {
    if (!('turn' in event)) {
      for (const key of active.keys()) if (JSON.parse(key)[0] === event.session) active.delete(key)
      return
    }
    const key = JSON.stringify([event.session, event.turn])
    const pending = checks.get(key)
    const terminal = event.kind === 'completed' || event.kind === 'interrupted' || event.kind === 'error'
    if (event.kind === 'start' || event.kind === 'model-start') {
      if (pending && event.sentAt <= (stopTimes.get(key) ?? 0)) return
      if (pending) {
        pending.abort()
        checks.delete(key)
        stopTimes.delete(key)
      }
      if (!active.has(key)) void server.run(async () => {}).catch(() => {})
      active.set(key, event.sentAt)
      if (active.size > 128) active.delete(active.keys().next().value!)
    }
    if (event.kind === 'stop' && event.sentAt < (active.get(key) ?? 0)) return
    if (terminal || event.kind === 'stop') active.delete(key)
    if (terminal) {
      afterTurn()
      pending?.abort()
      checks.delete(key)
      stopTimes.delete(key)
      return
    }
    if (event.kind !== 'stop' || pending || checks.size >= 3) return
    const entry = new AbortController()
    checks.set(key, entry)
    stopTimes.set(key, event.sentAt)
    void confirm(event.session, event.turn, entry.signal).finally(() => {
      if (checks.get(key) === entry) {
        checks.delete(key)
        stopTimes.delete(key)
      }
    })
  }

  const entries: MenuItemConstructorOptions[] = [
    { label: '连接 Codex…', click: () => void connect() },
    { label: '查看 Codex 额度…', click: () => openSettings() },
  ]
  return { entries, observe, refresh, close() {
    clearInterval(poll)
    clearTimeout(refreshTimer)
    lifetime.abort()
    server.close()
  } }
}
