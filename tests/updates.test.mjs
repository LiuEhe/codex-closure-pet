import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { authenticate, discover, newer, request, repository } from '../build/updates/release.js'
import { Updates } from '../build/updates/service.js'
import { serveUpdate } from '../build/updates/mac.js'
import { releaseFixture } from './update-fixture.mjs'

const signal = new AbortController().signal
test('Sparkle receives only the confirmed local DMG over a short-lived authenticated channel',async t=>{
  const {r,options}=setup(t)
  const pkg=authenticate(r.signed,r.key,'darwin-arm64')
  const path=join(options.directory,pkg.name)
  writeFileSync(path,r.bytes)
  const feed=await serveUpdate(pkg,path)
  const base='http://127.0.0.1:'+feed.port
  const headers={authorization:'Bearer '+feed.token}
  try {
    assert.equal((await fetch(base+'/appcast.xml')).status,403)
    assert.equal((await fetch(base+'/update.dmg',{headers:{...headers,origin:'https://example.com'}})).status,403)
    assert.equal((await fetch(base+'/updates.json',{headers})).status,404)
    const xml=await (await fetch(base+'/appcast.xml',{headers})).text()
    assert.ok(xml.includes(pkg.edSignature) && xml.includes(base+'/update.dmg') && xml.includes(pkg.version))
    assert.deepEqual(Buffer.from(await (await fetch(base+'/update.dmg',{headers})).arrayBuffer()),r.bytes)
  } finally { feed.close() }
  await assert.rejects(fetch(base+'/appcast.xml',{headers}))
})
test('only published, newer stable versions with signed matching files are offered', async () => {
  for (const [v,local,expected] of [['1.2.10','1.2.9',true],['2.0.0','1.2.2',true],
    ['1.2.2','1.2.2',false],['1.2.1','1.2.2',false],['1.2.2','1.2.2-beta',true]]) assert.equal(newer(v,local),expected)
  for (const v of ['1.2.4-beta','2.1.1/../','01.2.3','v1.3.0']) assert.throws(()=>newer(v,'1.2.2'))
  const r = releaseFixture()
  const check = () => discover(r.fetcher,'1.2.2',r.key,'win32-x64',signal)
  assert.equal((await check()).pkg.name,r.file.name)
  assert.match(authenticate(r.signed,r.key,'darwin-arm64').name,/mac-arm64\.dmg$/)
  assert.throws(()=>authenticate(r.signed,r.key,'darwin-x64'))
  assert.throws(()=>authenticate({...r.signed,json:r.signed.json+' '},r.key,'win32-x64'))
  assert.throws(()=>authenticate(r.signed,releaseFixture().key,'win32-x64'))
  for (const [key,value] of Object.entries({draft:true,prerelease:true,tag_name:'v1.2.4',assets:[]})) {
    const previous = r.release[key]
    r.release[key]=value
    await assert.rejects(check)
    r.release[key]=previous
  }
})

test('reject non-GitHub redirects, limit responses and oversized metadata', async () => {
  for (const url of ['http://release-assets.githubusercontent.com/', 'https://github.com.example.org/', 'file:///tmp/x']) {
    await assert.rejects(request(async()=>Response.redirect(url),'https://github.com',signal),/地址异常/)
  }
  await assert.rejects(request(async()=>new Response('',{status:429,headers:{'Retry-After':'120'}}),
    'https://github.com',signal),e=>e.retryAt>Date.now()+110000)
  await assert.rejects(discover(async()=>new Response('x'.repeat(600000)),'1.2.2','','win32-x64',signal),/过大/)
})

function setup(t, overrides={}) {
  const r=releaseFixture()
  const directory=mkdtempSync(join(tmpdir(),'pet-updates-'))
  t.after(()=>rmSync(directory,{recursive:true,force:true}))
  const opened=[]
  const options={directory,current:'1.2.2',target:'win32-x64',key:r.key,fetcher:r.fetcher,
    log:assert.fail,scheduled:false,open:async url=>opened.push(url),publish:()=>{},...overrides}
  function start() {
    const service=new Updates(options)
    t.after(()=>service.close())
    service.start()
    return service
  }
  return {r,options,opened,start}
}
async function until(service,phase) {
  for (let i=0;i<150 && service.view().phase!==phase;i++) await wait(10)
  assert.equal(service.view().phase,phase,JSON.stringify(service.view()))
}

