import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { recordPet } from './baseline.mjs'

export async function shopSmoke({win,js,until,root,terminal,run,go,capture,snapshot,signal,click}) {
  const item=id=>run('document.querySelector("[data-item='+id+']").click()')
  const confirm=async()=>{
    await run('document.querySelector("#confirm").click();document.querySelector("#confirm").click()')
    await until(()=>run('!document.querySelector("#order").open'),'submitted once')
  }
  const pick=async id=>{await item(id);await confirm()}
  const find=async id=>(await snapshot()).shop.items.find(i=>i.id===id)
  await go('shop')
  assert.equal(await run('document.querySelectorAll(".deal").length'),3)
  await capture('shop')
  await run('document.querySelector("[data-filter=礼物]").click()')
  assert.equal(await run('document.querySelectorAll(".goods").length'),4)
  await item('coffee')
  await run('document.querySelector("#qty").value="3"; document.querySelector("#qty").dispatchEvent(new Event("input"))')
  await capture('purchase')
  const before=(await snapshot()).shop.balance
  await confirm()
  const coffee=await find('coffee')
  assert.equal(coffee.count,3)
  assert.equal((await snapshot()).shop.balance,before-coffee.cost*3)
  await go('shop')
  for(const id of ['cake','tools','stars','hearts','medal','yellow','blue']) await pick(id)
  await go('bag')
  await pick('medal')
  await capture('bag')
  await go('archive')
  assert.ok(await run('!!document.querySelector(".honor")'))
  await capture('medal')
  await go('wallet')
  await capture('wallet')
  terminal.setSize(480,460)
  for(const key of ['shop','wallet','bag']) {
    await go(key)
    await capture('small-'+key)
  }
  terminal.setSize(960,680)
  const capturePet=async name=>{
    if(process.argv.includes('--capture')) await writeFile(join(root,'build','shop-'+name+'.png'),
      (await win.webContents.capturePage()).toPNG())
  }
  const appearance=value=>win.webContents.send('pet:appearance',value)
  appearance({sound:false})
  const bubble='document.getElementById("closure-pet-bubble")'
  const fill=bubble+'?.querySelector("svg path:last-child")?.getAttribute("fill")'
  const idle=()=>until(()=>js('__closurePet.animation==="Idle" && !__closurePet.particles'),'idle')
  for (const [style,effect,color] of [['yellow','stars','#ffe36c'],['blue','hearts','#a6e6ff']]) {
    await pick(style)
    await pick(effect)
    await until(()=>js('window.closurePet.initialize().then(s=>s.profile.effect==="'+effect+'")'),'effect applied')
    await js(`(() => {
      document.body.setPointerCapture=()=>{}
      const rect=document.querySelector('canvas').getBoundingClientRect()
      for(const type of ['pointerdown','pointerup']) window.dispatchEvent(new PointerEvent(type,{
        pointerId:8,button:0,clientX:rect.left+rect.width/2,clientY:rect.top+rect.height*.21
      }))
    })()`)
    await until(()=>js('__closurePet.particles===6 && '+fill+'==="'+color+'"'),'tap with '+effect)
    await pause(300)
    await capturePet(effect)
    await idle()
  }
  await pick('blue')
  await until(()=>js(fill+'==="#ffffff"'),'default bubble')
  await pick('hearts')
  assert.ok(!(await find('hearts')).equipped)
  const video=process.argv.includes('--record')
  if(video) await js('('+recordPet.toString()+')()')
  const points=(await snapshot()).rank.points
  await pick('coffee')
  await until(()=>js('__closurePet.animation==="Happy" && __closurePet.particles===7'),'coffee received')
  await pause(360)
  await capturePet('coffee')
  await idle()
  assert.equal((await snapshot()).rank.points,points+3)
  appearance({bubble:false})
  await pause(200)
  await pick('cake')
  await until(()=>js('__closurePet.animation==="Happy"'),'silent gift')
  assert.notEqual(await js(bubble+'?.style.opacity'),'1')
  await idle()
  await item('tools')
  assert.ok(await run('document.getElementById("confirm").textContent.includes("+4")'))
  await capture('partial')
  appearance({bubble:true})
  await confirm()
  await until(()=>js('__closurePet.animation==="Interact" && __closurePet.particles===7'),'toolbox received')
  await pause(380)
  await capturePet('tools')
  assert.match(await js(bubble+'.textContent'),/\n信赖 \+4$/)
  await signal('approval')
  await until(()=>js('__closurePet.animation==="Special_A" && !__closurePet.particles'),'approval interrupts gift')
  await pause(400)
  await capturePet('approval')
  assert.equal((await snapshot()).rank.points,points+15)
  await item('coffee')
  assert.ok(await run('document.getElementById("confirm").disabled'))
  if(video) {
    const recording=await js('window.finishRecording()')
    assert.ok(recording.length)
    await writeFile(join(root,'build','shop-gifts.webm'),recording)
  }
  console.log('Shop, inventory, wallet, decorations, gift caps, quiet mode and interruptions passed')
}

