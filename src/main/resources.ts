import { artwork } from '../pet/effects/art.js'
import { app, protocol } from 'electron'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const page = 'pet://app/index.html'

protocol.registerSchemesAsPrivileged([{
  scheme: 'pet',
  privileges: { standard: true, secure: true, supportFetchAPI: true },
}])

export const settingsPage = 'pet://app/panel.html'

const mime: Record<string, string> = {
  css:'text/css; charset=utf-8', html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8',
  json: 'application/json', atlas: 'text/plain; charset=utf-8',
  png: 'image/png', ogg: 'audio/ogg', woff2: 'font/woff2',
}
const assets = /^(?:\/assets\/(?:spine\/ac_s_closur_spine\.(?:atlas|json|png)|vendor\/spine-(?:webgl|canvas)\.js|audio\/(?:click|coin|fail|turnfail)\.ogg|fonts\/ark-pixel-12px-zh_hans\.woff2))$/

export function registerResources(materialRoot: string) {
  const root = app.getAppPath()
  protocol.handle('pet', async (request) => {
    const url = new URL(request.url)
    if (url.host !== 'app' || url.username || url.password || request.method !== 'GET') {
      return new Response(null, { status: 404 })
    }
    const gift=/^\/effects\/(coffee|parts|cake|tools)\.svg$/.exec(url.pathname)
    if (gift) return new Response(artwork(gift[1]),{headers:{'Content-Type':'image/svg+xml','X-Content-Type-Options':'nosniff'}})
    let file: string
    if (url.pathname === '/index.html') file = join(root, 'src', 'renderer', 'index.html')
    else if (['/terminal/index.html','/terminal/app.js','/terminal/shop.js','/terminal/work.js','/terminal/pin.html','/terminal/pin.js','/terminal/styles.css'].includes(url.pathname)) {
      file=join(root,'src','renderer',url.pathname.slice(1))
    } else if (url.pathname==='/terminal/icon.png') file=join(root,'icon.png')
    else if (url.pathname === '/panel.html' || url.pathname === '/panel.js' || url.pathname === '/timers.js') file = join(root, 'src', 'renderer', url.pathname.slice(1))
    else if (['/dialogue.js', '/dialogue-catalog.js', '/animation/pose.js', '/animation/walk.js', '/interaction/pointer.js',
      '/animation/gaze.js', '/animation/touch.js', '/animation/sleep.js', '/effects/particles.js','/effects/art.js'].includes(url.pathname)) {
      file = join(root, 'build', 'pet', url.pathname.slice(1))
    } else if (url.pathname === '/pet.js') file = join(root, 'assets', 'pet.js')
    else if (assets.test(url.pathname)) {
      file = join(materialRoot, url.pathname.slice('/assets/'.length))
    } else return new Response(null, { status: 404 })

    try {
      const bytes = await readFile(file)
      return new Response(new Uint8Array(bytes), {
        headers: { 'Content-Type': mime[file.split('.').at(-1)!], 'X-Content-Type-Options': 'nosniff' },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}
