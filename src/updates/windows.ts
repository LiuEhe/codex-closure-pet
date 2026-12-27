import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { UpdateError, type Package } from './release.js'

export async function installWindows(resources: string, pkg: Package, path: string) {
  // The helper exits before the pet, so it can run from the installation itself.
  const helper = join(resources, 'Update.exe')
  // Preserve the Windows Internet zone even though the download used Node's HTTP stack.
  try {
    await writeFile(path + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://github.com/\r\n')
  } catch {
    throw new UpdateError('无法写入安装包来源标记，请从发布页手动安装。')
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn(helper, [String(process.pid), path, pkg.sha256], {
      cwd:resources, windowsHide:true, stdio:['ignore','pipe','ignore'],
    })
    const timeout = setTimeout(() => { child.kill(); reject(new UpdateError('更新助手启动超时。')) }, 30000)
    let reply = ''
    child.stdout.on('data', bytes => {
      reply += bytes.toString()
      // Windows may wait for the user to approve SmartScreen or UAC.
      if (reply.startsWith('launching')) clearTimeout(timeout)
    })
    child.once('error', () => {
      clearTimeout(timeout)
      reject(new UpdateError('无法启动更新助手，请从发布页手动安装。'))
    })
    child.once('close', code => {
      clearTimeout(timeout)
      if (code === 0 && /^launching\r?\nstarted$/.test(reply.trim())) return resolve()
      const errors: Record<number,string> = {
        2: '找不到原安装目录，请从发布页手动安装。',
        3: '安装包校验失败，请重新下载。',
        6: '已取消 Windows 授权，桌宠将继续运行。',
        7: 'Windows 拒绝启动安装程序，请检查权限或从发布页手动安装。',
      }
      reject(new UpdateError(errors[code ?? -1] ?? '安装程序未能启动，请重试或从发布页手动安装。'))
    })
  })
}
