import test from 'node:test'
import assert from 'node:assert/strict'
import { PetStateMachine } from '../build/pet/state-machine.js'

function fixture() {
  const state = new PetStateMachine()
  return {
    view: (now) => state.view(now),
    event: (kind, now, session = 'one', turn = 'a', tool = 'tool', sentAt = now) =>
      state.ingest({ kind, session, turn, tool, sentAt }, now),
  }
}

test('parallel tools, duplicate events and lead-out work time', () => {
  const pet = fixture()
  assert.equal(pet.view(0).activity, 'IDLE')
  pet.event('start', 1000)
  assert.equal(pet.view(1000).activity, 'THINKING')
  pet.event('tool-start', 1100)
  pet.event('tool-start', 1101, 'one', 'a', 'another')
  assert.equal(pet.view(1101).activity, 'WORKING')
  pet.event('tool-end', 1200)
  assert.equal(pet.view(1800).activity, 'WORKING')
  pet.event('tool-end', 1801, 'one', 'a', 'another')
  pet.event('tool-start', 1802, 'one', 'a', 'another', 1101)
  pet.event('tool-end', 2000, 'one', 'a', 'another')
  assert.deepEqual(pet.view(1900), { activity: 'WORKING' })
  assert.deepEqual(pet.view(2100), { activity: 'THINKING' })
  assert.deepEqual(pet.view(2300), { activity: 'THINKING' })
})

test('isolate concurrent sessions and feedback across turns', () => {
  const pet = fixture()
  pet.event('tool-start', 1000)
  pet.event('approval', 1100, 'two')
  assert.equal(pet.view(1100).activity, 'WAITING_APPROVAL')
  pet.event('completed', 1200)
  assert.deepEqual(pet.view(1200), { activity: 'WAITING_APPROVAL' })
  pet.event('session-end', 1201, 'one')
  assert.equal(pet.view(1201).activity, 'WAITING_APPROVAL')
  pet.event('interrupted', 1400, 'two')
  const outcome = pet.view(1400)
  assert.equal(outcome.feedback.kind, 'INTERRUPTED')
  pet.event('interrupted', 1500, 'two')
  pet.event('completed', 1600, 'two')
  assert.deepEqual(pet.view(1600), outcome)
  assert.deepEqual(pet.view(10000), { activity: 'IDLE' })
})

test('Stop can continue the same turn and never reports success on its own', () => {
  const pet = fixture()
  pet.event('start', 1000)
  pet.event('stop', 2000)
  assert.deepEqual(pet.view(2000), { activity: 'IDLE' })
  assert.equal(pet.view(2800).feedback, undefined)
  assert.deepEqual(pet.view(4400), { activity: 'IDLE' })
  pet.event('model-start', 4600)
  assert.deepEqual(pet.view(4600), { activity: 'THINKING' })
  pet.event('tool-start', 4700, 'one', 'a', 'previous-call', 1800)
  assert.deepEqual(pet.view(4700), { activity: 'THINKING' })
  pet.event('stop', 4800)
  pet.event('completed', 4900)
  assert.equal(pet.view(6000).feedback.kind, 'COMPLETED')
})

test('resending retires pending interruption feedback even if the new Stop needs verification', () => {
  const pet = fixture()
  pet.event('start',100)
  pet.event('interrupted',200)
  pet.event('start',250,'one','b')
  pet.event('interrupted',300,'one','a')
  assert.deepEqual(pet.view(300),{activity:'THINKING'})
  pet.event('stop',350,'one','b')
  assert.deepEqual(pet.view(350),{activity:'IDLE'})
})

test('approval expires and missing terminal events recover to idle', () => {
  const pet = fixture()
  pet.event('approval', 1000)
  assert.equal(pet.view(2000).activity, 'WAITING_APPROVAL')
  assert.equal(pet.view(200000).activity, 'THINKING')
  assert.equal(pet.view(1000000).activity, 'IDLE')
})

test('an asynchronously delivered tool-end wins over a delayed tool-start', () => {
  const pet = fixture()
  pet.event('tool-end', 2000)
  pet.event('tool-start', 2100, 'one', 'a', 'tool', 2050)
  assert.equal(pet.view(3000).activity, 'THINKING')
})

test('a parallel tool ending leaves approval visible until the model continues', () => {
  const pet = fixture()
  pet.event('tool-start', 1000)
  pet.event('tool-start', 1100, 'one', 'a', 'another')
  pet.event('approval', 1200)
  pet.event('tool-end', 1300)
  assert.equal(pet.view(1400).activity, 'WAITING_APPROVAL')
  pet.event('tool-end', 1500, 'one', 'a', 'another')
  pet.event('model-start', 2000)
  assert.equal(pet.view(2000).activity, 'THINKING')
  pet.event('session-end', 2100)
  assert.equal(pet.view(2100).activity, 'IDLE')
})
