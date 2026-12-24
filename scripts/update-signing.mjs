import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { homedir } from 'node:os'
import assert from 'node:assert/strict'

const spki = key => key.export({format:'der',type:'spki'}).toString('base64')
const raw = key => Buffer.from(key.export({format:'jwk'}).x, 'base64url').toString('base64')

// Run once on a trusted workstation. Private values never go to stdout or to the checkout.
function provision() {
  const dir = join(homedir(), '.closure-pet-release-keys')
  mkdirSync(dir, {mode:0o700})
  for (const name of ['UPDATE','SPARKLE']) {
    const {privateKey, publicKey} = generateKeyPairSync('ed25519')
    const encoded = privateKey.export({format:'der',type:'pkcs8'}).toString('base64')
    writeFileSync(join(dir, name + '_PRIVATE_KEY'), encoded, {mode:0o600, flag:'wx'})
    console.log(name + '_PUBLIC_KEY=' + (name === 'UPDATE' ? spki(publicKey) : raw(publicKey)))
  }
}

export function publicKeys(env) {
  const manifest = env.UPDATE_PUBLIC_KEY || ''
  const sparkle = env.SPARKLE_PUBLIC_KEY || ''
  if (manifest || sparkle || env.REQUIRE_UPDATE_KEYS === 'true') {
    const key = createPublicKey({key:Buffer.from(manifest,'base64'),format:'der',type:'spki'})
    assert.equal(key.asymmetricKeyType,'ed25519')
    assert.equal(spki(key),manifest)
    assert.match(sparkle,/^[\w+/]{43}=$/)
    assert.notEqual(sparkle,raw(key))
  }
  return {manifest,sparkle}
}

export function signRelease(dir, version, env) {
  assert.match(version,/^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){2}$/)
  const keys = publicKeys({...env,REQUIRE_UPDATE_KEYS:'true'})
  const load = value => createPrivateKey({key:Buffer.from(value,'base64'),format:'der',type:'pkcs8'})
  const update = load(env.UPDATE_PRIVATE_KEY)
  const sparkle = load(env.SPARKLE_PRIVATE_KEY)
  assert.equal(spki(createPublicKey(update)),keys.manifest)
  assert.equal(sparkle.asymmetricKeyType,'ed25519')
  assert.equal(raw(createPublicKey(sparkle)),keys.sparkle)
  const files = {}
  for (const [target, suffix] of [['win32-x64','x64-Setup.exe'],['darwin-arm64','mac-arm64.dmg']]) {
    const name = 'Codex-Closure-Pet-' + version + '-' + suffix
    const bytes = readFileSync(join(dir,name))
    assert.ok(bytes.length && bytes.length <= 1024 ** 3)
    const file = files[target] = {name,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
    if (target === 'darwin-arm64') {
      const signature = sign(null, bytes, sparkle)
      assert.ok(verify(null,bytes,createPublicKey(sparkle),signature))
      file.edSignature = signature.toString('base64')
    }
  }
  const json = Buffer.from(JSON.stringify({schema:1,version,files})+'\n')
  const signature = sign(null,json,update)
  assert.ok(verify(null,json,createPublicKey(update),signature))
  writeFileSync(join(dir,'update.json'),json)
  writeFileSync(join(dir,'update.json.sig'),signature.toString('base64'))
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , command, dir, tag] = process.argv
  if (command === 'generate') provision()
  else if (command === 'sign' && tag?.startsWith('v')) signRelease(dir,tag.slice(1),process.env)
  else throw new Error('Expected generate or sign <directory> <tag>')
}
