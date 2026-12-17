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
document.addEventListener('keydown', e => { if (e.key === 'Escape') api.close() })

api.initialize().then(settings => {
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
  for (const key of ['walk', 'interact', 'sound', 'bubble', 'quotaAlerts']) {
    const btn = byId(key)
    function sync() {
      btn.setAttribute('aria-pressed', String(settings[key]))
      btn.textContent = settings[key] ? '开' : '关'
    }
    btn.onclick = () => { settings[key] = !settings[key]; sync(); api.save(settings) }
    sync()
  }
  for (const key of ['size', 'opacity', 'volume']) {
    const input = byId(key)
    const value = input.nextElementSibling
    input.value = Math.round(settings[key] * 100)
    value.textContent = input.value + '%'
    input.oninput = () => {
      value.textContent = input.value + '%'
      settings[key] = Number(input.value) / 100
      api.save(settings)
    }
  }
  api.refresh()
})
