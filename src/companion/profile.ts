import { achievements, badges, scenesOf } from './achievements.js'
import { initialProgress, parseProgress, type Progress } from './progress.js'
import { rank, levels, promotions } from './trust.js'
import { credit, rules, sources, emptyDay, type Source } from './rewards.js'
import { entries, byId, sceneNames } from '../pet/dialogue-catalog.js'
import { isRecord } from '../main/settings.js'
import { openPair } from '../storage/pair.js'
import { emptyWallet, parseWallet, pay, settleBadges, type Wallet } from './wallet.js'
import { shopView, trade, type Reaction } from './shop.js'
import type { CompanionEvent } from './events.js'

interface Profile {
  name: string
  birthday: string
  days: string[]
  touches: number
  greeted: string
}

function localDay(now: Date) {
  return [now.getFullYear(), now.getMonth()+1, now.getDate()].map(n => String(n).padStart(2,'0')).join('-')
}

function parsePreferences(value: unknown) {
  if (!isRecord(value) || typeof value.name !== 'string' || value.name.length > 12 ||
      /[\x00-\x1f\x7f]/.test(value.name)) throw new Error('称呼最多 12 个字符')
  const birthday = value.birthday
  if (typeof birthday !== 'string' || (birthday && (!/^\d\d-\d\d$/.test(birthday) ||
      localDay(new Date('2000-' + birthday + 'T12:00:00')) !== '2000-' + birthday))) {
    throw new Error('请输入有效的生日，如 02-29，或留空')
  }
  return { name: value.name.trim() || '博士', birthday }
}

function parse(value: unknown): Profile {
  if (!isRecord(value) || !Array.isArray(value.days) ||
      !value.days.every(day => typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day)) ||
      typeof value.touches !== 'number' || !Number.isSafeInteger(value.touches) || value.touches < 0 ||
      typeof value.greeted !== 'string') throw new Error('陪伴记录无效')
  return { ...parsePreferences(value), days: value.days, touches: value.touches, greeted: value.greeted }
}

type State = Profile & { progress:Progress }
type Event = Extract<CompanionEvent,{kind:'pet.touched'|'pet.dialogueShown'}> |
  {kind:'focus.completed'|'codex.completed'|'todo.completed'; id:string; at:number}
export type Celebration = { level?:string; badges:string[]; reaction?:Reaction }

function parseState(raw: unknown):State {
  if (!isRecord(raw)) throw Error('资料无效')
  return {...parse(raw),progress:parseProgress(raw.progress)}
}

function totals(data:State) {
  const p = data.progress
  const ids = Object.keys(p.collected)
  return {days:data.days.length,touches:data.touches,strokes:p.strokes,focus:p.focus,
    lines:ids.length,favorites:p.favorites.length,scenes:scenesOf(ids)}
}

