import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openStore } from '../build/storage/store.js'
import { loadSettings, writeJson } from '../build/main/settings.js'
import { ReminderService } from '../build/reminders/service.js'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pet-store-'))
  t.after(() => rmSync(dir, {recursive:true, force:true}))
  return { dir, file: join(dir,'companion.json'), backups: join(dir,'backups') }
}

const schema = {
  version: 3,
  parse(data) {
    if (!Number.isSafeInteger(data?.days) || data.days < 0) throw new Error('invalid days')
    return { days:data.days }
  },
  migrations: new Map([
    [1, data => ({count: data.visits})],
    [2, data => ({days: data.count})],
  ]),
}

test('new store is lazy, keeps snapshots detached and preserves old appearance, position, reminders and timer', t => {
  const {dir,file} = fixture(t)
  const settings = join(dir,'settings.json'), reminders = join(dir,'reminders.json')
  writeJson(settings,{appearance:{mirror:'never',size:1.2,volume:0.5,bubble:true,opacity:1,sound:false},position:{x:-75,y:12}})
  const now = new Date(2026,0,1,10).getTime()
  const service = new ReminderService(reminders,now,assert.fail)
  service.command({action:'create',value:{text:'test',enabled:true,rule:{kind:'daily',time:'12:00'}}},now)
  service.command({action:'start'},now)
  service.suspend(now + 60_000)
  const before = [settings,reminders].map(f=>readFileSync(f))
  const store = openStore(file,schema)
  assert.equal(store.read(),undefined)
  assert.throws(()=>readFileSync(file),{code:'ENOENT'})
  const input = {days:2}
  store.save(input)
  input.days = 3
  store.read().days = 4
  assert.equal(store.read().days,2)
  assert.equal(openStore(file,schema).read().days,2)
  assert.deepEqual([settings,reminders].map(f=>readFileSync(f)),before)
  const legacy = loadSettings(settings,assert.fail)
  assert.deepEqual(legacy.position,{x:-75,y:12})
  assert.equal(legacy.appearance.size,1.2)
  const resumed = new ReminderService(reminders,now+120_000,assert.fail).snapshot()
  assert.equal(resumed.items[0].text,'test')
  assert.equal(resumed.pomodoro.remaining,24*60_000)
  assert.equal(resumed.pomodoro.running,false)
})

test('migrate in order, back up exact bytes once and reopen without repeating migration', t => {
  const {file,backups} = fixture(t)
  const legacy = '{"version":1,"data":{"visits":8}}'
  writeFileSync(file,legacy)
  assert.deepEqual(openStore(file,schema).read(),{days:8})
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{version:3,data:{days:8}})
  assert.equal(openStore(file,schema).read().days,8)
  const files = readdirSync(backups)
  assert.equal(files.length,1)
  assert.equal(readFileSync(join(backups,files[0]),'utf8'),legacy)
})

test('corrupt, invalid, unsupported or unmigratable data is never replaced', t => {
  const {file,backups} = fixture(t)
  for (const raw of ['{','null','{}','{"version":4,"data":{}}','{"version":3,"data":{"days":-1}}']) {
    writeFileSync(file,raw)
    assert.throws(()=>openStore(file,schema))
    assert.equal(readFileSync(file,'utf8'),raw)
  }
  writeJson(file,{version:1,data:{visits:3}})
  const original = readFileSync(file)
  writeFileSync(backups,'blocked')
  assert.throws(()=>openStore(file,schema))
  assert.deepEqual(readFileSync(file),original)
  rmSync(backups)
  assert.throws(()=>openStore(file,{...schema,migrations:new Map()}),/迁移/)
  assert.throws(()=>openStore(file,{...schema,migrations:new Map([[1,()=>{throw new Error('broken')} ]])}),/broken/)
  assert.deepEqual(readFileSync(file),original)
})

test('failed save leaves disk and memory unchanged, retry works after restart', t => {
  const {file} = fixture(t)
  const store = openStore(file,schema)
  store.save({days:1})
  assert.throws(()=>store.save({days:-1}),/invalid/)
  const blocked = file + '.' + process.pid + '.tmp'
  mkdirSync(blocked)
  assert.throws(()=>store.save({days:2}))
  assert.equal(store.read().days,1)
  rmSync(blocked,{recursive:true})
  const restarted = openStore(file,schema)
  assert.equal(restarted.read().days,1)
  restarted.save({days:2})
  assert.equal(openStore(file,schema).read().days,2)
})
