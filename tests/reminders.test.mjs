import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Pomodoro, clock } from '../build/reminders/pomodoro.js'
import { ReminderService } from '../build/reminders/service.js'
import { nextWater, parseWater, defaultWater, minute, parseReminder, dueReminders } from '../build/reminders/schedule.js'

const date = (day, hour = 0, minutes = 0) => new Date(2026, 11, day, hour, minutes).getTime()
const start = date(14, 9) // Monday
const item = rule => ({ enabled:true, text:'记事', rule })
const inTemp = async t => {
  const dir = await mkdtemp(join(tmpdir(),'pet-clock-'))
  t.after(() => rm(dir,{recursive:true,force:true}))
  return join(dir,'reminders.json')
}

test('local daily/weekday slots, overnight rollover and only one catch-up per rule', () => {
  const reminders = [
    parseReminder(item({kind:'daily',time:'09:00'}),start),
    parseReminder(item({kind:'weekly',days:[1,5],time:'08:00'}),start),
    parseReminder(item({kind:'once',at:start+minute}),start),
    parseReminder(item({kind:'countdown',minutes:1}),start),
  ]
  assert.deepEqual(reminders.map(i=>i.next),[date(15,9),date(18,8),start+minute,start+minute])
  assert.equal(dueReminders(reminders,start+minute-1).length,0)
  assert.equal(dueReminders(reminders,date(25,11)).length,4)
  assert.equal(dueReminders(reminders,date(25,11)).length,0)
  assert.deepEqual(reminders.map(i=>i.next),[date(26,9),date(28,8),null,null])
  assert.ok(reminders.slice(-2).every(i=>i.done && !i.enabled))
  for (const rule of [{kind:'once',at:start},{kind:'weekly',days:[],time:'08:00'},
    {kind:'countdown',minutes:-1},{kind:'daily',time:'25:00'}]) {
    assert.throws(()=>parseReminder(item(rule),start))
  }
})

test('water anchored intervals, inclusive end, disabled and skipped weekdays', () => {
  assert.equal(nextWater(defaultWater,start),null)
  const w = parseWater({...defaultWater,enabled:true,days:[1,3]})
  assert.equal(nextWater(w,date(14,5)),date(14,10))
  assert.equal(nextWater(w,date(14,17,59)),date(14,18))
  assert.equal(nextWater(w,date(14,18)),date(16,10))
  assert.equal(nextWater({...w,interval:45},date(14,10,1)),date(14,10,30))
  assert.throws(()=>parseWater({...w,start:'19:00'}))
  assert.throws(()=>parseWater({...w,days:[]}))
})

test('four focus rounds, long break, manual restart and changing future durations', () => {
  const p = new Pomodoro(start)
  let now = start
  for (let n=1; n<=4; n++) {
    p.command('start',now)
    assert.equal(p.view().time,'25:00')
    assert.equal(p.tick(now+25*minute-1),undefined)
    now+=25*minute
    assert.ok(p.tick(now).happy)
    assert.equal(p.state.phase,n===4?'long':'short')
    assert.equal(p.state.today.count,n)
    assert.equal(p.state.remaining,(n===4?15:5)*minute)
    now+=p.state.remaining
    assert.equal(p.tick(now).happy,false)
    now+=minute
    assert.equal(p.tick(now),undefined)
    assert.equal(p.state.phase,'idle')
  }
  assert.equal(p.state.today.elapsed,100*minute)
  p.command('start',now)
  p.command('preferences',now,{...p.state.preferences,focus:2,rounds:1,long:4})
  assert.equal(p.state.remaining,25*minute)
  assert.match(p.tick(now+25*minute).text,/1轮/)
  assert.equal(p.state.remaining,4*minute)
  p.command('skip',now+25*minute)
  assert.equal(p.view().time,'02:00')
  assert.equal(clock(179001),'03:00')
})

