import test from 'node:test'
import assert from 'node:assert/strict'
import { PoseOffsets, smirk } from '../build/pet/animation/pose.js'
import { planWalk, walkPose } from '../build/pet/animation/walk.js'

test('overlapping effects restore each bone once, including after cancellation', () => {
  const bone = {x:7,y:3,rotation:-5}
  const pose = new PoseOffsets({findBone: name => name === 'head' ? bone : null})
  for (let frame = 0; frame < 100; frame++) {
    bone.x = frame
    pose.add('head',2,1,4)
    pose.add('head',-1,1,2)
    pose.add('missing',5,5,5)
    assert.deepEqual(bone,{x:frame+1,y:5,rotation:1})
    pose.restore()
    pose.restore()
    assert.deepEqual(bone,{x:frame,y:3,rotation:-5})
  }
})

test('walk holds the planted foot at a fixed world position and lands on the target', () => {
  for (const scale of [0.4, 0.65, 1.3]) for (const flipped of [true,false]) for (const distance of [-72,32]) {
    const motion = planWalk(distance,scale,flipped,true)
    const offsets = new Map()
    const pose = { add: (name,x,y,r) => offsets.set(name,[x,y,r]) }
    assert.equal(walkPose(motion,pose), null)
    assert.equal(offsets.size, 0)
    const sign = flipped ? -1 : 1
    let previous = 0
    for (let k=0; k<motion.steps; k++) for (let i=1; i<20; i++) {
      motion.time = (k + i/20) * 0.34
      const progress = walkPose(motion,pose)
      assert.ok(progress >= previous && progress <= 1)
      previous = progress
      const [x,y] = offsets.get(k%2 ? 'HM_L_Foot_ik' : 'HM_R_Foot_ik')
      assert.equal(y,0)
      assert.ok(Math.abs(distance * progress + sign * scale * x - distance * k/(motion.steps-1)) < 1e-9)
      if (i === 10) assert.ok(Math.abs(offsets.get(k%2 ? 'HM_R_Foot_ik' : 'HM_L_Foot_ik')[1]-9)<1e-9)
    }
    motion.time = 100
    assert.equal(walkPose(motion,pose),1)
    assert.equal(offsets.size,6)
    for (const values of offsets.values()) assert.ok(values.every(v => Math.abs(v)<1e-9))
  }
})

test('price prank squints relative to blink keys and restores the full pose on interruption',()=>{
  const bones={HM_L_Eyeroot:{x:1,y:2,rotation:3,scaleX:1,scaleY:0.6},
    HM_Mouth:{x:0,y:6,rotation:0,scaleX:1,scaleY:0.9}}
  const original=structuredClone(bones)
  const pose=new PoseOffsets({findBone:name=>bones[name]})
  for (let i=1;i<150;i++) {
    smirk(pose,i/10,15-i/10)
    assert.ok(bones.HM_L_Eyeroot.scaleY<0.6)
    assert.ok(bones.HM_Mouth.rotation>0 && bones.HM_Mouth.scaleX>1)
    pose.restore()
    assert.deepEqual(bones,original)
  }
  smirk(pose,15,0)
  assert.deepEqual(bones,original)
})
