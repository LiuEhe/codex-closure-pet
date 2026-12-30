import { randomUUID } from 'node:crypto'
import { isRecord } from '../main/settings.js'
import { integer } from '../reminders/schedule.js'
import { validId } from '../companion/wallet.js'
import { dayKey, shift, validDay } from './statistics.js'

interface Fields { text:string; priority:number; due:string; remind:boolean }
interface Rule extends Fields { id:string; next:string; days:number[] }
export interface Todo extends Fields {
  id:string; date:string; rule:string; reminder:string; done:string; credited:boolean
}
export interface Board {
  rules:Rule[]
  todos:Todo[]
  completed:Record<string,number>
  pending:{id:string; at:number}[]
}
export const emptyBoard=():Board=>({rules:[],todos:[],completed:{},pending:[]})
export function fields(v:unknown):Fields {
  if(!isRecord(v)||typeof v.text!=='string'||!v.text.trim()||v.text.length>80||/[\r\n]/.test(v.text))
    throw Error('待办内容请填写 1～80 个字符')
  const {priority,due,remind}=v
  if(!integer(priority,1,3)||typeof remind!=='boolean'||typeof due!=='string'||
     (due && (due>'9998-12-31T23:59'||!validDay(due.slice(0,10))||!/^.{10}T([01]\d|2[0-3]):[0-5]\d$/.test(due)))||
     (remind && !integer(Date.parse(due),1,253402300799999)))
    throw Error('请检查优先级和截止时间，开启提醒需要填写有效的截止时间')
  return {text:v.text.trim(),priority,due,remind}
}
function weekdays(days:unknown):number[] {
  if(!Array.isArray(days)||days.length>7||!days.every(n=>integer(n,0,6))||
      new Set(days).size!==days.length) throw Error('请检查重复星期')
  return [...days].sort()
}
const instanceId=(v:unknown):v is string=>typeof v==='string' && ((v.length===47 && validId(v.slice(0,36)) && v[36]===':' && validDay(v.slice(37)))||validId(v))
export function validateBoard(v:Record<string,unknown>) {
  if(!Array.isArray(v.rules)||!Array.isArray(v.todos)||!Array.isArray(v.pending)||!isRecord(v.completed)||
      !Object.entries(v.completed).every(([day,n])=>validDay(day)&&integer(n,0,Number.MAX_SAFE_INTEGER))||
      !v.pending.every(r=>isRecord(r)&&instanceId(r.id)&&integer(r.at,0,8.64e15))) throw Error('待办记录无效')
  for(const rule of v.rules) {
    fields(rule)
    if(!validId(rule.id)||!validDay(rule.next)||!weekdays(rule.days).length) throw Error('重复规则无效')
  }
  const seen=new Set()
  for(const t of v.todos) {
    fields(t)
    if(!instanceId(t.id)||!validDay(t.date)||!(t.rule===''||(validId(t.rule)&&t.id===t.rule+':'+t.date))||
       !validId(t.reminder)||!(t.done===''||validDay(t.done))||typeof t.credited!=='boolean'||seen.has(t.id))
      throw Error('待办实例无效')
    seen.add(t.id)
  }
}

function nextDate(day:string,days:number[]) {
  for(let i=0;i<7;i++) {
    if(days.includes(new Date(day+'T12:00').getDay())) return day
    day=shift(day,1)
  }
  throw Error('找不到有效的重复日期')
}
function materialize(board:Board,rule:Rule) {
  const date=rule.next
  const id=rule.id+':'+date
  const due=rule.due?date+rule.due.slice(10):''
  board.todos.push({...fields(rule),due,date,id,rule:rule.id,reminder:randomUUID(),done:'',credited:false})
  rule.next=nextDate(shift(date,1),rule.days)
}
export function expand(board:Board,today:string) {
  for(const rule of board.rules) while(rule.next<=today) materialize(board,rule)
}
export function sorted(board:Board) {
  return [...board.todos].sort((a,b)=>Number(!!a.done)-Number(!!b.done)||b.priority-a.priority||
    (a.due||'9999-12-31T23:59').localeCompare(b.due||'9999-12-31T23:59')||
    a.date.localeCompare(b.date))
}

export function changeTodo(board:Board,input:Record<string,unknown>,now:number) {
  const {id,action,value}=input
  const today=dayKey(now)
  if(action==='todo.save') {
    const data=fields(value)
    if(!isRecord(value)) throw Error('请检查输入')
    const days=weekdays(value.days)
    const existing=board.todos.find(t=>t.id===id)
    if(id!==''&&!existing) throw Error('未找到待办')
    const original=board.rules.find(r=>r.id===existing?.rule)
    if(original) board.rules.splice(board.rules.indexOf(original),1)
    const start=data.due.slice(0,10)||today
    if(!existing && days.length && start<today) throw Error('重复待办请从今天或未来开始')
    if(days.length) {
      // Never rewind a series past already generated instances on a clock rollback.
      const latest=original ? board.todos.reduce((date,t)=>t.rule===original.id&&t.date>date?t.date:date,today) : today
      const rule={...data,id:original?.id??randomUUID(),days,
        next:nextDate(existing?shift(start>latest?start:latest,1):start,days)}
      if(existing && !original) {
        existing.date=start>today?start:today
        existing.rule=rule.id
        existing.id=rule.id+':'+existing.date
      }
      board.rules.push(rule)
      if(!existing) materialize(board,rule)
    }
    if(existing) Object.assign(existing,data)
    else if(!days.length) board.todos.push({...data,id:randomUUID(),rule:'',date:today,
      done:'',credited:false,reminder:randomUUID()})
    return
  }
  const t=board.todos.find(row=>row.id===id)
  if(!t) throw Error('未找到待办')
  if(action==='todo.delete') {
    board.todos.splice(board.todos.indexOf(t),1)
    if(value===true) board.rules=board.rules.filter(r=>r.id!==t.rule)
  } else if(action==='todo.done' && typeof value==='boolean') {
    if(!!t.done===value) return
    if(t.done) board.completed[t.done]--
    t.done=value?today:''
    if(value) {
      board.completed[today]=(board.completed[today]??0)+1
      if(!t.credited) board.pending.push({id:t.id,at:now})
      t.credited=true
    }
  } else throw Error('无效的待办操作')
}
