import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultRoutine, parseRoutine, periodAt, Modes, LoadMonitor } from '../build/main/routine.js'
import { coversDisplay, FullscreenFilter } from '../build/main/fullscreen.js'
import { Sleep, eyeTimelines } from '../build/pet/animation/sleep.js'

const at = (h,m=0) => new Date(2026,11,29,h,m)
test('local day boundaries, custom overnight and daytime sleep and schedule disabled', () => {
  const periods = ['night','dawn','morning','noon','afternoon','evening','late']
  for (const [i,h] of [0,6,9,12,14,18,22].entries()) {
    assert.equal(periodAt(at(h),defaultRoutine),periods[i])
    assert.equal(periodAt(at(h,-1),defaultRoutine),periods.at(i-1))
  }
  const prefs = parseRoutine({...defaultRoutine,bedtime:'23:35',wake:'07:15',extra:true})
  assert.ok(!('extra' in prefs))
  assert.deepEqual([at(23,34),at(23,35),at(7,14),at(7,15)].map(d=>periodAt(d,prefs)),['late','night','night','dawn'])
  assert.equal(periodAt(at(14),{...prefs,bedtime:'10:00',wake:'16:00'}),'night')
  assert.equal(periodAt(at(2),{...prefs,enabled:false}),'off')
  for (const edit of [{bedtime:'24:00'},{bedtime:'0:10'},{wake:'10:60'},{wake:prefs.bedtime},{lunch:1}])
    assert.equal(parseRoutine({...prefs,...edit}),undefined)
})

test('a timezone change recomputes the period for the same instant', () => {
  const old = process.env.TZ
  try {
    const now = new Date('2026-12-29T04:00Z')
    process.env.TZ='Etc/UTC'
    assert.equal(periodAt(now,defaultRoutine),'night')
    process.env.TZ='Asia/Shanghai'
    assert.equal(periodAt(now,defaultRoutine),'noon')
  } finally {
    if (old === undefined) delete process.env.TZ
    else process.env.TZ=old
  }
})

test('automatic causes never undo manual hide, including resume while locked', () => {
  for (const manual of [true,false]) {
    const state=new Modes()
    state.manual=manual
    state.fullscreen=state.locked=state.suspended=true
    state.suspended=false
    assert.ok(state.hidden && state.blocked)
    state.locked=false
    assert.ok(state.hidden && !state.blocked)
    state.fullscreen=false
    assert.equal(state.hidden,manual)
  }
})

test('quiet expiry, meeting, optional suppression, naps, activity pause and battery are independent',()=>{
  const state=new Modes()
  const view=(h,idle=0,options={},until=0)=>state.view(+at(h),idle,{...defaultRoutine,...options},until)
  assert.ok(view(12,120).nap && view(2,60).nap && view(9,300).nap)
  assert.ok(!view(9,299).nap && !view(2,59).nap && !view(12,119).nap)
  assert.ok(!view(2,500,{enabled:false}).nap && view(2,500,{enabled:false}).away)
  state.paused=true
  assert.ok(!view(9,300).nap)
  state.onBattery=true
  assert.equal(view(12).idleFps,15)
  assert.equal(view(12,0,{battery:false}).idleFps,30)
  const deadline=+at(12)
  assert.equal(view(11,0,{},deadline).muted,true)
  assert.equal(view(12,0,{},deadline).quiet,false)
  state.meeting=true
  assert.ok(view(13,0,{},deadline).quiet)
  assert.ok(!view(13).silentTimers && !view(13).silentApproval)
  for(const key of ['silentTimers','silentApproval']) {
    const v=view(13,0,{[key]:true})
    assert.ok(v[key])
    assert.notEqual(v.silentApproval,v.silentTimers)
  }
  state.meeting=false
  assert.ok(!view(13,0,{silentTimers:true}).silentTimers)
})

test('foreground geometry matches only the pet display, ignores work area, self and transient changes',()=>{
  const bounds={x:-1920,y:-150,width:1920,height:1080}
  const check=line=>coversDisplay(line,bounds,{...bounds,height:1020})
  assert.equal(check('-1920,-150,1920,1080'),true)
  assert.equal(check('-1920,-150,1920,1020'),false)
  assert.equal(check('0,0,1920,1080'),false)
  assert.equal(check('-1920,-150,3840,1080'),false)
  assert.equal(check('none'),false)
  assert.equal(check('unknown'),undefined)
  const filter=new FullscreenFilter()
  assert.deepEqual([true,false,true,true,false,true,false,false,true,true,undefined].map(x=>filter.update(x)),
    [false,false,false,true,true,true,true,false,false,true,false])
})

test('sustained aggregate load needs three intervals, respects cooldown and resets after a sampling gap',()=>{
  const monitor=new LoadMonitor()
  const sample=(i,idle=0)=>monitor.sample(100*i,idle,i*30000)
  assert.deepEqual([0,1,2,3,4,5,6].map(i=>sample(i)),[false,false,false,true,false,false,false])
  assert.equal(sample(62),false)
  assert.equal(sample(63,40),false)
  assert.deepEqual([64,65,66,67].map(i=>sample(i,40)),[false,false,true,false])
})

test('nap and stretch use elapsed time at 15/30/60 FPS, interruption leaves no offsets',()=>{
  for (const fps of [15,30,60]) {
    const sleep=new Sleep()
    const offsets=new Map()
    const pose={add:(name,...values)=>offsets.set(name,values)}
    for(let i=0;i<fps;i++) sleep.advance(1/fps,true)
    assert.ok(Math.abs(sleep.depth - 1/1.8)<1e-6)
    assert.ok(sleep.speed<1 && sleep.speed>0.27)
    for(let i=0;i<fps*3;i++) sleep.advance(1/fps,true)
    assert.ok(sleep.asleep && sleep.eyes>=0.3)
    sleep.apply(pose)
    const chest=offsets.get('HM_Chest')[0]
    for(let i=0;i<fps;i++) sleep.advance(1/fps,true)
    sleep.apply(pose)
    assert.ok(Math.abs(chest-offsets.get('HM_Chest')[0])>1)
    for(let i=0;i<fps*1.5;i++) sleep.advance(1/fps,false)
    assert.ok(sleep.active && sleep.depth===0)
    offsets.clear()
    sleep.apply(pose)
    assert.ok(offsets.get('HM_L_Arm_Root')[2]<0 && offsets.get('HM_R_Arm_Root')[2]>0)
    for(let i=0;i<fps*2;i++) sleep.advance(1/fps,false)
    assert.equal(sleep.active,false)
    for(const t of [0.4,2,5]) {
      sleep.advance(t,true)
      sleep.reset()
      offsets.clear()
      sleep.apply(pose)
      assert.equal(offsets.size,0)
      assert.equal(sleep.speed,1)
    }
  }
})

test('nap borrows only the eye and mouth tracks, preserving the original arms',()=>{
  const named=name=>({name})
  const data={bones:['HM_L_Eyeroot','HM_Neck'].map(named),slots:['HM_R_Eyelash','HM_Mouth1','HM_L_Arm'].map(named)}
  const tracks=[{boneIndex:0},{boneIndex:1},{slotIndex:0},{slotIndex:1},{slotIndex:2},{}]
  assert.deepEqual(eyeTimelines(data,tracks),[tracks[0],tracks[2],tracks[3]])
})
