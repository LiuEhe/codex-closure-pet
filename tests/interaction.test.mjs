import test from 'node:test'
import assert from 'node:assert/strict'
import { canvasPixel, isDragging, nextClick } from '../build/pet/interaction/pointer.js'
import { canStroke, zone, Touch } from '../build/pet/animation/touch.js'
import { Gaze } from '../build/pet/animation/gaze.js'

test('head hold starts at 350 ms, never after a drag or outside the crown', () => {
  const down = {zone:'head',since:100,moved:false}
  assert.equal(canStroke(down,449),false)
  assert.equal(canStroke(down,450),true)
  assert.equal(canStroke({...down,moved:true},500),false)
  assert.equal(canStroke({...down,zone:'face'},500),false)
  const face = {worldX:0,worldY:210}, crown = {worldX:0,worldY:310}
  assert.equal(zone({x:12,y:235},face,crown),'face')
  assert.equal(zone({x:12,y:290},face,crown),'head')
  assert.equal(zone({x:0,y:150},face,crown),'body')
  assert.equal(zone({x:0,y:290},face,null),'body')
  assert.equal(zone({x:80,y:210},face,{worldX:100,worldY:210}),'head')
})

test('eyes ease toward a bounded target, return to neutral and touch offsets expire', () => {
  const gaze = new Gaze(), touch = new Touch()
  const face = {worldX:0,worldY:210}, pose = {add() {}}
  for (let i=0;i<120;i++) gaze.apply(1/60,pose,face,{x:900,y:250})
  assert.ok(gaze.x>2 && gaze.x<=2.6 && gaze.y>0 && gaze.tilt<0)
  for (let i=0;i<120;i++) gaze.apply(1/60,pose,face,null)
  assert.deepEqual([gaze.x,gaze.y,gaze.tilt],[0,0,0])
  touch.begin('stroke',1)
  assert.ok(touch.active)
  for (let i=0;i<30;i++) touch.apply(1/60,pose)
  assert.equal(touch.active,false)
})

test('pixel coordinates use actual backing size and mirror inside the half-open rectangle', () => {
  for (const size of [0.6, 1, 2]) for (const dpi of [1, 1.25, 1.5, 2]) {
    const rect = { left: -12.5, top: 10, width: 300 * size, height: 253 * size }
    const w = Math.round(rect.width * dpi), h = Math.round(rect.height * dpi)
    const pixel = (x, y, flip = false) => canvasPixel(rect.left + x, rect.top + y, rect, w, h, flip)
    assert.deepEqual(pixel(0, 0), { x: 0, y: 0 })
    assert.deepEqual(pixel(0, 0, true), { x: w - 1, y: 0 })
    assert.deepEqual(pixel(rect.width - 0.01, rect.height - 0.01, true), { x: 0, y: h - 1 })
    assert.deepEqual(pixel(rect.width / 2, rect.height / 2), { x: Math.floor(w / 2), y: Math.floor(h / 2) })
    for (const [x,y] of [[-0.1,0],[0,-0.1],[rect.width,0],[0,rect.height]]) assert.equal(pixel(x,y), undefined)
  }
  assert.equal(canvasPixel(0,0,{left:0,top:0,width:0,height:10},10,10,false), undefined)
})

test('drag threshold is radial and sticky, consecutive clicks expire at 1500 ms', () => {
  const press = { x: -500, y: 9, moved: false }
  assert.equal(isDragging(press,-498,11), false)
  assert.equal(isDragging(press,-503,9), true)
  assert.equal(isDragging(press,-498,12), true)
  assert.equal(isDragging({...press,moved:true},-500,9), true)
  assert.equal(nextClick(9,100,1599),10)
  assert.equal(nextClick(9,100,1600),1)
  assert.equal(nextClick(0,100,101),1)
})
