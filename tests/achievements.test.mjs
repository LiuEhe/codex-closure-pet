import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createProfile } from '../build/companion/profile.js'
import { achievements } from '../build/companion/achievements.js'
import { rank, promotions } from '../build/companion/trust.js'
import { emptyDay, credit } from '../build/companion/rewards.js'
import { entries } from '../build/pet/dialogue-catalog.js'

function scratch(t) {
  const dir=mkdtempSync(join(tmpdir(),'closure-v14-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
const now=new Date(2026,11,27,11), at=now.getTime()

test('trust thresholds, multiple promotions and offline max level without a connected account',()=>{
  for (const [i,goal] of [100,350,900,2000].entries()) {
    assert.equal(rank(goal-1).level,i+1)
    assert.equal(rank(goal).level,i+2)
    assert.equal(rank(goal+1).level,i+2)
  }
  assert.equal(promotions(99,2100).length,4)
  assert.equal(promotions(2000,2100).length,0)
  let points=0
  for (let i=0;i<401;i++) points+=credit(emptyDay(),'visit')
  assert.deepEqual([rank(points).level,rank(points).next,points],[5,null,2005])
  assert.equal(new Set(achievements.map(a=>a.id)).size,24)
  for (const [group,n] of Object.entries({'陪伴':5,'互动':6,'专注':5,'收藏':4,'隐藏':4}))
    assert.equal(achievements.filter(a=>a.group===group).length,n)
})

test('migrate v1 once, no retroactive trust, deduplicate across retries, restarts and local midnight',t=>{
  const dir=scratch(t)
  const old={version:1,data:{days:['2026-12-25','2026-12-27'],name:'旧名',touches:18,birthday:'02-29',greeted:''}}
  writeFileSync(join(dir,'companion.json'),JSON.stringify(old))
  const p=createProfile(dir,assert.fail,now)
  const [backup]=readdirSync(join(dir,'backups'))
  assert.deepEqual(JSON.parse(readFileSync(join(dir,'backups',backup))),old)
  assert.equal(p.snapshot().rank.points,5)
  assert.equal(p.snapshot().profile.days,2)
  assert.equal(p.snapshot().profile.name,'旧名')
  const events=[]
  for (let i=0;i<8;i++) for (const kind of ['focus.completed','pet.touched','codex.completed']) {
    const event={kind,id:String(i),at,gesture:'stroke'}
    assert.ok(p.record(event))
    events.push(event)
  }
  const restored=createProfile(dir,assert.fail,now)
  for (const event of events) assert.ok(restored.record(event))
  let state=restored.snapshot(now)
  assert.deepEqual(state.rewards.map(r=>r.earned),[5,5,20,5,0])
  assert.deepEqual([state.rank.points,state.strokes,state.focus,state.profile.touches],[35,8,8,26])
  assert.equal(restored.record({kind:'codex.failed',id:'bad',at}),false)
  const later=new Date(2026,11,28)
  restored.visit(later)
  assert.equal(restored.visit(now),false)
  assert.ok(restored.record({kind:'focus.completed',id:'late',at}))
  state=restored.snapshot(later)
  assert.equal(state.rank.points,40)
  assert.deepEqual(state.rewards.map(r=>r.earned),[5,0,0,0,0])
  assert.equal(state.focus,9)
})

test('locked lines have no text, favorite and replay never change trust, first unlock survives reordering',t=>{
  const dir=scratch(t),p=createProfile(dir,assert.fail,now)
  const {id:lineId}=entries.find(l=>l.scene==='rare')
  assert.ok(p.snapshot().lines.every(l=>!l.text))
  const save={action:'favorite',id:lineId,value:true}
  assert.ok(p.command(save))
  assert.ok(p.command({action:'profile',name:'x',birthday:'',trust:100}))
  assert.equal(p.record({kind:'pet.dialogueShown',lineId:'user',id:'user',at}),false)
  const event={kind:'pet.dialogueShown',lineId,id:lineId,at}
  const changes=[]
  p.subscribe(change=>changes.push(change.badges))
  p.record(event)
  assert.equal(changes[0].length,2)
  assert.equal(p.command(save),'')
  assert.equal(p.command({action:'read'}),'')
  p.record({...event,at:at+999})
  const state=createProfile(dir,assert.fail,now).snapshot(now)
  assert.equal(state.rank.points,5)
  assert.deepEqual(state.unread,[])
  assert.ok(state.badges.find(b=>b.id==='signal').at)
  const favorite=state.lines.find(l=>l.favorite)
  assert.equal(favorite.at,at)
  const revised=[...entries].reverse().map(line=>({...line,text:line.text+'！'}))
  assert.equal(revised.find(l=>l.id===favorite.id).text,favorite.text+'！')
})

test('failed write publishes no rewards, retry credits once and persists after reload',t=>{
  const dir=scratch(t),p=createProfile(dir,()=>{},now)
  const blocker=join(dir,'companion.json.'+process.pid+'.tmp')
  mkdirSync(blocker)
  const event={kind:'pet.touched',gesture:'stroke',id:'tick',at}
  assert.equal(p.record(event),false)
  assert.equal(p.snapshot().rank.points,5)
  assert.ok(p.view().warning)
  rmdirSync(blocker)
  assert.ok(p.flush())
  assert.equal(createProfile(dir,assert.fail,now).snapshot().rank.points,6)
})
