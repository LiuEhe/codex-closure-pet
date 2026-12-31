import { readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { defaultRoutine, parseRoutine, type Routine } from './routine.js'

export interface PetAppearance {
  mirror: 'auto' | 'always' | 'never'
  size: number
  bubble: boolean
  opacity: number
  sound: boolean
  volume: number
  walk: boolean
  interact: boolean
  gaze: boolean
  stroke: boolean
  particles: boolean
  walkRadius: number
  activityRate: number
  chatRate: number
  quotaAlerts: boolean
}

export interface Point { x: number; y: number }

export function roundCoordinate(value: number): number {
  // Math.round can return -0, which Electron's native coordinate APIs reject.
  return Math.round(value) + 0
}

export interface Settings {
  routine: Routine
  quietUntil: number
  lastLunch?: string
  appearance: PetAppearance
  position?: Point
  alwaysOnTop: boolean
  autoStart: boolean
  quotaOwner?: string
  alerts?: Record<string, { level: number; resetsAt?: number }>
}

const defaults: PetAppearance = {
  mirror: 'auto', size: 1, bubble: true, opacity: 1, sound: true, volume: 0.7,
  walk: true, interact: true, quotaAlerts: true,
  gaze: true, stroke: true, particles: true, walkRadius: 120, activityRate: 1, chatRate: 1,
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function within(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export function parseAppearance(value: unknown): PetAppearance | undefined {
  if (!isRecord(value)) return
  const { mirror, size, bubble, opacity, sound, volume } = value
  if ((mirror !== 'auto' && mirror !== 'always' && mirror !== 'never') ||
      !within(size, 0.6, 2) || !within(opacity, 0.3, 1) || !within(volume, 0, 1) ||
      typeof bubble !== 'boolean' || typeof sound !== 'boolean') return
  return { mirror, size, bubble, opacity, sound, volume,
    walk: value.walk !== false, interact: value.interact !== false, quotaAlerts: value.quotaAlerts !== false,
    gaze: value.gaze !== false, stroke: value.stroke !== false, particles: value.particles !== false,
    walkRadius: within(value.walkRadius, 40, 300) ? value.walkRadius : defaults.walkRadius,
    activityRate: within(value.activityRate, 0.5, 2) ? value.activityRate : defaults.activityRate,
    chatRate: within(value.chatRate, 0.5, 2) ? value.chatRate : defaults.chatRate }
}

export function parsePoint(value: unknown): Point | undefined {
  if (!isRecord(value) || !within(value.x, -100000, 100000) || !within(value.y, -100000, 100000)) return
  return { x: roundCoordinate(value.x), y: roundCoordinate(value.y) }
}

function parseAlerts(value: unknown): Settings['alerts'] {
  const alerts: NonNullable<Settings['alerts']> = {}
  if (isRecord(value)) for (const period of ['300', '10080']) {
    const item = value[period]
    if (isRecord(item) && within(item.level, 0, 20)) {
      alerts[period] = { level: item.level, resetsAt: typeof item.resetsAt === 'number' ? item.resetsAt : undefined }
    }
  }
  return alerts
}

export function loadSettings(file: string, log: (message: string) => void): Settings {
  const settings = { appearance: { ...defaults }, alwaysOnTop: true, autoStart: false,
    routine: { ...defaultRoutine }, quietUntil: 0 }
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(value)) return settings
    return {
      appearance: parseAppearance(value.appearance) ?? settings.appearance,
      routine: parseRoutine(value.routine) ?? settings.routine,
      quietUntil: within(value.quietUntil, 0, Number.MAX_SAFE_INTEGER) ? value.quietUntil : 0,
      lastLunch: typeof value.lastLunch === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.lastLunch) ? value.lastLunch : undefined,
      position: parsePoint(value.position),
      quotaOwner: typeof value.quotaOwner === 'string' && /^[a-f0-9]{64}$/.test(value.quotaOwner) ? value.quotaOwner : undefined,
      alerts: parseAlerts(value.alerts),
      alwaysOnTop: typeof value.alwaysOnTop === 'boolean' ? value.alwaysOnTop : true,
      autoStart: value.autoStart === true,
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') log('读取设置失败')
    return settings
  }
}

export function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = file + '.' + process.pid + '.tmp'
  try {
    writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
    renameSync(temporary, file)
  } finally {
    try { rmSync(temporary, { force: true }) } catch { /* Preserve the original error. */ }
  }
}
