import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProfile } from '../build/companion/profile.js'
import { ReminderService } from '../build/reminders/service.js'
import { createWork } from '../build/productivity/service.js'
import { createStatistics } from '../build/productivity/statistics.js'
import { defaults, BreakClock } from '../build/productivity/breaks.js'

process.env.TZ='Etc/UTC'
const minute=60000
const friday=Date.parse('2026-07-03T09:00')
const todo=(text,extra={})=>({text,priority:2,due:'',remind:false,days:[],...extra})
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'closure-work-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  function open(at=friday,consumer) {
    const stats=createStatistics(dir,at,assert.fail)
    const profile=createProfile(dir,assert.fail,new Date(at))
    const timer=new ReminderService(join(dir,'reminders.json'),at,assert.fail,profile.record)
    const work=createWork(dir,timer,stats,consumer??profile,assert.fail,at)
    const send=(action,id='',value,now=at)=>assert.equal(work.command({action,id,value},now),'')
    const view=(now=at)=>work.snapshot(undefined,profile.snapshot(new Date(now)).shop.ledger,now)
    return {work,send,view,timer,profile}
  }
  return {dir,open}
}

test('workday and custom instances survive a weekend, clock rollback, restart and undo on a later day',t=>{
  const {open}=fixture(t)
  const {send,view}=open()
  send('todo.save','',todo('A',{days:[1,2,3,4,5]}))
  send('todo.save','',todo('B',{days:[6,0],priority:3}))
  const [b,a]=view().todos
  assert.equal(b.date,'2026-07-04')
  assert.equal(a.id,a.rule+':2026-07-03')
  const initial=view().report.today.money.income
  send('todo.done',a.id,true)
  send('todo.done',a.id,true)
  const monday=friday+3*86400000
  const again=open(monday)
  const before=again.profile.snapshot().rank.points
  const mondayIncome=again.view().report.today.money.income
  assert.deepEqual(again.view().todos.map(t=>t.date),['2026-07-04','2026-07-05','2026-07-06','2026-07-03'])
  again.send('todo.done',a.id,false)
  again.send('todo.done',a.id,true)
  const {week,today}=again.view().report
  assert.equal(week[3].todos,0)
  assert.equal(today.todos,1)
  assert.equal(week[3].money.income,initial+20)
  assert.equal(today.money.income,mondayIncome)
  assert.equal(again.profile.snapshot().rank.points,before)
  assert.equal(again.profile.snapshot(new Date(friday)).rewards.find(r=>r.key==='todo').earned,2)
  again.send('todo.delete',a.id,true)
  assert.equal(open(friday).view().todos.length,3)
  assert.equal(open(monday+86400000).view().todos.length,3)
})

test('v1.5 profile and wallet days without a todo allowance keep their existing balances',t=>{
  const {dir,open}=fixture(t)
  const original=open().profile.snapshot(new Date(friday))
  for(const name of ['companion','economy']) {
    const file=join(dir,name+'.json')
    const raw=JSON.parse(readFileSync(file,'utf8'))
    const key='2026-07-03'
    if(name==='companion') delete raw.data.progress.earned[key].todo
    else {
      delete raw.data.days[key].earned.todo
      for(const row of raw.data.ledger) delete row.day
    }
    writeFileSync(file,JSON.stringify(raw))
  }
  const {send,view,profile}=open()
  assert.equal(profile.snapshot().shop.balance,original.shop.balance)
  assert.equal(profile.snapshot().rank.points,original.rank.points)
  send('todo.save','',todo('升级后'))
  send('todo.done',view().todos[0].id,true)
  assert.equal(profile.snapshot().shop.balance,original.shop.balance+20)
  assert.equal(profile.snapshot().rank.points,original.rank.points+2)
})

test('first five unique completions earn rewards, a failed consumer retries across restarts',t=>{
  const {open}=fixture(t)
  const {send,view}=open(friday,{record:()=>false})
  const initial=view().report.today.money.income
  for(let i=0;i<6;i++) {
    send('todo.save','',todo(String(i)))
    send('todo.done',view().todos[0].id,true)
  }
  assert.match(view().warning,/重试/)
  for(let i=0;i<2;i++) {
    const {profile,view}=open()
    assert.equal(profile.snapshot().rank.points,15)
    assert.equal(profile.snapshot(new Date(friday)).rewards.find(r=>r.key==='todo').earned,10)
    assert.equal(view().report.today.todos,6)
    assert.equal(view().report.today.money.income,initial+100)
  }
})

