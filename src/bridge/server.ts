import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { writeJson } from '../main/settings.js'
import { parseEvent } from './events.js'
import type { Event } from './events.js'

const MAX_BODY = 2048

export async function openBridge(file: string, accept: (event: Event) => void, log: (message: string) => void) {
  const token = randomBytes(32).toString('hex')
  const expected = Buffer.from('Bearer ' + token)
  const server = createServer({ maxHeaderSize: 4096 }, (req, res) => {
    const finish = (status: number) => {
      res.writeHead(status, { Connection: 'close', 'Cache-Control': 'no-store' })
      res.end()
    }
    const length = Number(req.headers['content-length'])
    if (req.method !== 'POST' || req.url !== '/event' || req.headers.origin ||
        req.socket.remoteAddress !== '127.0.0.1') { finish(404); return }
    const auth = Buffer.from(req.headers.authorization ?? '')
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) { finish(401); return }
    if (req.headers['content-type'] !== 'application/json' ||
        !Number.isSafeInteger(length) || length < 1 || length > MAX_BODY) { finish(400); return }
    const parts: Buffer[] = []
    let received = 0
    req.on('data', (chunk: Buffer) => {
      received += chunk.length
      if (received > MAX_BODY) req.destroy()
      else parts.push(chunk)
    })
    req.on('error', () => {})
    req.on('end', () => {
      let event: Event | undefined
      try { event = parseEvent(JSON.parse(Buffer.concat(parts).toString('utf8'))) } catch { /* Invalid JSON. */ }
      if (!event || received !== length) { finish(400); return }
      try { accept(event) }
      catch { log('处理桌宠桥接事件失败'); finish(500); return }
      finish(204)
    })
  })
  server.maxConnections = 32
  server.setTimeout(500, (socket) => socket.destroy())
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject)
        server.on('error', () => log('桌宠事件桥出错'))
        resolve()
      })
    })
    const { port } = server.address() as AddressInfo
    writeJson(file, { version: 1, port, token })
  } catch (error) {
    server.close()
    throw error
  }
  return function close() {
    server.close()
    server.closeAllConnections()
    try { rmSync(file, { force: true }) } catch { log('清理桌宠桥接描述符失败') }
  }
}
