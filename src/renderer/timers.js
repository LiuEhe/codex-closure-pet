'use strict'

const tabs = [...document.querySelectorAll('[role=tab]')]
const main = document.querySelector('main')
const editor = byId('editor')
const weekdays = [1, 2, 3, 4, 5, 6, 0]
let current
let editing
let waterDirty = false
let preferencesDirty = false
let lastSchedule = ''

function errorMessage(message) {
  const box = byId('timers-error')
  box.hidden = !message
  box.textContent = message || ''
  if (message) main.scrollTop = 0
}
function selectTab(id) {
  for (const tab of tabs) {
    const target = tab.getAttribute('aria-controls')
    const selected = id === target
    tab.setAttribute('aria-selected', String(selected))
    tab.tabIndex = selected ? 0 : -1
    byId(target).hidden = !selected
  }
  main.scrollTop = 0
  errorMessage(current?.warning)
}
for (const [i, tab] of tabs.entries()) {
  tab.onclick = () => selectTab(tab.getAttribute('aria-controls'))
  tab.onkeydown = event => {
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return
    const next = tabs[(i + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
    next.click()
    next.focus()
  }
}
api.onTab(selectTab)
const content = byId('content')
new ResizeObserver(() => {
  const style = getComputedStyle(main)
  const edges = ['marginTop','marginBottom','paddingTop','paddingBottom','borderTopWidth','borderBottomWidth']
  const inset = edges.reduce((sum, key) => sum + parseFloat(style[key]), 0)
  // The measured content already includes the panel's CSS zoom. Allow for fractional DPI rounding.
  api.height(Math.ceil(content.getBoundingClientRect().height + inset) + 4)
}).observe(content)
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return
  if (!byId('reminders').hidden && !editor.hidden) closeEditor()
  else api.close()
})

async function command(action, value, id) {
  errorMessage('')
  const result = await api.command({ action, value, id })
  if (!result.ok) { errorMessage(result.error); return false }
  renderTimers(result.snapshot)
  return true
}
function toggle(id, on) {
  const btn = byId(id)
  btn.setAttribute('aria-pressed', String(on))
  btn.textContent = on ? '开' : '关'
}
function button(title, fn) {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = title
  b.onclick = fn
  return b
}
function makeDays(id, selected) {
  const parent = byId(id)
  parent.replaceChildren()
  for (const day of weekdays) {
    const b = button('日一二三四五六'[day], () => {
      b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'))
      if (id === 'water-days') markWater()
    })
    b.dataset.day = day
    b.setAttribute('aria-label', '星期' + b.textContent)
    b.setAttribute('aria-pressed', String(selected.includes(day)))
    parent.append(b)
  }
}
function selectedDays(id) {
  return [...byId(id).querySelectorAll('[aria-pressed=true]')].map(b => Number(b.dataset.day))
}