export async function prankSmoke({win,js,until,root,terminal,run,go,capture,snapshot,signal,open,ready}) {
  const save=async name=>{
    if (process.argv.includes('--capture')) await writeFile(join(root,'build','prank-'+name+'.png'),
      (await win.webContents.capturePage()).toPNG())
  }
  const trigger=async()=>{
    for(let i=0;i<3;i++) await go('shop')
    await until(()=>js('__closurePet.smiling'),'smile')
  }
  const bubble='document.getElementById("closure-pet-bubble")?.textContent'
  const record=process.argv.includes('--record')
  const initial=await snapshot()
  if(record) await js('('+recordPet.toString()+')()')
  const start=Date.now()
  await trigger()
  const active=await snapshot()
  assert.ok(active.prankUntil-start>=15000 && active.prankUntil-Date.now()<=15000)
  await capture('prank')
  await pause(350)
  const happyFace=['HM_L4_Eyelash','HM_R4_Eyelash','HM_Mouth4']
  assert.deepEqual(await js('__closurePet.expression'),happyFace)
  await save('smile')
  const cards=await run(`Array.from(document.querySelectorAll('.prank .goods'),button=>({
    id:button.dataset.item,disabled:button.disabled,price:button.querySelector('.price').innerText.replaceAll(',','')
  }))`)
  assert.equal(cards.length,9)
  for(const card of cards) {
    const item=initial.shop.items.find(item=>item.id===card.id)
    assert.ok(card.disabled && card.price.includes(String(Math.round(item.cost*130/100))))
  }
  const buy=await run(`window.terminal.command({action:"buy",id:"coffee",op:crypto.randomUUID(),
    quantity:1,quote:${JSON.stringify(initial.shop.quote)}})`)
  assert.match(buy.error,/暂停采购/)
  assert.deepEqual(buy.state.shop,initial.shop)
  await go('bag')
  await go('shop')
  assert.equal((await snapshot()).prankUntil,active.prankUntil)
  terminal.close()
  await until(()=>terminal.isDestroyed(),'close mid-prank')
  open()
  await ready()
  await go('shop')
  assert.equal((await snapshot()).prankUntil,active.prankUntil)
  await pause(Math.max(0,active.prankUntil-Date.now()-900))
  assert.ok(await js('__closurePet.smiling'))
  assert.deepEqual(await js('__closurePet.expression'),happyFace)
  await save('late')
  await until(()=>js(bubble+'==="骗你的啦" && !__closurePet.smiling'),'punchline',3000)
  const elapsed=Date.now()-start
  assert.ok(elapsed>=15000 && elapsed<16500,'deadline '+elapsed)
  await until(()=>run('!document.querySelector(".prank") && document.querySelector("#toast").textContent==="骗你的啦"'),'price reset')
  await capture('reveal')
  await save('reveal')
  const final=await snapshot()
  assert.deepEqual(final.shop,initial.shop)
  assert.equal(final.prankUntil,0)
  assert.equal(await run('document.querySelectorAll(".goods:enabled").length'),9)
  await until(()=>js('__closurePet.animation==="Idle"'),'return to Idle')
  assert.deepEqual(await js('__closurePet.expression'),['HM_L_Eyelash','HM_R_Eyelash','HM_Mouth1'])
  await trigger()
  await pause(450)
  await signal('approval')
  await until(()=>js('__closurePet.animation==="Special_A" && !__closurePet.smiling'),'approval cancels smile')
  await pause(400)
  assert.deepEqual(await js('__closurePet.expression'),['HM_L4_Eyelash','HM_R4_Eyelash','HM_Mouth1'])
  await save('interrupt')
  if(record) await writeFile(join(root,'build','prank.webm'),await js('window.finishRecording()'))
  console.log('Price prank, 9 items, reopen, blocked purchase, reveal at '+elapsed+'ms, approval passed')
}