export function createProfile(directory: string, log: (message: string) => void, now = new Date()) {
  let data: State = { name:'博士', birthday:'', days:[], touches:0, greeted:'', progress:initialProgress() }
  let wallet=emptyWallet()
  let store: ReturnType<typeof openPair<State,Wallet>> | undefined
  let warning = ''
  let revision = 0
  const listeners = new Set<(change:Celebration)=>void>()
  const pending = new Map<string,Event>()
  try {
    store = openPair<State,Wallet>(directory,'companion', {version:2,parse:parseState,
      migrations:new Map([[1,raw=>({...parse(raw),progress:initialProgress()})]])},'economy',{version:1,parse:parseWallet})
    const [profile,saved]=store.read()
    data=profile??data
    wallet=saved??wallet
  } catch {
    warning = '陪伴或采购记录无法读取，原件已保留，请检查存档后重启'
    log(warning)
  }

  function emit(change:Celebration) {
    revision++
    for (const listener of listeners) listener(change)
  }

  // Publish only durable changes. A failed write leaves the previous snapshot intact.
  function save(next:State, at:number, funds=structuredClone(wallet), op?:string, reaction?:Reaction) {
    if (!store || store.blocked()) return false
    const p = next.progress
    const stats = totals(next)
    const earned:string[] = []
    for (const badge of achievements) {
      if (Object.hasOwn(p.unlocked,badge.id) || badge.measure(stats)<badge.goal) continue
      p.unlocked[badge.id]=at
      p.unread.push(badge.id)
      earned.push(badge.title)
    }
    const level = promotions(data.progress.trust,p.trust).at(-1)?.title
    settleBadges(funds,p.unlocked,at)
    const changed=!!op || funds.ledger.length!==wallet.ledger.length
    try { store.save(next,changed?funds:undefined,op) }
    catch {
      if (!warning) log('保存陪伴记录失败')
      warning=store.blocked()?'交易待恢复，请重试或重启，勿重复下单':'保存失败，请重试'
      emit({badges:[]})
      return false
    }
    data=next
    if (changed) wallet=funds
    warning=''
    emit({level,badges:earned,reaction})
    return true
  }

  function award(next:State, key:string, source:Source) {
    const p = next.progress
    p.trust += credit(p.earned[key] ??= emptyDay(),source)
  }
  function meet(next:State, key:string) {
    if (!next.days.includes(key)) next.days.push(key)
    award(next,key,'visit')
  }
  function visit(date:Date) {
    const key=localDay(date)
    if (!store || store.blocked() || (data.progress.earned[key]?.visit && wallet.days[key]?.earned.visit)) return false
    const next=structuredClone(data)
    meet(next,key)
    const funds=structuredClone(wallet)
    pay(funds,key,date.getTime(),'visit')
    return save(next,date.getTime(),funds)
  }
  function view() {
    return { name:data.name, birthday:data.birthday, greeted:data.greeted,
      firstSeen:data.days[0], days:data.days.length, touches:data.touches, warning }
  }
  function petView() { return {...view(),level:rank(data.progress.trust).level,...wallet.equipped} }
  function edit(input:unknown) {
    if (!store) return view()
    let prefs
    try { prefs = parsePreferences(input) }
    catch (error) { return { ...view(), warning: (error as Error).message } }
    save({...structuredClone(data),...prefs},Date.now())
    return view()
  }

  function record(event:Event): boolean {
    if (!store || !Number.isSafeInteger(event.at) || event.at<0 || event.at>8.64e15) return false
    if (!['pet.touched','pet.dialogueShown','focus.completed','codex.completed','todo.completed'].includes(event.kind)) return false
    const p = data.progress
    const receipt = event.kind + ':' + event.id
    if (event.kind === 'pet.dialogueShown') {
      if (!byId.has(event.lineId)) return false
      if (Object.hasOwn(p.collected,event.lineId)) return true
    } else if (event.kind === 'pet.touched') {
      if (p.recentTouches.includes(event.id)) return true
    } else if (p.receipts.includes(receipt)) return true

    const next=structuredClone(data)
    const funds=structuredClone(wallet)
    const state=next.progress
    const key=localDay(new Date(event.at))
    if (event.kind === 'pet.dialogueShown') {
      state.collected[event.lineId]=event.at
    } else if (event.kind === 'pet.touched') {
      meet(next,key)
      pay(funds,key,event.at,'visit')
      pay(funds,key,event.at,'touch')
      next.touches++
      state.recentTouches.push(event.id)
      if (state.recentTouches.length>512) state.recentTouches.shift()
      if (event.gesture==='stroke') {
        state.strokes++
        award(next,key,'stroke')
      }
    } else {
      state.receipts.push(receipt)
      if (event.kind==='focus.completed') state.focus++
      const source=event.kind==='focus.completed'?'focus':event.kind==='todo.completed'?'todo':'codex'
      award(next,key,source)
      pay(funds,key,event.at,source)
    }
    if (save(next,event.at,funds)) {
      pending.delete(receipt)
      return true
    }
    // Timer and task producers keep their own durable retry queues.
    if (event.kind.startsWith('pet.')) pending.set(receipt,event)
    return false
  }

  function greet(date:Date) {
    const day = localDay(date)
    if (!store || data.birthday !== day.slice(5) || data.greeted === day) return
    save({...structuredClone(data),greeted:day},date.getTime())
  }
  function flush() {
    if (store?.blocked()) {
      try { store.recover() } catch { return false }
      const [saved,funds]=store.read()
      data=saved!
      wallet=funds!
      warning=''
      emit({badges:[]})
    }
    for (const [id,event] of pending) {
      if (!record(event)) break
      pending.delete(id)
    }
    return !!store && !warning
  }
  function snapshot(date=new Date()) {
    const p=data.progress
    const today=p.earned[localDay(date)] ?? emptyDay()
    return { revision, shop:shopView(wallet,localDay(date),rank(p.trust).level), profile:view(), rank:rank(p.trust), levels, strokes:p.strokes, focus:p.focus,
      rewards:sources.map(key=>({key,...rules[key],earned:today[key]})),
      badges:badges(totals(data),p.unlocked), unread:[...p.unread],
      lines:entries.map(({id,scene,text})=>({id,scene:sceneNames[scene],at:p.collected[id],
        text:Object.hasOwn(p.collected,id)?text:undefined, favorite:p.favorites.includes(id)})) }
  }
  function command(input:unknown,date=new Date()):string {
    if (!isRecord(input) || !store) return warning || '无效操作'
    const keys=Object.keys(input).sort().join(',')
    if (input.action==='retry' && keys==='action') {
      if (!flush() && !store.blocked() && !pending.size) {
        if (!visit(date)) save(structuredClone(data),date.getTime())
      }
      return warning
    }
    if (store.blocked()) return warning
    if (typeof input.action==='string' && ['buy','gift','equip','unequip'].includes(input.action)) {
      visit(date)
      if (warning) return warning
      const funds=structuredClone(wallet)
      const next=structuredClone(data)
      let result
      try {
        result=trade(funds,localDay(date),date.getTime(),rank(next.progress.trust).level,input)
      } catch (error) { return (error as Error).message }
      if (result.error) {
        emit({badges:[],reaction:result.reaction})
        return result.error
      }
      next.progress.trust+=result.points??0
      save(next,date.getTime(),funds,input.op as string,result.reaction)
      return warning
    }
    if (input.action==='profile' && keys==='action,birthday,name') return edit(input).warning
    const next=structuredClone(data)
    const p=next.progress
    if (input.action==='favorite' && keys==='action,id,value' && typeof input.id==='string' &&
        typeof input.value==='boolean' && byId.has(input.id) && Object.hasOwn(p.collected,input.id)) {
      const id=input.id
      if (p.favorites.includes(id)===input.value) return ''
      p.favorites=input.value ? [...p.favorites,id] : p.favorites.filter(item=>item!==id)
    } else if (input.action==='read' && keys==='action' && p.unread.length) {
      p.unread=[]
    } else return '无效操作'
    save(next,Date.now())
    return warning
  }

  visit(now)
  return {view,petView,edit,visit,record,touch:record,greet,flush,snapshot,command,
    subscribe(listener:(change:Celebration)=>void) {
      listeners.add(listener)
      return ()=>listeners.delete(listener)
    }}
}
export type Companion = ReturnType<typeof createProfile>
