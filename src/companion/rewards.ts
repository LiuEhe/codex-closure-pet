export const rules = {
  visit: { title:'今日见面', amount:5, cap:5 },
  stroke: { title:'有效摸头', amount:1, cap:5 },
  focus: { title:'完成专注', amount:5, cap:20 },
  codex: { title:'任务完成', amount:1, cap:5 },
  todo: { title:'完成待办', amount:2, cap:10 },
}
export type Source = keyof typeof rules
export const sources = Object.keys(rules) as Source[]
export const emptyDay = () => ({visit:0, stroke:0, focus:0, codex:0, todo:0})

export function credit(earned: ReturnType<typeof emptyDay>, source: Source) {
  const {amount,cap} = rules[source]
  const delta = Math.max(0, Math.min(amount,cap-earned[source]))
  earned[source] += delta
  return delta
}
