import { byId } from '../pet/dialogue-catalog.js'

export interface Totals {
  days:number
  touches:number
  strokes:number
  focus:number
  lines:number
  favorites:number
  scenes:Set<string>
}

function milestone(id:string, coins:number, group:string, title:string, goal:number, unit:string,
    measure:(totals:Totals)=>number, hint?:string) {
  return { id, coins, group, title, goal, unit, measure, hint }
}

const days = (s:Totals)=>s.days
const touches = (s:Totals)=>s.touches
const strokes = (s:Totals)=>s.strokes
const focus = (s:Totals)=>s.focus
const lines = (s:Totals)=>s.lines
const secret = (id:string, title:string, hint:string, ...scenes:string[]) =>
  milestone(id,300,'隐藏',title,1,'次',s=>Number(scenes.some(scene=>s.scenes.has(scene))),hint)

export const achievements = [
  milestone('meet',100,'陪伴','初次见面',1,'天',days),
  milestone('week',200,'陪伴','一周小记',7,'天',days),
  milestone('month',400,'陪伴','老朋友',30,'天',days),
  milestone('season',600,'陪伴','百日同行',100,'天',days),
  milestone('year',1000,'陪伴','一周年纪念',365,'天',days),
  milestone('hello',100,'互动','打个招呼',1,'次互动',touches),
  milestone('chat',200,'互动','常来坐坐',50,'次互动',touches),
  milestone('regular',500,'互动','采购部常客',500,'次互动',touches),
  milestone('pat',100,'互动','摸摸头',1,'次摸头',strokes),
  milestone('kind',200,'互动','温柔的手',20,'次摸头',strokes),
  milestone('expert',500,'互动','摸头专家',100,'次摸头',strokes),
  milestone('start',100,'专注','开工啦',1,'轮',focus),
  milestone('shift',200,'专注','值班结束',4,'轮',focus),
  milestone('engineer',300,'专注','工程部骨干',20,'轮',focus),
  milestone('worker',600,'专注','罗德岛劳模',100,'轮',focus),
  milestone('chief',1000,'专注','首席工程师',500,'轮',focus),
  milestone('record',100,'收藏','声音样本',1,'条台词',lines),
  milestone('album',300,'收藏','随身听',50,'条台词',lines),
  milestone('archive',600,'收藏','档案管理员',200,'条台词',lines),
  milestone('heart',100,'收藏','珍藏这一句',1,'条收藏',s=>s.favorites),
  secret('midnight','深夜电台','夜深时，听听她的问候','night'),
  secret('holiday','特别营业日','特别的日子有特别的问候','birthday','newYear','winter','april'),
  secret('signal','隐藏频道','偶尔轻触会收到稀有回应','rare'),
  secret('free','本次免单','试试快速连续点击','waive'),
]

export function scenesOf(ids:string[]) {
  return new Set(ids.map(id=>byId.get(id)?.scene).filter((v): v is NonNullable<typeof v> => !!v))
}

export function badges(totals:Totals, unlocked:Record<string,number>) {
  return achievements.map(({id,coins,title,goal,unit,group,measure,hint}) => {
    const at = unlocked[id]
    const hidden = !at && group === '隐藏'
    return { id, coins, group, title:hidden ? '隐藏成就' : title, hint, unit, goal, at,
      current:at ? goal : Math.min(goal,measure(totals)) }
  })
}
