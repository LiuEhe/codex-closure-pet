import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { readMaterialManifest } from '../src/main/local-materials.mjs'

// Only the explicit public checkout test may run without the private files.
// npm test and verify:assets always require the complete original set.
const publicOnly = process.env.npm_lifecycle_event === 'test:public'
test(publicOnly ? 'public files match the manifest and private assets are absent' :
  'original materials and Spine runtime are byte-identical', async () => {
  const base = new URL('../', import.meta.url)
  const path = new URL('assets.sha256', base)
  const materials = await readMaterialManifest(path)
  const privateDirs = ['audio', 'spine']
  const isPrivate = name => privateDirs.some(dir => name.startsWith('assets/' + dir + '/'))
  assert.equal(materials.filter(item => isPrivate('assets/' + item.relative)).length, 7)
  const manifest = (await readFile(path, 'utf8')).trim()
  const seen = []
  for (const entry of manifest.split(/\r?\n/)) {
    const [, hash, name] = /^([a-f0-9]{64})  (.+)$/.exec(entry) ?? []
    assert.ok(hash, entry)
    if (publicOnly && isPrivate(name)) continue
    const bytes = await readFile(new URL(name, base))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, name)
    seen.push(name)
  }
  const files = ['icon.png']
  if (publicOnly) {
    for (const dir of privateDirs) {
      await assert.rejects(readdir(new URL('assets/' + dir + '/', base)), { code: 'ENOENT' })
    }
  }
  for (const dir of publicOnly ? ['fonts', 'vendor'] : ['audio', 'fonts', 'spine', 'vendor']) {
    for (const name of await readdir(new URL('assets/' + dir + '/', base))) files.push('assets/' + dir + '/' + name)
  }
  assert.deepEqual(seen.sort(), files.sort())
})
