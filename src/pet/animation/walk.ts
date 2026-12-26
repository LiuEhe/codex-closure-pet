import type { PoseOffsets } from './pose.js'

export function planWalk(distance: number, scale: number, flipped: boolean, turning: boolean) {
  const travel = Math.abs(distance) / scale
  const steps = Math.max(2, Math.round(travel / 15)) + 1
  const stride = Math.sign(distance) * (flipped ? -1 : 1) * travel / (steps - 1)
  return { steps, stride, time: turning ? -0.30 : 0 }
}

// Progress drives both the window and the planted foot. Null means the
// character is still turning. The caller owns elapsed time and cancellation.
export function walkPose({ steps: n, stride, time }: ReturnType<typeof planWalk>, pose: Pick<PoseOffsets, 'add'>) {
  if (time <= 0) return null
  const t = Math.min(n, time / 0.34)
  const k = Math.min(n - 1, Math.floor(t))
  const f = t - k
  const root = k === 0 ? f * f / 2 : k === n - 1 ? n - 1 - (1 - f) ** 2 / 2 : t - 0.5
  const swing = f * f * (3 - 2 * f)
  const lift = Math.sin(Math.PI * f) ** 2
  const left = k % 2 === 0
  const foot = Math.max(0, k - 1) * (1 - swing) + Math.min(n - 1, k + 1) * swing
  pose.add(left ? 'HM_L_Foot_ik' : 'HM_R_Foot_ik', (foot - root) * stride, 9 * lift, 0)
  pose.add(left ? 'HM_R_Foot_ik' : 'HM_L_Foot_ik', (k - root) * stride, 0, 0)
  const weight = Math.sin(t * Math.PI)
  pose.add('HM_Hip', 2 * weight, 1.8 * lift, -1.3 * weight)
  pose.add('HM_Body', 0, 0, 0.9 * weight)
  pose.add('HM_L_Arm_Root', 0, 0, 3 * weight)
  pose.add('HM_R_Arm_Root', 0, 0, -3 * weight)
  return root / (n - 1)
}
