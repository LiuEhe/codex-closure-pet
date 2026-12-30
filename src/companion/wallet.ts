import { dayKey, validDay } from '../productivity/statistics.js'
import { randomInt } from 'node:crypto'
import { isRecord } from '../main/settings.js'
import { achievements } from './achievements.js'
import { giftCap, product, products, type Inventory } from './inventory.js'

export const income = {
  visit:{title:'今日见面',amount:100,cap:100},
  focus:{title:'完成专注',amount:50,cap:300},
  touch:{title:'有效互动',amount:5,cap:50},
  codex:{title:'任务完成',amount:10,cap:100},
  todo:{title:'完成待办',amount:20,cap:100},
}
export type Income=keyof typeof income
interface Day {
  offers:string[]
  gifted:number
  earned:Record<Income,number>
}
interface Entry {
  day?:string
  at:number
  kind:Income|'buy'|'achievement'
  label:string
  delta:number
  balance:number
}
export interface Wallet extends Inventory {
  days:Record<string,Day>
  balance:number
  operations:string[]
  ledger:Entry[]
}

export function emptyWallet():Wallet {
  return {days:{},balance:0,operations:[],ledger:[],stock:{},equipped:{}}
}

export function startDay(wallet:Wallet,key:string) {
  if (!wallet.days[key]) {
    const ids=products.map(item=>item.id)
    const offers=Array.from({length:3},()=>ids.splice(randomInt(ids.length),1)[0])
    wallet.days[key]={offers,gifted:0,earned:{visit:0,focus:0,touch:0,codex:0,todo:0}}
  }
  return wallet.days[key]
}

export function post(wallet:Wallet, at:number, kind:Entry['kind'], label:string, delta:number) {
  const balance=wallet.balance+delta
  if (!Number.isSafeInteger(balance) || balance<0) throw Error('龙门币不足')
  wallet.balance=balance
  wallet.ledger.push({at,day:dayKey(at),kind,label,delta,balance})
}

export function pay(wallet:Wallet, key:string, at:number, source:Income) {
  const day=startDay(wallet,key)
  const {amount,cap}=income[source]
  const delta=Math.min(amount,cap-day.earned[source])
  if (!delta) return
  day.earned[source]+=delta
  post(wallet,at,source,'',delta)
}

export function settleBadges(wallet:Wallet, unlocked:Record<string,number>, at:number) {
  const paid=new Set(wallet.ledger.filter(row=>row.kind==='achievement').map(row=>row.label))
  for (const badge of achievements) {
    if (Object.hasOwn(unlocked,badge.id) && !paid.has(badge.id)) post(wallet,at,'achievement',badge.id,badge.coins)
  }
}

export function statement({ledger}:Wallet) {
  return ledger.map(({kind,label,...entry})=>({...entry,title:
    kind==='achievement'?'成就 · '+achievements.find(a=>a.id===label)?.title:
    kind==='buy'?'采购 · '+label:income[kind].title})).reverse()
}

export const validId=(id:unknown):id is string=>typeof id==='string' && /^[a-f0-9-]{36}$/.test(id)
const count=(n:unknown,max=Number.MAX_SAFE_INTEGER):n is number=>
  typeof n==='number' && Number.isSafeInteger(n) && n>=0 && n<=max

function validAllowance(day:unknown) {
  if (!isRecord(day) || !isRecord(day.earned) || !count(day.gifted,giftCap) ||
      !Array.isArray(day.offers) || day.offers.length!==3 || new Set(day.offers).size!==3 ||
      !day.offers.every(id=>product(id))) return false
  if (!Object.hasOwn(day.earned,'todo')) day.earned.todo=0
  for (const [key,rule] of Object.entries(income)) if (!count(day.earned[key],rule.cap)) return false
  return true
}

export function parseWallet(raw:unknown):Wallet {
  if (!isRecord(raw) || !isRecord(raw.stock) || !isRecord(raw.equipped) || !isRecord(raw.days) ||
      !Array.isArray(raw.operations) || !raw.operations.every(validId) ||
      new Set(raw.operations).size!==raw.operations.length || !Array.isArray(raw.ledger)) throw Error('钱包无效')
  for (const [key,day] of Object.entries(raw.days)) {
    if (!/^\d{4}-\d\d-\d\d$/.test(key) || !validAllowance(day)) throw Error('结算日期无效')
  }
  for (const [id,n] of Object.entries(raw.stock)) {
    const item=product(id)
    if (!item || !count(n,item.slot?1:undefined)) throw Error('库存无效')
  }
  for (const [slot,id] of Object.entries(raw.equipped)) {
    if (typeof id!=='string' || product(id)?.slot!==slot || raw.stock[id]!==1) throw Error('装备无效')
  }
  let balance=0
  for (const row of raw.ledger) {
    if (!isRecord(row) || (row.day!==undefined && !validDay(row.day)) || !count(row.at,8.64e15) || typeof row.label!=='string' ||
        typeof row.kind!=='string' || !(Object.hasOwn(income,row.kind) || ['buy','achievement'].includes(row.kind)) ||
        typeof row.delta!=='number' || !Number.isSafeInteger(row.delta) || !row.delta ||
        (row.kind==='buy')!==(row.delta<0) || !count(row.balance) || row.balance!==balance+row.delta)
      throw Error('流水无效')
    balance=row.balance
  }
  if (balance!==raw.balance) throw Error('余额无效')
  return raw as unknown as Wallet
}
