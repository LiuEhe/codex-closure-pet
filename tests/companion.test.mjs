import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProfile } from '../build/companion/profile.js'
import { parseAppearance } from '../build/main/settings.js'
import { walkDistance } from '../build/main/placement.js'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'closure-profile-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

test('local days are unique, absences do not add days and edits cannot override counters', t => {
  const dir = fixture(t)
  const date = new Date(2028,1,29,20)
  const profile = createProfile(dir,assert.fail,date)
  assert.equal(profile.view().firstSeen,'2028-02-29')
  assert.equal(profile.view().name,'博士')
  assert.ok(profile.edit({name:'测试',birthday:'02-30'}).warning)
  assert.ok(profile.edit({name:'a'.repeat(13),birthday:''}).warning)
  assert.equal(profile.view().name,'博士')
  assert.equal(profile.edit({name:'  测试  ',birthday:'02-29',days:99,touches:300}).warning,'')
  profile.greet(date)
  profile.touch({id:'1',at:date.getTime(),kind:'pet.touched',gesture:'stroke'})
  profile.flush()
  const restored = createProfile(dir,assert.fail,date)
  assert.deepEqual(restored.view(),{name:'测试',birthday:'02-29',firstSeen:'2028-02-29',
    days:1,touches:1,greeted:'2028-02-29',warning:''})
  assert.equal(restored.visit(new Date(2028,2,4)),true)
  assert.equal(restored.visit(date),false)
  assert.equal(restored.view().days,2)
})

test('unreadable profile stays intact while other features can use defaults', t => {
  const dir = fixture(t), file = join(dir,'companion.json')
  writeFileSync(file,'corrupt')
  const profile = createProfile(dir,()=>{})
  assert.ok(profile.view().warning)
  assert.ok(profile.edit({name:'abc',birthday:''}).warning)
  profile.flush()
  assert.equal(readFileSync(file,'utf8'),'corrupt')
})

test('old appearance gets default interaction settings, radius scales around home', () => {
  const old = {mirror:'auto',size:1,bubble:true,opacity:1,sound:false,volume:1}
  const prefs = parseAppearance(old)
  assert.ok(prefs.gaze && prefs.stroke && prefs.particles)
  assert.deepEqual([prefs.walkRadius,prefs.chatRate,prefs.activityRate],[120,1,1])
  assert.equal(parseAppearance({...old,walkRadius:999}).walkRadius,120)
  const area = {x:0,width:1920}, pet = {x:500,width:320}
  assert.equal(walkDistance(area,pet,500,1,()=>0.99,40),40)
  assert.equal(walkDistance(area,pet,500,2,()=>0.99,40),80)
})
