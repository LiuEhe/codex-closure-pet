'use strict'
const api = window.settingsPanel
const byId = id => document.getElementById(id)
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' })
const date = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function render({ quota, loading, error }) {
  const status = byId('status')
  status.textContent = loading ? '查询中…' : error || (quota ? clock.format(quota.updatedAt) + ' 更新' : '暂无数据')
  status.title = status.textContent
  byId('refresh').disabled = !!loading
  for (const [id, period] of [['hours', 300], ['week', 10080]]) {
    const row = byId(id)
    const item = quota?.windows.find(w => w.duration === period)
    const remaining = item?.remaining
    const color = remaining <= 10 ? '#ff797f' : remaining <= 20 ? '#ffb562' : '#8992ff'
    const bar = row.querySelector('i')
    bar.style.width = (remaining ?? 0) + '%'
    bar.style.background = color
    const value = row.querySelector('output')
    value.textContent = item ? remaining + '%' : '—'
    value.style.color = remaining <= 20 ? color : ''
    row.querySelector('small').textContent = item?.resetsAt ? date.format(item.resetsAt * 1000) + ' 重置' :
      item ? '重置时间未知' : loading ? '查询中…' : '暂无数据'
  }
  byId('credits').textContent = quota?.credits ?? '—'
  byId('cards').textContent = quota?.resetCards == null ? '—' : quota.resetCards + ' 张'
}
api.onQuota(render)
byId('refresh').onclick = () => api.refresh()
byId('reset').onclick = () => api.reset()
byId('done').onclick = () => api.close()


const initialPanel = api.initialize()
function showVisits(profile) {
  byId('visit-count').textContent = profile.firstSeen
    ? '初见 ' + profile.firstSeen + ' · ' + profile.days + ' 天 · 互动 ' + profile.touches + ' 次'
    : '暂无记录'
}
byId('terminal').onclick = () => api.openTerminal()
let editingProfile = false
byId('profile').oninput = () => { editingProfile = true }
api.onProfile(profile => {
  showVisits(profile)
  if (!editingProfile) {
    byId('nickname').value=profile.name
    byId('birthday').value=profile.birthday
  }
})
initialPanel.then(({profile}) => {
  showVisits(profile)
  byId('nickname').value = profile.name
  byId('birthday').value = profile.birthday
  byId('profile-status').textContent = profile.warning
})
byId('profile').onsubmit = async event => {
  event.preventDefault()
  const result = await api.saveProfile(byId('nickname').value.trim(),byId('birthday').value.trim())
  byId('profile-status').textContent = result.warning || '已保存'
  if (!result.warning) {
    editingProfile = false
    byId('nickname').value = result.name
  }
}
initialPanel.then(({ appearance: settings }) => {
  const mirrors = document.querySelectorAll('[data-mirror]')
  function highlight() {
    for (const btn of mirrors) btn.setAttribute('aria-pressed', String(btn.dataset.mirror === settings.mirror))
  }
  for (const btn of mirrors) btn.onclick = () => {
    settings.mirror = btn.dataset.mirror
    highlight()
    api.save(settings)
  }
  highlight()
  for (const key of ['walk', 'interact', 'sound', 'bubble', 'quotaAlerts', 'gaze', 'stroke', 'particles']) {
    const btn = byId(key)
    function sync() {
      btn.setAttribute('aria-pressed', String(settings[key]))
      btn.textContent = settings[key] ? '开' : '关'
    }
    btn.onclick = () => { settings[key] = !settings[key]; sync(); api.save(settings) }
    sync()
  }
  for (const key of ['activityRate', 'chatRate']) {
    const input = byId(key)
    input.value = String(settings[key])
    input.onchange = () => { settings[key] = Number(input.value); api.save(settings) }
  }
  for (const key of ['size', 'opacity', 'volume', 'walkRadius']) {
    const input = byId(key)
    const value = input.nextElementSibling
    const factor = key === 'walkRadius' ? 1 : 100
    const unit = key === 'walkRadius' ? 'px' : '%'
    input.value = Math.round(settings[key] * factor)
    value.textContent = input.value + unit
    input.oninput = () => {
      value.textContent = input.value + unit
      settings[key] = Number(input.value) / factor
      api.save(settings)
    }
  }
  api.refresh()
})

