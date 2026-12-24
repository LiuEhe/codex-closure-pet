import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setImmediate as settle } from 'node:timers/promises'
import { TaskBook } from '../build/main/task-book.js'
import { resolveTurn } from '../build/codex/integration.js'
import { PetStateMachine } from '../build/pet/state-machine.js'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'pet-tasks-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  return join(dir,'tasks.json')
}
const event = (kind,turn,sentAt) => ({kind,session:'s',turn,sentAt})

test('interrupt then resend: external unfinished turn headers cannot suppress the next minute of events', async t => {
  const now = Date.now()
  const pet = new PetStateMachine()
  const call = async (method, params) => {
    if (method === 'thread/list') return {data:[]}
    if (method === 'thread/read') return {thread:{id:'s',name:'重发测试'}}
    assert.equal(params.itemsView,'notLoaded')
    return {data:[{id:'second',status:'interrupted',startedAt:Math.floor(now/1000),completedAt:null,durationMs:null}]}
  }
  const results = []
  const book = new TaskBook(fixture(t), (d,_,signal) => resolveTurn(call,d.session,d.turn,signal),
    e => { results.push(e.kind); pet.ingest(e) }, assert.fail)
  t.after(() => book.close())
  function send(kind,turn,ms) {
    const e = {...event(kind,turn,now+ms),tool:'tool'}
    pet.ingest(e,now+ms)
    book.observe(e,now+ms)
    book.tick(pet.activities(now+ms),now+ms)
    return pet.view(now+ms)
  }
  send('start','first',0)
  assert.equal(send('interrupted','first',100).feedback.kind,'INTERRUPTED')
  assert.equal(send('start','second',150).activity,'THINKING')
  book.tick(pet.activities(now+650),now+650)
  await settle()
  assert.deepEqual(results,[])
  assert.equal(book.snapshot().rows[1].title,'重发测试')
  assert.equal(send('tool-start','second',850).activity,'WORKING')
  assert.equal(send('approval','second',950).activity,'WAITING_APPROVAL')
  assert.equal(book.summary().approvals,1)
  assert.equal(send('model-start','second',1100).activity,'WORKING')
  assert.equal(send('completed','second',3000).feedback.kind,'COMPLETED')
  assert.deepEqual(book.snapshot().rows.map(r=>r.state),['interrupted','completed'])
})

test('restart restores today and reconciles only unfinished turns without replay', async t => {
  const file = fixture(t)
  const now = new Date(2026,1,10,10).getTime()
  const book = new TaskBook(file,assert.fail,assert.fail,assert.fail,now)
  book.observe(event('start','a',now),now)
  book.observe(event('start','b',now),now)
  book.observe(event('completed','b',now+1200),now+1200)
  book.close()
  const seen = []
  const restored = new TaskBook(file,async row => {
    seen.push(row.turn)
    return {title:'测试',thread:'s',outcome:'completed',ended:now+1200000,duration:1200000,preview:'private'}
  },assert.fail,assert.fail,now+3600000)
  restored.tick(new Map(),now+3600000)
  await settle()
  assert.deepEqual(seen,['a'])
  assert.deepEqual(restored.snapshot().rows.map(r=>r.duration),[1200000,1200])
  assert.doesNotMatch(readFileSync(file,'utf8'),/private/)
  restored.observe(event('completed','a',now+3600000),now+3600000)
  assert.equal(restored.snapshot().rows.length,2)
  restored.tick(new Map(),now+86400000)
  assert.equal(restored.snapshot().rows.length,0)
  restored.close()
})

test('four concurrent stops queue, resume ignores stale completion and preserves original start', async t => {
  const now = Date.now()
  const resolved = []
  const book = new TaskBook(fixture(t),async row => ({outcome:'completed',thread:'s',ended:now+6000}),
    e=>resolved.push(e.turn),assert.fail)
  for (const id of ['1','2','3','4']) {
    book.observe(event('start',id,now))
    book.observe(event('stop',id,now+100))
  }
  book.tick(new Map(),now+200)
  book.observe(event('model-start','1',now+250))
  await settle()
  assert.deepEqual(resolved,['2','3'])
  book.tick(new Map(),now+400)
  await settle()
  assert.ok(resolved.includes('4'))
  assert.equal(book.snapshot().rows[0].started,now)
  book.close()
})

