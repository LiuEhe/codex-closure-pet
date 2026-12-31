import type { PoseOffsets } from './pose.js'

const smooth = (t: number) => t * t * (3 - 2 * t)

// Borrow the blink and resting mouth from Special_B without its work pose.
export function eyeTimelines<T extends {boneIndex?: number; slotIndex?: number}>(
    data: {bones: {name:string}[]; slots: {name:string}[]}, tracks: T[]) {
  return tracks.filter(t => t.boneIndex !== undefined ? /^HM_[LR]_Eyeroot$/.test(data.bones[t.boneIndex]?.name)
    : t.slotIndex !== undefined && /^HM_([LR]_Eye|Mouth1$)/.test(data.slots[t.slotIndex]?.name))
}

// Local bone keyframes in seconds. Keep the feet planted, lift the chest
// before opening the shoulders, then ease the arms down before settling.
const stretch = [
  // time, chest, neck rotation, shoulder opening
  [0, 0, 0, 0], [0.22, -1, -1, 0], [0.80, 3, 3, 22],
  [1.12, 3.5, 4, 24], [1.62, 1, 1, 0], [1.95, 0, 0, 0],
]

export class Sleep {
  depth = 0
  private elapsed = 0
  private stretching = 0

  get active() { return this.depth > 0 || this.stretching > 0 }
  get asleep() { return this.depth === 1 }
  get speed() { return 1 - 0.73 * smooth(this.depth) }
  get eyes() { return 0.31 * smooth(Math.min(1, this.depth * 1.45)) }

  reset() { this.depth = this.elapsed = this.stretching = 0 }

  advance(dt: number, nap: boolean) {
    if (nap) {
      this.stretching = 0
      this.depth = Math.min(1, this.depth + dt / 1.8)
    } else if (this.depth > 0) {
      this.depth = Math.max(0, this.depth - dt / 0.65)
      if (!this.depth && this.elapsed >= 3) this.stretching = dt
    } else if (this.stretching) {
      this.stretching += dt
      if (this.stretching >= stretch.at(-1)![0]) this.stretching = 0
    }
    this.elapsed = this.depth ? this.elapsed + dt : 0
  }

  apply(pose: Pick<PoseOffsets,'add'>) {
    if (this.depth) {
      const k = smooth(this.depth)
      const breath = Math.sin(this.elapsed * Math.PI / 2)
      pose.add('HM_Body', 0, -1.8*k, 1.1*k)
      pose.add('HM_Chest', (-2 + breath*1.4)*k, 0, 0)
      pose.add('HM_Neck', 0, -5*k, (6 + breath*0.5)*k)
    } else if (this.stretching) {
      const i = stretch.findIndex(key => key[0] >= this.stretching)
      const from = stretch[i-1], to = stretch[i]
      const t = smooth((this.stretching - from[0]) / (to[0] - from[0]))
      const value = (j: number) => from[j] + (to[j] - from[j]) * t
      pose.add('HM_Chest',value(1),0,0)
      pose.add('HM_Neck',0,0,value(2))
      pose.add('HM_L_Arm_Root',0,0,-value(3))
      pose.add('HM_R_Arm_Root',0,0,value(3))
    }
  }
}
