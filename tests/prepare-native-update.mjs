// Build two disposable installers and stage an offline, signed upgrade in a
// temporary profile. Never install on the build host or use production secrets.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { createReadStream, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { filename, latest, asset } from '../build/updates/release.js'
import { Updates } from '../build/updates/service.js'

const platform = process.platform + '-' + process.arch
assert.ok(['win32-x64','darwin-arm64'].includes(platform))
const source = resolve(import.meta.dirname,'..')
mkdirSync(join(source,'dist'),{recursive:true})
const output = mkdtempSync(join(source,'dist','private-upgrade-'))
const work = mkdtempSync(join(tmpdir(),'closure-pet-build-'))
const manifest = generateKeyPairSync('ed25519')
const mac = generateKeyPairSync('ed25519')
const key = manifest.publicKey.export({format:'der',type:'spki'}).toString('base64')
const sparkle = Buffer.from(mac.publicKey.export({format:'jwk'}).x,'base64url').toString('base64')
const current = '1.2.2'
const version = '1.2.3'
const name = filename(version,platform)
const run = (module,args) => execFileSync(process.execPath,[join(source,'node_modules',module),...args],
  {cwd:work,stdio:'inherit',windowsHide:true})
try {
  for (const path of ['assets','assets.sha256','src','packaging','scripts','codex-plugin','LICENSE','NOTICE.md','electron-builder.yml']) {
    cpSync(join(source,path),join(work,path),{recursive:true})
  }
  const pkg = JSON.parse(readFileSync(join(source,'package.json'),'utf8'))
  writeFileSync(join(work,'packaging','update-public.json'),JSON.stringify({UPDATE_PUBLIC_KEY:key,SPARKLE_PUBLIC_KEY:sparkle}))
  run('typescript/bin/tsc',['-p',join(source,'tsconfig.json'),'--outDir',join(work,'build')])
  for (const release of [current,version]) {
    writeFileSync(join(work,'package.json'),JSON.stringify({...pkg,version:release}))
    const target = process.platform==='win32'? ['--win','nsis','--x64'] : ['--mac','dmg','--arm64']
    run('electron-builder/cli.js',[...target,'--publish','never','--config.electronVersion='+pkg.devDependencies.electron])
    const built = join(work,'dist',filename(release,platform))
    if (release === current) cpSync(built,join(output,filename(current,platform)))
  }
  const installer = join(work,'dist',name)
  const bytes = readFileSync(installer)
  const file = {name,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
  if (process.platform==='darwin') file.edSignature=sign(null,bytes,mac.privateKey).toString('base64')
  const json = JSON.stringify({schema:1,version,files:{[platform]:file}})
  const signature = sign(null,Buffer.from(json),manifest.privateKey).toString('base64')
  const options = {
    key,current,directory:output,target:platform,scheduled:false,log:assert.fail,publish:()=>{},
    install:assert.fail,confirm:assert.fail,open:assert.fail,
    fetcher:async url=>{
      if (url===latest) return Response.json({tag_name:'v'+version,prerelease:false,draft:false,assets:[{...file,state:'uploaded'}]})
      if (url===asset(version,'update.json')) return new Response(json)
      if (url===asset(version,'update.json.sig')) return new Response(signature)
      assert.equal(url,asset(version,name))
      return new Response(Readable.toWeb(createReadStream(installer)))
    },
  }
  async function expect(service,phase) {
    for(let i=0;i<1200;i++) {
      const view=service.view()
      if(view.phase===phase) return
      assert.notEqual(view.phase,'error',view.message)
      await wait(50)
    }
    assert.fail('Timed out waiting for '+phase)
  }
  const first = new Updates(options)
  first.start()
  first.command(false)
  first.command('check')
  await expect(first,'available')
  first.command('download')
  await expect(first,'ready')
  first.close()
  const restored = new Updates(options)
  restored.start()
  await expect(restored,'ready')
  restored.close()
  console.log('Verified offline upgrade fixture for a disposable machine only:',output)
} finally {
  rmSync(work,{recursive:true,force:true,maxRetries:4})
}