function fullscreenStatus(text) {
  byId('fullscreen-status').textContent = text
}
api.onFullscreen(fullscreenStatus)
initialPanel.then(({routine, fullscreen}) => {
  fullscreenStatus(fullscreen)
  const start = byId('bedtime'), end = byId('wake')
  start.value = routine.bedtime
  end.value = routine.wake
  start.onchange = end.onchange = () => {
    const valid = start.value && end.value && start.value !== end.value
    byId('routine-error').textContent = valid ? '' : '请填写两个不同的时间，暂未保存。'
    if (!valid) return
    routine.bedtime = start.value
    routine.wake = end.value
    api.saveRoutine(routine)
  }
  for (const key of ['enabled','lunch','silentApproval','silentTimers','fullscreen','battery','highLoad']) {
    const button = byId(key === 'enabled' ? 'routine-enabled' : key)
    function renderToggle() {
      button.setAttribute('aria-pressed', String(routine[key]))
      button.textContent = routine[key] ? '开' : '关'
      if (key === 'enabled') byId('sleep-options').hidden = !routine.enabled
    }
    button.onclick = () => {
      routine[key] = !routine[key]
      renderToggle()
      api.saveRoutine(routine)
    }
    renderToggle()
  }
})

function megabytes(bytes) {
  return (bytes / 1048576).toFixed(1) + ' MB'
}

function renderUpdates(state) {
  if (!state) return
  const {phase, current, version, auto, checked, received = 0, size, speed = 0} = state
  const tab = document.querySelector('[aria-controls=updates]')
  tab.classList.toggle('new', !!version)
  tab.setAttribute('aria-label', version ? '更新，有新版本' : '更新')
  byId('installed').textContent = 'v' + current
  byId('latest').parentElement.hidden = !version && phase !== 'upToDate'
  byId('latest').textContent = 'v' + (version || current)
  byId('package-size').parentElement.hidden = !size
  byId('package-size').textContent = size ? megabytes(size) : ''
  byId('checked').textContent = checked ? date.format(checked) : '尚未检查'
  const toggle = byId('auto-update')
  byId('recheck').hidden = !version || !['available','ready','error'].includes(phase)
  toggle.setAttribute('aria-pressed', String(auto))
  toggle.textContent = auto ? '开' : '关'
  toggle.onclick = () => api.setAutoCheck(!auto)
  byId('transfer').hidden = phase !== 'downloading'
  const percent = size ? Math.floor(100 * received / size) : 0
  const track = byId('transfer').firstElementChild
  track.setAttribute('aria-valuenow', String(percent))
  track.firstElementChild.style.width = percent + '%'
  byId('amount').textContent = megabytes(received) + ' / ' + megabytes(size || 0)
  byId('speed').textContent = megabytes(speed) + '/s'
  const status = byId('update-status')
  status.dataset.phase = phase
  status.textContent = state.message || ({
    idle: auto ? '每天自动检查，下载前会等你确认。' : '已关闭自动检查，可随时手动检查。',
    checking: '正在检查更新…', upToDate: '✓ 当前已是最新版本',
    available: '发现新版本 v' + version, downloading: '正在下载更新　' + percent + '%',
    verifying: '正在校验安装包…', ready: '✓ 安装包已通过校验', installing: '正在准备安装…',
  })[phase]
  byId('notes').hidden = !['available','error'].includes(phase)
  byId('notes').textContent = phase === 'error' ? '前往发布页' : '查看更新内容'
  byId('later').hidden = phase !== 'ready'
  byId('update-done').parentElement.hidden = phase === 'ready'
  const button = byId('update-action')
  const [label, action] = ({
    idle: ['检查更新', api.checkUpdate], checking: ['检查中…'], upToDate: ['重新检查', api.checkUpdate],
    available: ['下载更新', api.downloadUpdate], downloading: ['取消下载', api.cancelDownload],
    verifying: ['校验中…'], ready: ['安装并重启', api.installUpdate], installing: ['准备安装…'],
    error: state.retry === 'download' ? ['重新下载', api.downloadUpdate]
      : state.retry === 'install' ? ['重新安装', api.installUpdate] : ['重新检查', api.checkUpdate],
  })[phase]
  button.disabled = !action
  button.textContent = label
  button.onclick = action || null
}
byId('notes').onclick = () => api.openReleaseNotes()
byId('recheck').onclick = () => api.checkUpdate()
byId('later').onclick = byId('update-done').onclick = () => api.close()
api.onUpdateState(renderUpdates)
initialPanel.then(({updates}) => renderUpdates(updates))
