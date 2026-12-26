export const levels = [
  { floor:0, title:'初次见面', perk:'基础互动' },
  { floor:100, title:'普通客户', perk:'专属问候' },
  { floor:350, title:'熟客', perk:'熟客台词 · 采购优惠资格' },
  { floor:900, title:'重要客户', perk:'金色气泡 · 隐藏互动' },
  { floor:2000, title:'博士特供', perk:'纪念徽章 · 专属称号' },
]

export function rank(points: number) {
  const index = levels.filter(item => points >= item.floor).length - 1
  return { ...levels[index], level:index+1, points, next:levels[index+1]?.floor ?? null }
}

export function promotions(before: number, after: number) {
  return levels.filter(item => before < item.floor && item.floor <= after)
}
