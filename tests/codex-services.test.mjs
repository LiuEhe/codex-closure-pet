import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { parseQuota, formatQuota, queryQuota } from '../build/codex/quota.js'
import { readTurnOutcome, waitForTurnOutcome } from '../build/codex/integration.js'

test('macOS can find the Codex CLI on PATH without a Windows extension', async (t) => {
  const bin = await mkdtemp(join(tmpdir(), 'closure-codex-cli-'))
  t.after(() => rm(bin, { recursive: true, force: true }))
  const executable = join(bin, 'codex')
  await writeFile(executable, '#!/bin/sh\n', { mode: 0o755 })
  const env = { ...process.env }
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key]
  env.PATH = bin
  const module = new URL('../build/codex/app-server.js', import.meta.url).href
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const { findCodexExecutable } = await import(process.argv[1]);
    console.log(await findCodexExecutable());
  `, module], { env, timeout: 2000 })
  assert.equal(stdout.trim(), executable)
})

test('Codex quota prefers the codex bucket, derives remaining usage and formats reset windows', () => {
  const quota = parseQuota({
    rateLimits: { primary: { usedPercent: 10 } },
    rateLimitsByLimitId: { codex: {
      primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1730947200 },
      secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: null },
      credits: { balance: '42.25' },
    } },
  })
  assert.deepEqual(quota.windows.map((window) => window.remaining), [75, 0])
  assert.match(formatQuota(quota), /5 小时额度.*75%.*重置/)
  assert.match(formatQuota(quota), /7 天额度.*0%/)
  assert.equal(quota.credits, '42.25')
  assert.deepEqual(parseQuota({ rateLimits: { primary: { usedPercent: 'bad' } } }).windows, [])
})

test('quota lookup skips rate-limit requests for unsupported authentication', async () => {
  const calls = []
  await assert.rejects(queryQuota(async (method, params) => {
    calls.push({ method, params })
    return { account: { type: 'apiKey' } }
  }), /登录方式/)
  assert.deepEqual(calls, [{ method: 'account/read', params: { refreshToken: false } }])
})

test('confirm only the exact turn outcome and request no turn item contents', async () => {
  const call = async (method, params) => {
    assert.equal(method, 'thread/turns/list')
    assert.deepEqual(params, { threadId: 'thread', itemsView: 'notLoaded', limit: 10 })
    return { data: [
      { id: 'other', status: 'completed' },
      { id: 'retrying', status: 'inProgress' },
      { id: 'done', status: 'completed' },
      { id: 'failure', status: 'failed' },
      { id: 'cancelled', status: 'interrupted', completedAt: 42 },
      { id: 'instant', status: 'interrupted', durationMs: 0 },
      { id: 'remote-live', status: 'interrupted', startedAt: 40, completedAt: null, durationMs: null },
    ] }
  }
  assert.equal(await readTurnOutcome(call, 'thread', 'retrying'), undefined)
  assert.equal(await readTurnOutcome(call, 'thread', 'done'), 'completed')
  assert.equal(await readTurnOutcome(call, 'thread', 'failure'), 'error')
  assert.equal(await readTurnOutcome(call, 'thread', 'cancelled'), 'interrupted')
  assert.equal(await readTurnOutcome(call, 'thread', 'instant'), 'interrupted')
  assert.equal(await readTurnOutcome(call, 'thread', 'remote-live'), undefined)
})

test('Stop waits through an unfinished external interruption until the real outcome is persisted', async () => {
  let reads = 0
  const call = async method => {
    if (method === 'thread/read') return {thread:{id:'s'}}
    assert.equal(method,'thread/turns/list')
    return {data:[++reads === 1
      ? {id:'t',status:'interrupted',completedAt:null,durationMs:null}
      : {id:'t',status:'completed',completedAt:32,durationMs:9000}]}
  }
  const results = []
  const outcome = await waitForTurnOutcome(call,'s','t',AbortSignal.timeout(2000),info=>results.push(info.outcome),'s')
  assert.equal(reads,2)
  assert.equal(outcome,'completed')
  assert.deepEqual(results,['completed'])
})

test('a Stop from a session root can resolve the exact turn on its persisted fork', async () => {
  const reads = []
  const call = async (method, params) => {
    if (method === 'thread/list') return { data: [
      { id: 'another-thread', sessionId: 'unrelated-root' },
      { id: 'fork-thread', sessionId: 'root-thread' },
    ] }
    assert.equal(method, 'thread/turns/list')
    assert.equal(params.itemsView, 'notLoaded')
    reads.push(params.threadId)
    return { data: params.threadId === 'fork-thread'
      ? [{ id: 'the-turn', status: 'completed' }]
      : [{ id: 'old-turn', status: 'completed' }] }
  }
  const status = await waitForTurnOutcome(call, 'root-thread', 'the-turn', AbortSignal.timeout(5000))
  assert.equal(status, 'completed')
  assert.ok(reads.includes('root-thread'))
  assert.ok(reads.includes('fork-thread'))
  assert.ok(!reads.includes('another-thread'))
})
