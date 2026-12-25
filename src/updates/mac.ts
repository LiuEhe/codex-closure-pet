import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { UpdateError, type Package } from './release.js'

// Only the native helper receives the short-lived credential, over stdin.
// Serve exactly the already verified DMG and its appcast, never arbitrary paths.
export async function serveUpdate(pkg: Package, path: string) {
  const token = randomBytes(32).toString('hex')
  let host = ''
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control','no-store')
    if (req.method !== 'GET' || req.headers.host !== host || req.headers.origin !== undefined ||
        req.headers.authorization !== 'Bearer ' + token) {
      res.writeHead(403).end()
      return
    }
    if (req.url === '/appcast.xml') {
      res.setHeader('Content-Type','application/xml; charset=utf-8')
      res.end('<?xml version="1.0" encoding="utf-8"?>' +
        '<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle"><channel>' +
        '<title>Codex Closure Pet</title><item><title>v' + pkg.version + '</title>' +
        '<sparkle:version>' + pkg.version + '</sparkle:version>' +
        '<sparkle:shortVersionString>' + pkg.version + '</sparkle:shortVersionString>' +
        '<sparkle:minimumSystemVersion>13.0</sparkle:minimumSystemVersion>' +
        '<enclosure url="http://' + host + '/update.dmg" type="application/octet-stream" length="' + pkg.size +
        '" sparkle:edSignature="' + pkg.edSignature + '"/></item></channel></rss>')
    } else if (req.url === '/update.dmg') {
      res.writeHead(200, {'Content-Type':'application/octet-stream', 'Content-Length':pkg.size})
      void pipeline(createReadStream(path),res).catch(() => res.destroy())
    } else res.writeHead(404).end()
  })
  await new Promise<void>((resolve,reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Invalid address')
  host = '127.0.0.1:' + address.port
  function close() {
    clearTimeout(deadline)
    server.close()
    server.closeAllConnections()
  }
  const deadline = setTimeout(close, 5 * 60_000)
  return {port:address.port, token, close}
}

export async function installMac(resources: string, pkg: Package, path: string) {
  const feed = await serveUpdate(pkg, path)
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(join(resources, 'PetUpdate'), [], {stdio:['pipe','ignore','ignore'],detached:true})
      child.once('error', reject)
      child.stdin.on('error', reject)
      child.stdin.end(JSON.stringify({port:feed.port, token:feed.token, version:pkg.version}))
      child.once('exit', code => {
        if (code === 0) resolve()
        else reject(new UpdateError('未能安装更新。请确认桌宠已移至「应用程序」并允许系统安装。'))
      })
    })
  } finally { feed.close() }
}
