import test from 'node:test'
import assert from 'node:assert/strict'
import { parseQuota, quotaNotices, queryQuota } from '../build/codex/quota.js'
import { monitorQuota } from '../build/codex/quota-monitor.js'

function reading(h,w,updatedAt=1000) {
  return {updatedAt,windows:[{duration:300,remaining:h},{duration:10080,remaining:w}].filter(i=>i.remaining!=null)}
}
test('independent recovery, combined recovery, stale windows and missing values', () => {
  const history = {}
  quotaNotices(reading(0,0),history)
  assert.deepEqual(quotaNotices({updatedAt:2000,windows:[{duration:300,remaining:100,resetsAt:2}]},history),[])
  const [first] = quotaNotices(reading(100,0),history)
  assert.deepEqual(first.recovery,[300])
  assert.match(first.text,/5小时额度恢复到100%.*周额度剩余0%/)
  const [again] = quotaNotices(reading(99,0),history,first)
  assert.equal(again.notify,false)
  assert.match(again.text,/99%/)
  const [second] = quotaNotices(reading(null,100),history)
  assert.match(second.text,/5小时额度暂未查到.*周额度恢复到100%/)
  assert.deepEqual(quotaNotices(reading(91,100),history),[])
  quotaNotices(reading(0,0),history)
  const both = quotaNotices(reading(100,100),JSON.parse(JSON.stringify(history)))
  assert.equal(both.length,1)
  assert.deepEqual(both[0].recovery,[300,10080])
  assert.equal(parseQuota({rateLimits:{primary:{usedPercent:99.9}}}).windows[0].remaining,1)
})
test('account marker distinguishes users without saving account details',async () => {
  const read = id => queryQuota(async method => method==='account/read' ?
    {userId:id,account:{type:'chatgpt',email:'private@example.net'}} : {rateLimits:{primary:{usedPercent:3}}})
  const a=await read('first-account')
  assert.notEqual(a.owner,(await read('second-account')).owner)
  assert.doesNotMatch(JSON.stringify(a),/private|first-account/)
})
test('reset wakes idle poll, does not spin on a stale time, and closes cleanly',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval']})
  const controller=new AbortController()
  let calls=0
  const q=monitorQuota(async()=>{
    calls++
    return {updatedAt:Date.now(),windows:[{duration:300,remaining:0,resetsAt:10}]}
  },()=>{},controller.signal)
  await q.refresh()
  t.mock.timers.tick(5000)
  await Promise.resolve()
  assert.equal(calls,2)
  t.mock.timers.tick(5500)
  await Promise.resolve()
  assert.equal(calls,3)
  t.mock.timers.tick(10000)
  assert.equal(calls,3)
  controller.abort()
  t.mock.timers.tick(300000)
  assert.equal(calls,3)
})
