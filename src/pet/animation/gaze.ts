import type { PoseOffsets } from './pose.js'

type Point = { x: number; y: number }
type Target = { worldX: number; worldY: number }

// The eyes react first. The neck can follow only a few degrees so the gaze
// stays inside the eye masks even near the edge of the window.
export class Gaze {
  x = 0
  y = 0
  tilt = 0

  reset() {
    this.x = this.y = this.tilt = 0
  }

  apply(dt: number, pose: PoseOffsets, face: Target | null, point: Point | null) {
    if (!face) return
    const dx = point ? point.x - face.worldX : 0
    const dy = point ? point.y - face.worldY - 25 : 0
    const radius = Math.max(95, Math.hypot(dx, dy))
    const eye = 1 - Math.exp(-dt * 13)
    this.x += (2.6 * dx / radius - this.x) * eye
    this.y += (1.8 * dy / radius - this.y) * eye
    this.tilt += (-this.x - this.tilt) * (1 - Math.exp(-dt * 6))
    if (!point && Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.tilt) < 0.01) {
      this.reset()
      return
    }
    pose.add('HM_L_Eyeball', this.x, this.y, 0)
    pose.add('HM_R_Eyeball', this.x, this.y, 0)
    pose.add('HM_Neck', 0, 0, this.tilt)
  }
}
