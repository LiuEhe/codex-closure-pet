interface LocalPose {
  x: number
  y: number
  rotation: number
  scaleX: number
  scaleY: number
}

interface Rig {
  findBone(name: string): LocalPose | null
}

// Undo temporary changes before AnimationState.apply, including bones that the
// next animation does not key. Several effects can target one bone in a frame.
export class PoseOffsets {
  private readonly originals = new Map<LocalPose, LocalPose>()

  constructor(private readonly rig: Rig) {}

  private remember(name:string) {
    const bone = this.rig.findBone(name)
    if (!bone) return
    if (!this.originals.has(bone)) {
      this.originals.set(bone, { x: bone.x, y: bone.y, rotation: bone.rotation,
        scaleX: bone.scaleX, scaleY: bone.scaleY })
    }
    return bone
  }

  scale(name:string, x:number, y:number) {
    const bone=this.remember(name)
    if (!bone) return
    bone.scaleX*=x
    bone.scaleY*=y
  }

  add(name: string, x: number, y: number, rotation: number) {
    const bone=this.remember(name)
    if (!bone) return
    bone.x += x
    bone.y += y
    bone.rotation += rotation
  }

  restore() {
    for (const [bone, original] of this.originals) {
      bone.x = original.x
      bone.y = original.y
      bone.rotation = original.rotation
      if (original.scaleX !== undefined) bone.scaleX=original.scaleX
      if (original.scaleY !== undefined) bone.scaleY=original.scaleY
    }
    this.originals.clear()
  }
}

// Layer a sideways grin and short bursts of shoulder movement over Idle.
// Keeping the eye roots relative to their keyed scale preserves natural blinks.
export function smirk(pose:PoseOffsets, elapsed:number, remaining:number) {
  const weight=Math.min(1,elapsed/0.24,remaining/0.28)
  if (weight<=0) return
  const beat=elapsed%3.4
  const laugh=beat<1.1?Math.sin(beat*Math.PI/1.1)**2*Math.sin(beat*22):0
  pose.add('HM_Chest',0,2*weight*laugh,0)
  pose.add('HM_Neck',0,-2*weight,(6+laugh)*weight)
  pose.add('HM_L_Brow',0,-5*weight,-9*weight)
  pose.add('HM_R_Brow',0,3*weight,12*weight)
  pose.scale('HM_L_Eyeroot',1,1-0.54*weight)
  pose.scale('HM_R_Eyeroot',1,1-0.42*weight)
  for (const side of ['L','R']) pose.add('HM_'+side+'_Eyeball',-2*weight,weight,0)
  pose.add('HM_Mouth',3*weight,1.8*weight,13*weight)
  pose.scale('HM_Mouth',1+0.32*weight,1-(0.54-0.15*laugh)*weight)
}
