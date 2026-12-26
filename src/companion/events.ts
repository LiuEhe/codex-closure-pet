// Internal contract, not an IPC payload. Sources keep the same id on retry.
// Only the main process translates a verified task outcome into an event.
export type CompanionEvent = { id: string; at: number } & (
  | { kind: 'daily.firstSeen' }
  | { kind: 'pet.touched'; gesture: 'tap' | 'stroke' }
  | { kind: 'pet.dialogueShown'; lineId: string }
  | { kind: 'focus.completed' | 'todo.completed' }
  | { kind: 'codex.completed' | 'codex.interrupted' | 'codex.failed' }
  | { kind: 'gift.used'; itemId: string }
  | { kind: 'achievement.unlocked'; achievementId: string }
)
