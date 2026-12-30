import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmdirSync,rmSync,existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createProfile } from '../build/companion/profile.js'
import { achievements } from '../build/companion/achievements.js'
import { emptyWallet,startDay } from '../build/companion/wallet.js'
import { trade,shopView } from '../build/companion/shop.js'

const now=new Date(2026,11,27,12),at=+now,day='2026-12-27'
const later=new Date(2026,11,28,12)
const state=p=>p.snapshot(now)
const find=(p,id)=>state(p).shop.items.find(item=>item.id===id)
const command=(p,id,action='buy',quantity=1)=>({id,op:randomUUID(),action,quote:state(p).shop.quote,
  ...(action==='buy'?{quantity}:{})})
const run=(p,...args)=>assert.equal(p.command(command(p,...args),now),'')
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'closure-wallet-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  const open=()=>createProfile(dir,()=>{},now)
  return {dir,open,p:open()}
}
function fund(p) {
  for (let i=1;i<=40;i++) p.visit(new Date(2026,11,27-i,12))
}

test('independent caps, opaque ledger, replay, missed days, and one-time legacy achievement payments',t=>{
  const {p,open,dir}=fixture(t)
  for (let i=0;i<12;i++) for (const kind of ['pet.touched','focus.completed','codex.completed']) {
    const event={kind,id:'opaque-'+i,at,gesture:'stroke'}
    assert.ok(p.record(event))
    assert.ok(p.record(event))
  }
  const {shop,rank}=state(p)
  assert.deepEqual(shop.income.map(x=>x.earned),[100,300,50,100,0])
  assert.equal(rank.points,35)
  assert.doesNotMatch(JSON.stringify(shop),/opaque/)
  const badges=state(p).badges.filter(a=>a.at)
  assert.ok(achievements.every(x=>x.coins>=100 && x.coins<=1000))
  const bonus=badges.reduce((sum,b)=>sum+b.coins,0)
  assert.equal(shop.balance,550+bonus)
  assert.deepEqual(state(open()).shop,shop)
  rmSync(join(dir,'economy.json')) // simulate v1.4 with no wallet yet
  const legacy=open()
  assert.equal(state(legacy).shop.balance,100+bonus)
  assert.equal(state(open()).shop.balance,100+bonus)
  legacy.visit(later)
  legacy.visit(now)
  assert.equal(state(open()).shop.balance,200+bonus)
})

test('strict pricing, exact balance, zero, malformed commands and stale operations',t=>{
  const {p,open}=fixture(t)
  const before=state(p).shop
  const order=command(p,'coffee','buy',2)
  for (const bad of [{price:1},{id:'fake'},{id:'constructor'},{op:null},{action:'sell'},
    ...[0,-1,1.1,100,Infinity,NaN,'1'].map(quantity=>({quantity}))])
    assert.ok(p.command({...order,...bad},now))
  assert.deepEqual(state(p).shop,before)
  assert.equal(p.command(order,now),'')
  assert.ok(p.command(order,now))
  assert.ok(open().command({...order,op:randomUUID()},now))
  assert.equal(find(p,'coffee').count,2)
  assert.equal(state(p).shop.balance,before.balance-find(p,'coffee').cost*2)
  const wallet=emptyWallet()
  startDay(wallet,day)
  const {quote,items}=shopView(wallet,day,1)
  const buy={...order,quote,quantity:1}
  assert.match(trade(wallet,day,at,1,buy).error,/不足/)
  wallet.balance=items[0].cost
  assert.equal(trade(wallet,day,at,1,buy).error,'')
  assert.equal(wallet.balance,0)
  assert.equal(wallet.stock.coffee,1)
})

test('three persisted specials, lower discount wins, reconfirm after midnight or rank change',t=>{
  const {p,open}=fixture(t)
  const items=state(p).shop.items
  assert.equal(items.length,9)
  assert.equal(new Set(items.filter(x=>x.percent===90).map(x=>x.id)).size,3)
  assert.deepEqual(state(open()).shop.items,items)
  const order=command(p,'coffee')
  assert.match(p.command(order,later),/重新确认/)
  assert.deepEqual(state(p).shop.items,items)
  for(let i=1;i<=70;i++) p.visit(new Date(2026,11,27-i,12))
  assert.match(p.command(order,now),/重新确认/)
  assert.equal(state(p).rank.level,3)
  for (const item of state(p).shop.items) {
    const percent=items.find(x=>x.id===item.id).percent===90?90:95
    assert.equal(item.cost,Math.floor(item.price*percent/100))
  }
})

