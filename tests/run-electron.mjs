import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, access } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

const electron = createRequire(import.meta.url)('electron')
const scratch = await mkdtemp(join(tmpdir(), 'closure-pet-smoke-'))
const options = process.argv.slice(2)
try {
  const env = { ...process.env, CLOSURE_PET_TEST_DATA: scratch, CODEX_HOME: join(scratch, 'codex-home') }
  if (!options.includes('--codex')) {
    for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key]
    env.Path = ''
  }
  const script = options.includes('--replay') ? 'tests/replay.mjs' : 'tests/electron-smoke.mjs'
  const child = spawn(electron, [script, ...options], { env, stdio: 'inherit', windowsHide: true })
  const timer = setTimeout(() => child.kill(), 90000)
  try {
    const [exit, signal] = await once(child, 'exit')
    assert.equal(exit, 0, 'Electron exited with ' + (signal || exit))
  } finally { clearTimeout(timer) }

  const pids = JSON.parse(await readFile(join(scratch, 'processes.json'), 'utf8'))
  assert.ok(pids.length > 1, 'Electron renderer process was launched')
  const alive = (pid) => {
    try { process.kill(pid, 0); return true }
    catch (error) { if (error.code === 'ESRCH') return false; throw error }
  }
  for (let attempt = 0; attempt < 25 && pids.some(alive); attempt++) await pause(100)
  assert.deepEqual(pids.filter(alive), [], 'Electron did not leave child processes')
  await assert.rejects(access(join(scratch, 'bridge.json')), { code: 'ENOENT' })
  console.log('Window closed without residual bridge or Electron processes')
} finally {
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
