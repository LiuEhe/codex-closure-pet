import { dayKey, shift, zero, type Focus, type Stats } from './statistics.js'

export function report(now:number,month:string,stats:ReturnType<Stats['view']>,focus:Focus,
    completed:Record<string,number>,ledger:readonly {at:number;delta:number;day?:string}[]) {
  const today=dayKey(now)
  const first=month+'-01'
  const money:Record<string,{income:number;spent:number}>={}
  for(const row of ledger) {
    const day=money[row.day??dayKey(row.at)]??={income:0,spent:0}
    if(row.delta>0) day.income+=row.delta
    else day.spent-=row.delta
  }
  function daily(day:string) {
    const known=!!stats.since && day>=stats.since && day<=today
    const tasks=stats.tasks && (stats.tasks[day]??(known?zero():undefined))
    const total=tasks && tasks.completed+tasks.interrupted+tasks.error
    return {day,focus:focus[day]??(known?{elapsed:0,count:0}:null),
      todos:completed[day]??(known?0:null),money:money[day]??(known?{income:0,spent:0}:null),
      tasks,rate:tasks && total?Math.round(100* tasks.completed/total)+'%':'—'}
  }
  const week=Array.from({length:7},(_,i)=>daily(shift(today,i-6)))
  const calendar=[]
  for(let day=first; day.startsWith(month); day=shift(day,1)) {
    calendar.push({day,elapsed:daily(day).focus?.elapsed??null})
  }
  return {week,today:week[6],month,calendar,since:stats.since,
    company:stats.since?Object.values(stats.company).reduce((a,b)=>a+b,0):null}
}
