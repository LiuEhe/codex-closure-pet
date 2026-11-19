import test from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from '../codex-plugin/hooks/send.cjs'
import { parseEvent } from '../build/bridge/events.js'

test('normalize only documented lifecycle fields and discard sensitive content', () => {
  const input = { session_id: 'thread', turn_id: 'turn', tool_use_id: 'call_1',
    hook_event_name: 'PostToolUse', tool_input: { command: 'private' },
    tool_response: 'secret file', cwd: 'private path', transcript_path: 'private path' }
  const expected = { kind: 'tool-end', session: 'thread', turn: 'turn', tool: 'call_1', sentAt: 100 }
  assert.deepEqual(normalize('hook', input, 100), expected)
  assert.deepEqual(parseEvent({ ...expected, prompt: 'private' }, 100), expected)
  assert.equal(normalize('hook', { ...input, tool_use_id: null }), undefined)
  assert.equal(normalize('hook', { ...input, hook_event_name: 'OnSuccess' }), undefined)
  assert.equal(normalize('hook', { ...input, hook_event_name: 'PreModelRequest' }).kind, 'model-start')
  assert.equal(normalize('hook', { ...input, hook_event_name: 'PreModelRequest', agent_id: 'sub_agent' }), undefined)
  assert.equal(normalize('hook', { session_id: 'thread', hook_event_name: 'SessionEnd' }).kind, 'session-end')
  assert.equal(parseEvent({ ...expected, turn: 'x'.repeat(201) }, 100), undefined)
  assert.equal(parseEvent(expected, 20000), undefined)
})

test('Stop is neutral, and notify accepts only agent-turn-complete', () => {
  assert.equal(normalize('hook', { session_id: 's', turn_id: 't', hook_event_name: 'Stop' }).kind, 'stop')
  assert.equal(normalize('hook', { session_id: 's', turn_id: 't', hook_event_name: 'Interrupt' }).kind, 'interrupted')
  assert.deepEqual(normalize('notify', {
    type: 'agent-turn-complete', 'thread-id': 's', 'turn-id': 't', 'input-messages': ['private'],
  }, 100), { kind: 'completed', session: 's', turn: 't', sentAt: 100 })
  assert.equal(normalize('notify', { type: 'approval-requested', 'thread-id': 's', 'turn-id': 't' }), undefined)
})
