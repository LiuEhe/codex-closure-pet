export type PetState = 'IDLE' | 'THINKING' | 'WORKING' | 'TALKING' |
  'WAITING_APPROVAL' | 'COMPLETED' | 'INTERRUPTED' | 'ERROR'

export type Feedback = 'COMPLETED' | 'INTERRUPTED' | 'ERROR' | 'STOPPED'
export type Activity = Exclude<PetState, 'COMPLETED' | 'INTERRUPTED' | 'ERROR'>

export interface PetView {
  activity: Activity
  feedback?: { kind: Feedback; sequence: number; expiresAt: number }
}
