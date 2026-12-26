import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,readFileSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setImmediate as settle } from 'node:timers/promises'
import { TaskBook } from '../build/main/task-book.js'
import { ReminderService } from '../build/reminders/service.js'
import { createProfile } from '../build/companion/profile.js'
import { byId } from '../build/pet/dialogue-catalog.js'

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'closure-credits-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return {dir,p:createProfile(dir,assert.fail)}
}

test('focus credits follow natural finish even without a delivery, recover exactly once',t=>{
  const {dir,p}=fixture(t)
  const file=join(dir,'reminders.json')
  const now=Date.now(), minute=60000
  const service=new ReminderService(file,now,assert.fail,()=>false)
  service.command({action:'start'},now)
  service.command({action:'stop'},now+minute)
  service.command({action:'start'},now+minute)
  service.tick(now+26*minute)
  assert.equal(p.snapshot().focus,0)
  const pending=service.pending(now+26*minute)
  assert.equal(byId.get(pending.lineId).text,pending.text)
  assert.equal(p.snapshot().lines.filter(l=>l.at).length,0)
  for(let i=0;i<2;i++) {
    const restored=new ReminderService(file,now+27*minute,assert.fail,p.record)
    restored.tick(now+27*minute)
    assert.equal(p.snapshot().focus,1)
    assert.equal(p.snapshot().rank.points,10)
  }
})

test('verified task completion and silent restart lookup credit once per account without sensitive fields',async t=>{
  const {dir,p}=fixture(t)
  const file=join(dir,'tasks.json'),now=Date.now()
  const signal=(kind,turn)=>({kind,turn,session:'private-session',sentAt:now})
  const lookup=async ({turn})=>({title:'private-title',thread:'private-thread',outcome:'completed',
    ended:turn==='unknown'?undefined:now})
  const create=credit=>new TaskBook(file,lookup,()=>{},assert.fail,now,credit)
  const first=create(()=>false)
  first.identify('owner-A')
  first.observe(signal('completed','one'))
  first.observe(signal('stop','two'))
  first.observe(signal('stop','unknown'))
  first.observe(signal('error','error'))
  first.observe(signal('interrupted','interrupted'))
  first.close()
  assert.equal(p.snapshot().rank.points,5)
  const second=create(p.record)
  second.identify('owner-A')
  assert.equal(p.snapshot().rank.points,6)
  second.tick(new Map(),now+10)
  await settle()
  assert.equal(p.snapshot().rank.points,7)
  second.observe(signal('completed','two'))
  second.identify(undefined)
  second.observe(signal('completed','unverified'))
  assert.equal(p.snapshot().rank.points,7)
  second.identify('owner-B')
  assert.equal(second.snapshot().rows.length,0)
  second.observe(signal('completed','one'))
  assert.equal(p.snapshot().rank.points,8)
  second.identify('owner-A')
  second.observe(signal('completed','one'))
  assert.equal(p.snapshot().rank.points,8)
  second.close()
  assert.doesNotMatch(JSON.stringify(p.snapshot())+readFileSync(join(dir,'companion.json'),'utf8'),/private-|owner-[AB]/)
})
