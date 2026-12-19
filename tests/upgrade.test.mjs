import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseEvent } from '../build/bridge/events.js'
import { normalize } from '../codex-plugin/hooks/send.cjs'
import { parseQuota, quotaAlerts, queryQuota } from '../build/codex/quota.js'
import { loadSettings, writeJson } from '../build/main/settings.js'
import { walkDistance, panelBounds } from '../build/main/placement.js'
import { PetStateMachine } from '../build/pet/state-machine.js'

test('Stop retains only the presence of a message; success plays a short reply before celebrating', () => {
  const stop = normalize('hook', {hook_event_name:'Stop',session_id:'s',turn_id:'t',last_assistant_message:'private'}, 10)
  assert.deepEqual(stop, {kind:'stop',session:'s',turn:'t',sentAt:10,hasReply:true})
  assert.deepEqual(parseEvent({...stop, message:'private'}, 10),stop)
  for (const result of ['completed','error','interrupted']) {
    const state = new PetStateMachine()
    state.ingest(stop,10)
    assert.equal(state.view(11).activity,'IDLE')
    state.ingest({...stop,kind:result,sentAt:20},20)
    if (result === 'completed') {
      assert.deepEqual(state.view(1519),{activity:'TALKING'})
      assert.equal(state.view(1520).feedback.kind,'COMPLETED')
    } else assert.equal(state.view(20).feedback.kind, result.toUpperCase())
  }
})

test('stream pulses expire, tool and approval events preempt, no second Talk on completion', () => {
  const state = new PetStateMachine()
  const signal = (kind, sentAt) => state.ingest({kind,session:'s',turn:'t',sentAt,tool:'a',hasReply:true},sentAt)
  signal('talking',0)
  signal('talking',1000)
  assert.equal(state.view(2300).activity,'TALKING')
  assert.equal(state.view(2700).activity,'THINKING')
  signal('talking',2800)
  signal('tool-start',2900)
  assert.equal(state.view(2900).activity,'WORKING')
  signal('tool-end',3000)
  signal('talking',3100)
  signal('approval',3200)
  assert.equal(state.view(3200).activity,'WAITING_APPROVAL')
  signal('stop',3300)
  signal('completed',3400)
  assert.equal(state.view(3400).feedback.kind,'COMPLETED')
})

test('quota distinguishes zero, missing, unlimited and capped reset card details', async () => {
  const q = parseQuota({rateLimits:{credits:{unlimited:true}},rateLimitResetCredits:{availableCount:4,credits:[]}})
  assert.equal(q.credits,'不限')
  assert.equal(q.resetCards,4)
  assert.equal(parseQuota({rateLimitResetCredits:{availableCount:0}}).resetCards,0)
  assert.equal(parseQuota({}).resetCards,undefined)
  assert.equal(parseQuota({rateLimits:{credits:{balance:'0'}}}).credits,'0')
  await assert.rejects(queryQuota(async () => ({account:null})), /登录/)
  await assert.rejects(queryQuota(async () => {throw new Error('offline')}), /offline/)
})

test('alert thresholds persist, skip missed levels and rearm independently', async t => {
  const dir = await mkdtemp(join(tmpdir(),'pet-alerts-'))
  t.after(() => rm(dir,{recursive:true,force:true}))
  const file = join(dir,'settings.json')
  let history = {}
  const check = (h,w,r=100) => quotaAlerts({updatedAt:0,windows:[
    {duration:300,remaining:h,resetsAt:r},{duration:10080,remaining:w,resetsAt:200}
  ]},history).filter(alert => alert.notify).map(alert => alert.text)
  assert.deepEqual(check(21,95),[])
  assert.match(check(20,90)[0],/5小时额度只剩20%/)
  assert.equal(check(9,8).length,2)
  writeJson(file,{alerts:history,position:{x:-600,y:0},appearance:{mirror:'never',bubble:true,opacity:0.8,size:0.6,sound:false,volume:1}})
  const settings = loadSettings(file,assert.fail)
  assert.equal(settings.appearance.walk && settings.appearance.interact && settings.appearance.quotaAlerts,true)
  assert.equal(settings.appearance.size,0.6)
  assert.equal(settings.position.x,-600)
  history = settings.alerts
  assert.deepEqual(check(8,5),[])
  assert.match(check(7,0)[0],/周额度已用尽/)
  assert.deepEqual(check(4,0),[])
  assert.equal(check(3,0,300).length,1)
  assert.deepEqual(check(100,100),[])
  assert.equal(check(0,0).length,2)
})

test('two monitors, both edges, sizes and walk radius keep panel and pet in work area', () => {
  for (const x of [-1600,0]) for (const size of [0.6,1,2]) {
    const area = {x,y:-200,width:1600,height:900}
    const width = Math.max(320,300*size+12)
    const height = Math.max(336,Math.round(253*size)+88)
    for (const left of [x,x+560,x+1600-width]) for (const top of [-200,700-height]) {
      const pet = {x:left,y:top,width,height}
      const p = panelBounds(area,pet,size)
      assert.equal(p.width,292)
      assert.ok(p.height <= 500)
      assert.ok(p.x >= x && p.x+p.width <= x+1600 && p.y >= -200 && p.y+p.height <= 700)
      for(let i=0;i<30;i++){
        pet.x += walkDistance(area,pet,left,size,()=> i%2 ? 0.98 : 0.01)
        assert.ok(Math.abs(pet.x-left)<=120*size && pet.x>=x && pet.x+width<=x+1600)
      }
    }
  }
})
