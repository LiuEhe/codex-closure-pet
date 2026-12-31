import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { parseQuota, formatQuota, queryQuota } from '../build/codex/quota.js'
import { installCodexIntegration, readTurnOutcome, waitForTurnOutcome } from '../build/codex/integration.js'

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

test('Windows probes PATH, newest usable Desktop CLI and finally Store, even when WindowsApps exists', async t => {
  const root = await mkdtemp(join(tmpdir(), 'closure cli '))
  t.after(() => rm(root, { recursive: true, force: true }))
  const bin = join(root, 'OpenAI', 'Codex', 'bin')
  async function candidate(directory, modified) {
    await mkdir(directory, { recursive: true })
    const file = join(directory, 'codex.exe')
    await writeFile(file, '', { mode: 0o755 })
    await utimes(file, modified, modified)
    return file
  }
  const explicit = await candidate(join(root, 'path'), 1)
  const store = await candidate(join(root, 'WindowsApps'), 2)
  const old = await candidate(join(bin, 'aaaaaaaaaaaaaaaa'), 3)
  const good = await candidate(join(bin, 'BBBBBBBBBBBBBBBB'), 4)
  const denied = await candidate(join(bin, '1111111111111111'), 5)
  await candidate(join(bin, 'unrelated'), 6)
  await mkdir(join(bin, '2222222222222222', 'codex.exe'), { recursive: true })

  // Stub process creation in a child so CI never queries the host's Store or runs a real CLI.
  const module = new URL('../build/codex/app-server.js', import.meta.url).href
  await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict'
    import childProcess from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    import { dirname } from 'node:path'
    const [, module, explicit, store, old, good, denied] = process.argv
    Object.defineProperty(process, 'platform', { value: 'win32' })
    const calls = []
    const result = new Map()
    childProcess.execFile = (file, args, options, callback) => {
      calls.push(args[0] === '--version' ? file : 'store lookup')
      if (args[0] !== '--version') return callback(null, { stdout: store })
      if (options.timeout !== 3000 || !options.windowsHide) throw Error('invalid probe options')
      const value = result.get(file)
      if (value instanceof Error) return callback(value)
      callback(null, { stdout: value ?? 'codex-cli 0.180.0-alpha.5.1' })
    }
    syncBuiltinESMExports()
    const { findCodexExecutable } = await import(module)
    process.env.PATH = ''
    result.set(store, Object.assign(Error(), { code: 'EPERM' }))
    result.set(denied, Object.assign(Error(), { code: 'EACCES' }))
    assert.equal(await findCodexExecutable(), good)
    assert.deepEqual(calls.splice(0), [denied, good])
    process.env.PATH = dirname(explicit)
    assert.equal(await findCodexExecutable(), explicit)
    assert.deepEqual(calls.splice(0), [explicit])
    result.set(explicit, 'not-codex-cli 1')
    result.set(good, Object.assign(Error(), { killed: true }))
    result.set(old, 'codex-cli-helper 1')
    await assert.rejects(findCodexExecutable(), /Windows 拒绝启动/)
    assert.deepEqual(calls.splice(0), [explicit, denied, good, old, 'store lookup', store])
    result.delete(store)
    assert.equal(await findCodexExecutable(), store)
    result.set(denied, '')
    result.set(store, '')
    await assert.rejects(findCodexExecutable(), /找不到可运行的 Codex CLI/)
  `, module, explicit, store, old, good, denied], { env: { ...process.env, LOCALAPPDATA: root }, timeout: 5000 })
})

test('plugin install backs up configuration and distinguishes launch, marketplace and plugin failures privately', async t => {
  const root = await mkdtemp(join(tmpdir(), 'closure-install-'))
  const { CODEX_HOME, PATH } = process.env
  t.after(async () => {
    for (const [key, value] of Object.entries({ CODEX_HOME, PATH })) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await rm(root, { recursive: true, force: true })
  })
  process.env.CODEX_HOME = root
  process.env.PATH = root
  await writeFile(join(root, process.platform === 'darwin' ? 'node' : 'node.exe'), '', { mode: 0o755 })
  const install = cli => installCodexIntegration(cli, join(import.meta.dirname, '..'), root)
  await assert.rejects(install(join(root, 'missing-cli')), /无法启动 Codex CLI（ENOENT）/)
  await writeFile(join(root, 'config.toml'), '# original')
  // Node interprets the first CLI argument, "plugin", as a local script.
  for (const [command, stage] of [['marketplace', '注册本地插件市场'], ['add', '安装桌宠插件']]) {
    await writeFile(join(root, 'plugin'), `
      console.error('private diagnostic')
      if (process.argv[2] === '${command}') process.exitCode = 7
    `)
    await assert.rejects(install(process.execPath), error => {
      assert.ok(error.message.includes(stage + '失败（退出码 7）'))
      assert.doesNotMatch(error.message, /private diagnostic/)
      return true
    })
  }
  const backups = (await readdir(root)).filter(name => name.endsWith('.bak'))
  assert.equal(backups.length, 2)
  for (const name of backups) assert.equal(await readFile(join(root, name), 'utf8'), '# original')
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
