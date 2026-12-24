export interface UpdateView {
  current: string
  auto: boolean
  checked?: number
  version?: string
  size?: number
  received?: number
  speed?: number
  message?: string
  retry?: 'check' | 'download' | 'install'
  phase: 'idle' | 'checking' | 'upToDate' | 'available' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'error'
}

export interface UpdateControls {
  view(): UpdateView
  command(action: unknown): void
}

export function updateLabel(state?: UpdateView) {
  if (!state) return '检查更新…'
  switch (state.phase) {
    case 'checking': return '正在检查更新…'
    case 'downloading': return '正在下载更新 ' + Math.floor(100 * (state.received ?? 0) / state.size!) + '%'
    case 'verifying': return '正在校验更新…'
    case 'ready': return '安装更新并重启…'
    case 'installing': return '正在安装更新…'
    case 'error': return '重试更新…'
    default: return state.version ? '● 发现新版本 v' + state.version : '检查更新…'
  }
}