test('paused time excluded, early stop counts actual focus only, midnight splits totals', () => {
  const p = new Pomodoro(date(14,23,50))
  p.command('start',date(14,23,50))
  p.tick(date(14,23,55))
  p.command('pause',date(14,23,55))
  p.tick(date(14,23,58))
  assert.equal(p.state.remaining,20*minute)
  p.command('resume',date(14,23,58))
  p.tick(date(15,0,3))
  assert.equal(p.state.today.elapsed,3*minute)
  assert.equal(p.state.remaining,15*minute)
  p.command('stop',date(15,0,3))
  assert.equal(p.state.today.count,0)
  assert.equal(p.state.today.elapsed,3*minute)
  assert.throws(()=>p.command('preferences',start,{...p.state.preferences,focus:0}))
})

test('sleep and restart pause the timer, skip water, catch up scheduled jobs, retain unread', async t => {
  const file = await inTemp(t)
  const service = new ReminderService(file,start,assert.fail)
  service.command({action:'water',value:{...defaultWater,enabled:true}},start)
  service.command({action:'start'},start)
  service.command({action:'create',value:item({kind:'once',at:date(14,11)})},start)
  service.command({action:'create',value:item({kind:'daily',time:'12:00'})},start)
  service.suspend(start+3*minute)
  assert.equal(JSON.parse(await readFile(file,'utf8')).pomodoro.remaining,22*minute)
  const now = date(16,13,15)
  service.resume(now)
  const first = service.pending(now)
  assert.equal(first.title,'定时提醒')
  service.delivered(first.id,now,'unread')
  assert.equal(service.pending(now+5000),undefined)
  const second = service.pending(now+6500)
  assert.notEqual(second.id,first.id)
  service.delivered(second.id,now+6500,'system')
  assert.equal(service.pending(now+13000),undefined)
  const restored = new ReminderService(file,now+14000,assert.fail)
  restored.tick(now+15000)
  assert.equal(restored.pending(now+15000),undefined)
  assert.equal(restored.snapshot().unread.length,1)
  assert.equal(restored.snapshot().waterAt,date(16,14))
  assert.equal(restored.snapshot().pomodoro.time,'22:00')
  assert.equal(restored.pomodoro.running,false)
  restored.command({action:'read'},now+16000)
  restored.command({action:'resume'},now+16000)
  assert.ok(restored.pomodoro.running)
  restored.suspend(now+76000)
  const next = new ReminderService(file,date(17,13),assert.fail)
  assert.equal(next.snapshot().pomodoro.time,'21:00')
  assert.equal(next.pomodoro.running,false)
  assert.deepEqual(next.snapshot().unread,[])
  next.tick(date(17,13))
  assert.equal(next.pending(date(17,13)).title,'定时提醒')
})

test('reminder edits, ordering, toggle, validation, deletion and drink delivery',async t=>{
  const service = new ReminderService(await inTemp(t),start,assert.fail)
  const value = item({kind:'countdown',minutes:30})
  service.command({action:'create',value},start)
  const id = service.snapshot().items[0].id
  service.command({action:'edit',value:{...value,text:'新内容'},id},start+minute)
  assert.equal(service.snapshot().items[0].next,start+30*minute)
  service.command({action:'toggle',id},start+minute)
  assert.equal(service.snapshot().items[0].next,null)
  service.command({action:'toggle',id},start+2*minute)
  assert.equal(service.snapshot().items[0].next,start+32*minute)
  assert.throws(()=>service.command({action:'edit',id,value:{...value,text:' '}},start+2*minute))
  service.command({action:'delete',id},start+3*minute)
  assert.equal(service.snapshot().items.length,0)
  service.command({action:'water',value:{...defaultWater,enabled:true}},start+4*minute)
  service.tick(date(14,10))
  assert.equal(service.pending(date(14,10)).title,'喝水提醒')
  assert.equal(service.snapshot().waterAt,date(14,11))
})
