import { isRecord } from '../main/settings.js'
import { integer, minute } from '../reminders/schedule.js'
export interface BreakRule {enabled:boolean; interval:number; rest:number}
export const defaults=()=>({seat:{enabled:false,interval:60,rest:5},eyes:{enabled:false,interval:20,rest:1},digest:false})
export function settings(v:unknown) {
  function rule(r:unknown):BreakRule {
    if(!isRecord(r)||typeof r.enabled!=='boolean'||!integer(r.interval,1,480)||!integer(r.rest,1,120))
      throw Error('工作间隔为 1～480 分钟，休息为 1～120 分钟')
    return {enabled:r.enabled,interval:r.interval,rest:r.rest}
  }
  if(!isRecord(v)||typeof v.digest!=='boolean') throw Error('请检查提醒设置')
  return {seat:rule(v.seat),eyes:rule(v.eyes),digest:v.digest}
}
export class BreakClock {
  private work=0
  private away=0
  private previousIdle=0
  tick(rule:BreakRule,elapsed:number,idle:number,blocked:boolean) {
    if(!rule.enabled) { this.work=this.away=this.previousIdle=0; return false }
    const rest=rule.rest*minute
    if(blocked) {
      this.away+=this.previousIdle+elapsed
      if(this.away>=rest) this.work=0
      this.previousIdle=0
      return false
    }
    if(Math.max(this.previousIdle,idle,this.away)>=rest) this.work=0
    this.away=0
    this.previousIdle=idle
    // Ignore idle seconds, but retain the accumulated work across short pauses.
    this.work+=Math.max(0,elapsed-idle)
    if(this.work<rule.interval*minute) return false
    this.work=0
    return true
  }
}
