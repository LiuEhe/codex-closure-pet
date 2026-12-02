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
  var DRAG_THRESHOLD_SQ = 9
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
  function saveSettings() { api.appearance(settings) }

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
    if (panelIsOpen()) placePanel()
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
    if (!contains(canvas.getBoundingClientRect(), { x: clientX, y: clientY })) return false
    if (pet.mode === 'canvas') {
      // 2D 降级：直接读像素 alpha
      var rect2 = canvas.getBoundingClientRect()
      if (!rect2.width || !rect2.height) return false
      var cxp = Math.floor(((clientX - rect2.left) / rect2.width) * canvas.width)
      var cyp = Math.floor(((clientY - rect2.top) / rect2.height) * canvas.height)
      if (cxp < 0 || cyp < 0 || cxp >= canvas.width || cyp >= canvas.height) return false
      if (pet.flipped) cxp = canvas.width - 1 - cxp
      try {
        var data = pet.ctx.getImageData(cxp, cyp, 1, 1).data
        return data[3] > 24
      } catch (err) {
        return true // 读不到像素时退化成"整块可点"
      }
    }
    if (!pet.gl) return false
    var rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return false
    var px = Math.floor(((clientX - rect.left) / rect.width) * canvas.width)
    var py = Math.floor(((clientY - rect.top) / rect.height) * canvas.height)
    if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return false
    if (pet.flipped) px = canvas.width - 1 - px
    var gl = pet.gl
    var win = 5
    var half = 2
    var x0 = Math.max(0, Math.min(canvas.width - win, px - half))
    var y0 = Math.max(0, Math.min(canvas.height - win, canvas.height - py - half - 1))
    var buf = new Uint8Array(win * win * 4)
    try { gl.readPixels(x0, y0, win, win, gl.RGBA, gl.UNSIGNED_BYTE, buf) } catch (err) { return false }
    for (var i = 3; i < buf.length; i += 4) if (buf[i] > 24) return true
    return false
  }

  // ————————————————————— 播放（分层）—————————————————————
  // overlay（一次性覆盖） > work（思考/输出） > base（Idle / Sad_Idle）
  var layers = { base: 'Idle', work: null, overlay: null }
  var talkLock = false      // Talk 播放中：状态切换被挂起，强制播完

  function desiredName() {
    return layers.overlay || layers.work || layers.base
  }

  function playLoop(name, force) {
    if (!pet.state) return
    if (pet.current === name && !force) return
    if (name !== 'Talk') talkLock = false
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
    // Talk 期间**强制播完**：状态变化先挂起，等这一遍说完再切
    if (talkLock && want !== 'Talk') return
    if (!force && pet.current === want) return
    startAnimation(want)
  }

  // Talk 是"表演型"动画：播完一遍再从头播，不在最后一帧硬接第一帧。
  // 并且在播放期间锁住状态切换（talkLock），避免输出中断/工具事件把它掐断。
  function playTalkOnce() {
    if (!pet.state) return null
    pet.current = 'Talk'
    pet.segment = null
    pet.pingpong = null
    talkLock = true
    var entry = pet.state.setAnimation(0, 'Talk', false)
    if (!entry) { talkLock = false; syncAnimation(true); return null }
    entry.listener = {
      complete: function (trackEntry) {
        if (trackEntry && trackEntry.animation && trackEntry.animation.name !== 'Talk') return
        talkLock = false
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

  function playSegment() {
    if (!pet.state) return null
    audioEnsure() // 用户手势里顺手解锁音频
    // 用户点击是显式意图：允许打断 Talk
    talkLock = false
    playSound('click')
    var index = Math.random() < 0.5 ? 0 : 1
    var range = segmentRange(index)
    pet.current = 'Interact'
    pet.pingpong = null
    layers.overlay = 'Interact'
    var entry = pet.state.setAnimation(0, 'Interact', false)
    if (!entry) { layers.overlay = null; syncAnimation(true); return null }
    entry.trackTime = range.from
    entry.animationLast = range.from
    pet.segment = { entry: entry, to: range.to, index: index }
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
        layers.overlay = null
        syncAnimation(true)
      },
    }
    log('overlay ->', name)
    return entry
  }

  function endSegment() {
    pet.segment = null
    if (layers.overlay === 'Interact') layers.overlay = null
    syncAnimation(true)
  }

  // 性能：空闲（只有基础层循环）时降到 30fps，有交互/工作动画时保持 60fps。
  var FPS_IDLE = 30
  var FPS_ACTIVE = 60
  var frameAcc = 0

  function isIdleNow() {
    return !layers.overlay && !layers.work && !pet.segment && !pet.pingpong && !drag && !talkLock
  }

  function advancePose(dt) {
    renderFeedback()
    pet.state.update(dt)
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
    pet.skeleton.updateWorldTransform()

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
    pet.raf = requestAnimationFrame(frame)
    if (!pet.lastTime) pet.lastTime = now
    var dt = Math.min((now - pet.lastTime) / 1000, 1 / 30)
    pet.lastTime = now

    // 空闲降帧：累积到 1/30 才真正 update+draw 一次（动画速度不变）
    frameAcc += dt
    var step = 1 / (isIdleNow() ? FPS_IDLE : FPS_ACTIVE)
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
    if (!document.hidden && !pet.raf) pet.raf = requestAnimationFrame(frame)
    host.style.opacity = '1'
    phase = 'running'
  }

  function stop() {
    if (pet.raf) cancelAnimationFrame(pet.raf)
    pet.raf = 0
    pet.lastTime = 0
  }

  // ————————————————————— 设置面板 —————————————————————
  var panel = null
  function panelIsOpen() { return !!(panel && panel.style.display === 'block') }

  function buildPanel() {
    panel = document.createElement('div')
    panel.id = 'closure-pet-settings'
    panel.style.cssText = [
      'position:fixed', 'z-index:2147482001', 'display:none',
      'pointer-events:auto', 'min-width:196px', 'padding:10px 12px',
      'border-radius:10px', 'font:12px/1.6 ui-sans-serif,system-ui,"Microsoft YaHei",sans-serif',
      'background:rgba(26,28,36,.97)', 'color:#e7eaf3',
      'border:1px solid rgba(255,255,255,.14)', 'max-height:calc(100vh - 36px);overflow:auto',
      'box-shadow:0 10px 30px rgba(0,0,0,.45)',
    ].join(';')

    function row(label) {
      var el = document.createElement('div')
      el.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;margin:4px 0'
      var name = document.createElement('span')
      name.textContent = label
      name.style.cssText = 'color:#aab2c8'
      el.appendChild(name)
      panel.appendChild(el)
      return el
    }

    // 镜像
    var mirrorRow = row('镜像')
    var segBox = document.createElement('span')
    segBox.style.cssText = 'display:inline-flex;border:1px solid rgba(255,255,255,.18);border-radius:7px;overflow:hidden'
    var mirrorButtons = {}
    ;[['auto', '自动'], ['always', '始终'], ['never', '不镜像']].forEach(function (pair) {
      var btn = document.createElement('button')
      btn.textContent = pair[1]
      btn.dataset.value = pair[0]
      btn.style.cssText = 'padding:3px 9px;border:0;background:transparent;color:#cfd6e6;font:inherit;cursor:pointer'
      btn.addEventListener('click', function () {
        settings.mirror = pair[0]
        saveSettings()
        resolveFlip()
        syncMirrorButtons()
      })
      mirrorButtons[pair[0]] = btn
      segBox.appendChild(btn)
    })
    mirrorRow.appendChild(segBox)
    function syncMirrorButtons() {
      Object.keys(mirrorButtons).forEach(function (k) {
        var on = settings.mirror === k
        mirrorButtons[k].style.background = on ? 'rgba(125,134,255,.85)' : 'transparent'
        mirrorButtons[k].style.color = on ? '#fff' : '#cfd6e6'
      })
    }

    // 大小
    var sizeRow = row('大小')
    var sizeWrap = document.createElement('span')
    sizeWrap.style.cssText = 'display:inline-flex;align-items:center;gap:8px'
    var slider = document.createElement('input')
    slider.type = 'range'
    slider.min = String(SIZE_MIN)
    slider.max = String(SIZE_MAX)
    slider.step = '0.05'
    slider.value = String(settings.size)
    slider.style.cssText = 'width:96px;accent-color:#7d86ff;cursor:pointer'
    var sizeText = document.createElement('span')
    sizeText.style.cssText = 'width:34px;text-align:right;color:#cfd6e6'
    sizeText.textContent = Math.round(settings.size * 100) + '%'
    var saveTimer = 0
    slider.addEventListener('input', function () {
      settings.size = Math.min(SIZE_MAX, Math.max(SIZE_MIN, Number(slider.value) || 1))
      sizeText.textContent = Math.round(settings.size * 100) + '%'
      layout()
      clearTimeout(saveTimer)
      saveTimer = setTimeout(saveSettings, 250)
    })
    sizeWrap.appendChild(slider)
    sizeWrap.appendChild(sizeText)
    sizeRow.appendChild(sizeWrap)

    // 气泡开关
    var bubbleRow = row('气泡')
    var bubbleBtn = document.createElement('button')
    bubbleBtn.style.cssText = 'padding:3px 10px;border-radius:7px;border:1px solid rgba(255,255,255,.18);' +
      'background:rgba(255,255,255,.06);color:#dfe4f0;font:inherit;cursor:pointer'
    function syncBubbleBtn() {
      bubbleBtn.textContent = settings.bubble ? '开' : '关'
      bubbleBtn.style.background = settings.bubble ? 'rgba(125,134,255,.85)' : 'rgba(255,255,255,.06)'
      bubbleBtn.style.color = settings.bubble ? '#fff' : '#dfe4f0'
    }
    bubbleBtn.addEventListener('click', function () {
      settings.bubble = !settings.bubble
      syncBubbleBtn()
      saveSettings(true)
      if (!settings.bubble) hideBubble()
    })
    syncBubbleBtn()
    bubbleRow.appendChild(bubbleBtn)

    // 透明度
    var opaRow = row('透明度')
    var opaWrap = document.createElement('span')
    opaWrap.style.cssText = 'display:inline-flex;align-items:center;gap:8px'
    var opaSlider = document.createElement('input')
    opaSlider.type = 'range'
    opaSlider.min = '0.3'
    opaSlider.max = '1'
    opaSlider.step = '0.05'
    opaSlider.value = String(settings.opacity)
    opaSlider.style.cssText = 'width:96px;accent-color:#7d86ff;cursor:pointer'
    var opaText = document.createElement('span')
    opaText.style.cssText = 'width:38px;text-align:right;color:#cfd6e6'
    opaText.textContent = Math.round(settings.opacity * 100) + '%'
    opaSlider.addEventListener('input', function () {
      settings.opacity = Math.min(1, Math.max(0.3, Number(opaSlider.value) || 1))
      opaText.textContent = Math.round(settings.opacity * 100) + '%'
      applyOpacity()
      saveSettings(false)
    })
    opaWrap.appendChild(opaSlider)
    opaWrap.appendChild(opaText)
    opaRow.appendChild(opaWrap)

    // 音效：开关 + 音量
    var soundRow = row('音效')
    var soundWrap = document.createElement('span')
    soundWrap.style.cssText = 'display:inline-flex;align-items:center;gap:8px'
    var soundBtn = document.createElement('button')
    soundBtn.style.cssText = 'padding:3px 9px;border-radius:7px;border:1px solid rgba(255,255,255,.18);' +
      'background:rgba(255,255,255,.06);color:#dfe4f0;font:inherit;cursor:pointer'
    function syncSoundBtn() {
      soundBtn.textContent = settings.sound ? '开' : '关'
      soundBtn.style.background = settings.sound ? 'rgba(125,134,255,.85)' : 'rgba(255,255,255,.06)'
      soundBtn.style.color = settings.sound ? '#fff' : '#dfe4f0'
    }
    soundBtn.addEventListener('click', function () {
      settings.sound = !settings.sound
      syncSoundBtn()
      saveSettings(true)
      if (settings.sound) { audioEnsure(); loadSounds(); playSound('click') }
    })
    syncSoundBtn()
    var volSlider = document.createElement('input')
    volSlider.type = 'range'
    volSlider.min = '0'
    volSlider.max = '1'
    volSlider.step = '0.05'
    volSlider.value = String(settings.volume)
    volSlider.style.cssText = 'width:74px;accent-color:#7d86ff;cursor:pointer'
    var volText = document.createElement('span')
    volText.style.cssText = 'width:34px;text-align:right;color:#cfd6e6'
    volText.textContent = Math.round(settings.volume * 100) + '%'
    volSlider.addEventListener('input', function () {
      settings.volume = Math.min(1, Math.max(0, Number(volSlider.value) || 0))
      volText.textContent = Math.round(settings.volume * 100) + '%'
      saveSettings(false)
    })
    volSlider.addEventListener('change', function () { if (settings.sound) { audioEnsure(); playSound('click') } })
    soundWrap.appendChild(soundBtn)
    soundWrap.appendChild(volSlider)
    soundWrap.appendChild(volText)
    soundRow.appendChild(soundWrap)

    // 操作
    var actions = document.createElement('div')
    actions.style.cssText = 'display:flex;gap:8px;margin-top:9px'
    function action(label, fn) {
      var b = document.createElement('button')
      b.textContent = label
      b.style.cssText = 'flex:1;padding:5px 8px;border-radius:7px;border:1px solid rgba(255,255,255,.18);' +
        'background:rgba(255,255,255,.06);color:#dfe4f0;font:inherit;cursor:pointer'
      b.addEventListener('click', fn)
      actions.appendChild(b)
    }
    action('重置位置', function () { resetPosition() })
    action('完成', function () { closePanel() })
    panel.appendChild(actions)

    document.body.appendChild(panel)
    syncMirrorButtons()
    return { syncMirrorButtons: syncMirrorButtons, slider: slider, sizeText: sizeText }
  }

  var panelApi = null
  function openPanel() {
    if (!panel) panelApi = buildPanel()
    if (panelApi) {
      panelApi.slider.value = String(settings.size)
      panelApi.sizeText.textContent = Math.round(settings.size * 100) + '%'
      panelApi.syncMirrorButtons()
    }
    panel.style.display = 'block'
    placePanel()
    updateHit()
  }

  function placePanel() {
    panel.style.left = Math.max(6, Math.round((window.innerWidth - panel.offsetWidth) / 2)) + 'px'
    panel.style.top = Math.max(6, pet.pos.y - panel.offsetHeight - 8) + 'px'
  }

  function closePanel() {
    if (panel) panel.style.display = 'none'
    updateHit()
  }

  // 主进程采样桌面鼠标坐标。窗口穿透时也能在鼠标进入角色像素时恢复命中。
  function updateHit(local) {
    var p = local || pointer
    var overPanel = p && panelIsOpen() && contains(panel.getBoundingClientRect(), p)
    var hit = !!(drag || (p && (overPanel || hitTest(p.x, p.y))))
    if (hit === lastHit) return
    lastHit = hit
    api.hit(hit)
  }

  function contains(rect, p) {
    return p.x >= rect.left && p.x < rect.right && p.y >= rect.top && p.y < rect.bottom
  }

  var drag = null
  window.addEventListener('pointerdown', function (event) {
    if (phase !== 'running' || event.button !== 0 || (panel && panel.contains(event.target))) return
    if (!hitTest(event.clientX, event.clientY)) { closePanel(); return }
    event.preventDefault()
    if (panelIsOpen()) { closePanel(); return }
    drag = { id: event.pointerId, x: event.screenX, y: event.screenY, moved: false }
    document.body.setPointerCapture(event.pointerId)
    api.drag('start', { x: event.clientX, y: event.clientY })
  })

  window.addEventListener('pointermove', function (event) {
    if (!drag || event.pointerId !== drag.id) {
      updateHit({ x: event.clientX, y: event.clientY })
      return
    }
    var dx = event.screenX - drag.x
    var dy = event.screenY - drag.y
    if (dx * dx + dy * dy >= DRAG_THRESHOLD_SQ) drag.moved = true
    if (drag.moved) api.drag('move')
  })

  function cancelDrag() {
    if (!drag) return
    clearTimeout(drag.captureTimer)
    drag = null
    api.drag('cancel')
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
    var moved = drag.moved
    clearTimeout(drag.captureTimer)
    drag = null
    api.drag('end')
    // main 清除 hit 状态后重新同步，避免停在刚松开的角色上时被穿透。
    lastHit = false
    updateHit({ x: event.clientX, y: event.clientY })
    if (!moved && !pet.segment) {
      playSegment()
      showBubble()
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
    if (phase === 'running' && hitTest(event.clientX, event.clientY)) openPanel()
  })
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && panelIsOpen()) closePanel()
  })
  window.addEventListener('resize', function () { layout() })
  function watchDpi() {
    var query = window.matchMedia('(resolution: ' + window.devicePixelRatio + 'dppx)')
    query.addEventListener('change', function () { layout(); watchDpi() }, { once: true })
  }
  watchDpi()
  document.addEventListener('visibilitychange', function () {
    if (phase !== 'running') return
    if (document.hidden) {
      cancelDrag()
      lastHit = false
      stop()
    } else if (!pet.raf) {
      frameAcc = 0
      pet.raf = requestAnimationFrame(frame)
    }
  })

  function resetPosition() { api.reset() }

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
    if (!settings.sound) return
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
        if (lastSpace > 0 && measureText(cur.slice(0, lastSpace)) > maxWidth * 0.45) {
          out.push(cur.slice(0, lastSpace))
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
        var parts = wrapText(segments[si], BUBBLE_MAX_W)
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

    bubbleTextEl.style.left = (BUBBLE_PAD + 2) + 'px'
    bubbleTextEl.style.top = ((tailUp ? TAIL_H : 0) + BUBBLE_PAD + 1) + 'px'
    bubbleTextEl.textContent = lines.join('\n')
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
    var below = top < 8
    if (below) top = Math.round(pet.pos.y + s.h + 2)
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

  function showBubble(eventText, eventMs) {
    if (!settings.bubble) return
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
      popBubbleOut()
    }, hideIn)
  }

  // 反馈序号在主进程生成。底层活动仍会更新，但反馈不会打断正在播放的点击段或 Talk。
  var lastFeedback = 0
  var displayedActivity = 'IDLE'
  var deferredFeedback = null
  var feedbackVisuals = {
    COMPLETED: ['Happy', '这一轮完成啦！', 'coin'],
    INTERRUPTED: ['Sad_Begin', '欸？怎么突然掐断了？', 'turnfail'],
    ERROR: ['Sad_Begin', '啧，这次出错了博士……', 'turnfail']
  }

  function renderFeedback() {
    if (!deferredFeedback || latestView.activity !== 'IDLE' || drag || talkLock || layers.overlay || document.hidden) return
    var feedback = deferredFeedback
    deferredFeedback = null
    if (feedback.expiresAt <= Date.now()) return
    var visual = feedbackVisuals[feedback.kind]
    if (!visual) return
    lastFeedback = feedback.sequence
    if (visual[0]) playOverlay(visual[0])
    showBubble(visual[1], 2600)
    if (visual[2]) playSound(visual[2])
  }

  function applyView(view) {
    latestView = view
    if (phase !== 'running' || drag) return
    var prior = displayedActivity
    displayedActivity = view.activity
    layers.work = view.activity === 'TALKING' ? 'Talk'
      : view.activity === 'WAITING_APPROVAL' ? 'Special_A'
      : view.activity === 'THINKING' || view.activity === 'WORKING' ? 'Special_B' : null
    deferredFeedback = view.feedback?.sequence > lastFeedback ? view.feedback : null
    if (prior !== view.activity && view.activity === 'WAITING_APPROVAL') showBubble(activityLabels.WAITING_APPROVAL)
    renderFeedback()
    syncAnimation(false)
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
      api.onPointer(function (point) { pointer = point; updateHit() })
      api.onMirror(function (left) { displayLeft = left; resolveFlip() })
      api.onSettings(function () { if (phase === 'running') openPanel() })
      var initial = await api.initialize()
      Object.assign(settings, initial.appearance)
      displayLeft = initial.left
      latestView = initial.view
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
      var motion = ['Idle', 'Special_B', 'Talk', 'Happy', 'Sad_Begin', 'Sad_Idle', 'Special_A']
        .filter(function (n) { return names.indexOf(n) >= 0 })
      for (var i = 0; i < motion.length; i++) {
        for (var j = i + 1; j < motion.length; j++) {
          stateData.setMix(motion[i], motion[j], 0.18)
          stateData.setMix(motion[j], motion[i], 0.18)
        }
      }
      stateData.setMix('Idle', 'Interact', 0)
      stateData.setMix('Interact', 'Idle', INTERACT_MIX)
      motion.forEach(function (n) {
        stateData.setMix('Interact', n, 0.16)
        stateData.setMix(n, 'Interact', 0.16)
      })

      var state = new spine.AnimationState(stateData)
      var interact = data.animations.filter(function (a) { return a.name === 'Interact' })[0]
      pet.interactDuration = interact ? interact.duration : 5.93

      pet.skeleton = skeleton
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
        get frames() { return pet.frames },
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
