import type { Event } from '../bridge/events.js'
import type { Activity, Feedback, PetView } from './types.js'

interface Turn {
  session: string
  resumedAt?: number
  touchedAt: number
  expiresAt: number
  tools: Map<string, boolean>
  approvalUntil: number
  workingUntil: number
  talkingUntil: number
  streamed?: boolean
  hasReply?: boolean
  stoppedAt?: number
  terminal?: Feedback
}

const MAX_TURNS = 128
const MAX_TOOLS = 128
const TURN_TTL = 15 * 60_000
const APPROVAL_TTL = 2 * 60_000
const TOMBSTONE_TTL = 60_000
const FEEDBACK_TTL = 8000
const FEEDBACK_GAP = 1600

export class PetStateMachine {
  private readonly turns = new Map<string, Turn>()
  private readonly endedSessions = new Map<string, number>()
  private feedback?: NonNullable<PetView['feedback']> & { showAt: number; session: string }
  private sequence = 0

  ingest(event: Event, now = Date.now()) {
    this.prune(now)
    if (event.kind === 'session-end') {
      if (this.endedSessions.size >= MAX_TURNS) this.endedSessions.delete(this.endedSessions.keys().next().value!)
      this.endedSessions.set(event.session, event.sentAt)
      for (const turn of this.turns.values()) {
        if (turn.session !== event.session || turn.touchedAt > event.sentAt || turn.terminal || turn.stoppedAt) continue
        turn.stoppedAt = now
        turn.expiresAt = now + TOMBSTONE_TTL
      }
      return
    }

    const key = JSON.stringify([event.session, event.turn])
    const previous = this.turns.get(key)
    const final = this.finalKind(event.kind)
    if (previous?.terminal) return
    if (!final && event.sentAt <= (this.endedSessions.get(event.session) ?? -1)) return

    let turn = previous
    if (turn?.stoppedAt !== undefined && !final) {
      // A Stop hook may be followed by continuation with the same turn id.
      if ((event.kind !== 'start' && event.kind !== 'model-start') || event.sentAt <= turn.touchedAt) return
      turn = undefined
    }
    if (!turn) {
      turn = {
        session: event.session, resumedAt: previous ? event.sentAt : undefined, touchedAt: event.sentAt,
        expiresAt: now + TURN_TTL, tools: new Map(), approvalUntil: 0, workingUntil: 0, talkingUntil: 0,
      }
      if (!previous && this.turns.size >= MAX_TURNS) {
        const evict = [...this.turns].find(([, entry]) => entry.terminal || entry.stoppedAt)?.[0] ??
          this.turns.keys().next().value!
        this.turns.delete(evict)
      }
      this.turns.set(key, turn)
    }

    if (final) {
      const shortTalk = final === 'COMPLETED' && !turn.streamed &&
        (turn.hasReply || (event.kind === 'completed' && event.hasReply))
      turn.terminal = final
      const otherWork = [...this.turns.values()].some(t => !t.terminal && t.stoppedAt === undefined)
      this.replyUntil = shortTalk && !otherWork ? now + 1500 : 0
      turn.expiresAt = now + TOMBSTONE_TTL
      this.enqueue(final, event.session, now)
      return
    }
    if (turn.resumedAt !== undefined && event.sentAt < turn.resumedAt) return
    if (event.kind === 'stop') {
      if (event.sentAt < turn.touchedAt) return
      turn.touchedAt = event.sentAt
      turn.stoppedAt = now
      turn.hasReply = event.hasReply
      turn.expiresAt = now + TOMBSTONE_TTL
      return
    }

    this.replyUntil = 0
    if ((event.kind === 'start' || event.kind === 'model-start') && this.feedback?.session === event.session &&
        event.sentAt >= turn.touchedAt) {
      this.feedback = undefined
    }
    switch (event.kind) {
      case 'tool-start':
      case 'tool-end': {
        const active = event.kind === 'tool-start'
        const seen = turn.tools.get(event.tool)
        if (seen === false || seen === active) return
        if (turn.tools.size >= MAX_TOOLS && !turn.tools.has(event.tool)) {
          const oldest = [...turn.tools].find(([, running]) => !running)?.[0] ?? turn.tools.keys().next().value!
          turn.tools.delete(oldest)
        }
        turn.tools.set(event.tool, active)
        turn.talkingUntil = 0
        turn.workingUntil = now + 180
        break
      }
      case 'approval':
        if (event.sentAt < turn.touchedAt || turn.approvalUntil > now) return
        turn.approvalUntil = now + APPROVAL_TTL
        break
      case 'talking':
        if (event.sentAt < turn.touchedAt || turn.approvalUntil > now || [...turn.tools.values()].some(Boolean)) return
        turn.talkingUntil = now + 1600
        turn.workingUntil = 0
        turn.streamed = true
        break
      case 'start':
        if (previous === turn) return
        break
      case 'model-start':
        if (event.sentAt < turn.touchedAt) return
        turn.approvalUntil = 0
        turn.talkingUntil = 0
        break
    }
    turn.touchedAt = Math.max(turn.touchedAt, event.sentAt)
    turn.expiresAt = now + TURN_TTL
  }

  private activity(turn: Turn, now: number): Activity {
    return turn.approvalUntil > now ? 'WAITING_APPROVAL'
      : turn.workingUntil > now || [...turn.tools.values()].some(Boolean) ? 'WORKING'
      : turn.talkingUntil > now ? 'TALKING' : 'THINKING'
  }

  activities(now = Date.now()) {
    this.prune(now)
    const current = new Map<string, Activity>()
    for (const [key, turn] of this.turns) {
      if (turn.stoppedAt === undefined && !turn.terminal) current.set(key, this.activity(turn, now))
    }
    return current
  }

  view(now = Date.now()): PetView {
    this.prune(now)
    let activity: Activity = 'IDLE'
    const priority: Record<Activity, number> = { IDLE: 0, THINKING: 1, TALKING: 2, WORKING: 3, WAITING_APPROVAL: 4 }
    for (const turn of this.turns.values()) {
      if (turn.stoppedAt !== undefined || turn.terminal) continue
      const next = this.activity(turn, now)
      if (priority[next] > priority[activity]) activity = next
    }
    if (activity === 'IDLE' && this.replyUntil > now) return { activity: 'TALKING' }
    const pending = this.feedback
    if (activity !== 'IDLE' || !pending || pending.showAt > now) return { activity }
    this.lastFeedbackAt = pending.sequence === this.shownSequence ? this.lastFeedbackAt : now
    this.shownSequence = pending.sequence
    return { activity, feedback: { kind: pending.kind, sequence: pending.sequence, expiresAt: pending.expiresAt } }
  }

  private replyUntil = 0
  private lastFeedbackAt = -Infinity
  private shownSequence = 0

  private enqueue(kind: Feedback, session: string, now: number) {
    this.feedback = { kind, session, sequence: ++this.sequence, expiresAt: now + FEEDBACK_TTL,
      showAt: Math.max(now, this.lastFeedbackAt + FEEDBACK_GAP) }
  }

  private finalKind(kind: Event['kind']) {
    if (kind === 'completed') return 'COMPLETED'
    if (kind === 'interrupted') return 'INTERRUPTED'
    if (kind === 'error') return 'ERROR'
  }

  private prune(now: number) {
    for (const [key, turn] of this.turns) if (turn.expiresAt <= now) this.turns.delete(key)
    for (const [session, ended] of this.endedSessions) {
      if (ended + TOMBSTONE_TTL <= now) this.endedSessions.delete(session)
    }
    if (this.feedback && this.feedback.expiresAt <= now) this.feedback = undefined
  }
}
