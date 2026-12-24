import { execFile, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, cp, readFile, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { findCodexExecutable, sharedServer, withAppServer } from '../build/codex/app-server.js'
import { waitForTurnOutcome } from '../build/codex/integration.js'

const root = resolve(import.meta.dirname, '..')
const exec = promisify(execFile)

export async function cliFixture(scratch, descriptor) {
  const codexHome = join(scratch, 'codex-home')
  const marketplace = join(scratch, 'local-marketplace')
  const project = join(scratch, 'project')
  await Promise.all([mkdir(codexHome, { recursive: true }), mkdir(project, { recursive: true }),
    mkdir(join(marketplace, '.agents', 'plugins'), { recursive: true })])
  await Promise.all([
    cp(join(root, 'codex-plugin'), join(marketplace, 'codex-plugin'), { recursive: true }),
    cp(join(root, 'scripts', 'marketplace.json'), join(marketplace, '.agents', 'plugins', 'marketplace.json')),
  ])
  const options = { cwd: project, windowsHide: true,
    env: { ...process.env, CODEX_HOME: codexHome, CLOSURE_PET_BRIDGE_FILE: descriptor } }
  const run = (args) => {
    const command = exec('codex', args, { ...options, timeout: 20000 })
    command.child.stdin.end()
    return command
  }
  return { codexHome, marketplace, run, options }
}

export async function confirmPluginDiscovery(fixture) {
  const { marketplace, run } = fixture
  await run(['plugin', 'marketplace', 'add', marketplace, '--json'])
  const installed = await run(['plugin', 'add', 'codex-closure-pet@closure-pet-local', '--json'])
  const metadata = JSON.parse(installed.stdout)
  assert.equal(metadata.pluginId, 'codex-closure-pet@closure-pet-local')
  const hooks = JSON.parse(await readFile(join(metadata.installedPath, 'hooks', 'hooks.json'), 'utf8'))
  assert.ok(hooks.hooks.PreToolUse && hooks.hooks.Interrupt)
  const process = spawn('codex', ['app-server', '--stdio'], { ...fixture.options, stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: process.stdout })
  const send = (message) => process.stdin.write(JSON.stringify(message) + '\n')
  try {
    const hooksList = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('hooks/list timed out')), 6000)
      const failure = (error) => { clearTimeout(timeout); reject(error) }
      process.once('error', failure)
      process.on('exit', () => failure(Error('app-server exited')))
      lines.on('line', (line) => {
        try {
          const message = JSON.parse(line)
          if (message.id === 1) {
            if (message.error) throw Error(JSON.stringify(message.error))
            send({ method: 'initialized' })
            send({ id: 2, method: 'hooks/list', params: { cwds: [fixture.options.cwd] } })
          }
          if (message.id === 2) {
            if (message.error) throw Error(JSON.stringify(message.error))
            clearTimeout(timeout)
            resolve(message.result)
          }
        } catch (error) { failure(error) }
      })
      send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'closure_test', version: '1.0.0' } } })
    })
    const raw = JSON.stringify(hooksList)
    assert.match(raw, /preToolUse/i)
    assert.match(raw, /preModelRequest/i)
    assert.match(raw, /sessionEnd/i)
    assert.match(raw, /untrusted/i)
    console.log('Local plugin installed; real app-server discovered its untrusted hooks')
  } finally {
    lines.close()
    process.stdin.end()
    process.kill()
  }
}

