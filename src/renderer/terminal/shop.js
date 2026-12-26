import { artwork } from '/effects/art.js'

const $=selector=>document.querySelector(selector)
const coin='<i class="coin" aria-label="龙门币">L</i>'
const money=value=>value.toLocaleString('zh-CN')
const types={effect:'互动特效',bubble:'日常气泡',badge:'档案徽章'}
const typeOf=item=>types[item.slot] || '礼物'
let filter='全部', limit=20, pending=false

function product(item,bag,prank) {
  // The prank is display-only. Keep the real cost and quote untouched.
  const price=prank?Math.round(item.cost*130/100):item.cost
  const previous=prank?item.cost:item.price
  const tag=bag?(item.equipped?'已装备':item.slot?'永久':'× '+item.count):
    prank?'↑ 30%':item.percent===90?'今日 9 折':item.percent===95?'熟客 9.5 折':''
  const owned=!prank && !bag && item.slot && item.count
  return `<button class="goods ${!bag && item.percent===90?'deal':''}" data-item="${item.id}" ${prank?'disabled':''}>
    <span class="display">${artwork(item.id)}${tag?'<b>'+tag+'</b>':''}</span>
    <span class="caption"><b>${item.title}</b><small>${item.trust?'信赖 +'+item.trust:typeOf(item)}</small></span>
    <span class="price">${bag?(item.slot?(item.equipped?'恢复默认':'装备'):'赠礼')+' ›':owned?'已拥有':
      coin+money(price)+(price!==previous?'<s>'+money(previous)+'</s>':'')}</span></button>`
}

export function market(shop,bag=false,prank=false) {
  const items=shop.items.filter(i=>!bag||i.count)
  const rows=items.filter(i=>filter==='全部'||(filter==='礼物'?!i.slot:!!i.slot))
  if(!bag) rows.sort((a,b)=>a.percent-b.percent)
  return `<div class="heading">
    <div class="filters">${['全部','礼物','装饰'].map(f=>`<button data-filter="${f}" aria-pressed="${filter===f}">${f}</button>`).join('')}</div>
    ${prank?'<strong class="prank-title">可露希尔大涨价！ <time id="prank-time"></time></strong>':`<small>${bag?'今日赠礼还可获得 '+shop.remaining+' / '+shop.giftCap+' 信赖':'每日 3 件特惠 · 本地零点更新'}</small>`}</div>
    ${rows.length?'<div class="shelf'+(prank?' prank':'')+'">'+rows.map(i=>product(i,bag,prank)).join('')+'</div>':
    '<section class="panel empty"><p>这里还没有物品</p><button class="primary" data-page="shop">去采购中心</button></section>'}`
}

export function wallet(shop,escapeText) {
  return `<section class="panel"><div class="heading"><h2>今日收入</h2><small>龙门币仅在本机使用</small></div>
    <div class="earnings">${shop.income.map(r=>`<div><small>${r.title} · 每次 +${r.amount}</small>
      <h2>${r.earned} <small>/ ${r.cap}</small></h2><progress aria-label="${r.title}" max="${r.cap}" value="${r.earned}"></progress></div>`).join('')}</div>
    <small>每项成就另奖励 100～1,000 龙门币，解锁时发放一次。</small></section>
    <section class="panel"><h2>收支明细</h2>
    <div class="entry"><small>时间</small><small>类别</small><small>收支</small><small>余额</small></div>
    ${shop.ledger.slice(0,limit).map(row=>`<div class="entry">
      <small>${new Date(row.at).toLocaleString('zh-CN',{dateStyle:'short',timeStyle:'short',hour12:false})}</small>
      <span>${escapeText(row.title)}</span><b class="${row.delta>0?'cyan':'gold'}">${row.delta>0?'+':''}${money(row.delta)}</b>
      <span>${money(row.balance)}</span></div>`).join('')}
    ${limit<shop.ledger.length?'<button data-more="20" class="link">加载更多</button>':''}</section>`
}

