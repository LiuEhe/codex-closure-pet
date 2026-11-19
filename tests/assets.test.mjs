import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'

test('original materials and Spine runtime are byte-identical', async () => {
  const base = new URL('../', import.meta.url)
  const manifest = (await readFile(new URL('assets.sha256', base), 'utf8')).trim()
  const seen = []
  for (const entry of manifest.split(/\r?\n/)) {
    const [, hash, name] = /^([a-f0-9]{64})  (.+)$/.exec(entry) ?? []
    assert.ok(hash, entry)
    const bytes = await readFile(new URL(name, base))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, name)
    seen.push(name)
  }
  const files = ['icon.png']
  for (const dir of ['audio', 'fonts', 'spine', 'vendor']) {
    for (const name of await readdir(new URL('assets/' + dir + '/', base))) files.push('assets/' + dir + '/' + name)
  }
  assert.deepEqual(seen.sort(), files.sort())
})
