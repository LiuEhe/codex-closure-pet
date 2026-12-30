import { isRecord } from '../main/settings.js'
import { rules, sources, emptyDay } from './rewards.js'

export interface Progress {
  trust: number
  strokes: number
  focus: number
  earned: Record<string, ReturnType<typeof emptyDay>>
  receipts: string[]
  recentTouches: string[]
  unlocked: Record<string,number>
  collected: Record<string,number>
  favorites: string[]
  unread: string[]
}

export function initialProgress():Progress {
  return { trust:0, strokes:0, focus:0, earned:{}, receipts:[], recentTouches:[],
    unlocked:{}, collected:{}, favorites:[], unread:[] }
}

const count = (n:unknown):n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
const ids = (v:unknown):v is string[] => Array.isArray(v) && new Set(v).size === v.length &&
  v.every(id => typeof id === 'string' && /^[\w.:-]{1,128}$/.test(id))
const stamps = (v:unknown):v is Record<string,number> => isRecord(v) &&
  Object.entries(v).every(([id,at])=>/^[\w-]{1,40}$/.test(id) && count(at) && at <= 8.64e15)

export function parseProgress(p:unknown):Progress {
  if (!isRecord(p) || !count(p.trust) || !count(p.strokes) || !count(p.focus) ||
      !ids(p.receipts) || !ids(p.recentTouches) || !ids(p.favorites) || !ids(p.unread) ||
      !stamps(p.unlocked) || !stamps(p.collected) || !isRecord(p.earned)) throw Error('成长记录无效')
  const earned:Progress['earned'] = {}
  for (const [day,values] of Object.entries(p.earned)) {
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !isRecord(values)) throw Error('结算日期无效')
    const daily = emptyDay()
    for (const key of sources) {
      const n = key==='todo' && !Object.hasOwn(values,key) ? 0 : values[key]
      if (!count(n) || n > rules[key].cap) throw Error('每日记录无效')
      daily[key] = n
    }
    earned[day] = daily
  }
  return { trust:p.trust, strokes:p.strokes, focus:p.focus, earned, receipts:p.receipts,
    recentTouches:p.recentTouches, favorites:p.favorites, unread:p.unread, unlocked:p.unlocked, collected:p.collected }
}
