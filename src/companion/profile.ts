import { join } from 'node:path'
import { isRecord } from '../main/settings.js'
import { openStore } from '../storage/store.js'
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

export function createProfile(directory: string, log: (message: string) => void, now = new Date()) {
  let data: Profile = { name:'博士', birthday:'', days:[], touches:0, greeted:'' }
  let store: ReturnType<typeof openStore<Profile>> | undefined
  let warning = ''
  let dirty = false
  let timer: NodeJS.Timeout | undefined
  try {
    store = openStore(join(directory,'companion.json'), {version:1,parse})
    data = store.read() ?? data
  } catch {
    warning = '陪伴记录无法读取，原文件已保留'
    log(warning)
  }

  function flush() {
    clearTimeout(timer)
    timer = undefined
    if (!dirty || !store) return
    try {
      store.save(data)
      dirty = false
      warning = ''
    } catch {
      if (!warning) log('保存陪伴记录失败')
      warning = '保存失败，请重试'
    }
  }
  function visit(date: Date) {
    const key = localDay(date)
    if (!store || data.days.includes(key)) return false
    data.days.push(key)
    dirty = true
    flush()
    return true
  }
  function view() {
    return { name:data.name, birthday:data.birthday, greeted:data.greeted,
      firstSeen:data.days[0], days:data.days.length, touches:data.touches, warning }
  }
  function edit(input: unknown) {
    if (!store) return view()
    let next
    try { next = parsePreferences(input) }
    catch (error) { return { ...view(), warning: (error as Error).message } }
    const prior = data
    data = { ...data, ...next }
    dirty = true
    flush()
    if (warning) data = prior
    return view()
  }
  function touch(event: Extract<CompanionEvent, {kind:'pet.touched'}>) {
    if (!store) return
    visit(new Date(event.at))
    data.touches++
    dirty = true
    timer ??= setTimeout(flush, 1000)
  }
  function greet(date: Date) {
    const day = localDay(date)
    if (!store || data.birthday !== day.slice(5) || data.greeted === day) return
    data.greeted = day
    dirty = true
    flush()
  }
  visit(now)
  return {view, edit, visit, touch, greet, flush}
}