test('editing a one-off into a daily series preserves the target, schedule and first reward',t=>{
  const {open}=fixture(t)
  const {send,view}=open()
  send('todo.save','',todo('一次'))
  const original=view().todos[0]
  send('todo.done',original.id,true)
  send('todo.done',original.id,false)
  send('work.focus',original.id)
  const before=view().report.today.money.income
  send('todo.save',original.id,todo('每日',{days:[0,1,2,3,4,5,6]}))
  const edited=view().todos[0]
  assert.equal(edited.reminder,original.reminder)
  assert.equal(view().target,'每日')
  send('todo.done',edited.id,true)
  assert.equal(view().report.today.money.income,before)
  assert.equal(open(friday+86400000).view().todos.length,2)
})

test('linked focus shares one timer, restores paused, stays independent after target deletion',t=>{
  const {open}=fixture(t)
  const {send,view,work,timer}=open()
  send('todo.save','',todo('第一项'))
  const id=view().todos[0].id
  send('work.focus',id)
  const round=view().clock.round
  assert.ok(work.command({action:'work.focus',id},friday+100))
  timer.checkpoint(friday+minute)
  const restored=open(friday+5*minute)
  assert.equal(restored.view().target,'第一项')
  assert.equal(restored.view().clock.round,round)
  assert.equal(restored.view().clock.running,false)
  restored.send('work.timer','','resume')
  restored.send('todo.delete',id)
  assert.equal(restored.view().target,undefined)
  assert.equal(restored.view().clock.running,true)
  restored.timer.tick(friday+29*minute)
  assert.equal(restored.view().report.today.focus.count,1)
  assert.equal(restored.view().report.today.todos,0)
})

test('todo edits reuse one schedule and cancellation removes undelivered and delayed notices',t=>{
  const {open}=fixture(t)
  const {send,view,timer}=open()
  const data=todo('初稿',{due:'2026-07-03T09:01',remind:true})
  send('todo.save','',data)
  const {id,reminder}=view().todos[0]
  send('todo.save',id,{...data,text:'定稿',due:'2026-07-03T09:02'})
  assert.equal(view().todos[0].reminder,reminder)
  timer.tick(friday+minute)
  assert.equal(timer.pending(friday+minute),undefined)
  const due=friday+2*minute
  timer.tick(due)
  const notice=timer.pending(due)
  assert.equal(notice.text,'定稿')
  timer.delivered(notice.id,due,'unread')
  timer.command({action:'snooze',id:notice.id,value:5},due)
  send('todo.done',id,true,due)
  timer.tick(due+6*minute)
  assert.equal(timer.pending(due+6*minute),undefined)
  send('todo.save','',todo('删除测试',{due:'2026-07-03T09:10',remind:true}),due)
  timer.tick(due+8*minute)
  assert.equal(timer.pending(due+8*minute).text,'删除测试')
  send('todo.delete',view().todos[0].id,false,due+8*minute)
  assert.equal(timer.pending(due+8*minute),undefined)
})

test('shifting time zone reschedules outstanding local deadlines without replaying delivered ones',t=>{
  const previous=process.env.TZ
  t.after(()=>{if(previous===undefined) delete process.env.TZ; else process.env.TZ=previous})
  process.env.TZ='Etc/UTC'
  const at=Date.parse('2026-07-03T09:00')
  const {open}=fixture(t)
  const {send,timer}=open(at)
  for(const hour of ['10','11']) send('todo.save','',todo(hour,{due:'2026-07-03T'+hour+':00',remind:true}))
  timer.tick(at+3600000)
  timer.delivered(timer.pending(at+3600000).id,at+3600000,'bubble')
  process.env.TZ='America/New_York'
  const next=open(at+3600000).timer
  const later=Date.parse('2026-07-03T11:00')
  next.tick(later)
  assert.equal(next.pending(later).text,'11')
})

