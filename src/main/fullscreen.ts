import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { Rectangle } from 'electron'

// DWM returns physical pixels without invisible resize borders. Ignore the shell,
// our own windows and normal decorated maximized windows even with auto-hide.
const windows = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Foreground {
  [StructLayout(LayoutKind.Sequential)]
  struct Rect { public int left, top, right, bottom; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint id);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr w);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr w, int index);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr w, int key, out Rect r, int size);
  public static string Sample() {
    IntPtr w = GetForegroundWindow();
    uint id;
    if (w == IntPtr.Zero || w == GetShellWindow()) return "none";
    if (GetWindowThreadProcessId(w, out id) == 0) return "unknown";
    if (id == ${process.pid} || (IsZoomed(w) && (GetWindowLong(w,-16) & 0xC00000) != 0)) return "none";
    Rect r;
    if (DwmGetWindowAttribute(w, 9, out r, 16) != 0) return "unknown";
    return String.Join(",", r.left, r.top, r.right - r.left, r.bottom - r.top);
  }
}
'@
while ($null -ne [Console]::ReadLine()) { [Console]::WriteLine([Foreground]::Sample()) }
`

// Quartz uses the same top-left origin and points as Electron on macOS.
// Read only the frontmost app's first visible normal-layer window bounds.
const mac = `
ObjC.import('AppKit')
ObjC.import('CoreGraphics')
function run() {
  const pid = $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier
  if (pid === ${process.pid}) return 'none'
  const list = $.CGWindowListCopyWindowInfo(17, 0)
  if (!list) return 'unknown'
  const windows = ObjC.castRefToObject(list)
  for (let i = 0; i < windows.count; i++) {
    const w = windows.objectAtIndex(i)
    if (ObjC.unwrap(w.objectForKey('kCGWindowOwnerPID')) !== pid ||
        ObjC.unwrap(w.objectForKey('kCGWindowLayer')) !== 0 ||
        ObjC.unwrap(w.objectForKey('kCGWindowAlpha')) === 0) continue
    const b = ObjC.deepUnwrap(w.objectForKey('kCGWindowBounds'))
    return [b.X,b.Y,b.Width,b.Height].join(',')
  }
  return 'none'
}
`

export function coversDisplay(line: string, bounds: Rectangle, work: Rectangle) {
  if (line === 'none') return false
  if (!/^-?\d+(?:\.\d+)?(?:,-?\d+(?:\.\d+)?){3}$/.test(line)) return undefined
  const [x,y,w,h] = line.split(',').map(Number)
  const matches = (rect: Rectangle, margin: number) => Math.abs(x - rect.x) <= margin &&
    Math.abs(y - rect.y) <= margin && Math.abs(w - rect.width) <= margin && Math.abs(h - rect.height) <= margin
  if (!matches(bounds,0) && matches(work,0)) return false
  return matches(bounds,1)
}

export class FullscreenFilter {
  private previous?: boolean
  active = false
  update(value: boolean | undefined) {
    if (value === undefined || value === this.previous) this.active = !!value
    this.previous = value
    return this.active
  }
}

// One outstanding request at a time. On Windows compile the fixed interop
// declarations only once. Closing stdin also ends the helper if the parent dies.
export function watchForeground(receive: (line: string) => void) {
  const win = process.platform === 'win32'
  const filter = win ? join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
    : '/usr/bin/osascript'
  const args = win ? ['-NoLogo','-NoProfile','-NonInteractive','-Command',windows] : ['-l','JavaScript','-e',mac]
  let child: ReturnType<typeof spawn> | undefined
  let timer: NodeJS.Timeout
  let closed = false
  function stop() {
    closed = true
    clearTimeout(timer)
    child?.kill()
    child = undefined
  }
  function failed() {
    if (closed) return
    stop()
    receive('unknown')
  }
  function sample() {
    if (closed) return
    if (win || process.platform === 'darwin') {
      timer = setTimeout(failed, 8000)
      if (!child) {
        const proc = spawn(filter,args,{windowsHide:true,stdio:['pipe','pipe','ignore']})
        child = proc
        proc.on('error', failed)
        proc.stdin.on('error', failed)
        proc.on('close', () => { if (child === proc) failed() })
        createInterface({input:proc.stdout}).on('line', line => {
          if (closed || child !== proc) return
          clearTimeout(timer)
          if (!win) child = undefined
          receive(line.trim())
          if (!closed) timer = setTimeout(sample, win ? 750 : 1500)
        })
      }
      if (win) child.stdin!.write('\n')
      else child.stdin!.end()
    } else failed()
  }
  timer = setTimeout(sample,0)
  return stop
}
