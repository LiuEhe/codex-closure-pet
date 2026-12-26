interface LocalPose {
  x: number
  y: number
  rotation: number
}

interface Rig {
  findBone(name: string): LocalPose | null
}

// Undo temporary changes before AnimationState.apply, including bones that the
// next animation does not key. Several effects can target one bone in a frame.
export class PoseOffsets {
  private readonly originals = new Map<LocalPose, LocalPose>()

  constructor(private readonly rig: Rig) {}

  add(name: string, x: number, y: number, rotation: number) {
    const bone = this.rig.findBone(name)
    if (!bone) return
    if (!this.originals.has(bone)) {
      this.originals.set(bone, { x: bone.x, y: bone.y, rotation: bone.rotation })
    }
    bone.x += x
    bone.y += y
    bone.rotation += rotation
  }

  restore() {
    for (const [bone, original] of this.originals) {
      bone.x = original.x
      bone.y = original.y
      bone.rotation = original.rotation
    }
    this.originals.clear()
  }
}

type Timeline = { boneIndex?:number; slotIndex?:number }
type Named = { name:string }

// Reuse only the Happy expression on track 1. Idle keeps control of the
// body, hair, accessories and draw order on track 0.
export function smileTimelines<T extends Timeline>(data:{bones:Named[];slots:Named[]}, timelines:T[]) {
  return timelines.filter(t=>{
    if (t.boneIndex!==undefined) {
      const name=data.bones[t.boneIndex]?.name
      return name==='HM_Mouth' || /^HM_[LR]_(Eyeroot|Brow)$/.test(name)
    }
    if (t.slotIndex!==undefined) {
      const name=data.slots[t.slotIndex]?.name
      return name==='HM_Mouth1' || /^HM_[LR](_Eye|2_Brow)/.test(name)
    }
    return false
  })
}
