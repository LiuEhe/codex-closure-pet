import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { openBridge } from '../build/bridge/server.js'

const hook = fileURLToPath(new URL('../codex-plugin/hooks/send.cjs', import.meta.url))

test('macOS hook delivers to the bridge in the default Application Support directory', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'closure mac bridge-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const directory = join(home, 'Library', 'Application Support', 'Codex Closure Pet')
  await mkdir(directory, { recursive: true })
  const events = []
  const close = await openBridge(join(directory, 'bridge.json'), (event) => events.push(event), assert.fail)
  try {
    const env = { ...process.env, HOME: home, USERPROFILE: home, CLOSURE_PET_BRIDGE_FILE: '' }
    await promisify(execFile)(process.execPath, ['-e', `
      Object.defineProperty(process, 'platform', { value: 'darwin' });
      require(process.argv[1]).run('notify', process.argv[2]);
    `, hook, JSON.stringify({ type: 'agent-turn-complete', 'thread-id': 'mac-thread', 'turn-id': 'mac-turn' })],
    { env, timeout: 1500 })
    assert.deepEqual(events.map(({ kind, session, turn }) => [kind, session, turn]),
      [['completed', 'mac-thread', 'mac-turn']])
  } finally {
    close()
  }
})

test('bridge rejects unauthenticated, stale and cross-origin requests and recovers after restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'closure-test-'))
  const descriptor = join(dir, 'bridge.json')
  const seen = []
  const open = () => openBridge(descriptor, (event) => seen.push(event), assert.fail)
  const notify = () => promisify(execFile)(process.execPath, [hook, '--notify', JSON.stringify({
    type: 'agent-turn-complete', 'thread-id': 'thread', 'turn-id': 'turn', 'input-messages': ['private'],
  })], { env: { ...process.env, CLOSURE_PET_BRIDGE_FILE: descriptor }, timeout: 1500 })
  let close
  try {
    close = await open()
    const { port, token } = JSON.parse(await readFile(descriptor, 'utf8'))
    const post = (headers = {}, body = { kind: 'start', session: 's', turn: 't', sentAt: Date.now() }) =>
      fetch('http://127.0.0.1:' + port + '/event', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
      })
    const auth = { Authorization: 'Bearer ' + token }
    assert.equal((await post()).status, 401)
    assert.equal((await post({ ...auth, Origin: 'https://example.test' })).status, 404)
    assert.equal((await post(auth, { kind: 'start', session: 's', turn: 't', sentAt: 0 })).status, 400)
    assert.equal((await post(auth, 'x'.repeat(2048))).status, 400)
    assert.equal((await post(auth)).status, 204)
    const hookRoot = fileURLToPath(new URL('../codex-plugin', import.meta.url))
    const { hooks } = JSON.parse(await readFile(join(hookRoot, 'hooks', 'hooks.json'), 'utf8'))
    const child = spawn(hooks.PreToolUse[0].hooks[0].command, {
      shell: true, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'],
      env: { ...process.env, PLUGIN_ROOT: hookRoot, CLOSURE_PET_BRIDGE_FILE: descriptor },
    })
    child.stdin.end(JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', turn_id: 't',
      tool_use_id: 'call-1', tool_input: { command: 'private command text' } }))
    assert.equal((await once(child, 'exit'))[0], 0)
    close()
    close = undefined
    assert.equal((await notify()).stdout, '')
    close = await open()
    const restarted = JSON.parse(await readFile(descriptor, 'utf8'))
    assert.notEqual(restarted.token, token)
    assert.equal((await notify()).stderr, '')
    assert.deepEqual(seen.map((e) => e.kind), ['start', 'tool-start', 'completed'])
    assert.deepEqual(Object.keys(seen[1]).sort(), ['kind', 'sentAt', 'session', 'tool', 'turn'])
    assert.deepEqual(Object.keys(seen[2]).sort(), ['kind', 'sentAt', 'session', 'turn'])
  } finally {
    close?.()
    await rm(descriptor, { force: true })
    const { rmdir } = await import('node:fs/promises')
    await rmdir(dir)
  }
})
