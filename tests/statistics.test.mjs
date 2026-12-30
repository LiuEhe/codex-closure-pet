import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as settle } from 'node:timers/promises'
import { TaskBook } from '../build/main/task-book.js'
import { ReminderService } from '../build/reminders/service.js'
import { accountKey, createStatistics, dayKey, split } from '../build/productivity/statistics.js'
import { report } from '../build/productivity/reports.js'
import { createWork } from '../build/productivity/service.js'

process.env.TZ='Etc/UTC'
const midnight=Date.parse('2024-03-01T00:00')
const minute=60000
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'closure-statistics-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'reminders.json')
  const stats=createStatistics(dir,midnight-minute,assert.fail)
  const timer=at=>new ReminderService(file,at,assert.fail)
  return {dir,stats,timer,file}
}

test('focus uses actual intervals across midnight, sleep, early stop and restored pause',t=>{
  const {timer}=fixture(t)
  const start=midnight-10*minute
  const first=timer(start)
  first.command({action:'start'},start)
  first.suspend(midnight+minute)
  first.resume(midnight+61*minute)
  first.command({action:'resume'},midnight+70*minute)
  first.command({action:'pause'},midnight+72*minute)
  const next=timer(midnight+90*minute)
  next.command({action:'resume'},midnight+100*minute)
  next.tick(midnight+112*minute)
  next.command({action:'skip'},midnight+113*minute)
  next.command({action:'start'},midnight+114*minute)
  next.command({action:'stop'},midnight+115*minute+1234)
  assert.deepEqual(next.focus,{
    '2024-02-29':{elapsed:10*minute,count:0},
    '2024-03-01':{elapsed:16*minute+1234,count:1}
  })
  assert.deepEqual(next.snapshot().pomodoro.today,{day:midnight,...next.focus['2024-03-01']})
  assert.deepEqual(timer(midnight+120*minute).focus,next.focus)
})

test('legacy today totals and the original panel stay aligned after changing zones and returning',t=>{
  const {timer,file}=fixture(t)
  const at=midnight+12*3600000
  const legacy=timer(at)
  legacy.pomodoro.state.today={day:midnight,count:3,elapsed:75*minute}
  writeFileSync(file,JSON.stringify({pomodoro:legacy.pomodoro.state,water:legacy.snapshot().water}))
  const service=timer(at)
  assert.equal(service.focus['2024-03-01'].count,3)
  service.command({action:'start'},at)
  t.after(()=>{process.env.TZ='Etc/UTC'})
  process.env.TZ='Asia/Tokyo'
  service.tick(at+minute)
  assert.equal(service.pomodoro.state.today.elapsed,76*minute)
  process.env.TZ='Etc/UTC'
  service.command({action:'stop'},at+2*minute)
  assert.deepEqual(service.pomodoro.state.today,{day:midnight,count:3,elapsed:77*minute})
})

test('full round exactly at midnight belongs to the new day, elapsed time to the previous one',t=>{
  const {timer}=fixture(t)
  const clock=timer(midnight-25*minute)
  clock.command({action:'start'},midnight-25*minute)
  clock.tick(midnight+500)
  assert.deepEqual(clock.focus['2024-02-29'],{elapsed:25*minute,count:0})
  assert.deepEqual(clock.focus['2024-03-01'],{elapsed:0,count:1})
})

test('local date splitting respects the 23 hour daylight saving day',t=>{
  t.after(()=>{process.env.TZ='Etc/UTC'})
  process.env.TZ='America/New_York'
  const parts=[]
  split(Date.parse('2024-03-09T23:00'),Date.parse('2024-03-11T01:00'),(day,ms)=>parts.push([day,ms/3600000]))
  assert.deepEqual(parts,[['2024-03-09',1],['2024-03-10',23],['2024-03-11',1]])
})

