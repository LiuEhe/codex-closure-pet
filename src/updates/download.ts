import { createHash } from 'node:crypto'
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { asset, request, UpdateError, type Package, type Request } from './release.js'

export async function validatePackage(path: string, pkg: Package, signal: AbortSignal) {
  const invalid = new UpdateError('安装包校验失败，请重新下载。')
  const stat = await lstat(path)
  if (!stat.isFile() || stat.size !== pkg.size) throw invalid
  const file = await open(path, 'r')
  const hash = createHash('sha256')
  try {
    for await (const chunk of file.createReadStream({autoClose:false, signal})) hash.update(chunk)
    if (hash.digest('hex') !== pkg.sha256) throw invalid
  } finally { await file.close() }
}

export async function download(fetcher: Request, pkg: Package, path: string, signal: AbortSignal,
    progress: (received: number, speed: number) => void, verifying: () => void) {
  const partial = path + '.part'
  await mkdir(dirname(path), {recursive:true, mode:0o700})
  const parent = await lstat(dirname(path))
  if (!parent.isDirectory()) throw new UpdateError('更新目录不可用。')
  await unlink(partial).catch(error => { if (error.code !== 'ENOENT') throw error })
  const file = await open(partial, 'wx', 0o600)
  try {
    try {
      const response = await request(fetcher, asset(pkg.version, pkg.name), signal)
      const length = response.headers.get('content-length')
      if (length !== null && Number(length) !== pkg.size) {
        await response.body?.cancel()
        throw new UpdateError('下载大小与清单不一致。')
      }
      let received = 0
      let last = performance.now()
      let lastSize = 0
      for await (const chunk of response.body!) {
        signal.throwIfAborted()
        received += chunk.length
        if (received > pkg.size) throw new UpdateError('下载大小超过清单限制。')
        await file.writeFile(chunk)
        const now = performance.now()
        if (now - last >= 250 || received === pkg.size) {
          progress(received, 1000 * (received - lastSize) / Math.max(1, now - last))
          lastSize = received
          last = now
        }
      }
      if (received !== pkg.size) throw new UpdateError('下载不完整，请重新下载。')
      await file.sync()
    } finally { await file.close() }
    signal.throwIfAborted()
    verifying()
    await validatePackage(partial, pkg, signal)
    signal.throwIfAborted()
    await rename(partial, path)
  } catch (error) {
    await unlink(partial).catch(() => {})
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC') throw new UpdateError('磁盘空间不足，请清理后重试。')
    throw error
  }
}
