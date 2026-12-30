const $=q=>document.querySelector(q)
const priority=['','低','普通','高']
const palette={gold:'麦黄',mint:'薄荷',blue:'雾蓝',rose:'浅玫'}
const days=[1,2,3,4,5,6,0]
const repeat=ds=>!ds.length?'不重复':ds.length===7?'每天':ds.join('')==='12345'?'工作日':'每周'+ds.map(d=>'日一二三四五六'[d]).join('、')
function button(action,label,id='',style='') {
  return `<button type="button" data-work="${action}" data-id="${id}" class="${style}">${label}</button>`
}
function todos(w,esc,icon) {
  const {clock:c,target}=w
  const active=c.phase!=='idle'
  const remaining=w.todos.filter(t=>!t.done).length
  return `<section class="panel focus-row">
    <div><small>${active?c.label+(c.running?'中':'已暂停'):'下一轮专注'}</small>
    <h2>${target?esc(target):active?(c.phase==='focus'?'自由专注':'休息一下'):'选择一项待办开始专注'}</h2></div>
    <strong id="work-clock" data-end="${c.endsAt??0}">${c.time}</strong>
    ${active?button(c.running?'pause':'resume',c.running?'暂停':'继续')+button(c.phase==='focus'?'stop':'skip',c.phase==='focus'?'结束':'跳过'):''}
    </section>
    <div class="heading"><h2>待完成 <span class="cyan">${remaining}</span> <small> / ${w.todos.length}</small></h2>
      <div class="filters">${button('breaks','休息提醒')}${button('new','＋ 新建待办','','primary')}</div></div>
    <section class="panel task-list">${w.todos.map(t=>`<article class="task ${t.done?'finished':''}">
      <button data-work="done" data-id="${t.id}" class="checkmark" aria-label="${t.done?'撤销完成':'标为完成'}" aria-pressed="${!!t.done}">${t.done?icon('check'):''}</button>
      <div><h3>${esc(t.text)}</h3><small><b class="p${t.priority}">${priority[t.priority]}优先级</b>
      ${t.due?' · '+t.due.replace('T',' '):t.rule?' · '+t.date:''}${t.remind?' · 提醒':''}${t.days.length?' · '+repeat(t.days):''}</small></div>
      <div class="actions">${!t.done&&!active?button('focus',icon('clock')+'专注',t.id,'cyan'):''}
      ${button('edit','编辑',t.id)}${button('remove','删除',t.id)}</div></article>`).join('')||
      `<div class="empty">${icon('tasks')}还没有待办，写下今天的第一个目标吧。</div>`}</section>
      <small>专注结束后请手动勾选待办。首次完成可获得 2 点信赖和 20 龙门币，每天最多奖励 5 项。</small>`
}
function notes(w,esc) {
  return `<div class="heading"><small>本机保存 · 共 ${w.notes.length} 条</small>
    ${button('new-note','＋ 新建便签','','primary')}</div>`+
    [true,false].map(pinned=>{
      const items=w.notes.filter(n=>n.pinned===pinned)
      if(!items.length) return ''
      return `<h2>${pinned?'已置顶':'便签'}</h2><div class="sheets">${items.map(n=>`<article class="sheet ${n.color}">
        <p>${esc(n.text)}</p><div class="actions">
        ${button('pin',n.pinned?'取消置顶':'置顶',n.id)}${n.pinned?button('show','显示',n.id):''}
        ${button('edit-note','编辑',n.id)}${button('delete-note','删除',n.id)}</div></article>`).join('')}</div>`
    }).join('')+(w.notes.length?'':'<p class="panel empty">随手记下灵感，置顶后可在桌面单独查看。</p>')
}
function duration(ms) {
  if(ms==null) return '未记录'
  const m=Math.floor(ms/60000)
  return m>=60?Math.floor(m/60)+' 时 '+m%60+' 分':m+' 分 '+Math.floor(ms/1000)%60+' 秒'
}
function reports(w) {
  const {today:t,week,calendar,month,company,since}=w.report
  const metrics=[['专注时长',duration(t.focus?.elapsed)],['完整轮次',t.focus?.count],['完成待办',t.todos],
    ['龙门币收入',t.money&&'+'+t.money.income],['消费',t.money?.spent],['累计陪伴',duration(company)]]
  const max=Math.max(1,...week.map(d=>d.focus?.elapsed||0))
  const offset=(new Date(month+'-01T12:00').getDay()+6)%7
  return `<div class="heading"><h2>今日简报 <small>${t.day}</small></h2>${button('breaks',w.settings.digest?'日末提醒已开':'设置日末提醒')}</div>
    <section class="panel"><div class="metrics">${metrics.map(([label,value])=>`<div><small>${label}</small><strong>${value??'未记录'}</strong></div>`).join('')}</div>
    ${t.tasks?`<div class="outcomes">Codex　成功 ${t.tasks.completed}　中断 ${t.tasks.interrupted}　失败 ${t.tasks.error}　成功率 ${t.rate}</div>`:''}</section>
    <section class="panel"><div class="heading"><h2>近七日趋势</h2><small>条形长度表示专注时长</small></div>
    <div class="trend"><small>日期</small><small>专注</small><small>轮次</small><small>待办</small><small>收入</small>${t.tasks?'<small>成功率</small>':''}</div>
    ${week.map(d=>`<div class="trend ${d.day===t.day?'cyan':''}"><span>${d.day.slice(5)}</span>
      <div><progress aria-label="${d.day} 专注" max="${max}" value="${d.focus?.elapsed||0}"></progress>${duration(d.focus?.elapsed)}</div>
      <span>${d.focus?.count??'—'}</span><span>${d.todos??'—'}</span><span>${d.money?.income??'—'}</span>${t.tasks?'<span>'+d.rate+'</span>':''}</div>`).join('')}</section>
    <section class="panel"><div class="heading"><h2>月度专注</h2><div class="filters">
      ${button('prev','上月')}<b>${month}</b>${button('next','下月')}</div></div>
    <div class="calendar">${[...'一二三四五六日'].map(d=>'<small>'+d+'</small>').join('')}${'<i></i>'.repeat(offset)}
      ${calendar.map(({day,elapsed})=>{
        const m=elapsed==null?null:Math.floor(elapsed/60000)
        return `<div class="heat${m==null?'':m>=120?4:m>=60?3:m>0?2:1} ${day===t.day?'today':''}" title="${duration(elapsed)}">
          <b>${day.slice(-2)}</b><small>${m==null?'—':m+' 分'}</small></div>`
      }).join('')}</div><small>颜色越深，专注越久。— 表示未记录或尚未到来。${since?'统计始于 '+since+'。':''}</small></section>`
}
export function workPage(page,w,esc,icon) {
  const show={todos,notes,reports}[page]
  if(!show) return
  return (w.warning?'<div role="alert">'+esc(w.warning)+'</div>':'')+show(w,esc,icon)
}
function todoForm(t) {
  const ds=t?.days||[]
  return `<label>待办内容<input name="text" maxlength="80" placeholder="写下要完成的事" autofocus></label>
    <div class="form-pair"><label>优先级<select name="priority">${priority.slice(1).map((v,i)=>`<option value="${i+1}">${v}</option>`).join('')}</select></label>
    <label>重复<select name="repeat"><option value="">不重复</option>
    <option value="daily">每天</option><option value="weekday">工作日</option><option value="week">指定星期</option></select></label></div>
    <div class="actions" id="weekdays">${days.map(d=>`<label><input type="checkbox" name="day" value="${d}" ${ds.includes(d)?'checked':''}>${'日一二三四五六'[d]}</label>`).join('')}</div>
    <label>截止时间（选填）<input name="due" type="datetime-local" max="9998-12-31T23:59"></label>
    <label class="inline"><input name="remind" type="checkbox" ${t?.remind?'checked':''}>截止时提醒我</label>
    ${ds.length?'<small>修改将应用于本次和之后新生成的待办。</small>':''}`
}
function noteForm() {
  return `<label>内容<textarea name="text" maxlength="4000" rows="7" placeholder="记录一点想法…" autofocus></textarea></label>
    <label>颜色<select name="color">${Object.entries(palette).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></label>`
}
function breakForm(s) {
  return [['seat','久坐'],['eyes','护眼']].map(([key,label])=>`<label class="inline"><input type="checkbox" name="${key}" ${s[key].enabled?'checked':''}>${label}提醒</label>
    <div class="form-pair">${[['interval','工作间隔'],['rest','休息时长']].map(([field,title])=>`<label>${title}（分钟）<input type="number" name="${key}-${field}" value="${s[key][field]}"></label>`).join('')}</div>`).join('')+
    `<label class="inline"><input type="checkbox" name="digest" ${s.digest?'checked':''}>21:00 提醒查看今日简报</label>
    <small>锁屏与睡眠不累计工作时间。忙碌时，简报只在终端标记。</small>`
}
export function mountWork({getState,command,update,status}) {
  const dialog=$('#work-editor')
  setInterval(()=>{
    const clock=$('#work-clock')
    if(!clock||!Number(clock.dataset.end)) return
    const left=Math.max(0,Math.ceil((Number(clock.dataset.end)-Date.now())/1000))
    clock.textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0')
  },500)
  document.addEventListener('click',async event=>{
    const b=event.target.closest('[data-work]')
    if(!b||b.disabled) return
    const {work:op,id}=b.dataset
    const w=getState()
    const t=w.todos.find(t=>t.id===id)
    const n=w.notes.find(n=>n.id===id)
    const send=(action,value)=>command({action,id,value})
    if(op==='done') return send('todo.done',!t.done)
    if(op==='focus') return send('work.focus')
    if(['pause','resume','stop','skip'].includes(op)) return send('work.timer',op)
    if(op==='pin'||op==='show') return send('note.pin',op==='show'||!n.pinned)
    if(op==='prev'||op==='next') {
      const d=new Date(w.report.month+'-01T12:00Z')
      d.setUTCMonth(d.getUTCMonth()+(op==='prev'?-1:1))
      return send('work.month',d.toISOString().slice(0,7))
    }
    const removing=op==='remove'||op==='delete-note'
    const note=op.includes('note')
    const title=op==='breaks'?'提醒设置':(removing?'删除':id?'编辑':'新建')+(note?'便签':'待办')
    const body=removing?`<p>确认删除这条${note?'便签':'待办'}？删除后无法恢复。</p>
      ${t?.days.length?'<label class="inline"><input name="series" type="checkbox">同时停止之后的重复</label>':''}`:
      op==='breaks'?breakForm(w.settings):note?noteForm():todoForm(t)
    dialog.innerHTML=`<form novalidate><h2 id="work-title">${title}</h2>${body}<div role="alert"></div>
    <footer class="actions"><button type="button" id="work-cancel">取消</button><button class="primary" type="submit">${removing?'确认删除':'保存'}</button></footer></form>`
    const form=dialog.querySelector('form')
    form.oninput=()=>{form.querySelector('[role=alert]').textContent=''}
    const f=form.elements
    if(f.text) f.text.value=(t||n)?.text||''
    if(f.color) f.color.value=n?.color||'gold'
    if(f.priority) {
      f.priority.value=t?.priority||2
      f.due.value=t?.due||''
      const ds=t?.days||[]
      f.repeat.value=ds.length===7?'daily':ds.join('')==='12345'?'weekday':ds.length?'week':''
      f.repeat.onchange=()=>$('#weekdays').hidden=f.repeat.value!=='week'
      f.repeat.onchange()
    }
    $('#work-cancel').onclick=()=>dialog.close()
    form.onsubmit=async e=>{
      e.preventDefault()
      const submit=form.querySelector('[type=submit]')
      if(submit.disabled) return
      const issue=form.querySelector('[role=alert]')
      const data=new FormData(form)
      const rule=key=>({enabled:data.has(key),interval:Number(data.get(key+'-interval')),rest:Number(data.get(key+'-rest'))})
      let action,value
      if(removing) {action=note?'note.delete':'todo.delete';value=data.has('series')}
      else if(op==='breaks') {action='work.settings';value={seat:rule('seat'),eyes:rule('eyes'),digest:data.has('digest')}}
      else if(note) {action='note.save';value={text:f.text.value,color:f.color.value}}
      else {
        const ds=({'':[],daily:days,weekday:days.slice(0,5),week:data.getAll('day').map(Number)})[f.repeat.value]
        if(f.repeat.value==='week'&&!ds.length) {issue.textContent='请至少选择一天';return}
        action='todo.save'
        value={text:f.text.value,priority:Number(f.priority.value),due:f.due.value,remind:f.remind.checked,days:ds}
      }
      submit.disabled=true
      try {
        const result=await window.terminal.command({action,id,value})
        update(result.state)
        if(!form.isConnected) return
        if(result.error) {issue.textContent=result.error;return}
        dialog.close()
        status(removing?'已删除':'已保存')
      } catch {issue.textContent='保存失败，请重试'}
      finally {submit.disabled=false}
    }
    dialog.showModal()
  })
}
