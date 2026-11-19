import { join, resolve } from 'node:path'
import { importLocalMaterials, readMaterialManifest } from '../src/main/local-materials.mjs'

const root = resolve(import.meta.dirname, '..')
const source = resolve(process.argv[2] || join(root, 'assets'))
if (!process.env.APPDATA) throw new Error('Windows APPDATA is required')
const destination = join(process.env.APPDATA, 'Codex Closure Pet', 'assets')
const materials = await readMaterialManifest(join(root, 'assets.sha256'))
const count = await importLocalMaterials(source, destination, materials)
console.log('Imported ' + count + ' verified local resources into ' + destination)
