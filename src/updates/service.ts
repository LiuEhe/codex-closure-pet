import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { isRecord, writeJson } from '../main/settings.js'
import type { UpdateView, UpdateControls } from '../main/update-view.js'
import { authenticate, day, discover, filename, newer, repository, stable, UpdateError } from './release.js'
import type { Package, Request, Signed } from './release.js'
import { download, validatePackage } from './download.js'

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
  confirm: (version: string) => Promise<boolean>
  install: (pkg: Package, path: string) => Promise<void>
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
  private attempted?: string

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
      if (this.data.checked && saved.upToDate === current) this.data.phase = 'upToDate'
      if (typeof saved.next === 'number' && saved.next <= now + day) this.next = saved.next
      if (typeof saved.limitedUntil === 'number' && saved.limitedUntil <= now + day) this.limitedUntil = saved.limitedUntil
      if (saved.signed && isRecord(saved.signed)) {
        const signed = saved.signed as unknown as Signed
        const pkg = authenticate(signed, key, target)
        if (newer(pkg.version, current)) {
          this.offered = {pkg, signed}
          Object.assign(this.data, {phase:'available', version:pkg.version, size:pkg.size})
          if (saved.attempted === pkg.version) this.attempted = pkg.version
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

  private remove(pkg: Package) {
    try { unlinkSync(join(this.cache, filename(pkg.version, this.options.target))) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.options.log('无法清理旧更新包')
    }
  }

  private save() {
    try {
      writeJson(this.file, {auto:this.data.auto, checked:this.data.checked, next:this.next,
        upToDate:this.data.phase === 'upToDate' ? this.data.current : undefined,
        limitedUntil:this.limitedUntil, signed:this.offered?.signed, attempted:this.attempted})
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

  start() {
    this.schedule(60_000)
    const pkg = this.offered?.pkg
    if (!pkg) return
    const path = join(this.cache, pkg.name)
    try { unlinkSync(path + '.part') } catch { /* no interrupted download */ }
    if (existsSync(path)) void this.validate(false)
    else if (this.attempted) this.show('error', {retry:'download',message:'上次更新未完成，请重新下载。'})
  }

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
    const before = this.view()
    if (this.limitedUntil > Date.now()) {
      if (manual) this.show('error', {message:'GitHub 访问受限，请稍后重试。',retry:before.phase === 'ready' ? 'install' : before.retry})
      return
    }
    const operation = this.pending = new AbortController()
    const {fetcher, current, key, target} = this.options
    this.show('checking')
    try {
      const result = await discover(fetcher, current, key, target,
        AbortSignal.any([operation.signal, AbortSignal.timeout(20000)]))
      if (this.closed) return
      const old = this.offered?.pkg
      const same = old && old.version === result?.pkg.version && old.sha256 === result.pkg.sha256
      if (old && !same) { this.remove(old); this.attempted = undefined }
      this.offered = result
      this.data.checked = Date.now()
      this.next = this.data.checked + day
      const cached = same && (before.phase === 'ready' || before.retry === 'install')
      this.show(!result ? 'upToDate' : cached ? 'ready' : 'available')
    } catch (error) {
      if (this.closed) return
      if (error instanceof UpdateError && error.retryAt) this.limitedUntil = error.retryAt
      this.next = Date.now() + hour
      if (manual) this.show('error', {message:error instanceof UpdateError ? error.message : networkError,
        retry:before.phase === 'ready' ? 'install' : before.retry})
      else this.show(before.phase, {message:before.message, retry:before.retry})
    } finally {
      this.pending = undefined
      if (!this.closed) { this.save(); this.schedule() }
    }
  }

  private async transfer() {
    const pkg = this.offered?.pkg
    if (!pkg || this.pending || !(this.data.phase === 'available' || this.data.retry === 'download')) return
    if (this.limitedUntil > Date.now()) {
      this.show('error', {retry:'download', message:'GitHub 访问受限，请稍后重试。'})
      return
    }
    const operation = this.pending = new AbortController()
    this.show('downloading')
    try {
      const signal = AbortSignal.any([operation.signal, AbortSignal.timeout(30 * 60_000)])
      await download(this.options.fetcher, pkg, join(this.cache, pkg.name), signal,
        (received, speed) => this.show('downloading', {received, speed}), () => this.show('verifying'))
      this.attempted = undefined
      this.save()
      this.show('ready')
    } catch (error) {
      if (operation.signal.aborted) this.show('available')
      else {
        if (error instanceof UpdateError && error.retryAt) { this.limitedUntil = error.retryAt; this.save() }
        this.show('error', {retry:'download', message:error instanceof UpdateError ? error.message :
          '下载失败，请检查网络和磁盘空间。'})
      }
    } finally { this.pending = undefined }
  }

  private async validate(install: boolean) {
    if (!this.offered || this.pending) return
    const {pkg} = this.offered
    const path = join(this.cache, pkg.name)
    const operation = this.pending = new AbortController()
    let verified = false
    try {
      if (install && !await this.options.confirm(pkg.version)) return
      if (this.closed) return
      this.show('verifying')
      await validatePackage(path, pkg, operation.signal)
      if (this.closed) return
      verified = true
      if (!install) {
        if (this.attempted) this.show('error', {retry:'install', message:'上次更新未完成，可重试或前往发布页。'})
        else this.show('ready')
        return
      }
      this.show('installing', this.options.target === 'win32-x64'
        ? {message:'正在启动安装程序，请留意 Windows 的安全提示。'} : {})
      this.attempted = pkg.version
      this.save()
      await this.options.install(pkg, path)
    } catch (error) {
      if (this.closed) return
      if (!verified) this.remove(pkg)
      // A rejected handoff never started the installer. Keep the verified download
      // ready on the next launch instead of reporting an interrupted installation.
      if (verified && this.options.target === 'win32-x64') {
        this.attempted = undefined
        this.save()
      }
      this.show('error', {retry:verified ? 'install' : 'download', message:error instanceof UpdateError ? error.message :
        verified ? '安装未完成，请重试或前往发布页。' : '安装包不可用，请重新下载。'})
    } finally { this.pending = undefined }
  }

  command(action: unknown) {
    if (this.closed || this.data.phase === 'installing') return
    if (typeof action === 'boolean') {
      this.data.auto = action
      this.save()
      this.schedule(60000)
      this.options.publish(this.view())
    } else if (action === 'check') void this.check(true)
    else if (action === 'download') void this.transfer()
    else if (action === 'cancel' && this.data.phase === 'downloading') this.pending?.abort()
    else if (action === 'install' && (this.data.phase === 'ready' || this.data.retry === 'install')) void this.validate(true)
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