export async function triggerNotify(fixture, notifyEnabled = true, liveProbe) {
  let requests = 0
  let hold = false
  const provider = createServer((req, res) => {
    req.resume()
    if (req.method !== 'POST' || !req.url.endsWith('/responses')) {
      res.writeHead(404).end()
      return
    }
    requests++
    if (hold) return // Keep the local model busy until the test client interrupts.
    const events = [
      { type: 'response.created', response: { id: 'closure-response' } },
      { type: 'response.output_item.added', output_index: 0, item: { type: 'message', role: 'assistant', id: 'msg1', content: [] } },
      { type: 'response.output_text.delta', output_index: 0, item_id: 'msg1', content_index: 0, delta: 'CLOSURE_OK' },
      { type: 'response.output_item.done', item: { type: 'message', role: 'assistant', id: 'msg1',
        content: [{ type: 'output_text', text: 'CLOSURE_OK' }] } },
      { type: 'response.completed', response: { id: 'closure-response', usage: {
        input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2,
      } } },
    ]
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end(events.map((event) => 'event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n').join(''))
  })
  provider.listen(0, '127.0.0.1')
  await once(provider, 'listening')
  try {
    const notify = [process.env.CLOSURE_PET_NODE || 'node', join(root, 'codex-plugin', 'hooks', 'send.cjs'), '--notify']
    const config = [
      'model_provider = "closure_mock"',
      'model = "gpt-5.4"',
      'model_reasoning_effort = "low"',
      ...(notifyEnabled ? ['notify = ' + JSON.stringify(notify)] : []),
      '[analytics]',
      'enabled = false',
      '[model_providers.closure_mock]',
      'name = "Closure local test"',
      'base_url = "http://127.0.0.1:' + provider.address().port + '/v1"',
      'wire_api = "responses"',
      'requires_openai_auth = false',
      'supports_websockets = false',
      'request_max_retries = 0',
      'stream_max_retries = 0',
      '',
    ].join('\n')
    await writeFile(join(fixture.codexHome, 'config.toml'), config)
    const result = await fixture.run(['--no-daemon', '-a', 'never', '-s', 'read-only', 'exec',
      ...(notifyEnabled ? ['--ephemeral'] : []), '--skip-git-repo-check', '--json', 'Reply CLOSURE_OK. Do not use tools.'])
    assert.ok(requests > 0)
    assert.match(result.stdout, /"type":"turn.completed"/)
    assert.match(result.stdout, /CLOSURE_OK/)
    const threadId = result.stdout.split(/\r?\n/).filter((line) => line.startsWith('{')).map((line) => JSON.parse(line))
      .find((event) => event.type === 'thread.started')?.thread_id
    if (!notifyEnabled) await verifyStream(fixture, threadId)
    if (liveProbe) {
      assert.equal(process.env.CODEX_HOME, fixture.codexHome)
      hold = true
      await withAppServer(await findCodexExecutable(), fixture.options.cwd, liveProbe)
    }
    return threadId
  } finally {
    provider.close()
    provider.closeAllConnections()
  }
}

async function verifyStream(fixture, threadId) {
  // Only ever generate against the isolated loopback provider above.
  assert.equal(process.env.CODEX_HOME, fixture.codexHome)
  const cwd = fixture.options.cwd
  const executable = await findCodexExecutable()
  const observed = []
  const pool = sharedServer(async () => executable, cwd, (...ids) => observed.push(ids), console.log)
  try {
    const saved = await pool.run(call => call('thread/turns/list', { threadId, itemsView:'notLoaded', limit:1 }))
    const check = call => waitForTurnOutcome(call, threadId, saved.data[0].id, AbortSignal.timeout(6000))
    const cold = Date.now()
    await withAppServer(executable, cwd, async call => {
      await pause(150) // Previous version's first read delay.
      assert.equal(await check(call), 'completed')
      console.log('Cold start and previous delay through first outcome:', Date.now() - cold, 'ms')
    })
    const warm = Date.now()
    assert.equal(await pool.run(check), 'completed')
    console.log('Reused connection through first outcome:', Date.now() - warm, 'ms')
    const {thread} = await pool.run(call => call('thread/start', { cwd, ephemeral:true, sandbox:'read-only', approvalPolicy:'never' }))
    const {turn} = await pool.run(call => call('turn/start', {
      threadId:thread.id,input:[{type:'text',text:'Reply CLOSURE_OK. Do not use tools.'}],
    }))
    for (let i=0; !observed.length && i<100; i++) await pause(50)
    assert.deepEqual(observed[0], [thread.id,turn.id])
    console.log('Real App Server agentMessage/delta received with matching thread and turn')
  } finally { pool.close() }
}
