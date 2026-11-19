// @ts-check
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** @typedef {{ relative: string, hash: string }} Material */

/** @param {string} manifestPath */
export async function readMaterialManifest(manifestPath) {
  /** @type {Material[]} */
  const materials = []
  const manifest = await readFile(manifestPath, 'utf8')
  for (const line of manifest.trim().split(/\r?\n/)) {
    if (line.endsWith('  icon.png')) continue
    const match = /^([a-f0-9]{64})  assets\/((?:audio|fonts|spine|vendor)\/[\w-][\w.-]*)$/.exec(line)
    if (!match) throw new Error('素材校验清单格式错误。')
    materials.push({ hash: match[1], relative: match[2] })
  }
  if (materials.length !== 11 || new Set(materials.map(({ relative }) => relative)).size !== materials.length) {
    throw new Error('素材校验清单不完整。')
  }
  return materials
}

/**
 * @param {string} directory
 * @param {Material[]} materials
 */
function readVerified(directory, materials) {
  return Promise.all(materials.map(async ({ relative, hash }) => {
    const file = await readFile(join(directory, relative)).catch((error) => {
      throw new Error('无法读取素材 ' + relative + '。', { cause: error })
    })
    if (createHash('sha256').update(file).digest('hex') !== hash) {
      throw new Error('素材 SHA256 校验失败：' + relative)
    }
    return { relative, file }
  }))
}

/**
 * @param {string} directory
 * @param {Material[]} materials
 */
export async function verifyLocalMaterials(directory, materials) {
  await readVerified(directory, materials)
}

/**
 * @param {string} selected
 * @param {string} destination
 * @param {Material[]} materials
 */
export async function importLocalMaterials(selected, destination, materials) {
  const nested = join(selected, 'assets')
  const source = await stat(nested).then((entry) => entry.isDirectory(), () => false) ? nested : selected

  // Verify the entire source before changing any destination file.
  const files = await readVerified(source, materials)
  for (const { relative, file } of files) {
    const target = join(destination, relative)
    await mkdir(dirname(target), { recursive: true })
    const temporary = target + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temporary, file, { flag: 'wx' })
      await rename(temporary, target)
    } finally {
      await rm(temporary, { force: true }).catch(() => {})
    }
  }
  return files.length
}
