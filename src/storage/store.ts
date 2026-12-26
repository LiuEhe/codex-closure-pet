import { constants, copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isRecord, writeJson } from '../main/settings.js'

export interface Schema<T> {
  version: number
  // Reject invalid data by throwing before anything is written.
  parse: (value: unknown) => T
  // Each step validates its input and returns the next version's data.
  migrations?: ReadonlyMap<number, (value: unknown) => unknown>
}

// For new main-process stores only. Existing settings and reminders keep their
// own on-disk formats. A failed open never returns a writable replacement.
export function openStore<T>(file: string, schema: Schema<T>) {
  if (!Number.isSafeInteger(schema.version) || schema.version < 1) throw new Error('存档版本无效')
  let data: T | undefined

  function commit(value: unknown) {
    const checked = schema.parse(structuredClone(value))
    writeJson(file, { version: schema.version, data: checked })
    data = checked
  }

  let raw: string | undefined
  try {
    raw = readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  if (raw !== undefined) {
    let saved: unknown
    try { saved = JSON.parse(raw) } catch { throw new Error('存档损坏，请从备份恢复') }
    if (!isRecord(saved) || !('data' in saved) || typeof saved.version !== 'number' ||
        !Number.isSafeInteger(saved.version) || saved.version < 1) throw new Error('存档格式无效')
    if (saved.version > schema.version) throw new Error('存档来自较新版本，请升级应用')
    if (saved.version === schema.version) {
      data = schema.parse(saved.data)
    } else {
      const directory = join(dirname(file), 'backups')
      mkdirSync(directory, { recursive: true })
      const backup = join(directory, basename(file) + '.v' + saved.version + '.' + randomUUID() + '.bak')
      copyFileSync(file, backup, constants.COPYFILE_EXCL)
      let next = saved.data
      for (let version = saved.version; version < schema.version; version++) {
        const step = schema.migrations?.get(version)
        if (!step) throw new Error('缺少存档迁移步骤')
        next = step(next)
      }
      commit(next)
    }
  }
  return { read: () => structuredClone(data), save: (value: T) => commit(value) }
}
