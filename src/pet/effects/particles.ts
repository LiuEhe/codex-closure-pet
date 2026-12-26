type Particle = { x: number; y: number; age: number; speed: number; scale: number; heart: boolean }

export class Particles {
  private items: Particle[] = []
  private canvas?: HTMLCanvasElement

  get count() { return this.items.length }

  emit(x: number, y: number, scale: number, hearts: boolean) {
    for (const speed of [-1, 0, 1]) {
      if (this.items.length >= 12) break
      this.items.push({ x, y, age: 0, speed, scale, heart: hearts && !speed })
    }
  }

  clear() {
    this.items.length = 0
    this.canvas?.remove()
    this.canvas = undefined
  }

  draw(dt: number, opacity: number) {
    if (!this.items.length) return
    if (!this.canvas) {
      this.canvas = document.createElement('canvas')
      this.canvas.id = 'pet-particles'
      this.canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147482001;width:100%;height:100%'
      this.canvas.setAttribute('aria-hidden', 'true')
      document.body.appendChild(this.canvas)
    }
    const canvas = this.canvas
    const ratio = Math.min(2, devicePixelRatio)
    const w = Math.round(innerWidth * ratio), h = Math.round(innerHeight * ratio)
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    const ctx = canvas.getContext('2d')
    if (!ctx) return this.clear()
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, innerWidth, innerHeight)
    this.items = this.items.filter(p => {
      p.age += dt
      const t = p.age / 0.85
      if (t >= 1) return false
      const size = p.scale * Math.min(1, t * 7) * (p.speed ? 0.78 : 1.2)
      ctx.save()
      ctx.translate(p.x + p.speed * (9 + t * 20) * p.scale, p.y - (12 + t * (p.speed ? 24 : 46)) * p.scale)
      ctx.scale(size, size)
      ctx.globalAlpha = opacity * Math.min(1, (1 - t) * 3)
      ctx.fillStyle = p.heart ? '#ff7599' : p.speed ? '#ffe485' : '#fff4be'
      ctx.beginPath()
      if (p.heart) {
        ctx.moveTo(0, 6)
        ctx.bezierCurveTo(-13, -2, -5, -10, 0, -5)
        ctx.bezierCurveTo(5, -10, 13, -2, 0, 6)
      } else {
        ctx.moveTo(0, -6)
        for (let i = 0; i < 4; i++) {
          ctx.quadraticCurveTo(0, 0, 5, 0)
          ctx.rotate(Math.PI / 2)
        }
      }
      ctx.closePath()
      ctx.strokeStyle = '#54294c'
      ctx.lineWidth = 1.6
      ctx.stroke()
      ctx.fill()
      ctx.restore()
      return true
    })
    if (!this.items.length) this.clear()
  }
}
