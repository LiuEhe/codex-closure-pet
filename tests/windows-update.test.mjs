import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { installWindows } from '../build/updates/windows.js'

if (process.platform === 'win32') test('Windows waits for a visible installer launch before allowing the pet to quit', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'pet update test-'))
  t.after(() => rmSync(dir, {recursive:true, force:true, maxRetries:5}))
  const compiler = join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
  const helper = join(dir,'Update.exe')
  const installer = join(dir,'Test Installer.exe')
  const compile = (name, code, ...files) => {
    writeFileSync(name+'.cs',code)
    execFileSync(compiler, ['/nologo','/platform:x64',name===helper?'/target:exe':'/target:winexe','/out:'+name,name+'.cs',...files], {windowsHide:true})
  }
  // Only this test assembly substitutes a registry lookup. No registry writes or elevation.
  compile(helper,`
    static class Registry {
      public static object GetValue(string key, string name, object fallback) {
        return key.StartsWith("HKEY_CURRENT_USER") ? @"${dirname(process.execPath).replaceAll('"','""')}" : null;
      }
    }`, join(import.meta.dirname,'../packaging/Update.cs'))
  compile(installer,`
    class Installer {
      static void Main(string[] args) {
        System.IO.File.WriteAllLines("arguments.tmp", args);
        System.IO.File.Move("arguments.tmp", "arguments.txt");
        System.Threading.Thread.Sleep(300);
      }
    }`)
  const hash = createHash('sha256').update(readFileSync(installer)).digest('hex')
  const invoke = (digest) => execFileSync(helper,[String(process.pid),installer,digest],
    {cwd:dir,windowsHide:true,timeout:6000,encoding:'utf8'})
  assert.throws(()=>invoke('0'.repeat(64)), e=>e.status===3)
  // Run without a zone mark for this local no-op fixture so CI never needs to dismiss SmartScreen.
  assert.deepEqual(invoke(hash).trim().split(/\r?\n/), ['launching','started'])
  const args = join(dir,'arguments.txt')
  for (let i=0; i<100 && !existsSync(args); i++) await wait(20)
  assert.deepEqual(readFileSync(args,'utf8').trim().split(/\r?\n/), ['--updated','/currentuser'])
  await assert.rejects(installWindows(dir,{sha256:'0'.repeat(64)},installer), /校验失败/)

  // Exercise the Node side with a stand-in that never asks CI for administrator rights.
  compile(helper,`
    class Handoff {
      static int Main(string[] args) {
        System.Console.WriteLine("launching");
        if (args[2] == "cancel") return 6;
        if (args[2] == "started") System.Console.WriteLine("started");
        return 0;
      }
    }`)
  await assert.rejects(installWindows(dir,{sha256:'cancel'},installer), /已取消 Windows 授权/)
  await assert.rejects(installWindows(dir,{sha256:'missing'},installer), /未能启动/)
  await installWindows(dir,{sha256:'started'},installer)
  assert.match(readFileSync(installer+':Zone.Identifier','utf8'),/ZoneId=3/)
})
