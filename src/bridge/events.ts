export type TurnKind = 'start' | 'model-start' | 'tool-start' | 'tool-end' | 'approval' | 'stop'
  | 'completed' | 'interrupted' | 'error' | 'talking'
export type Event =
  | { kind: 'session-end'; session: string; sentAt: number }
  | { kind: 'tool-start' | 'tool-end'; session: string; turn: string; tool: string; sentAt: number }
  | { kind: Exclude<TurnKind, 'tool-start' | 'tool-end'>; session: string; turn: string; sentAt: number }

const turnKinds = new Set(['start', 'model-start', 'approval', 'stop', 'completed', 'interrupted', 'error', 'talking'])

function id(value: unknown): value is string {
  return typeof value === 'string' && /^[\w.:-]{1,200}$/.test(value)
}

export function parseEvent(value: unknown, now = Date.now()): Event | undefined {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return
  const { kind, session, turn, tool, sentAt } = value as Record<string, unknown>
  if (typeof kind !== 'string' || !id(session) || typeof sentAt !== 'number' ||
      !Number.isSafeInteger(sentAt) || sentAt < now - 10000 || sentAt > now + 1000) return
  if (kind === 'session-end') return { kind, session, sentAt }
  if (!id(turn)) return
  if (kind === 'tool-start' || kind === 'tool-end') {
    if (id(tool)) return { kind, session, turn, tool, sentAt }
    return
  }
  if (turnKinds.has(kind)) return { kind: kind as Exclude<TurnKind, 'tool-start' | 'tool-end'>, session, turn, sentAt }
}
