import { mountWork, workPage } from './work.js'
import { artwork } from '/effects/art.js'
import { market, wallet, mountShop } from './shop.js'
const api = window.terminal
const $ = selector => document.querySelector(selector)
const content = $('#content')
const paths = {
  tasks:'M5 4h14v17H5z M9 2h6v4H9z M8 13l3 3 5-6',
  note:'M4 3h16v12l-6 6H4z M14 21v-6h6M8 8h8M8 12h4',
  chart:'M3 3v18h18M8 16v-5m5 5V5m5 11V8',
  box:'M3 7 12 2 21 7 12 12Z M3 7v10l9 5 9-5V7 M12 12v10 M7 5l9 5v4',
  shop:'M4 11V21H20V11M2 9L5 3H19L22 9Q22 15 17 11Q14 14 12 11Q9 14 7 11Q2 15 2 9ZM9 21V16H15V21',
  bag:'M4 8H20L21 21H3ZM8 10V6A4 4 0 0 1 16 6V10',
  wallet:'M20 8V5H5Q2 5 2 8V18Q2 21 5 21H21V8H2M21 12H15V17H21',
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  folder:'M2 6V4h7l3 3h10v13H2z M2 10h20',
  award:'M7 14 5 22l7-4 7 4-2-8 M12 2a7 7 0 1 0 .01 0 M10 9l1.5 1.5L14 8',
  book:'M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15',
  settings:'M3 6h4m4 0h10M3 18h10m4 0h4M9 4a2 2 0 1 0 .01 0M15 16a2 2 0 1 0 .01 0 M3 12h11m4 0h3M16 10a2 2 0 1 0 .01 0',
  drive:'M2 13l4-9h12l4 9v7H2z M2 13h20 M6 16.5h2 M11 16.5h1',
  user:'M12 3a4 4 0 1 0 .01 0M4 21v-2q0-5 8-5t8 5v2',
  arrow:'m9 5 7 7-7 7',
  heart:'M12 21 3 12C-2 5 7 0 12 6 17 0 26 5 21 12Z',
  clock:'M12 5a8.5 8.5 0 1 0 .01 0M10 2h4M12 9v5l3 1M19 7l2-2',
  day:'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 15l3 3 5-5',
  tap:'M9 13V5a1.5 1.5 0 0 1 3 0v6l2-1 6 2v5l-3 5h-7L4 14q0-3 3-1l2 2zM5 8Q2 2 9 1',
  star:'m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3M12 14v3',
  check:'M4 12l5 5 11-11',
}
function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`
}
for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon)
const names={todos:'工作待办',notes:'便签',reports:'工作报告',home:'总览',shop:'采购中心',bag:'背包',wallet:'龙门币收支',archive:'陪伴档案',badges:'成就',lines:'台词图鉴',settings:'资料设置'}
const symbols={'陪伴':'day','互动':'heart','专注':'clock','收藏':'book','隐藏':'star'}
const escapeText = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const date = at => new Date(at).toLocaleDateString('zh-CN')
const unlocked = rows => rows.filter(item=>item.at).sort((a,b)=>b.at-a.at)
let state
let page='home', category='全部', scene='', mode='all', query='', offset=0
let toastTimer, countdown
let shopClicks=[]
function showCountdown() {
  clearInterval(countdown)
  const clock=$('#prank-time')
  if(!clock) return
  function tick() {
    const seconds=Math.max(0,Math.ceil((state.prankUntil-Date.now())/1000))
    clock.textContent=seconds+' 秒'
  }
  tick()
  countdown=setInterval(tick,250)
}
let editingProfile=false
const size=16
function status(text) {
  clearTimeout(toastTimer)
  $('#toast').textContent=text
  $('#toast').hidden=false
  toastTimer=setTimeout(()=>$('#toast').hidden=true,3200)
}
async function command(input) {
  try {
    const {error,state:next}=await api.command(input)
    update(next)
    if (error) { status(error); return false }
    return true
  } catch { status('操作未完成，请重试'); return false }
}
function hero() {
  const {rank:r}=state
  const limit=r.next ?? r.points
  return `<section class="hero">
    <div class="hero-text">
      <div class="kicker">${icon('heart')} 信赖等级</div>
      <h2><span>Lv.${r.level}</span> ${r.title}</h2>
      <div class="progress-caption"><strong>${r.points} <small>/ ${r.next ?? '满级'}</small></strong>
      <small>${r.next ? '距下一级还差 '+(r.next-r.points) : '已解锁全部等级'}</small></div>
      <progress aria-label="信赖进度" max="${limit}" value="${r.points}"></progress>
    </div>
    <div class="portrait"><span aria-hidden="true">+</span><img alt="可露希尔" src="icon.png"></div>
    ${r.level===5?'<b class="medal">'+icon('award')+' 博士特供</b>':''}
  </section>`
}
function stats() {
  const {profile:p,today}=state
  return `<section class="stats">${[
    ['day','陪伴天数',p.days,'天'],['tap','累计互动',p.touches,'次'],['clock','今日专注',today.minutes,'分钟']
  ].map(([key,label,num,unit])=>`<div><i>${icon(key)}</i><div><small>${label}</small>
    <strong>${num} <small>${unit}</small></strong></div></div>`).join('')}</section>`
}
function home() {
  const badges=unlocked(state.badges)
  const total=state.rewards.reduce((sum,r)=>sum+r.earned,0)
  return hero()+stats()+`<div class="columns">
    <section class="panel">
      <div class="heading"><h2>今日信赖</h2><b class="cyan">+${total}</b></div>
      ${state.rewards.map(row=>`<div class="reward">
        <span>${row.title}</span><span class="dots" aria-hidden="true">${Array.from({length:row.cap/row.amount},(_,i)=>`<i class="${row.earned>i*row.amount?'on':''}"></i>`).join('')}</span>
        <b>${row.earned} <small>/ ${row.cap}</small></b></div>`).join('')}
      <button data-page="archive" class="link">查看信赖规则 ${icon('arrow')}</button>
    </section>
    <section class="panel recent"><div class="heading"><h2>最近解锁</h2><small>${badges.length} / ${state.badges.length}</small></div>
      ${badges.slice(0,3).map(item=>`<div class="recent-item"><i>${icon(symbols[item.group])}</i>
        <b>${item.title}</b><small>${date(item.at)}</small></div>`).join('') || '<p>还没有解锁成就</p>'}
      <button data-page="badges" class="link">全部成就 ${icon('arrow')}</button>
    </section>
  </div>
  <button data-page="lines" class="line-link">${icon('book')} 台词图鉴 <small>已收录 ${unlocked(state.lines).length} / ${state.lines.length}</small> ${icon('arrow')}</button>`
}
function archive() {
  return hero()+ (state.shop.items.some(i=>i.slot==='badge'&&i.equipped)?`<div class="honor">${artwork('medal')}采购部纪念徽章</div>`:'') +`<section class="panel"><div class="heading"><h2>陪伴记录</h2><small>初见 ${state.profile.firstSeen || '未记录'}</small></div>
    <p>已陪伴 ${state.profile.days} 天，互动 ${state.profile.touches} 次，其中摸头 ${state.strokes} 次。累计完成 ${state.focus} 轮专注，今天完成 ${state.today.count} 轮。</p>
    <p>信赖只增不减，每天按本地日期重新计算上限。达到上限后，互动和专注仍会计入成就。</p>
    ${state.rewards.map(r=>`<div class="rule"><b>${r.title}</b><span>${r.key?'每次 +'+r.amount:'按礼物 +3～12'}</span><span>每天最多 +${r.cap}</span></div>`).join('')}
    </section>
    <section class="panel"><h2>等级权益</h2>${state.levels.map((r,i)=>`<div class="tier ${i<state.rank.level?'active':''}">
    ${icon(i<state.rank.level?'check':'lock')}<b>Lv.${i+1} · ${r.title}</b><small>${r.floor} 信赖</small><span>${r.perk}</span></div>`).join('')}</section>`
}
function badgePage() {
  const rows=state.badges.filter(b=>category==='全部'||b.group===category)
  return `<div class="heading"><div class="filters">${['全部',...Object.keys(symbols)].map(group=>`<button aria-pressed="${category===group}" data-group="${group}">${group}</button>`).join('')}</div>
  <small>${unlocked(rows).length} / ${rows.length} 已解锁</small></div>
  <div class="badges">${rows.map(b=>`<section class="panel badge ${b.at?'earned':''}">
    <i>${icon(symbols[b.group])}</i><div><h3>${b.title} <small class="gold">+${b.coins} 币</small></h3>
    <small>${b.at?'已解锁 · '+date(b.at):b.hint || b.current+' / '+b.goal+' '+b.unit}</small>
    ${b.at||b.hint?'':`<progress aria-label="${b.title}" max="${b.goal}" value="${b.current}"></progress>`}
    </div>${b.at?icon('check'):''}</section>`).join('')}</div>`
}
function linePage() {
  const all=state.lines
  return `<div class="heading"><span>已收录 <b class="cyan">${unlocked(all).length}</b> / ${all.length}</span>
  <div class="filters">${[['all','全部'],['known','已收录'],['favorites','收藏']].map(([id,label])=>`<button data-mode="${id}" aria-pressed="${id===mode}">${label}</button>`).join('')}</div></div>
  <div class="tools"><input type="search" id="search" aria-label="搜索已收录台词" placeholder="搜索已收录台词">
  <select id="scene" aria-label="场景"><option value="">全部场景</option>${[...new Set(all.map(l=>l.scene))].map(s=>`<option>${s}</option>`).join('')}</select></div>
  <div id="list"></div>`
}
function list() {
  const result=state.lines.filter(l=>(!scene||scene===l.scene) && (mode==='all'||(mode==='known'?l.at:l.favorite)) &&
    (!query||l.text?.includes(query)))
  result.sort((a,b)=>(b.at||0)-(a.at||0))
  const pages=Math.ceil(result.length/size)
  offset=Math.min(offset,Math.max(0,pages-1))
  $('#list').innerHTML=`<div class="heading"><small>共 ${result.length} 条</small>
    ${pages>1?`<div class="filters"><button aria-label="上一页" data-step="-1" ${offset?'':'disabled'}>‹</button><small>${offset+1} / ${pages}</small><button aria-label="下一页" data-step="1" ${offset+1<pages?'':'disabled'}>›</button></div>`:''}</div>
    ${result.slice(offset*size,offset*size+size).map(l=>l.at?
    `<div class="line"><button class="quote" data-detail="${l.id}"><small>${l.scene}</small>${escapeText(l.text)}</button>
    <button data-favorite="${l.id}" aria-label="收藏台词" aria-pressed="${l.favorite}">${icon('star')}</button></div>`:
    `<div class="line unknown"><small>${l.scene}</small>${icon('lock')} 在该场景听到台词后解锁</div>`).join('')||
    '<p class="empty">'+(query?'没有找到匹配的台词':mode==='favorites'?'点击已收录台词旁的星标即可收藏':'还没有收录台词，试试轻触桌宠')+'</p>'}`
}
function settings() {
  return `<form class="panel" id="profile"><h2>个人资料</h2>
  <label>称呼<input id="nickname" maxlength="12" placeholder="博士" autocomplete="off"></label>
  <label>生日（月-日）<input id="birthday" maxlength="5" placeholder="例如 02-29，可留空" autocomplete="off"></label>
  <p>资料保存在本机，与右键面板同步。生日当天，可露希尔会在空闲时送上祝福。</p>
  <button type="submit" class="primary">保存资料</button></form>`
}
function render() {
  const focused=document.activeElement
  const selector=focused.id ? '#'+focused.id : ['page','group','favorite','detail','mode','step','filter','item','more'].map(k=>
    focused.dataset[k]?'[data-'+k+'="'+focused.dataset[k]+'"]':'').find(Boolean)
  const cursor=focused.id==='search'?focused.selectionStart:null
  $('#title').textContent=names[page]
  for(const btn of document.querySelectorAll('nav button')) {
    if (btn.dataset.page===page) btn.setAttribute('aria-current','page')
    else btn.removeAttribute('aria-current')
  }
  content.innerHTML=workPage(page,state.work,escapeText,icon)??({home,archive,badges:badgePage,lines:linePage,settings,shop:()=>market(state.shop,false,state.prankUntil),bag:()=>market(state.shop,true),wallet:()=>wallet(state.shop,escapeText)})[page]()
  showCountdown()
  if(page==='settings') {
    $('#nickname').value=state.profile.name
    $('#birthday').value=state.profile.birthday
    $('#profile').oninput=()=>{editingProfile=true}
    $('#profile').onsubmit=async event=>{
      event.preventDefault()
      if(await command({action:'profile',name:$('#nickname').value.trim(),birthday:$('#birthday').value.trim()})) {
        editingProfile=false
        render()
        status('资料已保存')
      }
    }
  }
  if(page==='lines') {
    $('#search').value=query
    $('#scene').value=scene
    $('#search').oninput=event=>{query=event.target.value; offset=0; list()}
    $('#scene').onchange=event=>{scene=event.target.value; offset=0; list()}
    list()
  }
  if(selector && !focused.isConnected) $(selector)?.focus({preventScroll:true})
  if(cursor!==null && page==='lines') $('#search').setSelectionRange(cursor,cursor)
}
function update(next) {
  if(state && next.revision<=state.revision) return
  const fresh=state && next.unread.filter(id=>!state.unread.includes(id))
  const editing=page==='settings' && (editingProfile || $('#profile')?.matches(':focus-within'))
  const revealed=state?.prankUntil && !next.prankUntil
  state=next
  state.rewards.push({title:'赠送礼物',amount:1,cap:state.shop.giftCap,earned:state.shop.giftCap-state.shop.remaining})
  $('#balance').textContent=state.shop.balance.toLocaleString('zh-CN')
  $('#name').textContent=state.profile.name
  $('#warning').hidden=!state.profile.warning
  $('#warning').textContent=state.profile.warning
  if(state.profile.warning.includes('重试')) {
    const retry=document.createElement('button')
    retry.textContent='重试'
    retry.onclick=()=>command({action:'retry'})
    $('#warning').append(retry)
  }
  $('#digest').hidden=!state.work.unread
  $('#unread').hidden=!state.unread.length
  $('#unread').textContent=state.unread.length
  if(!editing) render()
  if(revealed) status('骗你的啦')
  else if(fresh?.length && !state.busy) status('新解锁 '+fresh.length+' 项成就')
}
mountWork({getState:()=>state.work,command,update,status})
mountShop({getState:()=>state,page:()=>page,render,update,status})
document.addEventListener('click',async e=>{
  const btn=e.target.closest('button')
  if(!btn||!state) return
  const d=btn.dataset
  if(d.page!=='shop') shopClicks=[]
  if(d.page) {
    editingProfile=false
    $('#toast').hidden=true
    page=d.page
    render()
    $('main').scrollTop=0
    if(page==='shop' && !state.prankUntil) {
      const now=performance.now()
      shopClicks=shopClicks.filter(time=>now-time<2000)
      shopClicks.push(now)
      if(shopClicks.length===3) {
        shopClicks=[]
        await command({action:'prank'})
      }
    }
    if(page==='reports' && state.work.unread) await command({action:'work.read'})
    if(page==='badges' && state.unread.length) await command({action:'read'})
  } else if(d.group) { category=d.group; render() }
  else if(d.mode) { mode=d.mode; offset=0; render() }
  else if(d.step) { offset+=Number(d.step); render(); $('main').scrollTop=0 }
  else if(d.favorite) {
    await command({action:'favorite',id:d.favorite,value:btn.getAttribute('aria-pressed')!=='true'})
  } else if(d.detail) {
    const line=state.lines.find(l=>l.id===d.detail && l.at)
    if(!line) return
    $('#line-title').textContent=line.scene
    $('blockquote').textContent=line.text
    $('dialog small').textContent='收录于 '+date(line.at)
    $('dialog').showModal()
  }
})
const detach=api.onChange(update)
window.addEventListener('pagehide',detach,{once:true})
api.initialize().then(update).catch(()=>{content.textContent='读取失败，请重新打开采购部终端。'})