test('manual checks work with auto off, persist and open only the canonical release',async t=>{
  const {start,opened}=setup(t)
  const a=start()
  a.command(false)
  a.command('check')
  await until(a,'available')
  a.close()
  const b=start()
  assert.equal(b.view().auto,false)
  assert.equal(b.view().version,'1.2.3')
  b.command('notes')
  assert.deepEqual(opened,[repository+'/releases/tag/v1.2.3'])
})

test('automatic schedule respects startup delay, sleep, 24h interval, opt-out and silent backoff',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1_800_000_000_000})
  let calls=0
  const {start}=setup(t,{scheduled:true,fetcher:async()=>{
    if (++calls>1) throw new Error('offline')
    return Response.json({tag_name:'v1.2.2',draft:false,prerelease:false})
  }})
  const s=start()
  const advance=async ms=>{t.mock.timers.tick(ms);await new Promise(r=>setImmediate(r))}
  await advance(59999)
  assert.equal(calls,0)
  await advance(1)
  assert.equal(s.view().phase,'upToDate')
  s.resume()
  await advance(86400000-1)
  assert.equal(calls,1)
  await advance(1)
  assert.equal(calls,2)
  assert.equal(s.view().phase,'upToDate')
  await advance(3600000)
  assert.equal(calls,3)
  s.command(false)
  await advance(2*86400000)
  s.resume()
  assert.equal(calls,3)
  s.command('check')
  await advance(1)
  assert.equal(s.view().phase,'error')
  assert.equal(calls,4)
})

test('install requires confirmation, verifies the cache again, and cleans it after upgrade',async t=>{
  let accept=false
  const installed=[]
  const {start,options,r}=setup(t,{confirm:async()=>accept,install:async pkg=>installed.push(pkg)})
  const path=join(options.directory,'updates',r.file.name)
  const a=start()
  a.command('check')
  await until(a,'available')
  assert.equal(existsSync(path),false)
  a.command('install')
  a.command('download')
  await until(a,'ready')
  a.command('install')
  await wait(10)
  a.close()
  assert.equal(installed.length,0)
  const b=start()
  await until(b,'ready')
  accept=true
  writeFileSync(path,Buffer.alloc(r.file.size))
  b.command('install')
  await until(b,'error')
  assert.equal(installed.length,0)
  assert.equal(existsSync(path),false)
  b.command('download')
  await until(b,'ready')
  b.command('install')
  b.command('install')
  await until(b,'installing')
  assert.equal(installed.length,1)
  b.close()
  const c=start()
  await until(c,'error')
  assert.equal(c.view().retry,'install')
  c.close()
  options.current='1.2.3'
  assert.equal(start().view().phase,'idle')
  assert.equal(existsSync(path),false)
})

test('cancel, interrupted or oversized transfers leave no runnable file',async t=>{
  const {start,options,r}=setup(t)
  const a=start()
  a.command('check')
  await until(a,'available')
  const path=join(options.directory,'updates',r.file.name)
  options.fetcher=async(_,init)=>new Promise((_,reject)=>{
    init.signal.addEventListener('abort',()=>reject(init.signal.reason))
    init.signal.throwIfAborted()
  })
  a.command('download')
  await wait(20)
  a.command('cancel')
  await until(a,'available')
  for(const length of [0,1025,1024]) {
    options.fetcher=async()=>new Response(Buffer.alloc(length))
    a.command('download')
    await until(a,'error')
    assert.equal(existsSync(path),false)
    assert.equal(existsSync(path+'.part'),false)
  }
})

test('failed refresh preserves verified cache and newer offers supersede it without installing',async t=>{
  const {start,options,r}=setup(t)
  const a=start()
  a.command('check')
  await until(a,'available')
  a.command('download')
  await until(a,'ready')
  options.fetcher=async()=>{throw new Error('offline')}
  a.command('check')
  await until(a,'error')
  assert.equal(a.view().retry,'install')
  options.fetcher=r.fetcher
  a.command('check')
  await until(a,'ready')
  assert.ok(existsSync(join(options.directory,'updates',r.file.name)))
  const next=releaseFixture('1.3.0')
  options.fetcher=next.fetcher
  options.key=next.key
  a.command('check')
  await until(a,'available')
  assert.equal(a.view().version,'1.3.0')
  assert.equal(existsSync(join(options.directory,'updates',r.file.name)),false)
})