test('snooze preserves daily schedule, survives restart and rejects duplicate delivery IDs',t=>{
  const {open}=fixture(t)
  const {timer}=open()
  timer.command({action:'create',value:{enabled:true,text:'每日',rule:{kind:'daily',time:'09:01'}}},friday)
  const at=friday+minute
  timer.tick(at)
  const {id}=timer.pending(at)
  timer.delivered(id,at,'unread')
  const next=timer.snapshot().items[0].next
  const op={action:'snooze',id,value:10}
  assert.throws(()=>timer.command({...op,value:11},at))
  timer.command(op,at)
  assert.deepEqual(timer.snapshot().unread,[])
  const restored=open(at).timer
  assert.throws(()=>restored.command(op,at))
  restored.tick(at+10*minute)
  const later=restored.pending(at+10*minute)
  assert.notEqual(later.id,id)
  assert.equal(later.text,'每日')
  assert.equal(restored.snapshot().items[0].next,next)
})

test('notes and settings persist, busy daily digest only marks the terminal, consumer data stays private',t=>{
  const {open,dir}=fixture(t)
  const {work,send,view,timer}=open()
  send('note.save','',{text:'<b>原文</b>',color:'mint'})
  const id=view().notes[0].id
  send('note.pin',id,true)
  send('note.save',id,{text:'<i>多行\n原文</i>',color:'blue'})
  assert.equal(work.pinned()[0].color,'blue')
  send('work.settings','',{...defaults(),digest:true})
  const at=friday+12*3600000
  work.tick(at,0,false,true)
  assert.equal(view(at).unread,true)
  assert.equal(timer.pending(at),undefined)
  const next=open(at)
  assert.equal(next.work.pinned()[0].text,'<i>多行\n原文</i>')
  next.send('work.read')
  next.send('note.pin',id,false)
  next.send('note.delete',id)
  next.work.tick(at+minute,0,false,false)
  assert.equal(next.view().unread,false)
  assert.equal(next.timer.pending(at+minute),undefined)
  assert.deepEqual(open(at).view().notes,[])
  assert.doesNotMatch(readFileSync(join(dir,'statistics.json'),'utf8'),/原文|多行/)
})

test('active work pauses during idle, continuous idle and lock together reset the interval',()=>{
  const clock=new BreakClock()
  const rule={enabled:true,interval:1,rest:1}
  const tick=(seconds,idle=0,blocked=false)=>clock.tick(rule,seconds*1000,idle*1000,blocked)
  assert.equal(tick(45),false)
  assert.equal(tick(30,30),false)
  assert.equal(tick(30,0,true),false)
  assert.equal(tick(15),false)
  assert.equal(tick(45),true)
  assert.equal(tick(3600,0,true),false)
  assert.equal(tick(45),false)
  assert.equal(tick(10,10),false)
  assert.equal(tick(15),true)
})

test('break reminders run independently, skip sleep, and a quiet digest is sent once',t=>{
  const {open}=fixture(t)
  const {send,work,timer}=open()
  const rule={interval:1,enabled:true,rest:2}
  send('work.settings','',{seat:rule,eyes:{...rule,interval:2},digest:true})
  const tick=(m,blocked=false)=>{
    const now=friday+m*minute
    work.tick(now,0,blocked,false)
    const result=[]
    for(let at=now;timer.pending(at);at+=7000) {
      const item=timer.pending(at)
      result.push(item.title)
      timer.delivered(item.id,at,'bubble')
    }
    return result
  }
  assert.deepEqual(tick(1),['久坐提醒'])
  assert.deepEqual(tick(2),['久坐提醒','护眼提醒'])
  assert.deepEqual(tick(719,true),[])
  send('work.settings','',{...defaults(),digest:true},friday+719*minute)
  assert.deepEqual(tick(720),['今日简报'])
  assert.deepEqual(tick(721),[])
})

test('invalid dates and future workspace versions cannot replace a valid reminder store',t=>{
  const {dir,open}=fixture(t)
  const {work,view,timer}=open()
  for(const due of ['1900-01-01T09:00','2026-02-29T09:00']) {
    assert.ok(work.command({action:'todo.save',id:'',value:todo('日期检查',{due,remind:true})},friday))
    assert.deepEqual(view().todos,[])
  }
  const file=join(dir,'productivity.json')
  writeFileSync(file,'{"version":88,"data":{}}')
  const locked=createWork(dir,timer,createStatistics(dir,friday,assert.fail),{},()=>{},friday)
  assert.ok(locked.command({action:'note.save',id:'',value:{text:'x',color:'rose'}},friday))
  assert.equal(JSON.parse(readFileSync(file)).version,88)
})