test('permanent ownership, exclusive slots, restore defaults, partial and capped gifts',t=>{
  const {p,open}=fixture(t)
  fund(p)
  for (const id of ['yellow','blue']) {
    run(p,id)
    assert.match(p.command(command(p,id),now),/已拥有/)
    run(p,id,'equip')
  }
  assert.equal(find(p,'yellow').equipped,false)
  assert.equal(open().petView().bubble,'blue')
  run(p,'blue','unequip')
  assert.equal(open().petView().bubble,undefined)
  run(p,'cake','buy',3)
  const points=state(p).rank.points
  run(p,'cake','gift')
  assert.equal(state(p).shop.remaining,7)
  const gift=command(p,'cake','gift')
  assert.equal(p.command(gift,now),'')
  assert.ok(p.command(gift,now))
  assert.match(p.command(command(p,'cake','gift'),now),/已满/)
  assert.equal(find(open(),'cake').count,1)
  assert.equal(state(p).rank.points,points+15)
  p.visit(later)
  assert.equal(p.snapshot(later).shop.remaining,15)
  assert.equal(state(p).shop.remaining,0)
})

for (const action of ['buy','gift']) for (const target of ['companion.pending','companion','economy']) {
  test(action+' interruption at '+target+' is atomic and restart-safe',t=>{
    const {dir,p,open}=fixture(t)
    if (action==='gift') run(p,'coffee')
    const before=state(p)
    const order=command(p,'coffee',action)
    const blocker=join(dir,target+'.json.'+process.pid+'.tmp')
    mkdirSync(blocker)
    assert.ok(p.command(order,now))
    assert.deepEqual(state(p).shop,before.shop)
    assert.equal(state(p).rank.points,before.rank.points)
    rmdirSync(blocker)
    const restored=open()
    if (target==='companion.pending') {
      assert.deepEqual(state(restored).shop,before.shop)
      assert.equal(restored.command(order,now),'')
    }
    assert.ok(restored.command(order,now))
    assert.equal(find(restored,'coffee').count,action==='gift'?0:1)
    assert.equal(state(restored).rank.points,before.rank.points+(action==='gift'?3:0))
    assert.equal(state(restored).shop.balance,before.shop.balance-(action==='buy'?find(p,'coffee').cost:0))
    assert.deepEqual(state(open()).shop,state(restored).shop)
    assert.ok(!existsSync(join(dir,'companion.pending.json')))
  })
}

test('invalid and future wallet files are preserved',t=>{
  const {dir,open}=fixture(t)
  const file=join(dir,'economy.json')
  const data=JSON.parse(readFileSync(file)).data
  for (const raw of ['broken',JSON.stringify({version:2,data}),JSON.stringify({version:1,data:{...data,balance:-1}})]) {
    writeFileSync(file,raw)
    assert.ok(open().view().warning)
    assert.equal(readFileSync(file,'utf8'),raw)
  }
})

test('a blocked pair refuses new trades, retry finishes the first one and clears the warning',t=>{
  const {dir,p,open}=fixture(t)
  const order=command(p,'coffee')
  const blocker=join(dir,'economy.json.'+process.pid+'.tmp')
  mkdirSync(blocker)
  assert.match(p.command(order,now),/待恢复/)
  assert.match(p.command(command(p,'parts'),now),/待恢复/)
  assert.ok(p.command({action:'retry'},now))
  rmdirSync(blocker)
  assert.equal(p.command({action:'retry'},now),'')
  assert.equal(find(p,'coffee').count,1)
  assert.equal(find(p,'parts').count,0)
  assert.match(p.command(order,now),/已处理/)
  assert.deepEqual(state(open()).shop,state(p).shop)
})

test('receipt retry after interrupted focus payout does not double trust, rounds or coins',t=>{
  const {dir,p,open}=fixture(t)
  const event={kind:'focus.completed',id:'round',at}
  const blocker=join(dir,'economy.json.'+process.pid+'.tmp')
  mkdirSync(blocker)
  assert.equal(p.record(event),false)
  assert.equal(state(p).focus,0)
  rmdirSync(blocker)
  const restored=open()
  assert.ok(restored.record(event))
  assert.equal(state(restored).focus,1)
  assert.equal(state(restored).rank.points,10)
  assert.equal(state(restored).shop.income.find(r=>r.key==='focus').earned,50)
  assert.equal(state(restored).shop.ledger.filter(r=>r.title.includes('开工啦')).length,1)
})
