import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { isRecord } from '../main/settings.js'
import type { Companion } from '../companion/profile.js'
import { validId } from '../companion/wallet.js'
import type { ReminderService } from '../reminders/service.js'
import { openStore } from '../storage/store.js'
import { BreakClock, defaults, settings } from './breaks.js'
import { changeNote, parseNote, type Note } from './notes.js'
import { dayKey, validDay, type Stats } from './statistics.js'
import { report } from './reports.js'
import { emptyBoard, expand, sorted, changeTodo, validateBoard, type Board } from './todos.js'

interface Workspace extends Board {
  notes:Note[]
  settings:ReturnType<typeof defaults>
  link?:{id:string;round:string}
  digest:string
  unread:boolean
}
function parse(v:unknown):Workspace {
  if(!isRecord(v)||!Array.isArray(v.notes)||!(v.digest===''||validDay(v.digest))||typeof v.unread!=='boolean'||
     (v.link!==undefined&&(!isRecord(v.link)||!validId(v.link.round)||typeof v.link.id!=='string')))
    throw Error('工作记录无效')
  validateBoard(v)
  return {...v as unknown as Workspace,notes:v.notes.map(parseNote),settings:settings(v.settings)}
}

export function createWork(dir:string,timer:ReminderService,stats:Stats,profile:Companion,
    log:(text:string)=>void,now=Date.now()) {
  let state:Workspace={...emptyBoard(),notes:[],settings:defaults(),digest:'',unread:false}
  let store:ReturnType<typeof openStore<Workspace>>|undefined
  let warning='', month='', revision=0
  let last=now, checked='',retryAt=0
  const breaks={seat:new BreakClock(),eyes:new BreakClock()}
  try {
    store=openStore(join(dir,'productivity.json'),{version:1,parse})
    state=store.read()??state
  } catch { warning='工作存档无法读取，原件已保留，请检查后重启'; log(warning) }

  // Persist the completion and its receipt together. Replaying it after a crash
  // is safe because the profile deduplicates by the same instance identifier.
  function settle(at:number) {
    if(!store||!state.pending.length) return
    retryAt=at+5000
    const pending=state.pending.filter(({id,at})=>!profile.record({kind:'todo.completed',id,at}))
    if(pending.length!==state.pending.length) {
      const next={...state,pending}
      try { store.save(next); state=next } catch { warning='奖励记录待重试'; return }
    }
    warning=pending.length?'待办奖励待重试':''
  }
  function commit(next:Workspace,at:number) {
    if(!store) throw Error(warning)
    if(next.link&&!next.todos.some(t=>t.id===next.link?.id)) delete next.link
    try { store.save(next) } catch { throw Error('工作记录保存失败，请重试') }
    state=next
    warning=''
    revision++
    timer.syncTodos(state.todos,at)
    settle(at)
  }
  function reconcile(at:number) {
    if(!store) return
    const day=dayKey(at)
    const key=day+':'+new Date(at).getTimezoneOffset()
    const stale=state.link && state.link.round!==timer.pomodoro.state.round
    if(key!==checked||stale) {
      const next=structuredClone(state)
      if(stale) delete next.link
      expand(next,day)
      if(stale||next.todos.length!==state.todos.length) commit(next,at)
      else timer.syncTodos(state.todos,at)
      checked=key
      revision++
    }
    if(at>=retryAt) settle(at)
  }
  function tick(at:number,idleMs:number,blocked:boolean,busy:boolean) {
    const elapsed=Math.max(0,at-last)
    if(!blocked) stats.accompany(last,at)
    last=at
    for(const key of ['seat','eyes'] as const) {
      const rule=state.settings[key]
      if(breaks[key].tick(rule,elapsed,idleMs,blocked)) {
        timer.notify(key==='seat'?'久坐提醒':'护眼提醒',
          (key==='seat'?'起来走一走':'看看远处')+'，休息 '+rule.rest+' 分钟吧。',at)
      }
    }
    if(blocked || !store) return
    try {
      reconcile(at)
      const today=dayKey(at)
      if(state.settings.digest&&state.digest!==today&&new Date(at).getHours()>=21) {
        commit({...state,digest:today,unread:true},at)
        if(!busy && timer.pomodoro.state.phase!=='focus') timer.notify('今日简报','今天的工作简报已在采购部终端准备好。',at)
      }
    } catch { warning='工作记录保存失败，请重试'; checked='' }
  }
  function command(input:Record<string,unknown>,at=Date.now()) {
    try {
      const {action,id,value}=input
      if(typeof action!=='string'||Object.keys(input).some(k=>!['action','id','value'].includes(k))) throw Error('无效操作')
      if(action==='work.month') {
        if(typeof value!=='string'||!validDay(value+'-01')||value<'1970-01'||value>'9998-12') throw Error('月份无效')
        month=value
        return ''
      }
      if(action==='work.timer') {
        if(typeof value!=='string'||!['pause','resume','stop','skip'].includes(value)) throw Error('计时操作无效')
        timer.command({action:value},at)
        reconcile(at)
        return ''
      }
      if(!store) return warning
      reconcile(at)
      const next=structuredClone(state)
      if(action==='work.focus') {
        timer.tick(at)
        if(timer.pomodoro.state.phase!=='idle') return '已有计时，请先结束当前阶段'
        const todo=state.todos.find(t=>t.id===id&&!t.done)
        if(!todo) return '请选择未完成的待办'
        const round=randomUUID()
        next.link={id:todo.id,round}
        commit(next,at)
        timer.startLinked(at,round)
        return ''
      }
      if(action.startsWith('todo.')) {
        const linked=next.link && next.todos.find(t=>t.id===next.link?.id)
        changeTodo(next,input,at)
        if(next.link && linked) next.link.id=linked.id
      }
      else if(action.startsWith('note.')) changeNote(next.notes,input)
      else if(action==='work.settings') next.settings=settings(value)
      else if(action==='work.read') next.unread=false
      else return '无效操作'
      commit(next,at)
      return ''
    } catch(e) { return e instanceof Error?e.message:'操作失败' }
  }
  function snapshot(owner:string|undefined,ledger:{at:number;delta:number;day?:string}[],at=Date.now()) {
    const view=stats.view(owner)
    const weekdays=new Map(state.rules.map(r=>[r.id,r.days]))
    const clock=timer.pomodoro.view()
    const link=state.link
    return {todos:sorted(state).map(t=>({...t,days:weekdays.get(t.rule)??[]})),
      notes:state.notes,settings:state.settings,unread:state.unread,
      target:link&&clock.round===link.round?state.todos.find(t=>t.id===link.id)?.text:undefined,
      clock:{...clock,endsAt:timer.pomodoro.endsAt},warning:warning||view.warning||timer.snapshot().warning,
      report:report(at,month||dayKey(at).slice(0,7),view,timer.focus,state.completed,ledger)}
  }
  try { reconcile(now) } catch { warning='工作记录保存失败，请重试' }
  return {tick,command,snapshot,get revision(){return revision+stats.revision},
    pinned:()=>state.notes.filter(n=>n.pinned),flush:()=>stats.flush()}
}
export type Work=ReturnType<typeof createWork>
