import { app, screen } from 'electron'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'

// Runs in the isolated test renderer. Only copy the pet canvas, never the
// desktop or user-entered text. Keep a stationary ruler under the moving feet.
export function recordPet() {
  const source = document.querySelector('canvas')
  const stage = document.createElement('canvas')
  stage.width = 560
  stage.height = 300
  const ctx = stage.getContext('2d')
  const stream = stage.captureStream(60)
  const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
  const chunks = []
  recorder.ondataavailable = event => chunks.push(event.data)
  const home = window.screenX
  const start = performance.now()
  let raf
  function draw() {
    const pet = window.__closurePet
    ctx.fillStyle = '#303645'
    ctx.fillRect(0, 0, 560, 300)
    ctx.fillStyle = '#a3bbcf'
    ctx.fillRect(0, 269, 560, 1)
    for (let x = 0; x < 560; x += 10) ctx.fillRect(x, 270, 1, x % 50 ? 4 : 10)
    ctx.fillText(((performance.now() - start) / 1000).toFixed(2) + 's  ' + pet.animation, 10, 14)
    ctx.save()
    ctx.translate(280 + window.screenX - home, 20)
    if (pet.flipped) ctx.scale(-1, 1)
    ctx.drawImage(source, -150, 0, 300, 253)
    ctx.restore()
    const particles = document.getElementById('pet-particles')
    if (particles) {
      const box = source.getBoundingClientRect()
      ctx.drawImage(particles, 280 + window.screenX - home - box.left - box.width/2, 20 - box.top, innerWidth, innerHeight)
    }
    raf = requestAnimationFrame(draw)
  }
  recorder.start()
  draw()
  window.finishRecording = () => new Promise(resolve => {
    recorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop())
      resolve(new Uint8Array(await new Blob(chunks).arrayBuffer()))
    }
    cancelAnimationFrame(raf)
    recorder.stop()
  })
}

// Run the same timed scenes before and after a change. Use actual frame counters,
// not the monitor refresh rate. Capture separately to keep readback out of timing.
export async function baseline({ win, js, signal, until, inspect }) {
  const cursor = screen.getCursorScreenPoint
  const random = Math.random
  const mode = (await inspect()).mode
  const recording = process.argv.includes('--record')
  assert.equal(mode, process.argv.includes('--canvas') ? 'canvas' : 'gl')
  const sample = (name,ms) => measure({win,js,mode,recording},name,ms)
  const walking = () => js('window.__closurePet.walking')
  const trigger = async roll => {
    await js(`Math.random = () => ${roll}; window.baselineOffset += 200000`)
  }
  try {
    screen.getCursorScreenPoint = () => ({ x: -20000, y: -20000 })
    await js('window.baselineClock = Date.now; window.baselineRandom = Math.random; window.baselineOffset = 0; Date.now = () => baselineClock() + baselineOffset; true')
    await pause(500)
    console.log('Viewport', await js('[document.querySelector("canvas").offsetWidth, devicePixelRatio]'))
    if (recording) await js('(' + recordPet.toString() + ')()')
    await sample('idle', 3000)
    for (const direction of [-1, 1]) {
      const x = win.getBounds().x
      Math.random = () => direction < 0 ? 0 : 0.99
      await trigger(0.9)
      await until(walking, 'start walk')
      await sample(direction < 0 ? 'left' : 'right', 1000)
      await until(async () => !await walking(), 'walk finishes')
      await until(() => direction * (win.getBounds().x - x) > 0, 'window follows feet')
      await pause(300)
    }
    await trigger(0.1)
    await until(async () => (await inspect()).animation === 'Interact', 'autonomous interaction')
    await sample('interact', 1500)
    await until(async () => (await inspect()).animation === 'Idle', 'return to idle')
    // Exercise the existing focus badge separately from actual timer scheduling.
    win.webContents.send('pet:timer', { phase:'focus', preferences:{badge:true}, running:true, label:'专注', time:'25:00' })
    await until(() => js('document.getElementById("closure-timer")?.offsetHeight > 0'), 'focus badge')
    await sample('focus', 1200)
    await trigger(0.9)
    await until(walking, 'walk before interruption')
    await pause(450)
    // Feedback expiry is computed by the main process on the real clock.
    await js('Date.now = window.baselineClock; Math.random = window.baselineRandom; true')
    const start = performance.now()
    await signal('approval')
    await until(async () => (await inspect()).animation === 'Special_A', 'approval interrupts walk')
    assert.equal(await walking(), false)
    console.log('Approval observed after', Math.round(performance.now() - start), 'ms (50 ms polling)')
    await sample('approval', 1500)
    await signal('interrupted')
    await until(async () => (await inspect()).animation === 'Sad_Begin', 'interruption')
    await until(async () => (await inspect()).animation === 'Idle', 'interruption finishes')
    if (recording) {
      await pause(500)
      const video = await js('window.finishRecording()')
      assert.ok(video.length > 0)
      await writeFile(new URL('../build/baseline-' + mode + '.webm', import.meta.url), video)
    }
  } finally {
    screen.getCursorScreenPoint = cursor
    Math.random = random
    await js('Date.now = window.baselineClock; Math.random = window.baselineRandom; true')
  }
}

export async function measure({win,js,mode,recording},name,ms) {
  if (recording) return pause(ms)
  const renderer = () => app.getAppMetrics().find(p => p.pid === win.webContents.getOSProcessId())
  const start = renderer().cpu.cumulativeCPUUsage
  const result = await js(`new Promise(resolve => {
    const start = performance.now(), gaps = []
    let previous, frames = window.__closurePet.frames
    function tick(now) {
      const current = window.__closurePet.frames
      if (current !== frames) {
        if (previous !== undefined) gaps.push(now - previous)
        frames = current
        previous = now
      }
      if (now - start < ${ms}) return requestAnimationFrame(tick)
      gaps.sort((a,b) => a-b)
      resolve({ elapsed: Math.round(now-start), intervals: gaps.length,
        p50: gaps[Math.floor(gaps.length/2)], p95: gaps[Math.floor(gaps.length*0.95)] })
    }
    requestAnimationFrame(tick)
  })`)
  assert.ok(result.intervals > 0, name + ' must render')
  const { cpu, memory } = renderer()
  console.log(mode, name, JSON.stringify({ ...result, p50: +result.p50.toFixed(1), p95: +result.p95.toFixed(1),
    cpuMs: Math.round((cpu.cumulativeCPUUsage - start) * 1000), workingSetMiB: Math.round(memory.workingSetSize / 1024) }))
}
