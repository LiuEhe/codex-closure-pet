// 原版 Spine 3.8 渲染、像素气泡与交互。Electron 负责窗口和事件。
(function () {
  var api = window.closurePet
  var phase = 'boot'
  var displayLeft = false
  var pointer = null
  var lastHit = false
  var latestView = { activity: 'IDLE' }
  var MODEL = 'ac_s_closur_spine'
  var CANVAS_W = 300
  // 取景框：不是骨架自带的 authoring viewport（425.32×333.22），
  // 而是「所有动画真实顶点范围的并集」（tools/measure-bounds.mjs 实测）：
  // Happy 抬手时高度到 373.4，比作者视口高出 40，用视口取景会被裁掉。
  var FRAME = { x: -229.1, y: -10.6, w: 443.6, h: 373.4 }
  var FRAMING = 1.04
  var gestures, walk, pose
  var gaze, touch, zones, particles, face, crown
  var environment = { period:'off', idleFps:30 }
  var sleep, closedEyes, eyeTrack, wokeByClick = false
  var SIZE_MIN = 0.6
  var SIZE_MAX = 2.0
  // Interact 前后段的分界（秒）：2.10s = 30fps 第 63 帧，动作回正的中心点。
  // 一次取点后固定下来，不再放进设置面板（要调就改这里，或用 tools/scrub-server.mjs 重新取点）。
  var INTERACT_SPLIT = 2.10
  // 从 Interact 回到 Idle 的混合时长（秒）：短到看不出叠影，又能消掉硬切的顿感
  var INTERACT_MIX = 0.18
  var log = function () { try { console.info.apply(console, ['[closure-pet]'].concat([].slice.call(arguments))) } catch (e) {} }
  var warn = function () { try { console.warn.apply(console, ['[closure-pet]'].concat([].slice.call(arguments))) } catch (e) {} }

  // ————————————————————— 设置 —————————————————————
  var settings = { mirror: 'auto', size: 1, bubble: true, opacity: 1, sound: true, volume: 0.7 }

  // ————————————————————— DOM —————————————————————
  var host = document.createElement('div')
  host.id = 'closure-pet'
  host.style.cssText = [
    'position:fixed', 'left:0', 'top:0',
    'z-index:2147482000', 'pointer-events:none',
    'user-select:none', 'opacity:0', 'will-change:transform',
    'transition:opacity .35s ease',
  ].join(';')

  var canvas = document.createElement('canvas')
  canvas.style.cssText = 'display:block;width:100%;height:100%;transition:transform .28s ease'
  host.appendChild(canvas)

  var note = document.createElement('div')
  note.style.cssText = 'display:none;font:11px/1.4 ui-sans-serif,system-ui,"Microsoft YaHei",sans-serif;color:#ff8f8f;text-align:center;max-width:280px'
  host.appendChild(note)

  function mount() {
    if (!document.body || document.getElementById('closure-pet')) return
    document.body.appendChild(host)
  }
  if (document.body) mount()
  else document.addEventListener('DOMContentLoaded', mount, { once: true })

  function fail(text) {
    phase = 'failed'
    api.fault('assets')
    note.textContent = text
    note.style.display = 'block'
    host.style.opacity = '1'
    warn(text)
  }

  var pet = {
    skeleton: null, state: null, renderer: null, gl: null, camera: null,
    raf: 0, lastTime: 0, current: null, segment: null, frames: 0,
    interactDuration: 0,
    flipped: false,
    pos: null,
  }

  // ————————————————————— 尺寸 / 相机 —————————————————————
  function layout() {
    if (!pet.skeleton) return
    var dpr = Math.min(window.devicePixelRatio || 1, 2)
    var cssW = drag ? host.offsetWidth : Math.max(1, Math.min(Math.round(CANVAS_W * settings.size), window.innerWidth - 12,
      Math.floor((window.innerHeight - 80) * FRAME.w / FRAME.h)))
    var cssH = Math.round(cssW * (FRAME.h / FRAME.w))
    host.style.width = cssW + 'px'
    host.style.height = cssH + 'px'
    var pixelWidth = Math.round(cssW * dpr)
    var pixelHeight = Math.round(cssH * dpr)
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight

    var cw = canvas.width
    var ch = canvas.height
    if (pet.mode === 'canvas') {
      // 2D 降级：世界坐标 (x, y) → 画布像素，Y 轴翻转
      var cscale = Math.max(cw / (FRAME.w * FRAMING), ch / (FRAME.h * FRAMING))
      var fcx = FRAME.x + FRAME.w / 2
      var fcy = FRAME.y + FRAME.h / 2
      pet.canvasScale = cscale
      pet.canvasTx = cw / 2 - fcx * cscale
      pet.canvasTy = ch / 2 + fcy * cscale
      if (!drag) applyPosition()
      return
    }
    // ⚠️ Spine 3.8 的 OrthoCamera.zoom 是**乘**在正交边界上的：
    //     projection = ortho(zoom * -vw/2, zoom * vw/2, zoom * -vh/2, zoom * vh/2)
    //   ⇒ 可见世界宽度 = zoom * 画布宽度。所以要"装下 FRAME 这个世界尺寸"，
    //     zoom 必须是 (目标世界尺寸 / 画布尺寸)，取两轴中较大的那个。
    var zoom = Math.max((FRAME.w * FRAMING) / cw, (FRAME.h * FRAMING) / ch)
    var cam = pet.camera
    cam.setViewport(cw, ch)
    cam.zoom = zoom
    cam.position.x = FRAME.x + FRAME.w / 2
    cam.position.y = FRAME.y + FRAME.h / 2
    pet.gl.viewport(0, 0, cw, ch)
    pet.gl.clearColor(0, 0, 0, 0)
    if (!drag) applyPosition()
  }

  // ————————————————————— 位置 / 吸附 / 翻转 —————————————————————
  function size() {
    return { w: host.offsetWidth || 0, h: host.offsetHeight || 0 }
  }

  function applyPosition() {
    pet.pos = {
      x: Math.round((window.innerWidth - host.offsetWidth) / 2),
      y: Math.max(0, window.innerHeight - host.offsetHeight - 6)
    }
    host.style.left = pet.pos.x + 'px'
    host.style.top = pet.pos.y + 'px'
    if (bubbleShown) refreshBubble()
    drawTimer()
  }

  function setFlipped(next) {
    var value = !!next
    if (pet.flipped === value) return
    pet.flipped = value
    canvas.style.transform = value ? 'scaleX(-1)' : ''
  }

  function applyOpacity() {
    canvas.style.opacity = String(settings.opacity)
  }

  function hideBubble() {
    bubbleShown = false
    clearTimeout(bubbleHideTimer)
    drawTimer()
    if (bubbleEl) {
      try {
        bubbleEl.getAnimations().forEach(function (a) { a.cancel() })
      } catch (err) {}
      bubbleEl.style.opacity = '0'
    }
  }

  // 镜像设置：auto = 贴左缘朝内翻转；always / never = 固定
  function resolveFlip() {
    if (drag) return
    setFlipped(settings.mirror === 'always' || (settings.mirror === 'auto' && displayLeft))
  }

  // ————————————————————— 命中测试（alpha 采样）—————————————————————
  // 不能用 spine.SkeletonBounds：它只认手工绘制的 BoundingBoxAttachment，
  // 方舟模型一个都没有 ⇒ 永远判定未命中。
  function hitTest(clientX, clientY) {
    if (!pet.skeleton) return false
    var pixel = gestures.canvasPixel(clientX, clientY, canvas.getBoundingClientRect(), canvas.width, canvas.height, pet.flipped)
    if (!pixel) return false
    if (pet.mode === 'canvas') {
      // 2D 降级：直接读像素 alpha
      try {
        var data = pet.ctx.getImageData(pixel.x, pixel.y, 1, 1).data
        return data[3] > 24
      } catch (err) {
        return true // 读不到像素时退化成"整块可点"
      }
    }
    if (!pet.gl) return false
    var gl = pet.gl
    var win = 5
    var half = 2
    var x0 = Math.max(0, Math.min(canvas.width - win, pixel.x - half))
    var y0 = Math.max(0, Math.min(canvas.height - win, canvas.height - pixel.y - half - 1))
    var buf = new Uint8Array(win * win * 4)
    try { gl.readPixels(x0, y0, win, win, gl.RGBA, gl.UNSIGNED_BYTE, buf) } catch (err) { return false }
    for (var i = 3; i < buf.length; i += 4) if (buf[i] > 24) return true
    return false
  }

  // ————————————————————— 播放（分层）—————————————————————
  // overlay（一次性覆盖） > work（思考/输出） > base（Idle / Sad_Idle）
  var layers = { base: 'Idle', work: null, overlay: null }

  function desiredName() {
    return layers.overlay || layers.work || layers.base
  }

  function playLoop(name, force) {
    if (!pet.state) return
    if (pet.current === name && !force) return
    pet.current = name
    pet.segment = null
    pet.pingpong = null
    pet.state.setAnimation(0, name, true)
  }

  // 循环区间：某些动画整段首尾接不上，只取中间一段做循环（由 tools/loop-finder 取点）
  //   from/to 单位秒；null 表示"整套循环"。
  var LOOP_RANGES = {
    // 思考：1.59s 是一次点头的起点，2.10s 是这次点头的收束点。
    // 乒乓只在这 0.51s 内来回，等于把"点一下头"做成无缝循环。
    Special_B: { from: 1.59, to: 2.10 },
  }
  // 循环模式：'wrap'（到 to 回卷到 from）或 'pingpong'（正放完倒放回来）。
  // Special_B 的背景飞行物轨迹首尾对不上（接缝差 4.16%），任何子区间都会有跳变，
  // 所以改成乒乓：位置连续、没有接缝，代价是速度方向每 2.67s 反转一次。
  var LOOP_MODES = {
    Special_B: 'thinkcycle',
  }
  // 思考循环：先正放到 from（点头起点），在 [from,to] 内乒乓一段随机时长，
  // 再顺势播到结尾，然后从 0 重新开始下一轮。
  var THINK_NOD_MIN_MS = 1200
  var THINK_NOD_MAX_MS = 3200

  function startAnimation(name) {
    if (name !== 'Special_B') pet.think = null
    if (name === 'Talk') return playTalkOnce()
    var mode = LOOP_MODES[name]
    if (mode === 'thinkcycle') return startThinking()
    if (mode === 'pingpong') return playPingPong(name)
    return playLoop(name, true)
  }

  // 思考循环：intro(0→from) → nod(from↔to 随机时长) → outro(→dur) → 回到 intro
  function startThinking() {
    if (!pet.state) return
    playLoop('Special_B', true)
    var entry = pet.state.getCurrent(0)
    if (!entry || !entry.animation) return
    var dur = entry.animation.duration
    var r = LOOP_RANGES.Special_B || { from: 0, to: dur }
    var from = Math.min(Math.max(0, r.from), dur - 0.12)
    var to = Math.min(Math.max(from + 0.05, r.to), dur - 0.002)
    entry.timeScale = 0
    entry.trackTime = 0
    entry.animationLast = 0
    pet.pingpong = null
    pet.think = { stage: 'intro', phase: 0, dir: 1, from: from, to: to, dur: dur, nodUntil: 0 }
    log('think cycle', from.toFixed(2) + '–' + to.toFixed(2), '/ dur', dur.toFixed(2))
  }

  // 乒乓循环：entry.timeScale = 0，由 frame() 手动推进相位，到端点反向。
  // 不用负 timeScale —— 3.8 的 getAnimationTime() 对负值取模会出界。
  // 支持区间：只在 [from, to] 内来回（区间为空时用整段）。
  function playPingPong(name) {
    if (!pet.state) return
    playLoop(name, true)
    var entry = pet.state.getCurrent(0)
    if (!entry || !entry.animation) return
    var dur = Math.max(0.05, entry.animation.duration - 0.002)
    var r = LOOP_RANGES[name]
    var from = r && r.from >= 0 && r.from < dur ? r.from : 0
    var to = r && r.to > from + 0.05 && r.to <= dur ? r.to : dur
    entry.timeScale = 0
    entry.trackTime = from
    entry.animationLast = from
    pet.pingpong = { name: name, from: from, to: to, phase: from, dir: 1 }
    log('pingpong ->', name, from.toFixed(2) + '–' + to.toFixed(2) + 's')
  }

  function syncAnimation(force) {
    if (!pet.state) return
    var want = desiredName()
    if (!force && pet.current === want) return
    startAnimation(want)
  }

  // Talk 是"表演型"动画：播完一遍再从头播，不在最后一帧硬接第一帧。
  function playTalkOnce() {
    if (!pet.state) return null
    pet.current = 'Talk'
    pet.segment = null
    pet.pingpong = null
    var entry = pet.state.setAnimation(0, 'Talk', false)
    if (!entry) return null
    entry.listener = {
      complete: function (trackEntry) {
        if (trackEntry && trackEntry.animation && trackEntry.animation.name !== 'Talk') return
        if (layers.work === 'Talk') { playTalkOnce(); return } // 还在输出 → 再完整播一遍
        syncAnimation(true)
      },
    }
    return entry
  }

  // Interact 前后两段：切点由常量 INTERACT_SPLIT 决定（2.10s = 第 63 帧，动作回正处）
  function segmentRange(index) {
    var d = pet.interactDuration || 5.93
    var cut = Math.min(Math.max(0.4, INTERACT_SPLIT), d - 0.4)
    if (index === 0) return { from: 0, to: cut }
    return { from: cut, to: d }
  }

  function playSegment(autonomous) {
    if (!pet.state) return null
    if (!autonomous) audioEnsure()
    // 用户点击是显式意图：允许打断 Talk
    if (!autonomous) playSound('click')
    var index = Math.random() < 0.5 ? 0 : 1
    var range = segmentRange(index)
    pet.current = 'Interact'
    pet.pingpong = null
    layers.overlay = 'Interact'
    var entry = pet.state.setAnimation(0, 'Interact', false)
    if (!entry) { layers.overlay = null; syncAnimation(true); return null }
    entry.trackTime = range.from
    entry.animationLast = range.from
    pet.segment = { entry: entry, to: range.to, index: index, autonomous: !!autonomous }
    log('segment', index === 0 ? 'A' : 'B', range.from.toFixed(2) + '-' + range.to.toFixed(2) + 's')
    return entry
  }

  // 一次性覆盖动画（Happy / Sad_Begin / Special_A …）
  function playOverlay(name) {
    if (!pet.state) return null
    layers.overlay = name
    pet.current = name
    pet.pingpong = null
    var entry = pet.state.setAnimation(0, name, false)
    if (!entry) {
      layers.overlay = null
      syncAnimation(true)
      return null
    }
    entry.listener = {
      complete: function (trackEntry) {
        if (trackEntry && trackEntry.animation && trackEntry.animation.name !== name) return
        if (layers.overlay !== name) return
        noticeAnimation = false
        layers.overlay = null
        syncAnimation(true)
      },
    }
    log('overlay ->', name)
    return entry
  }

  function endSegment() {
    pet.segment = null
    noticeAnimation = false
    if (layers.overlay === 'Interact') layers.overlay = null
    syncAnimation(true)
  }

  // 性能：空闲（只有基础层循环）时降到 30fps，有交互/工作动画时保持 60fps。
  var FPS_ACTIVE = 60
  var frameAcc = 0

  function isIdleNow() {
    return !motion && !layers.overlay && !layers.work && !pet.segment && !pet.pingpong && !drag && !touch.active && !particles.count &&
      (!sleep.active || sleep.asleep)
  }

  function targetFps() {
    if (document.hidden || environment.hidden) return 0
    return isIdleNow() ? sleep.asleep ? 15 : environment.idleFps : FPS_ACTIVE
  }

  function releaseEyes() {
    if (!eyeTrack) return
    pet.state.setEmptyAnimation(1, 0)
    eyeTrack = null
  }
  function interruptSleep() {
    sleep.reset()
    releaseEyes()
  }
  function updateSleep(dt) {
    if (!quietIdle() || prankUntil || touch.active || particles.count || drag?.moved) {
      if (sleep.active) interruptSleep()
      return
    }
    sleep.advance(dt, environment.nap && !wokeByClick && !drag && !bubbleShown)
    if (!sleep.depth) return releaseEyes()
    if (!eyeTrack) {
      gaze.reset()
      eyeTrack = pet.state.setAnimationWith(1, closedEyes, false)
      eyeTrack.timeScale = 0
    }
    eyeTrack.trackTime = sleep.eyes
  }

  function modelPoint(point) {
    var x = (point.x - pet.pos.x) / host.offsetWidth - 0.5
    var y = (point.y - pet.pos.y) / host.offsetHeight - 0.5
    var scale = pet.mode === 'canvas' ? pet.canvasScale : 1 / pet.camera.zoom
    return {
      x: FRAME.x + FRAME.w / 2 + (pet.flipped ? -x : x) * canvas.width / scale,
      y: FRAME.y + FRAME.h / 2 - y * canvas.height / scale,
    }
  }
  function zoneAt(x, y) {
    return zones.zone(modelPoint({x:x,y:y}), face, crown)
  }
  function resetReaction() {
    if (!touch) return
    touch.reset()
    gaze.reset()
    particles.clear()
  }
  function quietIdle() {
    return !panelOpen && !document.hidden && !motion && !tasks.count && latestView.activity === 'IDLE' &&
      !layers.overlay && !layers.work && !deferredFeedback && pet.current === 'Idle' &&
      !(bubbleShown && ['notice','quota','codex'].includes(bubbleOwner))
  }
  function react(kind, x, y, dx) {
    touch.begin(kind, pet.flipped ? -dx : dx)
    if (settings.particles) particles.emit(x, y, settings.size, kind !== 'face', profile.effect)
  }

  function advancePose(dt) {
    renderFeedback()
    idleActions()
    // Restore unkeyed targets before applying Spine. Offsets never accumulate.
    pose.restore()
    if (prankUntil && (!quietIdle() || drag || (timerView?.running && timerView.phase === 'focus'))) stopPrank()
    updateSleep(dt)
    pet.state.update(sleep.active ? dt * sleep.speed : dt)
    // 思考循环：手动推相位（entry.timeScale 已置 0，update 不会自己走）
    if (pet.think && pet.current === 'Special_B') {
      var th = pet.think
      if (th.stage === 'intro') {
        th.phase += dt
        if (th.phase >= th.from) {
          th.phase = th.from
          th.stage = 'nod'
          th.dir = 1
          th.nodUntil = Date.now() + THINK_NOD_MIN_MS + Math.random() * (THINK_NOD_MAX_MS - THINK_NOD_MIN_MS)
        }
      } else if (th.stage === 'nod') {
        th.phase += dt * th.dir
        if (th.phase >= th.to) { th.phase = th.to; th.dir = -1 }
        else if (th.phase <= th.from) { th.phase = th.from; th.dir = 1 }
        if (Date.now() >= th.nodUntil) th.stage = 'outro'
      } else {
        th.phase += dt
        if (th.phase >= th.dur) { th.stage = 'intro'; th.phase = 0; th.dir = 1 }
      }
      var thEntry = pet.state.getCurrent(0)
      if (thEntry) thEntry.trackTime = Math.min(th.phase, th.dur - 0.002)
    }

    // 乒乓：手动推相位（entry.timeScale 已置 0，update 不会自己走）
    if (pet.pingpong && pet.current === pet.pingpong.name) {
      var pp = pet.pingpong
      pp.phase += dt * pp.dir
      if (pp.phase >= pp.to) { pp.phase = pp.to; pp.dir = -1 }
      else if (pp.phase <= pp.from) { pp.phase = pp.from; pp.dir = 1 }
      var ppEntry = pet.state.getCurrent(0)
      if (ppEntry) ppEntry.trackTime = pp.phase
    }
    pet.state.apply(pet.skeleton)
    stepPose(dt)
    if (sleep.active) sleep.apply(pose)
    else if (quietIdle() && !prankUntil) {
      if (settings.gaze && (pointer || gaze.x || gaze.y || gaze.tilt)) {
        gaze.apply(dt, pose, face, pointer && !drag && pet.pos ? modelPoint(pointer) : null)
      }
      touch.apply(dt, pose)
    } else if (celebrating && noticeAnimation && (layers.overlay === 'Happy' || layers.overlay === 'Interact')) { gaze.reset(); touch.reset() }
    else { celebrating = false; resetReaction() }
    pet.skeleton.updateWorldTransform()
    particles.draw(dt, settings.opacity)

    if (pet.segment && pet.segment.entry.trackTime >= pet.segment.to) endSegment()

    // 循环区间（wrap 模式）：到 to 就回卷到 from（保持相位，不重新 setAnimation）
    // 乒乓模式下由上面的相位逻辑接管，这里必须跳过，否则会在端点被强行拉回起点。
    var loopMode = LOOP_MODES[pet.current]
    var range = LOOP_RANGES[pet.current]
    if ((!loopMode || loopMode === 'wrap') && range && range.to > range.from + 0.05) {
      var cur = pet.state.getCurrent(0)
      if (cur && cur.trackTime >= range.to) {
        var span = range.to - range.from
        cur.trackTime = range.from + ((cur.trackTime - range.to) % span)
      }
    }
  }

  function frame(now) {
    if (environment.hidden || document.hidden) return stop()
    pet.raf = requestAnimationFrame(frame)
    if (!pet.lastTime) pet.lastTime = now
    var dt = Math.min((now - pet.lastTime) / 1000, 1 / 30)
    pet.lastTime = now

    // Independently throttle drawing, retaining elapsed time for the pose.
    frameAcc += dt
    var step = 1 / targetFps()
    if (frameAcc < step - 0.002) return
    dt = frameAcc
    frameAcc = 0
    updateHit()

    advancePose(dt)

    if (pet.mode === 'canvas') {
      // 2D 降级渲染
      var ctx2 = pet.ctx
      ctx2.setTransform(1, 0, 0, 1, 0, 0)
      ctx2.clearRect(0, 0, canvas.width, canvas.height)
      ctx2.setTransform(pet.canvasScale, 0, 0, -pet.canvasScale, pet.canvasTx, pet.canvasTy)
      ctx2.imageSmoothingEnabled = true
      try { pet.renderer.draw(pet.skeleton) } catch (err) { /* 单帧绘制失败不影响循环 */ }
      pet.frames++
      return
    }

    var gl = pet.gl
    gl.clear(gl.COLOR_BUFFER_BIT)
    pet.renderer.begin()
    pet.renderer.drawSkeleton(pet.skeleton, false)
    pet.renderer.end()
    pet.frames++
  }

  function start() {
    if (!environment.hidden && !document.hidden && !pet.raf) pet.raf = requestAnimationFrame(frame)
    host.style.opacity = '1'
    phase = 'running'
  }

  function stop() {
    if (pet.raf) cancelAnimationFrame(pet.raf)
    pet.raf = 0
    pet.lastTime = 0
  }

  // Movement follows the same phase as the feet. Each planted foot holds its
  // screen-space contact point as the window advances underneath the rig.
  var panelOpen = false
  var motion = null
  var motionEpoch = 0
  var nextIdle = 0
  function slowdown() { return environment.period === 'night' ? 4 : environment.period === 'late' ? 2 : 1 }
  function scheduleIdle() { nextIdle = Date.now() + (60000 + Math.random() * 120000) * slowdown() / settings.activityRate }
  function nearPet() {
    if (!pointer || !pet.pos) return false
    var rect = canvas.getBoundingClientRect()
    return pointer.x >= rect.left - 10 && pointer.x <= rect.right + 10 &&
      pointer.y >= rect.top - 10 && pointer.y <= rect.bottom + 10
  }
  function cancelMotion() {
    motionEpoch++
    if (motion) {
      api.step(motion.id, -1)
      motion = null
      resolveFlip()
    }
    if (pet.segment?.autonomous) endSegment()
    scheduleIdle()
  }
  function blocked() {
    return environment.hidden || environment.paused || environment.away || environment.nap || sleep.active ||
      prankUntil || document.hidden || panelOpen || drag || nearPet() || tasks.count || latestView.activity !== 'IDLE' ||
      deferredFeedback || (layers.overlay && !pet.segment?.autonomous)
  }
  async function wander() {
    scheduleIdle()
    if (!settings.walk && !settings.interact) return
    if (settings.interact && (!settings.walk || Math.random() < 0.42)) {
      playSegment(true)
      return
    }
    var epoch = ++motionEpoch
    var route = await api.walk().catch(function () { return null })
    if (!route || epoch !== motionEpoch || blocked() || !settings.walk) return
    var scale = host.offsetWidth / (FRAME.w * FRAMING)
    var flip = settings.mirror === 'auto' ? route.distance > 0 : pet.flipped
    var turning = flip !== pet.flipped
    setFlipped(flip)
    motion = { id: route.id, ...walk.planWalk(route.distance, scale, flip, turning) }
  }
  function stepPose(dt) {
    if (!motion) return
    motion.time += dt
    var progress = walk.walkPose(motion, pose)
    if (progress === null) return
    api.step(motion.id, progress)
    if (progress === 1) { motion = null; scheduleIdle() }
  }

  var alertQueue = []
  var visibleQuota
  var dialogue
  var quotaPhrase = ''
  function quotaMessage(alert) {
    var facts = alert.recovery ? alert.text.replace('，周额度', '，\n周额度') : alert.text
    return facts + '\n' + quotaPhrase
  }
  var talkingSince = 0
  function updateAlerts(alerts) {
    if (!settings.bubble || !settings.quotaAlerts) alerts = []
    alertQueue = alerts.filter(function (alert) {
      return alert.notify || alertQueue.some(function (pending) { return pending.duration === alert.duration })
    })
    if (bubbleShown && bubbleOwner === 'quota') {
      var current = alerts.find(function (alert) { return alert.duration === visibleQuota.duration })
      if (!current || current.notify || (current.remaining && alertQueue[0]?.remaining === 0)) hideBubble()
      else {
        visibleQuota = current
        bubbleEventText = quotaMessage(current)
        refreshBubble()
      }
    }
  }
  function showQuotaAlert() {
    if (bubbleShown && bubbleOwner === 'quota' && visibleQuota.expiresAt <= Date.now()) hideBubble()
    if (!alertQueue.length || (bubbleShown && bubbleOwner !== 'info' && bubbleOwner !== 'chat') ||
        document.hidden || drag || deferredFeedback ||
        latestView.activity === 'WAITING_APPROVAL') return
    // Leave room for the short reply immediately before completion feedback.
    if (latestView.activity === 'TALKING' && Date.now() - talkingSince < 1600) return
    while (alertQueue.length) {
      var alert = alertQueue.shift()
      if (alert.expiresAt <= Date.now()) continue
      visibleQuota = alert
      var phrase = dialogue.choose(alert.recovery ? 'restored' : alert.remaining === 0 ? 'empty'
        : alert.remaining <= 10 ? 'urgent' : 'low')
      quotaPhrase = phrase.text
      showBubble(quotaMessage(alert), 5200, 'quota', phrase.id)
      return
    }
  }
  var nextChat = 0
  var profile
  var prankUntil = 0, smile
  function stopPrank() {
    prankUntil = 0
    pet.state.setEmptyAnimation(1, 0)
    if (bubbleShown && bubbleOwner === 'chat') hideBubble()
  }
  function pricePrank(until) {
    if (environment.quiet || sleep.active) return
    if (!until) {
      if (!prankUntil) return
      stopPrank()
      if (quietIdle() && !drag && !(timerView?.running && timerView.phase === 'focus')) {
        showBubble('骗你的啦', 3600, 'chat')
        playOverlay('Happy')
        noticeAnimation = true
      }
      return
    }
    cancelMotion()
    if (!quietIdle() || drag || until <= Date.now()) return
    resetReaction()
    // Hold Happy's natural closed-eye smile without looping the jump.
    var expression = pet.state.setAnimationWith(1, smile, false)
    expression.trackTime = 0.4
    expression.timeScale = 0
    prankUntil = until
    showBubble('嘿嘿，全部涨价 30%！', until - Date.now(), 'chat')
  }
  function say(scene) {
    var line = dialogue.choose(scene)
    return {id:line.id, text:line.text.replace(/^博士(?=[，！？、的])/, function () { return profile.name })}
  }
  var lastGreeting = ''
  function scheduleChat() { nextChat = performance.now() + (15 + Math.random() * 15) * 60000 * slowdown() / settings.chatRate }
  function canChat() {
    return settings.bubble && !environment.quiet && !blocked() && !bubbleShown && !motion && !pet.segment &&
      !(timerView?.running && timerView.phase === 'focus')
  }
  function greeting(date) {
    if (environment.period === 'off') return dialogue.greeting(date)
    return environment.period === 'late' ? 'night' : environment.period
  }
  function idleChat() {
    var now = performance.now()
    if (now < nextChat) return
    scheduleChat()
    if (!canChat()) return
    var date = new Date()
    var day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2,'0')).join('-')
    if (profile.birthday === day.slice(5) && profile.greeted !== day) {
      showBubble(profile.name + '，生日快乐！采购部今天给你留了块蛋糕。', 5200, 'chat')
      profile.greeted = day
      api.greeted()
      return
    }
    var hello = greeting(date)
    var key = date.toDateString() + hello
    var scene = lastGreeting !== key ? dialogue.specialDay(date) || hello
      : Math.random() < 0.15 ? 'stretch' : Math.random() < 0.3 ? 'shop' : 'idle'
    var repeat = lastGreeting === key
    lastGreeting = key
    if (repeat && environment.period === 'afternoon' && Math.random() < 0.2) {
      showBubble(profile.name + '，下午茶到啦！最后一块饼干归你。', 5200, 'chat')
    } else if (repeat && profile.level >= 3 && Math.random() < 0.2) {
      showBubble(profile.name + '，熟客的零件我都留好啦。', 5200, 'chat')
    } else if (!repeat && !dialogue.specialDay(date) && profile.level >= 2 && Math.random() < 0.2) {
      showBubble(profile.name + '，你的专属工位已经准备好了！', 5200, 'chat')
    } else showBubble(say(scene), 5200, 'chat')
  }
  function idleActions() {
    showQuotaAlert()
    idleChat()
    if (blocked()) {
      if (motion || pet.segment?.autonomous) cancelMotion()
      return
    }
    if (!motion && !pet.segment && !bubbleShown && Date.now() >= nextIdle) void wander()
  }

  // 主进程采样桌面鼠标坐标。窗口穿透时也能在鼠标进入角色像素时恢复命中。
  function updateHit(local) {
    var p = local || pointer
    var hit = !environment.passthrough && !environment.hidden && !!(drag || (p && hitTest(p.x, p.y)))
    if (hit === lastHit) return
    lastHit = hit
    api.hit(hit)
  }

  var clicks = 0
  var lastClick = 0
  var drag = null
  function beginStroke() {
    if (!drag || drag.stroke || !settings.stroke || !quietIdle() || !zones.canStroke(drag, performance.now())) return
    drag.stroke = true
    clicks = 0
    api.drag('stroke')
  }
  function releasePress() {
    var press = drag
    clearTimeout(press.captureTimer)
    clearTimeout(press.holdTimer)
    drag = null
    if (document.body.hasPointerCapture(press.id)) document.body.releasePointerCapture(press.id)
    return press
  }
  window.addEventListener('pointerdown', function (event) {
    if (phase !== 'running' || event.button !== 0 || drag || environment.passthrough || environment.hidden) return
    if (!hitTest(event.clientX, event.clientY)) return
    event.preventDefault()
    cancelMotion()
    var waking = sleep.active
    if (waking) wokeByClick = true
    var area = !waking && settings.stroke && quietIdle() ? zoneAt(event.clientX, event.clientY) : 'body'
    drag = { id: event.pointerId, interactionId:crypto.randomUUID(), x: event.screenX, y: event.screenY, moved: false,
      waking: waking, zone: area, since: performance.now(), lastX: event.clientX, lastPulse: -Infinity }
    if (area === 'head') drag.holdTimer = setTimeout(beginStroke, 350)
    document.body.setPointerCapture(event.pointerId)
    api.drag('start', { x: event.clientX, y: event.clientY })
  })

  window.addEventListener('pointermove', function (event) {
    if (!drag || event.pointerId !== drag.id) {
      updateHit({ x: event.clientX, y: event.clientY })
      return
    }
    beginStroke()
    if (drag.stroke) {
      var dx = event.clientX - drag.lastX
      var now = performance.now()
      if (quietIdle() && Math.abs(dx) >= 4 * settings.size && now - drag.lastPulse >= 260 &&
          zoneAt(event.clientX, event.clientY) === 'head' && hitTest(event.clientX, event.clientY)) {
        drag.lastX = event.clientX
        drag.lastPulse = now
        react('stroke', event.clientX, event.clientY, dx)
      }
      return
    }
    drag.moved = gestures.isDragging(drag, event.screenX, event.screenY)
    if (drag.moved) api.drag('move')
  })

  function cancelDrag() {
    if (!drag) return
    clicks = 0
    releasePress()
    api.drag('cancel')
    resetReaction()
    lastHit = false
    resumeAfterDrag()
    updateHit()
  }

  function resumeAfterDrag() {
    layout()
    resolveFlip()
    applyView(latestView)
  }

  window.addEventListener('pointerup', function (event) {
    if (!drag || event.pointerId !== drag.id) return
    beginStroke()
    var press = releasePress()
    api.drag('end')
    // main 清除 hit 状态后重新同步，避免停在刚松开的角色上时被穿透。
    lastHit = false
    updateHit({ x: event.clientX, y: event.clientY })
    if (press.stroke && Number.isFinite(press.lastPulse) && quietIdle()) {
      api.touched('stroke', press.interactionId)
      if (profile.level >= 4 && !bubbleShown && Math.random() < 0.15) {
        showBubble('嘘，给你开通了采购部的秘密频道。', 4000, 'chat')
      }
    }
    if (press.waking || press.stroke || press.moved || panelOpen || (bubbleShown && ['notice','quota','codex'].includes(bubbleOwner))) {
      clicks = 0
    } else if (tasks.count || latestView.activity !== 'IDLE') {
      clicks = 0
      showBubble(taskSummary() || activityLabels[latestView.activity], 5200)
    } else {
      api.touched('tap', press.interactionId)
      if (press.zone !== 'body' && quietIdle()) {
        react(press.zone, event.clientX, event.clientY, event.clientX - innerWidth / 2)
        playSound('click')
      } else if (!pet.segment) playSegment()
      var now = performance.now()
      clicks = gestures.nextClick(clicks, lastClick, now)
      lastClick = now
      var scene = clicks === 1 && Math.random() < 0.25 ? dialogue.greeting(new Date()) : dialogue.clickScene(clicks)
      showBubble(say(scene), 5200)
    }
    resumeAfterDrag()
  })
  window.addEventListener('pointercancel', cancelDrag)
  window.addEventListener('lostpointercapture', function (event) {
    if (!drag || event.pointerId !== drag.id) return
    // Windows can deliver capture loss just before the corresponding pointerup.
    clearTimeout(drag.captureTimer)
    drag.captureTimer = setTimeout(cancelDrag, 120)
  })
  window.addEventListener('blur', cancelDrag)
  document.addEventListener('contextmenu', function (event) {
    event.preventDefault()
    if (phase === 'running' && !environment.passthrough && hitTest(event.clientX, event.clientY)) api.openSettings()
  })
  window.addEventListener('resize', function () { layout() })
  function watchDpi() {
    var query = window.matchMedia('(resolution: ' + window.devicePixelRatio + 'dppx)')
    query.addEventListener('change', function () { layout(); watchDpi() }, { once: true })
  }
  watchDpi()
  function visibility() {
    if (phase !== 'running') return
    if (document.hidden || environment.hidden) {
      if (prankUntil) stopPrank()
      if (bubbleOwner === 'chat') hideBubble()
      interruptSleep()
      clicks = 0
      resetReaction()
      cancelMotion()
      cancelDrag()
      lastHit = false
      stop()
    } else if (!pet.raf) {
      scheduleChat()
      scheduleIdle()
      frameAcc = 0
      pet.raf = requestAnimationFrame(frame)
    }
  }
  document.addEventListener('visibilitychange', visibility)


  // ————————————————————— 音效 —————————————————————
  // 音频取自游戏内 autochess 皮肤的 UI 音效（无人声），转成 56k Opus。
  // 浏览器自动播放策略：AudioContext 初始 suspended，首次点击时 resume。
  var SOUND_FILES = ['click', 'fail', 'coin', 'turnfail']
  var audioCtx = null
  var soundBuffers = {}
  var soundLoaded = false

  function audioEnsure() {
    if (!audioCtx) {
      try {
        var Ctor = window.AudioContext || window.webkitAudioContext
        if (Ctor) audioCtx = new Ctor()
      } catch (err) { audioCtx = null }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      try { audioCtx.resume().catch(function () {}) } catch (err) {}
    }
    return audioCtx
  }

  function loadSounds() {
    if (soundLoaded) return
    soundLoaded = true
    var ctx = audioEnsure()
    if (!ctx) return
    SOUND_FILES.forEach(function (name) {
      soundBuffers[name] = null // 占位：加载中
      fetch('/assets/audio/' + name + '.ogg', { cache: 'force-cache' })
        .then(function (r) { return r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))) })
        .then(function (buf) { return ctx.decodeAudioData(buf) })
        .then(function (decoded) { soundBuffers[name] = decoded })
        .catch(function () { delete soundBuffers[name] })
    })
  }

  function playSound(name) {
    if (!settings.sound || environment.muted) return
    if (settings.volume <= 0.01) return
    var ctx = audioEnsure()
    if (!ctx) return
    var buf = soundBuffers[name]
    if (buf === undefined) { loadSounds(); return }
    if (!buf) return // 还在加载
    try {
      var src = ctx.createBufferSource()
      var gain = ctx.createGain()
      src.buffer = buf
      gain.gain.value = Math.min(1, Math.max(0, settings.volume))
      src.connect(gain)
      gain.connect(ctx.destination)
      src.start(0)
    } catch (err) {}
  }

  // ————————————————————— 气泡（像素风）—————————————————————
  // 结构：一个 fixed 容器里放「SVG 背景（像素边框 + 硬阴影）+ 文本层」，
  // 文本用 Ark Pixel 12px 像素字体；整体 pointer-events:none，不挡下面 UI。
  var BUBBLE_FONT = '"ArkPixel12", ui-monospace, monospace'
  // 像素字体是 12px 设计的矢量轮廓：只有按整数倍渲染才严格清晰，
  // 所以用 24px（2×）—— 16px 那种 1.33× 会出现粗细不均。
  var BUBBLE_SIZE = 24
  var BUBBLE_LINE = 28
  var BUBBLE_PAD = 12
  var BUBBLE_HIDE_MS = 5200
  var BUBBLE_CORNER = 6
  var TAIL_W = 14
  var TAIL_H = 10
  var bubbleEl = null
  var bubbleTextEl = null
  var bubbleSvg = null
  var bubbleW = 0
  var bubbleH = 0
  var bubbleHideTimer = 0
  var bubbleEventText = ''
  var bubbleEventUntil = 0
  var bubbleMode = 'info'   // 'event'（事件反馈，过期即收）| 'info'（点击查看，常驻 5.2s）

  function ensureFont() {
    if (document.getElementById('closure-pet-font')) return
    var st = document.createElement('style')
    st.id = 'closure-pet-font'
    st.textContent = '@font-face{font-family:ArkPixel12;src:url("/assets/fonts/ark-pixel-12px-zh_hans.woff2") format("woff2");font-display:block}'
    document.head.appendChild(st)
    // 字体是异步加载的：加载完重排一次，避免用回退字体量错宽度
    try {
      document.fonts.load('12px ArkPixel12').then(function () {
        if (bubbleShown) refreshBubble()
      }).catch(function () {})
    } catch (err) {}
  }

  function ensureBubble() {
    if (bubbleEl) return
    bubbleEl = document.createElement('div')
    bubbleEl.id = 'closure-pet-bubble'
    bubbleEl.style.cssText = [
      'position:fixed', 'left:0', 'top:0', 'z-index:2147481999',
      'pointer-events:none', 'opacity:0',
      'transform-origin:center bottom',
      'filter:none',
    ].join(';')

    bubbleSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    bubbleSvg.setAttribute('shape-rendering', 'crispEdges')
    bubbleSvg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible'
    bubbleEl.appendChild(bubbleSvg)

    bubbleTextEl = document.createElement('div')
    bubbleTextEl.style.cssText = [
      'position:absolute', 'white-space:pre',
      'font-family:' + BUBBLE_FONT,
      'font-size:' + BUBBLE_SIZE + 'px',
      'line-height:' + BUBBLE_LINE + 'px',
      'color:#20232a', 'letter-spacing:0',
      '-webkit-font-smoothing:none', 'font-smooth:never',
      'text-rendering:geometricPrecision',
    ].join(';')
    bubbleEl.appendChild(bubbleTextEl)

    document.body.appendChild(bubbleEl)
  }

  var badge = null
  var timerView = null
  var noticeAnimation = false
  var bubbleOwner = ''
  function drawTimer() {
    if (!pet.pos) return
    if (!timerView || !timerView.preferences.badge || timerView.phase === 'idle' || bubbleShown) {
      if (badge) badge.hidden = true
      return
    }
    ensureFont()
    if (!badge) {
      badge = document.createElement('div')
      badge.id = 'closure-timer'
      badge.style.cssText = 'position:fixed;pointer-events:none;left:50%;transform:translateX(-50%);' +
        'white-space:nowrap;z-index:2147481999;border-radius:7px;border:1px solid currentColor;' +
        'background:#1d1f2af5;box-shadow:0 2px 5px #09091855;padding:5px 10px;font-family:' + BUBBLE_FONT
      document.body.appendChild(badge)
    }
    badge.hidden = false
    badge.style.fontSize = Math.round(14 + 3 * settings.size) + 'px'
    badge.style.color = !timerView.running ? '#c0c2ce' : timerView.phase === 'focus' ? '#b1b4ff' : '#85ebc4'
    badge.textContent = (timerView.running ? timerView.label : '暂停') + '  ' + timerView.time
    badge.style.top = Math.max(5, pet.pos.y - badge.offsetHeight - 5) + 'px'
  }

  function onNotice(n) {
    var busy = latestView.activity === 'WAITING_APPROVAL' || deferredFeedback ||
      (bubbleShown && (bubbleOwner === 'codex' || bubbleOwner === 'notice')) ||
      (layers.overlay && layers.overlay !== 'Interact' && !noticeAnimation)
    if (busy || phase !== 'running' || document.hidden || environment.hidden || environment.silentTimers || !settings.bubble) {
      api.acknowledge(n.id, false)
      return
    }
    cancelMotion()
    if (!layers.overlay && latestView.activity === 'IDLE' && !drag) {
      if (n.happy) playOverlay('Happy')
      else playSegment(true)
      if (pet.segment) pet.segment.autonomous = false
      noticeAnimation = true
    }
    showBubble(n.text, 6000, 'notice', n.title === '定时提醒' ? undefined : n.lineId)
    playSound(n.happy ? 'coin' : 'click')
    api.acknowledge(n.id, true)
  }

  var BUBBLE_MAX_W = 330 // 单行最大宽度（CSS px），超出按字符折行

  function measureText(text) {
    var cv = measureText._cv || (measureText._cv = document.createElement('canvas'))
    var ctx = cv.getContext('2d')
    ctx.font = BUBBLE_SIZE + 'px ' + BUBBLE_FONT
    return ctx.measureText(text).width
  }

  /** 按像素宽度折行：优先在空格处断（英文），中文按字符断 */
  function wrapText(text, maxWidth) {
    if (measureText(text) <= maxWidth) return [text]
    var out = []
    var cur = ''
    var lastSpace = -1
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i)
      if (cur && measureText(cur + ch) > maxWidth) {
        if (cur.length > 1 && /[。，、！？；：”）》…]/.test(ch)) {
          // Keep closing punctuation with the preceding character.
          var chars = Array.from(cur)
          var last = chars.pop()
          while (chars.length > 1 && /[a-z0-9]$/i.test(chars[chars.length-1]) && /^[a-z0-9]/i.test(last) &&
              measureText(chars[chars.length-1] + last + ch) <= maxWidth) last = chars.pop() + last
          out.push(chars.join(''))
          cur = last + ch
        } else if (lastSpace > 0 && measureText(cur.slice(0, lastSpace)) > maxWidth * 0.45) {
          // Keep the separator so removing soft line breaks restores the original message.
          out.push(cur.slice(0, lastSpace + 1))
          cur = cur.slice(lastSpace + 1) + ch
        } else {
          out.push(cur)
          cur = ch
        }
        lastSpace = -1
      } else {
        cur += ch
      }
      if (ch === ' ') lastSpace = cur.length - 1
    }
    if (cur) out.push(cur)
    return out
  }

  // 像素气泡外框：四角切 4px 斜角；尾巴默认朝下（气泡在桌宠上方），
  // 桌面边缘放不下时气泡翻到下方，尾巴改为朝上。
  function bubblePath(w, h, tailX, tailUp) {
    var c = BUBBLE_CORNER
    var t = TAIL_H
    var tw = TAIL_W
    if (!tailUp) {
      var bodyH = h - t
      return [
        'M', c, 0, 'H', w - c, 'V', c, 'H', w, 'V', bodyH - c, 'H', w - c, 'V', bodyH,
        'H', tailX + tw, 'V', h, 'H', tailX, 'V', bodyH,
        'H', c, 'V', bodyH - c, 'H', 0, 'V', c, 'Z',
      ].join(' ')
    }
    var top = t
    return [
      'M', c, top, 'H', tailX, 'V', 0, 'H', tailX + tw, 'V', top,
      'H', w - c, 'V', top + c, 'H', w, 'V', h - c, 'H', w - c, 'V', h,
      'H', c, 'V', h - c, 'H', 0, 'V', top + c, 'H', c, 'Z',
    ].join(' ')
  }

  function renderBubble(lines, tailCenterX, tailUp) {
    ensureFont()
    ensureBubble()
    // 折行规则：
    //   1) 文本里**显式写的 `\n` 优先作为硬换行**（调用方自己控制分行）；
    //   2) 每段再按像素宽度软折行，避免单行把气泡拉得过宽。
    // 之前没有第 1 步：`\n` 被当成普通字符参与测量，整句按宽度硬切，
    // 于是"第二段"开头又被切一次，看起来像多空了一行。
    var wrapped = []
    for (var li = 0; li < lines.length; li++) {
      var segments = String(lines[li]).split(/\r?\n/)
      for (var si = 0; si < segments.length; si++) {
        var parts = wrapText(segments[si], Math.min(window.innerWidth - 52, BUBBLE_MAX_W))
        for (var pi = 0; pi < parts.length; pi++) wrapped.push(parts[pi])
      }
    }
    lines = wrapped
    var widest = 0
    for (var i = 0; i < lines.length; i++) widest = Math.max(widest, measureText(lines[i]))
    var w = Math.ceil(widest) + BUBBLE_PAD * 2 + 4
    var h = lines.length * BUBBLE_LINE + BUBBLE_PAD * 2 + TAIL_H
    // 对齐到偶数像素，保证像素边缘清晰
    w = Math.ceil(w / 2) * 2
    h = Math.ceil(h / 2) * 2
    bubbleW = w
    bubbleH = h
    // 容器本身没有内容流（子元素全是绝对定位），必须显式给尺寸
    bubbleEl.style.width = (w + 6) + 'px'
    bubbleEl.style.height = (h + 6) + 'px'

    var tailX = Math.round(Math.min(
      Math.max(8, (tailCenterX || w / 2) - TAIL_W / 2),
      w - TAIL_W - 8,
    ))
    bubbleSvg.setAttribute('width', String(w + 6))
    bubbleSvg.setAttribute('height', String(h + 6))
    bubbleSvg.setAttribute('viewBox', `0 0 ${w + 6} ${h + 6}`)
    bubbleSvg.innerHTML =
      '<path d="' + bubblePath(w, h, tailX, tailUp) + '" fill="#000" fill-opacity=".32" transform="translate(3,3)"/>' +
      '<path d="' + bubblePath(w, h, tailX, tailUp) + '" fill="#ffffff" stroke="#20232a" stroke-width="2"/>'

    if (['chat','info'].includes(bubbleOwner)) {
      var colors = profile?.bubble === 'yellow' ? ['#ffe36c','#95501d']
        : profile?.bubble === 'blue' ? ['#a6e6ff','#34569c'] : null
      if (colors) {
        bubbleSvg.lastElementChild.setAttribute('fill',colors[0])
        bubbleSvg.lastElementChild.setAttribute('stroke',colors[1])
      } else if (profile?.level >= 4) bubbleSvg.lastElementChild.setAttribute('fill','#fff0be')
    }
    bubbleTextEl.style.left = (BUBBLE_PAD + 2) + 'px'
    bubbleTextEl.style.top = ((tailUp ? TAIL_H : 0) + BUBBLE_PAD + 1) + 'px'
    bubbleTextEl.textContent = lines.join('\n')
  }

  var tasks = {count: 0, approvals: 0}
  function taskSummary() {
    if (!tasks.count) return
    var active = tasks.count - tasks.approvals
    var parts = []
    if (tasks.approvals) parts.push(tasks.approvals + '项等你确认')
    if (active) parts.push(active + '项正在执行')
    var seconds = 0
    if (tasks.since) {
      seconds = Math.max(0, Math.floor((Date.now() - tasks.since) / 1000))
      parts.push((tasks.count > 1 ? '最长' : '') + '已用' + (seconds < 60 ? seconds + '秒' : Math.floor(seconds / 60) + '分钟'))
    }
    var scene = dialogue.workScene(tasks.approvals ? 'WAITING_APPROVAL' : latestView.activity, tasks.count, seconds)
    var line = dialogue.choose(scene)
    return {id:line.id,text:parts.join('，') + '。\n' + line.text}
  }
  var activityLabels = {
    IDLE: '等候博士的指示~', THINKING: '正在思考', WORKING: '正在使用工具',
    TALKING: '正在回答', WAITING_APPROVAL: '等博士确认'
  }
  function bubbleLines() {
    if (bubbleMode === 'event' && bubbleEventText && Date.now() < bubbleEventUntil) return [bubbleEventText]
    return [activityLabels[latestView.activity] || activityLabels.IDLE]
  }

  function placeBubble() {
    if (!bubbleEl || !pet.pos) return { tailCenter: bubbleW / 2, below: false }
    var s = size()
    var centerX = pet.pos.x + s.w / 2
    // 尾巴不放在正中：气泡主体朝屏幕内侧展开，尾巴落在宽度的 32% / 68% 处
    var ratio = centerX < window.innerWidth / 2 ? 0.32 : 0.68
    var left = Math.round(centerX - bubbleW * ratio)
    left = Math.min(Math.max(8, left), Math.max(8, window.innerWidth - bubbleW - 8))
    var top = Math.round(pet.pos.y - bubbleH - 2)
    // The pet sits at the bottom of its window. Keep longer reminders on-screen.
    var below = false
    top = Math.max(5, top)
    bubbleEl.style.left = left + 'px'
    bubbleEl.style.top = top + 'px'
    // 弹出动画的轴心：在桌宠上方时用底边，翻到下方时用顶边
    bubbleEl.style.transformOrigin = below ? 'center top' : 'center bottom'
    // 尾巴仍然指向桌宠中心；气泡被夹到边缘时跟着偏移，但保证不贴边
    var tailCenter = Math.min(
      Math.max(TAIL_W / 2 + 8, centerX - left),
      Math.max(TAIL_W / 2 + 8, bubbleW - TAIL_W / 2 - 8),
    )
    return { tailCenter: tailCenter, below: below }
  }

  function refreshBubble() {
    if (!pet.skeleton || !pet.pos) return
    ensureFont()
    ensureBubble()
    var lines = bubbleLines()
    var compact = bubbleOwner === 'notice' || lines[0].length > 12
    BUBBLE_SIZE = compact ? (lines[0].length > 32 ? 14 : 18) : 24
    BUBBLE_LINE = BUBBLE_SIZE + 4
    BUBBLE_PAD = compact ? 7 : 12
    bubbleTextEl.style.fontSize = BUBBLE_SIZE + 'px'
    bubbleTextEl.style.lineHeight = BUBBLE_LINE + 'px'
    // 1) 先按占位尾巴量出尺寸；2) 用真实尺寸判定上下/左右；3) 用正确尾巴重画再落位
    renderBubble(lines, 0, false)
    var pos = placeBubble()
    renderBubble(lines, pos.tailCenter, pos.below)
    placeBubble()
  }

  // 气泡显隐动画：像从桌宠头顶"冒"出来（底部为轴心），带一点回弹
  var bubbleShown = false
  function popBubbleIn() {
    if (!bubbleEl) return
    bubbleEl.style.opacity = '1'
    try { bubbleEl.getAnimations().forEach(function (a) { a.cancel() }) } catch (err) {}
    try {
      bubbleEl.animate([
        { opacity: 0, transform: 'scale(.62,.7) translateY(10px)' },
        { opacity: 1, transform: 'scale(1.06,1.03) translateY(-2px)', offset: 0.62 },
        { opacity: 1, transform: 'scale(.98,1.01) translateY(1px)', offset: 0.8 },
        { opacity: 1, transform: 'scale(1,1) translateY(0)' },
      ], { duration: 320, easing: 'cubic-bezier(.22,1.5,.36,1)', fill: 'forwards' })
    } catch (err) {}
  }

  function popBubbleOut() {
    if (!bubbleEl) return
    try {
      bubbleEl.getAnimations().forEach(function (a) { a.cancel() })
      bubbleEl.animate([
        { opacity: 1, transform: 'scale(1,1)' },
        { opacity: 0, transform: 'scale(.92,.94) translateY(4px)' },
      ], { duration: 180, easing: 'ease-in', fill: 'forwards' })
    } catch (err) {}
    bubbleEl.style.opacity = '0'
  }

  var bubbleSequence = 0
  function showBubble(eventText, eventMs, owner, lineId) {
    if (owner === 'chat' && (environment.quiet || environment.hidden || environment.away)) return
    if (!settings.bubble || (!eventText && bubbleShown && bubbleOwner === 'notice')) return
    if (eventText && typeof eventText === 'object') {
      lineId = eventText.id
      eventText = eventText.text
    }
    var sequence = ++bubbleSequence
    bubbleOwner = owner || 'info'
    ensureFont()
    var wasVisible = bubbleShown
    if (eventText) {
      bubbleEventText = eventText
      bubbleEventUntil = Date.now() + (eventMs || 3600)
      bubbleMode = 'event'
    } else {
      bubbleMode = 'info'
    }
    refreshBubble()
    bubbleShown = true
    // A line replaced before its first paint is not a collection entry.
    if (lineId && !document.hidden) requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (sequence === bubbleSequence && bubbleShown && settings.bubble && !document.hidden &&
            bubbleEl?.isConnected && bubbleEl.offsetHeight > 0) api.lineShown(lineId)
      })
    })
    drawTimer()
    // 新内容才重新"弹"一次；只是刷新数字时不打断动画
    if (!wasVisible || eventText) popBubbleIn()
    else bubbleEl.style.opacity = '1'
    clearTimeout(bubbleHideTimer)
    // ⚠️ 事件气泡到"文字过期"就收起，**不能**拖到 5.2s：
    //    否则过期后内容会回落成余额/花费，看起来像"思考中突然弹余额"。
    var hideIn = bubbleMode === 'event'
      ? Math.max(700, bubbleEventUntil - Date.now())
      : BUBBLE_HIDE_MS
    bubbleHideTimer = setTimeout(function () {
      bubbleShown = false
      drawTimer()
      popBubbleOut()
    }, hideIn)
  }

  // 反馈序号在主进程生成。底层活动仍会更新，但反馈不会打断正在播放的点击段或 Talk。
  var celebrating = false
  var lastFeedback = 0
  var displayedActivity = 'IDLE'
  var deferredFeedback = null
  var feedbackVisuals = {
    COMPLETED: ['Happy', 'success', 'coin'],
    INTERRUPTED: ['Sad_Begin', 'interrupted', 'turnfail'],
    ERROR: ['Sad_Begin', 'error', 'turnfail']
  }

  function renderFeedback() {
    if (!deferredFeedback || latestView.activity !== 'IDLE' || drag || layers.overlay || document.hidden || environment.hidden) return
    var feedback = deferredFeedback
    deferredFeedback = null
    if (feedback.expiresAt <= Date.now()) return
    var visual = feedbackVisuals[feedback.kind]
    if (!visual) return
    lastFeedback = feedback.sequence
    if (visual[0]) playOverlay(visual[0])
    showBubble(dialogue.choose(visual[1]), 3600, 'codex')
    if (visual[2]) playSound(visual[2])
  }

  function applyView(view) {
    latestView = view
    if (drag?.stroke && (view.activity !== 'IDLE' || view.feedback?.sequence > lastFeedback)) {
      cancelDrag()
      return
    }
    if (view.activity !== 'IDLE' || view.feedback?.sequence > lastFeedback) {
      clicks = 0
      if (bubbleShown && (bubbleOwner === 'chat' ||
          (bubbleOwner === 'codex' && view.activity !== 'IDLE' && view.activity !== displayedActivity))) hideBubble()
      cancelMotion()
      // A newly submitted turn takes over immediately, even mid-result.
      if (noticeAnimation || (view.activity !== 'IDLE' && (layers.overlay === 'Sad_Begin' || layers.overlay === 'Happy'))) {
        noticeAnimation = false
        layers.overlay = null
        pet.segment = null
      }
    }
    if (phase !== 'running' || drag) return
    var prior = displayedActivity
    if (prior !== 'TALKING' && view.activity === 'TALKING') talkingSince = Date.now()
    displayedActivity = view.activity
    layers.work = view.activity === 'TALKING' ? 'Talk'
      : view.activity === 'WAITING_APPROVAL' ? environment.silentApproval ? null : 'Special_A'
      : view.activity === 'THINKING' || view.activity === 'WORKING' ? 'Special_B' : null
    deferredFeedback = view.feedback?.sequence > lastFeedback ? view.feedback : null
    if (!environment.silentApproval && prior !== view.activity && view.activity === 'WAITING_APPROVAL') showBubble(dialogue.choose('approval'), 3600, 'codex')
    renderFeedback()
    syncAnimation(false)
  }

  function updateEnvironment(next) {
    var before = environment
    environment = next
    if (!next.nap) wokeByClick = false
    if (phase !== 'running') return
    if (before.period !== next.period || before.paused !== next.paused || before.away !== next.away ||
        before.quiet !== next.quiet || before.nap !== next.nap) {
      scheduleIdle()
      scheduleChat()
    }
    if (next.passthrough && !before.passthrough) {
      cancelDrag()
      resetReaction()
      lastHit = false
      pointer = null
    }
    if (next.paused || next.nap || next.away) cancelMotion()
    if (next.quiet || next.away) {
      if (prankUntil) stopPrank()
      if (bubbleOwner === 'chat') hideBubble()
      if (celebrating && noticeAnimation) {
        celebrating = noticeAnimation = false
        layers.overlay = pet.segment = null
        resetReaction()
        syncAnimation(false)
      }
    }
    if (next.silentApproval !== before.silentApproval && latestView.activity === 'WAITING_APPROVAL') {
      if (next.silentApproval && bubbleOwner === 'codex') hideBubble()
      applyView(latestView)
    }
    visibility()
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script')
      s.src = src
      s.async = true
      s.onload = function () { resolve() }
      s.onerror = function () { reject(new Error('script load failed: ' + src)) }
      document.head.appendChild(s)
    })
  }

  function fetchText(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' -> HTTP ' + r.status)
      return r.text()
    })
  }

  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      var img = new Image()
      img.onload = function () { resolve(img) }
      img.onerror = function () { reject(new Error('image load failed: ' + url)) }
      img.src = url
    })
  }

  ;(async function boot() {
    var graphicsBoot = false
    try {
      // 1) 探测 WebGL：不可用（远程桌面 / 老显卡 / 禁用）就走 canvas 2D 降级
      var PoseOffsets, smileTimelines, Gaze, Particles, Sleep, eyeTimelines
      ;[dialogue, gestures, walk, { PoseOffsets, smileTimelines }, { Gaze }, zones, { Particles }, { Sleep, eyeTimelines }] = await Promise.all([
        import('/dialogue.js'), import('/interaction/pointer.js'), import('/animation/walk.js'),
        import('/animation/pose.js'), import('/animation/gaze.js'), import('/animation/touch.js'), import('/effects/particles.js'),
        import('/animation/sleep.js')])
      sleep = new Sleep()
      gaze = new Gaze()
      touch = new zones.Touch()
      particles = new Particles()
      api.onPointer(function (point) { pointer = point; updateHit() })
      api.onMirror(function (left) { displayLeft = left; resolveFlip() })
      api.onTimer(function (timer) { timerView = timer; drawTimer() })
      api.onNotice(onNotice)
      api.onNoticeSound(function (happy) { playSound(happy ? 'coin' : 'click') })
      api.onCancelMotion(cancelMotion)
      api.onPanel(function (open) {
        panelOpen = open
        if (open) { cancelDrag(); resetReaction() }
        clicks = 0
        cancelMotion()
      })
      api.onAppearance(function (value) {
        var preview = value.sound && !settings.sound
        var activityChanged = value.activityRate != null && value.activityRate !== settings.activityRate
        var chatChanged = value.chatRate != null && value.chatRate !== settings.chatRate
        Object.assign(settings, value)
        if (activityChanged) scheduleIdle()
        if (chatChanged) scheduleChat()
        if (!settings.gaze) gaze.reset()
        if (!settings.particles) particles.clear()
        if (!settings.bubble) hideBubble()
        if (!settings.quotaAlerts || !settings.bubble) updateAlerts([])
        if (preview) { audioEnsure(); loadSounds(); playSound('click') }
        layout(); resolveFlip(); applyOpacity()
      })
      api.onAlert(updateAlerts)
      api.onTasks(function (value) { tasks = value })
      api.onEnvironment(updateEnvironment)
      api.onHint(function (hint) {
        if (phase !== 'running' || !canChat()) return
        showBubble(hint === 'lunch' ? profile.name + '，午饭时间到啦！' : '处理器忙了好一阵，让它喘口气吧。', 5200, 'chat')
      })
      var initial = await api.initialize()
      environment = initial.environment
      profile = initial.profile
      api.onProfile(function (value) {
        var changed = profile.bubble !== value.bubble
        profile = value
        if (changed && bubbleShown) refreshBubble()
      })
      api.onShop(function (event) {
        if (environment.quiet || environment.away || sleep.active) return
        if (typeof event.prankUntil === 'number') {
          if (phase === 'running') pricePrank(event.prankUntil)
          return
        }
        if (prankUntil) return
        if (phase !== 'running' || !quietIdle() || drag || (timerView?.running && timerView.phase === 'focus')) return
        if (event.gift) {
          celebrating = true
          if (!event.level && (event.gift === 'parts' || event.gift === 'tools')) {
            playSegment(true)
            if (pet.segment) pet.segment.autonomous = false
          } else playOverlay('Happy')
          noticeAnimation = true
          if (settings.particles) particles.present(event.gift, innerWidth/2 + 68*settings.size, pet.pos.y+113*settings.size, settings.size)
        }
        showBubble(event.text + (event.level ? ' 信赖升级 · ' + event.level : ''), 3600, 'chat')
      })
      api.onLevel(function (title) {
        if (environment.quiet || environment.away || sleep.active || prankUntil || phase !== 'running' || !quietIdle() || drag || bubbleShown ||
            (timerView?.running && timerView.phase === 'focus')) return
        celebrating = true
        playOverlay('Happy')
        noticeAnimation = true
        if (settings.particles) particles.emit(innerWidth/2,pet.pos.y+52*settings.size,settings.size,false)
        showBubble('信赖升级 · ' + title, 3600, 'chat')
      })
      Object.assign(settings, initial.appearance)
      scheduleIdle()
      scheduleChat()
      displayLeft = initial.left
      latestView = initial.view
      tasks = initial.tasks
      timerView = initial.timer
      api.onView(applyView)

      var forceCanvas = new URLSearchParams(location.search).get('canvas') === '1'
      var gl = null
      if (!forceCanvas) {
        try {
          gl = canvas.getContext('webgl', {
            alpha: true, antialias: true, premultipliedAlpha: false,
            preserveDrawingBuffer: true, // hitTest 要 readPixels，必须保留绘制缓冲
          })
        } catch (err) { gl = null }
      }

      var texts = await Promise.all([
        fetchText('/assets/spine/' + MODEL + '.atlas'),
        fetchText('/assets/spine/' + MODEL + '.json'),
      ])
      var image = await loadImage('/assets/spine/' + MODEL + '.png')

      var atlas, data, skeleton
      if (gl) {
        graphicsBoot = true
        canvas.addEventListener('webglcontextlost', function (event) {
          event.preventDefault()
          stop()
          api.fault('graphics')
        }, { once: true })
        await loadScript('/assets/vendor/spine-webgl.js')
        if (!window.spine || !window.spine.webgl) throw new Error('spine-webgl 未挂载到 window.spine')
        pet.gl = gl
        pet.mode = 'gl'
        var context = new spine.webgl.ManagedWebGLRenderingContext(gl)
        atlas = new spine.TextureAtlas(texts[0], function () {
          return new spine.webgl.GLTexture(context, image)
        })
        data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(JSON.parse(texts[1]))
        skeleton = new spine.Skeleton(data)
      } else {
        log('WebGL 不可用 → 使用 canvas 2D 降级')
        await loadScript('/assets/vendor/spine-canvas.js')
        if (!window.spine || !window.spine.canvas) throw new Error('spine-canvas 未挂载到 window.spine')
        pet.mode = 'canvas'
        pet.ctx = canvas.getContext('2d')
        atlas = new spine.TextureAtlas(texts[0], function () {
          return new spine.canvas.CanvasTexture(image)
        })
        data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(JSON.parse(texts[1]))
        skeleton = new spine.Skeleton(data)
        pet.mode = 'canvas'
      }

      var stateData = new spine.AnimationStateData(data)
      var names = data.animations.map(function (a) { return a.name })
      // Idle / 工作层 / 基础层之间互相切换用 0.18s；Interact 单独处理（进入 0、返回 INTERACT_MIX）
      var clips = ['Idle', 'Special_B', 'Talk', 'Happy', 'Sad_Begin', 'Sad_Idle', 'Special_A']
        .filter(function (n) { return names.indexOf(n) >= 0 })
      for (var i = 0; i < clips.length; i++) {
        for (var j = i + 1; j < clips.length; j++) {
          stateData.setMix(clips[i], clips[j], 0.18)
          stateData.setMix(clips[j], clips[i], 0.18)
        }
      }
      stateData.setMix('Idle', 'Interact', 0)
      stateData.setMix('Interact', 'Idle', INTERACT_MIX)
      clips.forEach(function (n) {
        stateData.setMix('Interact', n, 0.16)
        stateData.setMix(n, 'Interact', 0.16)
      })

      var state = new spine.AnimationState(stateData)
      var happy = data.findAnimation('Happy')
      smile = new spine.Animation('PriceSmile', smileTimelines(data, happy.timelines), happy.duration)
      var blink = data.findAnimation('Special_B')
      closedEyes = new spine.Animation('SleepingEyes', eyeTimelines(data, blink.timelines), blink.duration)
      var interact = data.animations.filter(function (a) { return a.name === 'Interact' })[0]
      pet.interactDuration = interact ? interact.duration : 5.93

      pet.skeleton = skeleton
      face = skeleton.findBone('HM_Face')
      crown = skeleton.findBone('HM_Head')
      pose = new PoseOffsets(skeleton)
      pet.state = state
      if (pet.mode === 'gl') {
        pet.renderer = new spine.webgl.SceneRenderer(canvas, context, false)
        pet.camera = pet.renderer.camera
      } else {
        pet.renderer = new spine.canvas.SkeletonRenderer(pet.ctx)
        pet.renderer.triangleRendering = true // 3.8 canvas 渲染器默认只画 RegionAttachment，网格需要三角形模式
      }

      layout()
      resolveFlip()
      applyOpacity()
      playLoop('Idle', true)
      start()
      applyView(latestView)
      loadSounds()
      log('启动完成', names.length, 'animations · size', settings.size, '· mirror', settings.mirror)

      // 只读的渲染诊断，供 Electron 冒烟测试与故障排查使用。
      window.__closurePet = {
        animations: Object.freeze(names),
        get phase() { return phase },
        get mode() { return pet.mode },
        get animation() { return pet.current },
        get walking() { return !!motion },
        zoneAt,
        get gaze() { return [gaze.x, gaze.y, gaze.tilt] },
        get smiling() { return pet.state.getCurrent(1)?.animation === smile },
        get expression() {
          return ['HM_L_Eyelash','HM_R_Eyelash','HM_Mouth1'].map(function (name) {
            return skeleton.findSlot(name).getAttachment()?.name
          })
        },
        get stroking() { return !!drag?.stroke },
        get particles() { return particles.count },
        get flipped() { return pet.flipped },
        get frames() { return pet.frames },
        get targetFps() { return targetFps() },
        get environment() { return { ...environment } },
        get sleep() { return { active:sleep.active, depth:sleep.depth, asleep:sleep.asleep } },
        get activity() { return latestView.activity },
        get feedback() { return latestView.feedback?.kind },
        get trackTime() { return pet.state.getCurrent(0)?.trackTime },
        get segment() { return pet.segment?.index },
      }
    } catch (err) {
      if (graphicsBoot) { api.fault('graphics'); return }
      fail('桌宠加载失败：' + String((err && err.message) || err))
    }
  })()

})()
