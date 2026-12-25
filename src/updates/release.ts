import { createPublicKey, verify } from 'node:crypto'
import { isRecord } from '../main/settings.js'

export const repository = 'https://github.com/LiuEhe/codex-closure-pet'
export const latest = 'https://api.github.com/repos/LiuEhe/codex-closure-pet/releases/latest'
const distribution = new Set(['release-assets.githubusercontent.com', 'objects.githubusercontent.com'])
export const day = 86_400_000
export type Request = (url: string, init: RequestInit) => Promise<Response>
export type Target = 'win32-x64' | 'darwin-arm64'
export type Signed = { json: string; signature: string }
export type Package = { version: string; name: string; size: number; sha256: string; edSignature?: string }

export class UpdateError extends Error {
  constructor(message: string, readonly retryAt?: number) { super(message) }
}

export function stable(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){2}$/.test(value)
}

export function newer(version: string, current: string) {
  const base = current.split(/[+-]/)[0]
  if (!stable(version) || !stable(base)) throw new UpdateError('无法识别版本号。')
  const local = base.split('.').map(Number)
  for (const [i, part] of version.split('.').entries()) {
    if (+part !== local[i]) return +part > local[i]
  }
  return current.startsWith(base + '-')
}

export function filename(version: string, target: string) {
  if (!stable(version) || (target !== 'win32-x64' && target !== 'darwin-arm64')) {
    throw new UpdateError('没有适用于本机的安装包。')
  }
  return 'Codex-Closure-Pet-' + version + (target === 'win32-x64' ? '-x64-Setup.exe' : '-mac-arm64.dmg')
}

export function authenticate(data: Signed, key: string, target: string, tag?: string): Package {
  if (!key) throw new UpdateError('此构建未配置更新公钥，请使用官方安装包。')
  try {
    const publicKey = createPublicKey({key:Buffer.from(key, 'base64'), type:'spki', format:'der'})
    if (publicKey.asymmetricKeyType !== 'ed25519' || typeof data.json !== 'string' ||
        !verify(null, Buffer.from(data.json), publicKey, Buffer.from(data.signature, 'base64'))) throw new Error()
  } catch { throw new UpdateError('更新清单签名无效，已停止更新。') }
  let value: unknown
  try { value = JSON.parse(data.json) } catch { throw new UpdateError('更新清单格式错误。') }
  if (!isRecord(value) || value.schema !== 1 || !stable(value.version) || (tag && tag !== 'v' + value.version)
    || !isRecord(value.files)) throw new UpdateError('发布版本与更新清单不匹配。')
  const name = filename(value.version, target)
  const file = value.files[target]
  if (!isRecord(file) || file.name !== name || typeof file.size !== 'number' || !Number.isSafeInteger(file.size)
    || file.size <= 0 || file.size > 1024 ** 3 || typeof file.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256)) {
    throw new UpdateError('缺少适用于本机的有效安装包。')
  }
  const edSignature = target === 'darwin-arm64' ? file.edSignature : undefined
  if (target === 'darwin-arm64' && (typeof edSignature !== 'string' || !/^[\w+/]{86}==$/.test(edSignature))) {
    throw new UpdateError('缺少有效的 macOS 更新签名。')
  }
  return {version:value.version, name, size:file.size, sha256:file.sha256,
    edSignature: typeof edSignature === 'string' ? edSignature : undefined}
}

export function asset(version: string, name: string) {
  return repository + '/releases/download/v' + version + '/' + name
}

// The only initial URLs are assembled locally. Do not follow arbitrary API or release redirects.
export async function request(fetcher: Request, url: string, signal: AbortSignal) {
  for (let hop = 0; hop < 4; hop++) {
    signal.throwIfAborted()
    const response = await fetcher(url, {signal, redirect:'manual', credentials:'omit',
      headers:{'User-Agent':'Codex-Closure-Pet', 'Accept-Encoding':'identity'}})
    if (response.status === 200 && response.body) return response
    await response.body?.cancel()
    if ([301,302,303,307,308].includes(response.status)) {
      const next = new URL(response.headers.get('location') || '', url)
      if (next.protocol !== 'https:' || next.port || next.username || next.password || !distribution.has(next.hostname)) {
        throw new UpdateError('更新地址异常，已停止连接。')
      }
      url = next.href
      continue
    }
    if (response.status === 403 || response.status === 429) {
      const wait = response.headers.get('retry-after')
      const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000
      const retryAt = wait ? (Number.isFinite(+wait) ? Date.now() + 1000 * +wait : Date.parse(wait)) : reset
      throw new UpdateError('GitHub 暂时限制访问，请稍后重试。', Math.max(Date.now() + 60000, retryAt || 0))
    }
    throw new UpdateError('暂时无法获取发布文件（HTTP ' + response.status + '）。')
  }
  throw new UpdateError('更新地址重定向次数过多。')
}

async function text(fetcher: Request, url: string, signal: AbortSignal, limit: number) {
  const response = await request(fetcher, url, signal)
  const parts = []
  for await (const chunk of response.body!) {
    limit -= chunk.length
    if (limit < 0) throw new UpdateError('更新信息过大。')
    parts.push(chunk)
  }
  return Buffer.concat(parts).toString('utf8')
}

export async function discover(fetcher: Request, current: string, key: string, target: string, signal: AbortSignal) {
  const release = JSON.parse(await text(fetcher, latest, signal, 512 * 1024))
  const tag = release?.tag_name
  if (release?.draft !== false || release.prerelease !== false || typeof tag !== 'string' ||
      !tag.startsWith('v') || !stable(tag.slice(1))) throw new UpdateError('未找到有效的正式版本。')
  const version = tag.slice(1)
  if (!newer(version, current)) return
  const json = await text(fetcher, asset(version, 'update.json'), signal, 16384)
  const signature = await text(fetcher, asset(version, 'update.json.sig'), signal, 256)
  const pkg = authenticate({json, signature}, key, target, tag)
  if (!Array.isArray(release.assets) || !release.assets.some((item: unknown) =>
    isRecord(item) && item.name === pkg.name && item.size === pkg.size && item.state === 'uploaded')) {
    throw new UpdateError('安装包尚未发布完整，请稍后重试。')
  }
  return {signed:{json, signature}, pkg}
}
