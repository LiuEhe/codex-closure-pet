import { readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { isRecord, writeJson } from '../main/settings.js'
import type { UpdateView, UpdateControls } from '../main/update-view.js'
import { authenticate, day, discover, filename, newer, repository, stable, UpdateError } from './release.js'
import type { Package, Request, Signed } from './release.js'

interface Options {
  directory: string
  current: string
  key: string
  target: string
  fetcher: Request
  publish: (view: UpdateView) => void
  open: (url: string) => Promise<void>
  log: (message: string) => void
  scheduled: boolean
}

const hour = day / 24
const networkError = '无法连接 GitHub，请检查网络后重试。'

export class Updates implements UpdateControls {
  private data: UpdateView
  private file: string
  private cache: string
  private offered?: { signed: Signed; pkg: Package }
  private next = 0
  private limitedUntil = 0
  private timer?: NodeJS.Timeout
  private pending?: AbortController
  private closed = false

  constructor(private options: Options) {
    const {directory, current, key, target, log} = options
    this.file = join(directory, 'updates.json')
    this.cache = join(directory, 'updates')
    this.data = {auto:true, current, phase:'idle'}
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8'))
      if (!isRecord(saved)) return
      this.data.auto = saved.auto !== false
      const now = Date.now()
      if (typeof saved.checked === 'number' && saved.checked <= now && saved.checked > 0) this.data.checked = saved.checked
      if (typeof saved.next === 'number' && saved.next <= now + day) this.next = saved.next
      if (typeof saved.limitedUntil === 'number' && saved.limitedUntil <= now + day) this.limitedUntil = saved.limitedUntil
      if (saved.signed && isRecord(saved.signed)) {
        const signed = saved.signed as unknown as Signed
        const pkg = authenticate(signed, key, target)
        if (newer(pkg.version, current)) {
          this.offered = {pkg, signed}
          Object.assign(this.data, {phase:'available', version:pkg.version, size:pkg.size})
        } else {
          this.remove(pkg)
          this.next = 0
          this.save()
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.next = 0
        log('已忽略无效的更新记录')
      }
    }
  }

  protected remove(pkg: Package) {
    try { unlinkSync(join(this.cache, filename(pkg.version, this.options.target))) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.options.log('无法清理旧更新包')
    }
  }

  private save() {
    try {
      writeJson(this.file, {auto:this.data.auto, checked:this.data.checked, next:this.next,
        limitedUntil:this.limitedUntil, signed:this.offered?.signed})
    } catch { this.options.log('保存更新设置失败') }
  }

  view() { return {...this.data} }

  private show(phase: UpdateView['phase'], extra: Partial<UpdateView> = {}) {
    if (this.closed) return
    const pkg = this.offered?.pkg
    const {current, checked, auto} = this.data
    this.data = {current, checked, auto, phase, version:pkg?.version, size:pkg?.size, ...extra}
    this.options.publish(this.view())
  }

  start() { this.schedule(60_000) }

  private schedule(delay = 0) {
    clearTimeout(this.timer)
    if (this.closed || !this.options.scheduled || !this.data.auto) return
    const wait = Math.max(delay, Math.max(this.next, this.limitedUntil) - Date.now())
    this.timer = setTimeout(() => this.resume(), Math.min(wait, day))
  }

  resume() {
    if (!this.data.auto || this.closed || !this.options.scheduled) return
    if (Date.now() < Math.max(this.next, this.limitedUntil)) return this.schedule()
    if (this.pending || this.data.phase === 'installing') return this.schedule(60_000)
    void this.check(false)
  }

  private async check(manual: boolean) {
    if (this.pending || this.closed || this.data.phase === 'installing') return
    const before = this.data.phase
    if (this.limitedUntil > Date.now()) {
      if (manual) this.show('error', {message:'GitHub 访问受限，请稍后重试。'})
      return
    }
    const operation = this.pending = new AbortController()
    const {fetcher, current, key, target} = this.options
    if (manual) this.show('checking')
    try {
      const result = await discover(fetcher, current, key, target,
        AbortSignal.any([operation.signal, AbortSignal.timeout(20000)]))
      if (this.closed) return
      const old = this.offered?.pkg
      const same = old && old.version === result?.pkg.version && old.sha256 === result.pkg.sha256
      if (old && !same) this.remove(old)
      this.offered = result
      this.data.checked = Date.now()
      this.next = this.data.checked + day
      this.show(!result ? 'upToDate' : same && before === 'ready' ? 'ready' : 'available')
    } catch (error) {
      if (this.closed) return
      if (error instanceof UpdateError && error.retryAt) this.limitedUntil = error.retryAt
      this.next = Date.now() + hour
      if (manual) this.show('error', {message:error instanceof UpdateError ? error.message : networkError})
    } finally {
      this.pending = undefined
      if (!this.closed) { this.save(); this.schedule() }
    }
  }

  command(action: unknown) {
    if (this.closed || this.data.phase === 'installing') return
    if (typeof action === 'boolean') {
      this.data.auto = action
      this.save()
      this.schedule(60000)
      this.options.publish(this.view())
    } else if (action === 'check') void this.check(true)
    else if (action === 'notes') {
      const version = this.data.version
      const page = repository + '/releases/' + (stable(version) ? 'tag/v' + version : 'latest')
      void this.options.open(page).catch(() => this.options.log('无法打开发布页'))
    }
  }

  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.pending?.abort()
  }
}
