import type { PoseOffsets } from './pose.js'

type Anchor = { worldX: number; worldY: number }
type Point = { x: number; y: number }
export type Zone = 'head' | 'face' | 'body'

// The face-to-crown axis follows the current Spine pose, including a tilted head.
export function zone(point: Point, face: Anchor | null, crown: Anchor | null): Zone {
  if (!face || !crown) return 'body'
  const dx = crown.worldX - face.worldX, dy = crown.worldY - face.worldY
  const length2 = dx * dx + dy * dy
  if (length2 < 1) return 'body'
  const x = point.x - face.worldX, y = point.y - face.worldY
  const across = (x * dy - y * dx) / length2
  const up = (x * dx + y * dy) / length2
  if ((across / 0.43) ** 2 + ((up - 0.24) / 0.31) ** 2 <= 1) return 'face'
  if ((across / 0.69) ** 2 + ((up - 0.66) / 0.52) ** 2 <= 1) return 'head'
  return 'body'
}

export function canStroke(press: {zone: Zone; moved: boolean; since: number}, now: number) {
  return press.zone === 'head' && !press.moved && now - press.since >= 350
}

export class Touch {
  private age = Infinity
  private direction = 0
  private kind: Zone | 'stroke' = 'body'

  reset() { this.age = Infinity }
  get active() { return this.age < 0.48 }

  begin(kind: Zone | 'stroke', direction: number) {
    this.kind = kind
    this.direction = Math.sign(direction)
    this.age = 0
  }

  apply(dt: number, pose: PoseOffsets) {
    if (!this.active) return
    this.age += dt
    const t = Math.min(1, this.age / 0.48)
    const pulse = Math.sin(Math.PI * t) ** 2
    if (this.kind === 'face') {
      pose.add('HM_Neck', 0, 0, 3.5 * this.direction * pulse)
    } else {
      pose.add('HM_Neck', 0, -3.5 * pulse, -2 * this.direction * pulse)
      pose.add('HM_Body', 0, -1.5 * pulse, 0)
    }
  }
}