export function mountShop({getState,page,render,update,status}) {
  const dialog=$('#order')
  let selected
  function show(id,notice='') {
    const {shop}=getState()
    const item=shop.items.find(i=>i.id===id)
    const buying=page()==='shop'
    const action=buying?'buy':item.slot?(item.equipped?'unequip':'equip'):'gift'
    const gain=Math.min(shop.remaining,item.trust)
    const partial=action==='gift' && gain<item.trust
    const owned=buying && item.count && item.slot
    const label=owned?'已拥有':action==='equip'?'装备':action==='unequip'?'恢复默认':
      action==='gift'?(gain?'赠送一件 · 信赖 +'+gain:'今日赠礼信赖已满'):'确认购买'
    selected={id,action,quote:shop.quote}
    const disabled=owned || (action==='gift' && !gain) || (!buying && !item.count)
    dialog.innerHTML=`<form method="dialog"><button aria-label="取消" autofocus>×</button></form>
      <small>${typeOf(item)} · ${item.slot?'永久':'使用后消耗'} · 持有 ${item.count}</small>
      <div class="sample">${item.slot==='bubble'?'<b class="'+id+'">博士，来看看今天的特惠吧！</b>':artwork(id)}</div>
      <h2 id="product-title">${item.title}</h2><p>${item.description}${item.trust?' 赠送可获 '+item.trust+' 信赖。':''}</p>
      ${buying?`<div class="heading"><b class="price">${coin}${money(item.cost)} ${item.percent<100?'<s>'+money(item.price)+'</s>':''}</b>
      ${item.slot?'':`<label>数量 <input id="qty" type="number" min="1" max="99" value="1"></label>`}</div>`:''}
      ${partial?'<p class="gold">今日剩余 '+gain+' 点额度，'+(gain?'赠送后只增加 '+gain+' 点信赖。':'不会消耗物品。')+'</p>':''}
      <div role="alert" id="issue"></div>
      <button class="primary" id="confirm" ${disabled?'disabled':''}>${label}</button>`
    const qty=$('#qty'),confirm=$('#confirm')
    function total() {
      const valid=!qty || (qty.value && qty.validity.valid)
      const amount=(qty?qty.valueAsNumber:1)*item.cost
      confirm.disabled=!!disabled || !valid
      if(!disabled) confirm.textContent=valid?'确认购买 · '+money(amount)+' 龙门币':'请输入 1～99 的整数'
      $('#issue').textContent=!disabled && valid && amount>shop.balance?'龙门币不足，还差 '+money(amount-shop.balance):''
    }
    if (buying) total()
    if (qty) qty.oninput=total
    if (notice) $('#issue').textContent=notice
    if (!dialog.open) dialog.showModal()
    confirm.onclick=async()=>{
      if (pending || confirm.disabled) return
      pending=true
      confirm.disabled=true
      try {
        const result=await window.terminal.command({...selected,op:crypto.randomUUID(),
          ...(buying?{quantity:qty?qty.valueAsNumber:1}:{})})
        update(result.state)
        if (result.error) return show(id,result.error)
        dialog.close()
        status(({buy:'已放入背包',gift:'已赠送 · 信赖 +'+gain,equip:'已装备',unequip:'已恢复默认'})[action])
        $('[data-item="'+id+'"]')?.focus({preventScroll:true})
      } catch {
        dialog.close()
        status('未收到结果，请先核对背包和收支明细')
      } finally { pending=false }
    }
  }
  dialog.oncancel=e=>{if(pending)e.preventDefault()}
  dialog.onsubmit=e=>{if(pending)e.preventDefault()}
  document.addEventListener('click',event=>{
    const d=event.target.closest('button')?.dataset
    if (!d || pending) return
    if (d.page) { filter='全部'; limit=20 }
    if (d.filter) {filter=d.filter;render()}
    if (d.more) {limit+=20;render()}
    if (d.item) show(d.item)
  })
}