test('midnight keeps pending tasks, offline is not a result, account switches isolate rows', async t => {
  const file=fixture(t)
  const start=new Date(2026,1,10,23,55).getTime()
  const book=new TaskBook(file,async()=>undefined,assert.fail,assert.fail,start)
  book.identify('account-a')
  book.observe(event('start','night',start),start)
  book.tick(new Map(),start+720000)
  await settle()
  assert.equal(book.snapshot().rows[0].state,'pending')
  book.observe(event('completed','night',start+720000),start+720000)
  assert.equal(book.snapshot().rows[0].duration,720000)
  book.identify('account-b')
  assert.deepEqual(book.snapshot().rows,[])
  book.close()
})

test('restored work is live only while confirmed, then retries finitely and can recover silently', async t => {
  t.mock.timers.enable({apis:['Date'],now:new Date(2026,5,22,10).getTime()})
  const file = fixture(t)
  const prior = new TaskBook(file,assert.fail,assert.fail,assert.fail)
  prior.identify('a')
  prior.observe(event('start','known',Date.now()))
  prior.close()
  let calls=0
  let info = {thread:'s',title:'仅本人可见',running:true}
  const book = new TaskBook(file,async () => { calls++; return info },assert.fail,assert.fail)
  const advance = async ms => {
    t.mock.timers.tick(ms)
    book.tick(new Map())
    await settle()
  }
  await advance(0)
  assert.equal(book.snapshot().rows[0].title,undefined)
  book.identify('a')
  assert.equal(book.snapshot().rows[0].title,info.title)
  assert.equal(book.summary().count,1)
  info=undefined
  await advance(15000)
  assert.equal(book.summary().count,0)
  assert.equal(book.snapshot().rows[0].state,'pending')
  assert.match(book.snapshot().warning,/核对/)
  for (let i=0;i<6;i++) await advance(120000)
  const exhausted = calls
  await advance(300000)
  assert.equal(calls,exhausted)
  info={thread:'s',outcome:'completed',ended:Date.now()}
  book.retryPending()
  await advance(1)
  assert.equal(book.snapshot().rows[0].state,'completed')
  assert.equal(book.snapshot().warning,'')
  book.close()
  const again = new TaskBook(file,assert.fail,assert.fail,assert.fail)
  again.tick(new Map())
  assert.equal(again.snapshot().rows.length,1)
  again.close()
})

test('save failures do not lose live tasks and summary has no titles or IDs',async t=>{
  const file=fixture(t)
  const warnings=[]
  const book=new TaskBook(join(file,'tasks.json'),assert.fail,assert.fail,m=>warnings.push(m))
  const now=Date.now()
  writeFileSync(file,'not a directory')
  const live=new Map()
  for (const turn of ['first','second','third']) {
    book.observe(event('start',turn,now))
    live.set(JSON.stringify(['s',turn]),turn==='second'?'WAITING_APPROVAL':'WORKING')
  }
  book.tick(live,now)
  assert.deepEqual(book.summary(),{count:3,approvals:1,since:now})
  assert.equal(book.snapshot().rows.length,3)
  assert.match(book.snapshot().warning,/保存失败/)
  assert.equal(warnings.length,1)
  book.close()
})

test('previous day completions and missing end dates do not appear as today after restart',async t=>{
  const file=fixture(t)
  const start=new Date(2026,5,22,23).getTime()
  const prior=new TaskBook(file,assert.fail,assert.fail,assert.fail,start)
  for (const turn of ['late','unknown','cross']) prior.observe(event('start',turn,start),start)
  prior.close()
  const morning=start+7200000
  const restored=new TaskBook(file,async d=>({thread:'s',outcome:'completed',
    ended:d.turn==='late'?start+1000:d.turn==='cross'?morning:undefined}),assert.fail,assert.fail,morning)
  restored.tick(new Map(),morning)
  await settle()
  assert.deepEqual(restored.snapshot().rows.map(r=>r.duration),[7200000])
  restored.close()
})
