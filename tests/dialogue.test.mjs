import test from 'node:test'
import assert from 'node:assert/strict'
import { lines, createPicker, greeting, specialDay, clickScene, workScene } from '../build/pet/dialogue.js'

test('500 distinct offline lines, all selectable, no unresolved fields or immediate repeats', () => {
  const all = Object.values(lines).flat()
  assert.equal(all.length,500)
  assert.equal(new Set(all.map(text => text.replace(/博士|[\s\p{P}\d]/gu,''))).size,500)
  for (const [key, list] of Object.entries(lines)) {
    const pick = createPicker(()=>0)
    for (const [i, line] of list.entries()) {
      assert.ok(line.length > 2 && line.length <= 36 && !/[{}<>]/.test(line))
      assert.equal(createPicker(()=>i/list.length + 0.001)(key),line)
    }
    const sequence = Array.from({length:list.length*2},()=>pick(key))
    for (let i=1; i<sequence.length; i++) assert.ok(!sequence.slice(Math.max(0,i-8),i).includes(sequence[i]))
  }
})
test('date, consecutive clicks and work details choose the right scene',()=>{
  assert.deepEqual([2,6,10,12,16,22].map(h=>greeting(new Date(2026,1,2,h))),
    ['night','dawn','morning','noon','afternoon','evening'])
  assert.deepEqual([[11,10],[0,1],[3,1],[11,25],[5,1]].map(([m,d])=>specialDay(new Date(2026,m,d))),
    ['birthday','newYear','april','winter',undefined])
  assert.deepEqual([1,2,5,10].map(n=>clickScene(n,0.5)),['tap','repeat','fine','waive'])
  assert.equal(clickScene(1,0),'rare')
  assert.equal(clickScene(1,0.1),'shop')
  assert.equal(workScene('WAITING_APPROVAL',3,900,0),'sign')
  assert.equal(workScene('WORKING',3,900,0),'parallel')
  assert.equal(workScene('WORKING',1,900,0),'long')
  assert.equal(workScene('TALKING',1,0),'talking')
})