test('parallel final events and async Stop reconciliation count once by verified owner and actual day',async t=>{
  const {dir,stats}=fixture(t)
  const file=join(dir,'tasks.json')
  const now=midnight-minute
  const event=(turn,kind,sentAt=now)=>({kind,session:'synthetic-session',turn,sentAt})
  const feedback=[]
  const lookup=async row=>({title:'synthetic-title',thread:'synthetic-thread',outcome:'completed',
    ended:row.turn==='unknown'?undefined:now})
  const book=new TaskBook(file,lookup,e=>feedback.push(e.turn),assert.fail,now,undefined,stats.confirm)
  book.identify('A-owner')
  for(const turn of ['late','resume','unknown']) {
    book.observe(event(turn,'start'),now)
    book.observe(event(turn,'stop'),now)
    book.observe(event(turn,'stop'),now)
  }
  book.tick(new Map(),midnight)
  book.observe(event('resume','model-start',midnight+1),midnight+1)
  await settle()
  book.observe(event('resume','interrupted',midnight+2),midnight+2)
  for(const kind of ['error','completed']) {
    book.observe(event(kind,kind,midnight+3),midnight+3)
    book.observe(event(kind,kind,midnight+3),midnight+3)
  }
  assert.deepEqual(feedback,['late','unknown'])
  const days=stats.view('A-owner').tasks
  assert.deepEqual(days['2024-02-29'],{completed:1,interrupted:0,error:0})
  assert.deepEqual(days['2024-03-01'],{completed:1,interrupted:1,error:1})
  book.identify(undefined)
  book.observe(event('unverified','completed',midnight+4),midnight+4)
  assert.equal(stats.view().tasks,undefined)
  book.identify('B-owner')
  assert.deepEqual(stats.view('B-owner').tasks,{})
  book.observe(event('error','error',midnight+5),midnight+5)
  assert.deepEqual(stats.view('B-owner').tasks['2024-03-01'],{completed:0,interrupted:0,error:1})
  book.close()
  const saved=createStatistics(dir,midnight+6,assert.fail)
  assert.deepEqual(saved.view('A-owner').tasks,days)
  assert.doesNotMatch(readFileSync(join(dir,'statistics.json'),'utf8'),/synthetic|owner|unknown|resume/)
})

test('a final event can date a previously undated lookup without counting the Stop as an end',async t=>{
  const {dir,stats}=fixture(t)
  const at=midnight+minute
  const book=new TaskBook(join(dir,'tasks.json'),async()=>({outcome:'completed',thread:'s',title:'synthetic'}),
    ()=>{},assert.fail,at,undefined,stats.confirm)
  book.identify('A')
  const event={session:'s',turn:'same',sentAt:at}
  book.observe({...event,kind:'stop'},at)
  book.tick(new Map(),at)
  await settle()
  assert.deepEqual(stats.view('A').tasks,{})
  for(let i=0;i<2;i++) book.observe({...event,kind:'completed',sentAt:at+1000},at+1000)
  assert.deepEqual(stats.view('A').tasks,{'2024-03-01':{completed:1,interrupted:0,error:0}})
  book.close()
})

test('restart resolves late results before pruning without replay and retries durable confirmations',async t=>{
  const {dir,stats}=fixture(t)
  const file=join(dir,'tasks.json')
  const start=midnight-minute
  const open=(at,confirm)=>new TaskBook(file,async()=>({outcome:'error',ended:start+1000,thread:'s'}),
    assert.fail,assert.fail,at,undefined,confirm)
  const book=open(start,stats.confirm)
  book.identify('A')
  book.observe({kind:'start',turn:'turn',session:'s',sentAt:start},start)
  book.close()
  const restored=open(midnight,()=>false)
  restored.identify('A')
  restored.tick(new Map(),midnight)
  await settle()
  assert.deepEqual(restored.snapshot().rows,[])
  restored.close()
  for(let i=0;i<2;i++) {
    const next=open(midnight,stats.confirm)
    next.identify('A')
    next.close()
    assert.equal(stats.view('A').tasks['2024-02-29'].error,1)
  }
})

test('companion excludes locked and sleeping time and reports distinguish missing, zero and recorded data',t=>{
  const {dir,stats,timer}=fixture(t)
  const work=createWork(dir,timer(midnight-minute),stats,{},assert.fail,midnight-minute)
  work.tick(midnight+minute,100,false,false)
  work.tick(midnight+120*minute,0,true,false)
  work.tick(midnight+121*minute,0,false,false)
  work.flush()
  const restored=createStatistics(dir,midnight+122*minute,assert.fail)
  assert.deepEqual(restored.view().company,{'2024-02-29':minute,'2024-03-01':2*minute})
  const rows=[30,40,-20].map(delta=>({at:midnight,delta}))
  const build=owner=>report(midnight,'2024-02',restored.view(owner),{'2024-02-29':{elapsed:12345678,count:8}},{'2024-03-01':4},rows)
  const offline=build()
  assert.equal(offline.today.tasks,undefined)
  assert.equal(offline.week.length,7)
  assert.equal(offline.week[0].day,'2024-02-24')
  assert.equal(offline.week[4].focus,null)
  assert.deepEqual(offline.today.focus,{elapsed:0,count:0})
  assert.equal(offline.today.todos,4)
  assert.deepEqual(offline.today.money,{income:70,spent:20})
  assert.equal(offline.calendar.length,29)
  assert.equal(offline.calendar.at(-1).elapsed,offline.week[5].focus.elapsed)
  assert.equal(offline.company,3*minute)
  assert.equal(build('A').today.rate,'—')
  for(const [i,outcome] of ['completed','interrupted','error'].entries()) {
    const event={account:accountKey('A'),id:accountKey(String(i)),at:midnight,outcome}
    assert.ok(restored.confirm(event))
    assert.ok(restored.confirm(event))
  }
  assert.equal(build('A').today.rate,'33%')
  assert.equal(build('B').today.rate,'—')
  assert.equal(offline.today.day,dayKey(midnight))
})
