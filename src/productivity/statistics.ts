import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { isRecord } from '../main/settings.js'
import { openStore } from '../storage/store.js'
import { integer } from '../reminders/schedule.js'

export const dayKey = (at:number) => {
  const d=new Date(at)
  return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
}
export function validDay(day:unknown):day is string {
  return typeof day==='string' && /^\d{4}-\d\d-\d\d$/.test(day) && dayKey(Date.parse(day+'T12:00'))===day
}
export function shift(day:string, count:number) {
  const d=new Date(day+'T12:00')
  return dayKey(d.setDate(d.getDate()+count))
}
export function split(start:number,end:number,add:(key:string,ms:number)=>void) {
  while(start<end) {
    const until=Math.min(end,new Date(start).setHours(24,0,0,0))
    add(dayKey(start),until-start)
    start=until
  }
}

export type Counts={completed:number; interrupted:number; error:number}
export type Outcome=keyof Counts
export type Focus=Record<string,{elapsed:number; count:number}>
export const zero=():Counts=>({completed:0,interrupted:0,error:0})
export const accountKey=(owner:string)=>createHash('sha256').update(owner).digest('hex')
export type Confirmation={account:string; id:string; at:number; outcome:Outcome}
export function validConfirmation(v:unknown):v is Confirmation {
  return isRecord(v) && hash(v.id) && hash(v.account) && integer(v.at,0,8.64e15) &&
    typeof v.outcome==='string' && Object.hasOwn(zero(),v.outcome)
}
const hash=(s:unknown)=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
const count=(n:unknown)=>integer(n,0,Number.MAX_SAFE_INTEGER)
interface Statistics {
  since:string
  company:Record<string,number>
  accounts:Record<string,{days:Record<string,Counts>; receipts:string[]}>
}
function parse(raw:unknown):Statistics {
  if(!isRecord(raw) || !validDay(raw.since) || !isRecord(raw.company) || !isRecord(raw.accounts) ||
      !Object.entries(raw.company).every(([k,v])=>validDay(k)&&count(v))) throw Error('统计记录无效')
  for(const [key,v] of Object.entries(raw.accounts)) {
    if(!hash(key)||!isRecord(v)||!Array.isArray(v.receipts)||!v.receipts.every(hash)||!isRecord(v.days)||
       !Object.entries(v.days).every(([d,c])=>validDay(d)&&isRecord(c)&&count(c.completed)&&count(c.error)&&count(c.interrupted)))
      throw Error('任务统计无效')
  }
  return raw as unknown as Statistics
}

export function createStatistics(dir:string,now:number,log:(message:string)=>void) {
  let store:ReturnType<typeof openStore<Statistics>>|undefined
  let data:Statistics={since:dayKey(now),company:{},accounts:{}}
  let warning='', dirty=false, last=now
  let revision=0
  try {
    store=openStore(join(dir,'statistics.json'),{version:1,parse})
    const saved=store.read()
    if(saved) data=saved
    else dirty=true
  } catch { warning='统计存档无法读取，原件已保留'; log(warning) }
  function flush(at=Date.now()) {
    if(!store) return false
    if(!dirty) return true
    last=at
    try { store.save(data); dirty=false; warning=''; return true }
    catch { if(!warning) log('保存统计失败'); warning='统计待保存'; return false }
  }
  function confirm({id,account,at,outcome}:Confirmation) {
    if(!store) return false
    const a=data.accounts[account]??={days:{},receipts:[]}
    if(!a.receipts.includes(id)) {
      a.receipts.push(id)
      const counts=a.days[dayKey(at)]??=zero()
      counts[outcome]++
      dirty=true
      revision++
    }
    return flush()
  }
  function accompany(from:number,to:number) {
    if(!store || to<=from) return
    split(from,to,(day,ms)=>{ data.company[day]=(data.company[day]??0)+ms })
    dirty=true
    if(to-last>=30000 || to<last) {
      flush(to)
      revision++
    }
  }
  flush(now)
  return {confirm,accompany,flush,get revision(){return revision},
    view(owner?:string) {
      return {since:store?data.since:undefined,warning,company:data.company,
        tasks:owner ? data.accounts[accountKey(owner)]?.days??{} : undefined}
    }}
}
export type Stats=ReturnType<typeof createStatistics>
