export type PetState = 'IDLE' | 'THINKING' | 'WORKING' | 'TALKING' |
  'WAITING_APPROVAL' | 'COMPLETED' | 'INTERRUPTED' | 'ERROR'

export type Feedback = 'COMPLETED' | 'INTERRUPTED' | 'ERROR'
export type Activity = Exclude<PetState, Feedback>

export interface PetView {
  activity: Activity
  feedback?: { kind: Feedback; sequence: number; expiresAt: number }
}