function renderList(data) {
  const key = JSON.stringify([data.items, data.unread, data.history])
  if (lastSchedule === key) return
  lastSchedule = key
  byId('recent-notices').hidden = !data.history.length
  byId('history').replaceChildren(...data.history.map(n=>{
    const entry=document.createElement('div')
    const text=document.createElement('p')
    text.textContent=date.format(n.at)+' · '+n.text
    entry.append(text)
    if(n.snoozed) entry.append('已延后')
    else for(const minutes of [5,10,30]) entry.append(button(minutes+' 分钟',()=>command('snooze',minutes,n.id)))
    return entry
  }))
  byId('inbox').hidden = !data.unread.length
  byId('messages').replaceChildren(...data.unread.map(n => {
    const p = document.createElement('p')
    p.textContent = date.format(n.at) + ' · ' + n.text
    return p
  }))
  const list = byId('schedule')
  list.replaceChildren()
  if (!data.items.length) {
    const empty = document.createElement('div')
    empty.id = 'empty'
    empty.textContent = '暂无定时提醒'
    list.append(empty)
  }
  for (const item of data.items) {
    const entry = document.createElement('div')
    entry.className = 'entry'
    const text = document.createElement('p')
    text.textContent = item.text
    const row = document.createElement('div')
    row.className = 'row'
    const when = document.createElement('small')
    const label = { countdown: '倒计时', once: '单次', daily: '每天', weekly: '每周' }[item.rule.kind]
    when.textContent = item.done ? '已完成' : !item.enabled ? '已停用' : label + ' ' + date.format(item.next)
    const on = button(item.enabled ? '开' : '关', () => command('toggle', null, item.id))
    on.setAttribute('aria-pressed', String(item.enabled))
    on.title = item.enabled ? '停用提醒' : '重新启用'
    const remove = button('删除', () => {
      if (remove.textContent === '确认') void command('delete', null, item.id)
      else {
        remove.textContent = '确认'
        setTimeout(() => { remove.textContent = '删除' }, 3000)
      }
    })
    remove.className = 'remove'
    row.append(when, on, button('编辑', () => editItem(item)), remove)
    entry.append(text, row)
    list.append(entry)
  }
}
byId('read-all').onclick = () => command('read')
byId('add').onclick = () => editItem()
byId('enabled').onclick = () => toggle('enabled', byId('enabled').getAttribute('aria-pressed') !== 'true')
function localInput(at) {
  const d = new Date(at)
  return new Date(at - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
function editItem(item) {
  editing = item?.id
  byId('text').value = item?.text || ''
  const rule = item?.rule
  byId('kind').value = rule?.kind || 'countdown'
  byId('minutes').value = rule?.minutes || 30
  byId('once').value = localInput(rule?.at || Date.now() + 1800000)
  byId('time').value = rule?.time || '09:00'
  makeDays('weekdays', rule?.days || weekdays.slice(0, 5))
  toggle('enabled', !item || item.enabled || item.done)
  showRule()
  editor.hidden = false
  byId('add').hidden = byId('schedule').hidden = byId('drink').hidden = true
  byId('text').focus()
}
function showRule() {
  const kind = byId('kind').value
  for (const [row, show] of [['count-row', kind === 'countdown'], ['date-row', kind === 'once'],
    ['time-row', kind === 'daily' || kind === 'weekly']]) {
    byId(row).hidden = !show
    byId(row).querySelector('input').disabled = !show
  }
  byId('weekdays').hidden = kind !== 'weekly'
}
function closeEditor() {
  editor.hidden = true
  byId('add').hidden = byId('schedule').hidden = byId('drink').hidden = false
  errorMessage(current.warning)
}
byId('cancel').onclick = closeEditor
byId('kind').onchange = showRule
editor.onsubmit = async event => {
  event.preventDefault()
  const rule = { kind: byId('kind').value, minutes: byId('minutes').valueAsNumber,
    at: new Date(byId('once').value).getTime(), time: byId('time').value, days: selectedDays('weekdays') }
  const value = { text: byId('text').value, rule, enabled: byId('enabled').getAttribute('aria-pressed') === 'true' }
  if (await command(editing ? 'edit' : 'create', value, editing)) closeEditor()
}

function markWater() {
  waterDirty = true
  byId('save-water').disabled = false
  byId('save-water').textContent = '保存喝水设置'
}
function renderWater({ water, waterAt }) {
  toggle('water-toggle', water.enabled)
  byId('water-summary').textContent = waterAt ? '下次提醒  ' + date.format(waterAt) : '已关闭，开启后按下方时段提醒'
  if (waterDirty) return
  byId('interval').value = water.interval
  byId('water-start').value = water.start
  byId('water-end').value = water.end
  makeDays('water-days', water.days)
  byId('save-water').disabled = true
  byId('save-water').textContent = '设置已保存'
}
async function saveWater(enabled) {
  const value = { enabled, interval: byId('interval').valueAsNumber, start: byId('water-start').value,
    end: byId('water-end').value, days: selectedDays('water-days') }
  if (await command('water', value)) { waterDirty = false; renderWater(current) }
}
byId('water-options').oninput = markWater
byId('water-options').onsubmit = event => { event.preventDefault(); void saveWater(current.water.enabled) }
byId('water-toggle').onclick = () => saveWater(!current.water.enabled)

const timerInputs = ['focus','short','long','rounds']
const form = byId('timer-options')
form.oninput = () => {
  preferencesDirty = true
  form.querySelector('footer').hidden = false
}
async function savePreferences() {
  const value = { ...current.pomodoro.preferences }
  for (const id of timerInputs) value[id] = byId(id).valueAsNumber
  if (!await command('preferences', value)) return false
  preferencesDirty = false
  form.querySelector('footer').hidden = true
  return true
}
form.onsubmit = event => { event.preventDefault(); void savePreferences() }
byId('clock-badge').onclick = () => {
  const prefs = current.pomodoro.preferences
  return command('preferences', { ...prefs, badge: !prefs.badge })
}
byId('toggle-clock').onclick = async () => {
  const p = current.pomodoro
  if (p.phase === 'idle' && preferencesDirty && !await savePreferences()) return
  await command(p.phase === 'idle' ? 'start' : p.running ? 'pause' : 'resume')
}
byId('stop-clock').onclick = () => command(current.pomodoro.phase === 'focus' ? 'stop' : 'skip')

function renderTimer(p) {
  const idle = p.phase === 'idle'
  const focus = p.phase === 'focus'
  const paused = !idle && !p.running
  byId('timer').dataset.phase = paused ? 'paused' : focus || idle ? 'focus' : 'break'
  byId('phase').textContent = idle ? '准备专注' : p.label + (paused ? ' · 已暂停' : '中')
  byId('remaining').textContent = p.time
  byId('progress').style.width = (idle ? 0 : 100 * (1 - p.remaining / p.duration)) + '%'
  const dots = byId('dots')
  const rounds = p.preferences.rounds
  const count = p.phase === 'long' ? rounds : p.cycle
  dots.setAttribute('aria-label', '本组已完成 ' + count + ' 轮')
  if (dots.dataset.count !== count + '/' + rounds) {
    dots.dataset.count = count + '/' + rounds
    dots.replaceChildren()
    for (let i = 0; i < rounds; i++) {
      const dot = document.createElement('i')
      if (i < count) dot.className = 'filled'
      dots.append(dot)
    }
  }
  byId('stats').textContent = '今日完成 ' + p.today.count + ' 轮   ·   累计专注 ' + Math.floor(p.today.elapsed / 60000) + ' 分钟'
  byId('toggle-clock').textContent = idle ? '开始专注' : paused ? '继续' : '暂停'
  byId('stop-clock').hidden = idle
  byId('stop-clock').textContent = focus ? '结束专注' : '跳过休息'
  toggle('clock-badge', p.preferences.badge)
  if (!preferencesDirty) for (const id of timerInputs) byId(id).value = p.preferences[id]
}
function renderTimers(data) {
  const changed = data.revision !== current?.revision
  current = data
  if (changed) {
    renderList(data)
    renderWater(data)
    if (data.warning) errorMessage(data.warning)
  }
  renderTimer(data.pomodoro)
}
api.onTimers(renderTimers)
initialPanel.then(({tab, timers}) => { selectTab(tab); renderTimers(timers) })
