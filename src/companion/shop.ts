import { giftCap, product, products, receive, use } from './inventory.js'
import { income, post, statement, validId, type Income, type Wallet } from './wallet.js'

function quote(wallet:Wallet,key:string,level:number) {
  return [key,level,wallet.operations.length,wallet.days[key]?.offers.join('.')].join(':')
}
function discount(wallet:Wallet,key:string,level:number,id:string) {
  return wallet.days[key]?.offers.includes(id)?90:level>=3?95:100
}
const price=(base:number,percent:number)=>Math.floor(base*percent/100)

export function shopView(wallet:Wallet,key:string,level:number) {
  const day=wallet.days[key]
  return {balance:wallet.balance,quote:quote(wallet,key,level),day:key,
    remaining:giftCap-(day?.gifted??0),giftCap,ledger:statement(wallet),
    income:Object.entries(income).map(([source,rule])=>({key:source,...rule,earned:day?.earned[source as Income]??0})),
    items:products.map(item=>{
      const percent=discount(wallet,key,level,item.id)
      return {...item,percent,cost:price(item.price,percent),count:wallet.stock[item.id]??0,
        equipped:!!item.slot && wallet.equipped[item.slot]===item.id}
    })}
}

export type Reaction={text:string; gift?:string}

export function trade(wallet:Wallet,key:string,at:number,level:number,input:Record<string,unknown>) {
  const {action,id,op,quantity}=input
  const keys=Object.keys(input).sort().join(',')
  const item=product(id)
  if (!item || !validId(op) || typeof action!=='string' || !['buy','gift','equip','unequip'].includes(action) ||
      keys!==(action==='buy'?'action,id,op,quantity,quote':'action,id,op,quote')) throw Error('商品或操作无效')
  if (wallet.operations.includes(op)) throw Error('该操作已处理，请查看背包')
  const day=wallet.days[key]
  if (!day || input.quote!==quote(wallet,key,level)) throw Error('报价或背包已更新，请重新确认')
  let points=0
  let reaction:Reaction|undefined
  if (action==='buy') {
    if (typeof quantity!=='number' || !Number.isSafeInteger(quantity) || quantity<1 || quantity>99 ||
        (item.slot && quantity!==1)) throw Error('购买数量无效')
    if (item.slot && wallet.stock[item.id]) return {error:'已拥有该物品',reaction:{text:'这件已经有啦，省下钱买点别的吧！'}}
    const cost=price(item.price,discount(wallet,key,level,item.id))*quantity
    if (cost>wallet.balance) return {error:'龙门币不足',reaction:{text:'预算差一点点，先去做个番茄钟？'}}
    post(wallet,at,'buy',item.title+' × '+quantity,-cost)
    receive(wallet,item,quantity)
    reaction={text:item.title+'已装袋，记得查收哦！'}
  } else {
    points=use(wallet,item,action,giftCap-day.gifted)
    if (points) {
      day.gifted+=points
      reaction={text:'给我的'+item.title+'？谢谢啦！\n信赖 +'+points,gift:item.id}
    }
  }
  wallet.operations.push(op)
  return {error:'',points,reaction}
}
