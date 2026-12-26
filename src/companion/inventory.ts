export type Slot = 'bubble' | 'effect' | 'badge'
export interface Product {
  id:string
  title:string
  price:number
  description:string
  trust:number
  slot?:Slot
}

export const products:Product[] = [
  {id:'coffee',title:'罐装咖啡',price:100,trust:3,description:'加班夜的提神搭档。记得冰镇！'},
  {id:'parts',title:'精密零件',price:200,trust:5,description:'公差恰到好处，刚好能装进新发明。'},
  {id:'cake',title:'特制甜点',price:300,trust:8,description:'采购部下午茶，留给她的最后一块。'},
  {id:'tools',title:'工程工具箱',price:500,trust:12,description:'从修电路到改装无人机，一箱搞定。'},
  {id:'stars',title:'星星互动特效',price:800,trust:0,slot:'effect',description:'互动时，一圈薄荷色星光向外绽开。'},
  {id:'yellow',title:'黄色采购气泡',price:1000,trust:0,slot:'bubble',description:'日常对话换上明黄底色和琥珀色描边。'},
  {id:'blue',title:'蓝色工程气泡',price:1200,trust:0,slot:'bubble',description:'日常对话换上冰蓝底色和深蓝色描边。'},
  {id:'hearts',title:'限定爱心特效',price:1500,trust:0,slot:'effect',description:'互动时，玫红爱心交错升起。'},
  {id:'medal',title:'采购部纪念徽章',price:2000,trust:0,slot:'badge',description:'佩戴后，在陪伴档案中展示采购部徽章。'},
]
export const product = (id:unknown)=>products.find(item=>item.id===id)
export const giftCap=15

export interface Inventory {
  stock:Record<string,number>
  equipped:Partial<Record<Slot,string>>
}

export function receive(bag:Inventory, item:Product, quantity:number) {
  const count=(bag.stock[item.id]??0)+quantity
  if (item.slot && count>1) throw Error('永久物品只能拥有一件')
  if (!Number.isSafeInteger(count)) throw Error('数量超出上限')
  bag.stock[item.id]=count
}

export function use(bag:Inventory, item:Product, action:string, remaining:number) {
  if (!bag.stock[item.id]) throw Error('背包里没有这件物品')
  if (action==='gift' && !item.slot) {
    const points=Math.min(remaining,item.trust)
    if (!points) throw Error('今日赠礼信赖已满，物品已保留')
    bag.stock[item.id]--
    return points
  }
  if (!item.slot || action==='gift') throw Error('物品类型不匹配')
  if (action==='equip') bag.equipped[item.slot]=item.id
  else if (action==='unequip' && bag.equipped[item.slot]===item.id) delete bag.equipped[item.slot]
  else throw Error('请检查装备状态')
  return 0
}
