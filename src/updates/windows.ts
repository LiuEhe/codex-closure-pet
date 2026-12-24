import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { copyFile, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { UpdateError, type Package } from './release.js'

export async function installWindows(resources: string, pkg: Package, path: string) {
  const helper = join(dirname(path), 'Update.exe')
  await unlink(helper).catch(e => { if (e.code !== 'ENOENT') throw e })
  await copyFile(join(resources, 'Update.exe'), helper, constants.COPYFILE_EXCL)
  // Preserve the Windows Internet zone even though the download used Node's HTTP stack.
  await writeFile(path + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://github.com/\r\n')
  await new Promise<void>((resolve, reject) => {
    const child = spawn(helper, [String(process.pid), path, pkg.sha256], {
      cwd:dirname(path), windowsHide:true, detached:true, stdio:['ignore','pipe','ignore'],
    })
    const timeout = setTimeout(() => { child.kill(); reject(new UpdateError('更新助手启动超时。')) }, 30000)
    child.once('error', error => { clearTimeout(timeout); reject(error) })
    child.once('exit', code => {
      clearTimeout(timeout)
      reject(new UpdateError(code === 2 ? '找不到原安装目录，请从发布页下载安装。' : '更新助手未能验证安装包。'))
    })
    let reply = ''
    child.stdout.on('data', bytes => {
      reply += bytes.toString()
      if (reply.trim() !== 'ready') return
      clearTimeout(timeout)
      child.stdout.destroy()
      child.unref()
      resolve()
    })
  })
}
