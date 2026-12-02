import { app, dialog } from 'electron'
import { join } from 'node:path'
import { importLocalMaterials, readMaterialManifest, verifyLocalMaterials } from './local-materials.mjs'

export async function prepareMaterialDirectory(userData: string, log: (message: string) => void) {
  const root = app.getAppPath()
  if (!app.isPackaged) return join(root, 'assets')

  const destination = join(userData, 'assets')
  const bundled = join(process.resourcesPath, 'assets')
  const materials = await readMaterialManifest(join(root, 'assets.sha256'))
  for (const directory of [bundled, destination]) {
    try {
      await verifyLocalMaterials(directory, materials)
      return directory
    } catch {
      // Try the next source when this copy is missing or damaged.
    }
  }
  log('内置素材和本地素材均缺失或校验失败，等待导入')

  while (true) {
    const picked = await dialog.showOpenDialog({
      title: '选择可露希尔素材目录（原项目或其中的 assets 文件夹）',
      buttonLabel: '导入素材',
      properties: ['openDirectory'],
    })
    if (picked.canceled || !picked.filePaths[0]) return

    try {
      await importLocalMaterials(picked.filePaths[0], destination, materials)
      log('本地素材导入完成')
      return destination
    } catch (error) {
      const { response } = await dialog.showMessageBox({
        title: 'Codex Closure Pet',
        type: 'error',
        message: '无法导入可露希尔素材',
        detail: (error instanceof Error ? error.message : '素材导入失败。') +
          '\n请选择包含 spine、vendor、audio 和 fonts 的原始 assets 文件夹，或选择原项目目录。',
        buttons: ['重新选择', '退出'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      })
      if (response !== 0) return
    }
  }
}
