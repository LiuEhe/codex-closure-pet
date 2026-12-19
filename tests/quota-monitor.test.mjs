import test from 'node:test'
import assert from 'node:assert/strict'
import { monitorQuota } from '../build/codex/quota-monitor.js'

function setup(t, read) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] })
  const controller = new AbortController()
  t.after(() => controller.abort())
  const results = []
  const monitor = monitorQuota(read, state => {
    if (!state.loading) results.push(state.quota)
  }, controller.signal)
  return { ...monitor, controller, results }
}

test('long tasks poll every 15s across activity changes and idle returns to five minutes', async t => {
  let calls = 0
  const monitor = setup(t, async () => {
    calls++
    return { updatedAt: Date.now(), windows: [] }
  })
  const tick = async ms => { t.mock.timers.tick(ms); await Promise.resolve() }
  await tick(5000)
  assert.equal(calls, 1)
  monitor.setActive(true)
  await tick(10_000)
  monitor.setActive(true)
  await tick(5000)
  assert.equal(calls, 2)
  await tick(15_000)
  assert.equal(calls, 3)
  monitor.setActive(false)
  await tick(299_999)
  assert.equal(calls, 3)
  await tick(1)
  assert.equal(calls, 4)
  monitor.afterTurn()
  monitor.controller.abort()
  await tick(300_000)
  assert.equal(calls, 4)
})

test('Stop coalesces end events and refreshes after an older in-flight request without showing it', async t => {
  let finish
  let calls = 0
  const monitor = setup(t, async () => {
    if (++calls === 1) await new Promise(resolve => { finish = resolve })
    return { updatedAt: Date.now(), windows: [{ duration: 300, remaining: calls === 1 ? 6 : 0 }] }
  })
  const first = monitor.refresh()
  monitor.afterTurn()
  t.mock.timers.tick(1000)
  monitor.afterTurn()
  t.mock.timers.tick(800)
  assert.equal(calls, 1)
  finish()
  await first
  assert.equal(calls, 2)
  assert.deepEqual(monitor.results.map(q => q.windows[0].remaining), [0])
})
