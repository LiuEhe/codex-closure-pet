type Particle = { x: number; y: number; age: number; speed: number; scale: number; heart: boolean; style?:string; gift?:HTMLImageElement }

export class Particles {
  private items: Particle[] = []
  private canvas?: HTMLCanvasElement

  get count() { return this.items.length }

  emit(x: number, y: number, scale: number, hearts: boolean, style?:string) {
    if (style==='stars' || style==='hearts') {
      for (let speed=0;speed<6 && this.items.length<12;speed++) {
        this.items.push({x,y,age:0,speed,scale,heart:style==='hearts',style})
      }
      return
    }
    for (const speed of [-1, 0, 1]) {
      if (this.items.length >= 12) break
      this.items.push({ x, y, age: 0, speed, scale, heart: hearts && !speed })
    }
  }

  present(id:string,x:number,y:number,scale:number) {
    const gift=new Image(80,80)
    gift.src='/effects/'+id+'.svg'
    this.clear()
    this.emit(x,y,scale,false,'stars')
    this.items.push({x,y,age:0,speed:0,scale,heart:false,gift})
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
      const t = p.age / (p.gift?1.45:p.style?1.05:0.85)
      if (t >= 1) return false
      ctx.save()
      ctx.globalAlpha = opacity * Math.min(1, (1 - t) * 3)
      if (p.gift) {
        const size=46*p.scale*Math.min(1,t*6)
        ctx.translate(p.x,p.y-(25+18*Math.sin(t*Math.PI))*p.scale)
        ctx.rotate(0.15*Math.sin(t*2*Math.PI))
        if (p.gift.complete && p.gift.naturalWidth) ctx.drawImage(p.gift,-size/2,-size/2,size,size)
        ctx.restore()
        return true
      }
      let size = p.scale * Math.min(1, t * 7) * (p.speed ? 0.78 : 1.2)
      if (p.style==='stars') {
        const angle=p.speed*Math.PI/3+t*1.4, radius=(14+48*(1-(1-t)**3))*p.scale
        ctx.translate(p.x+Math.cos(angle)*radius,p.y+Math.sin(angle)*radius*0.72-16*p.scale)
        ctx.rotate(t*2)
        ctx.fillStyle=p.speed%2?'#70ffe2':'#eaffff'
      } else if (p.style==='hearts') {
        const swing=Math.sin(t*6+p.speed)*12
        ctx.translate(p.x+((p.speed-2.5)*10+swing)*p.scale,p.y-(12+t*(42+8*p.speed))*p.scale)
        ctx.rotate(swing/40)
        ctx.fillStyle=p.speed%2?'#ff3286':'#ffb9e0'
      } else {
        ctx.translate(p.x + p.speed * (9 + t * 20) * p.scale, p.y - (12 + t * (p.speed ? 24 : 46)) * p.scale)
        ctx.fillStyle = p.heart ? '#ff7599' : p.speed ? '#ffe485' : '#fff4be'
      }
      ctx.scale(size,size)
      ctx.beginPath()
      if (p.style==='stars') {
        for (let i=0;i<10;i++) {
          ctx.lineTo(0,i%2?-4:-9)
          ctx.rotate(Math.PI/5)
        }
      } else if (p.heart) {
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
      ctx.strokeStyle = p.style==='stars'?'#116771':'#54294c'
      ctx.lineWidth = 1.6
      ctx.stroke()
      ctx.fill()
      ctx.restore()
      return true
    })
    if (!this.items.length) this.clear()
  }
}
