'use strict'

const { readFile } = require('node:fs/promises')
const { homedir } = require('node:os')
const { join } = require('node:path')
const { request } = require('node:http')

const hooks = new Map([
  ['UserPromptSubmit', 'start'],
  ['PreModelRequest', 'model-start'],
  ['PreToolUse', 'tool-start'],
  ['PostToolUse', 'tool-end'],
  ['PermissionRequest', 'approval'],
  ['Stop', 'stop'],
  ['Interrupt', 'interrupted'],
  ['SessionEnd', 'session-end'],
])

function validId(value) {
  return typeof value === 'string' && /^[\w.:-]{1,200}$/.test(value)
}

function normalize(source, payload, sentAt = Date.now()) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return
  const hook = source === 'hook'
  const kind = hook ? hooks.get(payload.hook_event_name)
    : source === 'notify' && payload.type === 'agent-turn-complete' ? 'completed' : undefined
  const session = hook ? payload.session_id : payload['thread-id']
  const turn = hook ? payload.turn_id : payload['turn-id']
  if (!kind || !validId(session)) return
  // Model requests from subagents don't receive a main-thread Stop or Interrupt.
  if (kind === 'model-start' && payload.agent_id) return
  if (kind === 'session-end') return { kind, session, sentAt }
  if (!validId(turn)) return
  if (kind === 'tool-start' || kind === 'tool-end') {
    if (!validId(payload.tool_use_id)) return
    return { kind, session, turn, tool: payload.tool_use_id, sentAt }
  }
  if (kind === 'stop' || kind === 'completed') {
    const message = hook ? payload.last_assistant_message : payload['last-assistant-message']
    if (typeof message === 'string' && message.trim()) return { kind, session, turn, sentAt, hasReply: true }
  }
  return { kind, session, turn, sentAt }
}

async function stdinJson() {
  const parts = []
  let length = 0
  for await (const chunk of process.stdin) {
    length += chunk.length
    if (length <= 2 * 1024 * 1024) parts.push(chunk)
  }
  if (length <= 2 * 1024 * 1024) return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

async function send(event, file) {
  if (!event || !file) return
  const descriptor = await readFile(file, { encoding: 'utf8', signal: AbortSignal.timeout(100) })
  const { version, port, token } = JSON.parse(descriptor)
  if (version !== 1 || !Number.isInteger(port) || port < 1024 || port > 65535 ||
      typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return
  const body = JSON.stringify(event)
  await new Promise((resolve) => {
    const req = request({
      hostname: '127.0.0.1', port, path: '/event', method: 'POST', agent: false,
      signal: AbortSignal.timeout(160),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, (res) => {
      res.on('error', resolve)
      res.on('end', resolve)
      res.resume()
    })
    req.on('error', resolve)
    req.end(body)
  })
}

async function run(mode = 'hook', raw) {
  // Never echo hook input, tool output or an exception that includes either.
  const deadline = setTimeout(() => process.exit(0), 850).unref()
  const sentAt = Date.now()
  try {
    const appData = process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : process.env.APPDATA
    const file = process.env.CLOSURE_PET_BRIDGE_FILE || (appData && join(appData, 'Codex Closure Pet', 'bridge.json'))
    const payload = mode === 'notify' ? JSON.parse(raw) : await stdinJson()
    await send(normalize(mode, payload, sentAt), file)
  } catch { /* Desktop pet is optional for every Codex invocation. */ }
  finally { clearTimeout(deadline) }
}

if (require.main === module) {
  if (process.argv[2] === '--notify') void run('notify', process.argv[3])
  else void run()
}

module.exports = { normalize, run }
