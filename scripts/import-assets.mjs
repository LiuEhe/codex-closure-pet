import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { importLocalMaterials, readMaterialManifest } from '../src/main/local-materials.mjs'

const root = resolve(import.meta.dirname, '..')
const source = resolve(process.argv[2] || join(root, 'assets'))
const appData = process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : process.env.APPDATA
if (!appData) throw new Error('APPDATA is required on Windows')
const destination = join(appData, 'Codex Closure Pet', 'assets')
const materials = await readMaterialManifest(join(root, 'assets.sha256'))
const count = await importLocalMaterials(source, destination, materials)
console.log('Imported ' + count + ' verified local resources into ' + destination)
