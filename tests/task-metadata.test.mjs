import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveTurn } from '../build/codex/integration.js'
import { PetStateMachine } from '../build/pet/state-machine.js'

test('only a uniquely matched fork supplies its real title and times', async () => {
  const signal = new AbortController().signal
  let ambiguous = false
  const call = async (method, p) => {
    if (method === 'thread/list') return {data:[{sessionId:'root',id:'child'}]}
    if (method === 'thread/read') {
      assert.deepEqual(p,{threadId:'child', includeTurns:false})
      return {thread:{id:'child',name:'  任务名称  ',preview:'ignored'}}
    }
    assert.equal(p.itemsView,'notLoaded')
    return {data: p.threadId === 'child' || ambiguous ?
      [{id:'t',status:'completed',startedAt:30,completedAt:42,durationMs:12003}] : []}
  }
  assert.deepEqual(await resolveTurn(call,'root','t',signal),{
    thread:'child',title:'任务名称',started:30000,ended:42000,duration:12003,outcome:'completed'
  })
  ambiguous = true
  assert.equal(await resolveTurn(call,'root','t',signal),undefined)
})

test('parallel tools belong to a single task; approval remains independent', () => {
  const pet = new PetStateMachine()
  for (const tool of ['a','b','c']) pet.ingest({session:'s',turn:'1',tool,kind:'tool-start',sentAt:0},0)
  pet.ingest({session:'s',turn:'2',kind:'approval',sentAt:1},1)
  assert.deepEqual([...pet.activities(2).values()],['WORKING','WAITING_APPROVAL'])
  pet.ingest({session:'s',turn:'1',kind:'stop',sentAt:3},3)
  assert.deepEqual([...pet.activities(4).values()],['WAITING_APPROVAL'])
})
