import test from 'node:test'
import assert from 'node:assert/strict'
import { entries, catalog, byId, sceneNames } from '../build/pet/dialogue-catalog.js'
import { createLinePicker, lines } from '../build/pet/dialogue.js'

test('500 unique permanent line IDs travel with their text and keep the old picker order', () => {
  assert.equal(entries.length,500)
  assert.equal(byId.size,500)
  for (const [scene,group] of Object.entries(catalog)) {
    assert.ok(sceneNames[scene])
    const pick = createLinePicker(()=>0)
    for (const [i,line] of group.entries()) {
      assert.match(line.id,/^L\d{3}$/)
      assert.equal(byId.get(line.id).scene,scene)
      assert.equal(lines[scene][i],line.text)
      assert.equal(createLinePicker(()=>(i+0.1)/group.length)(scene).id,line.id)
    }
    assert.notEqual(pick(scene).id,pick(scene).id)
  }
})
