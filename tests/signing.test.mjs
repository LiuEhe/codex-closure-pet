import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, verify } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { signRelease, publicKeys } from '../scripts/update-signing.mjs'
import { authenticate, filename } from '../build/updates/release.js'

test('CI signs both platforms for the oldest v1 manifest reader, rejects missing or mismatched keys',t=>{
  const directory=mkdtempSync(join(tmpdir(),'closure-sign-'))
  t.after(()=>rmSync(directory,{recursive:true,force:true}))
  const env={}
  const mac=generateKeyPairSync('ed25519')
  for (const [name,pair] of [['UPDATE',generateKeyPairSync('ed25519')],['SPARKLE',mac]]) {
    env[name+'_PRIVATE_KEY']=pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64')
    env[name+'_PUBLIC_KEY']=name==='UPDATE'? pair.publicKey.export({format:'der',type:'spki'}).toString('base64')
      : Buffer.from(pair.publicKey.export({format:'jwk'}).x,'base64url').toString('base64')
  }
  assert.throws(()=>publicKeys({}))
  assert.ok(publicKeys().manifest && publicKeys().sparkle)
  const version='1.2.3'
  const targets=['win32-x64','darwin-arm64']
  for (const target of targets) writeFileSync(join(directory,filename(version,target)),target)
  assert.throws(()=>signRelease(directory,version,env))
  assert.throws(()=>signRelease(directory,version,{...env,UPDATE_PRIVATE_KEY:env.SPARKLE_PRIVATE_KEY},publicKeys(env)))
  assert.throws(()=>signRelease(directory,version+'-alpha',env))
  signRelease(directory,version,env,publicKeys(env))
  const signed={json:readFileSync(join(directory,'update.json'),'utf8'),signature:readFileSync(join(directory,'update.json.sig'),'utf8')}
  for (const target of targets) {
    const pkg=authenticate(signed,env.UPDATE_PUBLIC_KEY,target,'v'+version)
    assert.equal(pkg.size,target.length)
    if (target==='darwin-arm64') assert.ok(verify(null,Buffer.from(target),mac.publicKey,Buffer.from(pkg.edSignature,'base64')))
  }
})
