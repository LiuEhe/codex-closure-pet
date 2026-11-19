# Codex Closure Pet

Windows 10/11 x64 桌宠。可露希尔在独立透明窗口中运行，未连接 Codex 时播放原版待机动画。已启用并信任 Hooks 的本地 Codex 会话可以驱动思考、工具执行、审批提醒和中断反馈。

## 开发启动

需要 Node.js 22.12+。从包含原始本地素材的源码目录执行：

```powershell
npm ci
npm start
```

首次启动时 Electron npm 包会下载 Windows 运行时。开发模式的托盘里有「模拟动画」。左键点击角色会随机播放原版 `Interact` 的一段。按住拖动时保持当前姿势，松开后恢复动画并沿用四分区吸附。透明像素支持鼠标穿透。右键角色或从托盘打开设置。置顶、隐藏、显示、退出和安装版开机启动都在托盘菜单中。

## 连接 Codex

### 安装官方本地插件

保持桌宠运行，并保证 `node.exe` 在 Codex 客户端进程的 PATH 里。以当前用户从源码目录运行：

```powershell
.\scripts\codex-plugin.ps1 -Action Install
```

脚本先备份现有 `config.toml`，再调用 `codex plugin marketplace add` 和 `codex plugin add` 安装。重启客户端，在 CLI 输入 `/hooks`，或在 Codex Desktop 打开 **Settings → Hooks**，审阅并信任 **Codex Closure Pet** 的钩子。随后以新本地会话验证。插件更新后按客户端提示重新审阅。

本机 CLI 为 `0.169.0-alpha.11.1`。它能安装原生 `.codex-plugin/plugin.json` 插件，内置 App Server 的 `hooks/list` 能发现包中的 Hooks，安装后状态为未信任。测试中，便携格式根 `plugin.json` 可以安装，但本机 `hooks/list` 返回空列表，因此本项目采用 Codex 原生清单。[OpenAI 插件本地安装说明](https://developers.openai.com/plugins/build/plugins) · [便携清单 Hooks 上游问题](https://github.com/openai/codex/issues/47925)

Codex Desktop 本机安装版本为 `26.1111.2228.0`。官方文档说明 Desktop 与 CLI 支持审阅本地 Hooks。Desktop、VS Code 扩展和远程会话的实际投递取决于各客户端版本、执行环境及管理员策略。[Codex Hooks 文档](https://learn.chatgpt.com/docs/hooks)

### 启用 CLI 完成通知

`notify` 可单独使用，也可与插件同时使用。它只能提供文档列出的 `agent-turn-complete`，想在 CLI 收到完成庆祝时启用它。先备份：

```powershell
$codexDir = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }
$codexConfig = Join-Path $codexDir 'config.toml'
if (Test-Path -LiteralPath $codexConfig) {
  Copy-Item -LiteralPath $codexConfig -Destination ($codexConfig + '.closure-pet-' + (Get-Date -Format 'yyyyMMdd-HHmmss-ffff') + '.bak')
}
.\scripts\codex-plugin.ps1 -Action NotifySnippet
```

把输出的 `notify = [...]` 加到用户配置首个 TOML 表之前。如果已有 `notify`，保留原值并使用 Hooks，或自行把两条通知通过一个调度命令组合。数组是一个可执行文件及其参数，Codex 会把 JSON 追加为最后一个参数。测试确认本机 CLI 的 `--strict-config` 接受该键，且执行任务时确实调用了通知程序。Desktop 的外部 `notify` 投递待验证。[Codex notify 文档](https://learn.chatgpt.com/docs/config-file/config-advanced#notify)

### 状态与原版动画

| 来源 | 表现 |
|---|---|
| 空闲 | `Idle` |
| `UserPromptSubmit` / `PreModelRequest` | 思考，`Special_B` 原版点头循环；模型继续请求时恢复活动 |
| `PreToolUse` / `PostToolUse` | 工作，`Special_B` 连贯播放；最后一个工具结束后回思考 |
| `PermissionRequest` | `Special_A` 和像素审批气泡 |
| `Stop` | 结束活动，短暂等待同轮通知后可显示中性提示 |
| `agent-turn-complete` | `Happy`、原版音效和气泡，随后待机 |
| `Interrupt` | `Sad_Begin`、原版中断音效和气泡 |
| `SessionEnd` | 清理对应会话的活动状态 |
| 开发模式说话、错误模拟 | `Talk` 播完整段、`Sad_Begin` 错误反馈 |

钩子只转发会话、轮次、工具调用 ID 和事件类型。任务期间的钩子在后台运行，Codex 在会话关闭时同步发出 `SessionEnd`，该命令由 Codex 限时 1 秒，本地回环请求最多等 160 毫秒。桌宠处理重复和乱序工具事件，并在其他轮次活跃时优先展示活动。审批指示在模型继续、轮次结束或两分钟超时后收起。强制杀死 Codex 或丢失结束事件时，桌宠在最后活动 15 分钟后回到待机。

普通 `Stop` 可以继续同一轮。完成动画反映轮次完成通知。Hooks/notify 缺少稳定的文字增量和所有轮次错误的信号，所以 `TALKING` 和 `ERROR` 在当前应用里可通过开发菜单验证。App Server 提供 JSON-RPC `turn/completed` 终态和 `item/agentMessage/delta`，适合拥有会话连接的适配器。单独启动一个 App Server 不会自动订阅已打开的 Desktop 聊天，本项目的日常联动由原客户端 Hooks 驱动。[App Server 协议](https://learn.chatgpt.com/docs/app-server)

## Windows 本机安装

```powershell
npm ci
npm run dist:win
```

运行 `dist/Codex-Closure-Pet-1.0.2-x64-Setup.exe`。安装程序未签名。首次启动如果缺少素材，会打开 Windows 目录选择器。选择个人持有的原项目目录或其中的 `assets` 文件夹，即可校验 SHA256、导入到 `%APPDATA%\Codex Closure Pet\assets` 并启动桌宠。目录选错或素材损坏时可以重新选择。取消后，下次启动可继续导入。已导入完整素材的用户直接进入桌宠。

也可提前运行 `npm run assets:import` 使用仓库素材，或用 `npm run assets:import -- 'D:\路径\assets'` 指定本地目录。安装包包含应用、Electron、从参考图截取的头像图标和校验清单。素材授权见 [NOTICE.md](NOTICE.md)。开发仓库及本地素材应保持私有。

桌宠设置保存在 `%APPDATA%\Codex Closure Pet\settings.json`。备份或恢复该文件前先退出桌宠。卸载时先退出桌宠，再从 Windows「已安装的应用」卸载；安装器会清理本应用的启动项。独立移除 Codex 插件可运行：

```powershell
.\scripts\codex-plugin.ps1 -Action Uninstall
```

如果手工配置了 `notify`，卸载时只移除本应用添加的那一行。配置恢复时优先从备份取回本应用改动涉及的键，保留备份之后的其他修改。Windows 卸载会保留设置、本地素材和日志，确认无需保留后可手动移除对应应用数据目录。

## 源码与验证

| 部分 | 职责 |
|---|---|
| `assets/pet.js` | 原版 Spine 加载、WebGL 与 Canvas 渲染、动画调度、点击段、音效及像素气泡 |
| `src/main/`、`src/preload/` | 自定义本地资源协议、透明窗口、DPI、托盘、设置、最小 IPC |
| `codex-plugin/`、`src/bridge/`、`src/pet/` | Hook/notify 转换、带令牌的回环桥、独立 TS 状态机 |
| `scripts/`、`packaging/`、`electron-builder.yml` | 插件安装与备份、本地素材导入、Windows 安装包 |
| `assets.sha256`、`tests/` | 原始素材基线、状态机与桥测试、Windows GUI/CLI 联调 |

改造前，Cordis 的 `apply(root)` 注入前端并注册 `agent/assistant-stream`、`tools/result`、`agent/error`、`agent/status` 和 `session/event`，还负责余额、计费与配置接口。原前端通过定时 HTTP 拉状态，使用 alpha 命中、浏览器拖动拦截及 Web Animations 气泡效果。独立版移除了这些宿主路由、计费逻辑、Cordis 入口和语言包。

模型为 Spine 3.8.99，实际动画是 `Default`、`Happy`、`Idle`、`Interact`、`Sad_Begin`、`Sad_Idle`、`Special_A`、`Special_B`、`Talk`。原版 `base / work / overlay` 是软件层级，最终在 Spine Track 0 混合。原始待机是 `Idle` 循环。随机时序出现在 `Special_B` 点头循环和点击段，调度逻辑随渲染器保留。

```powershell
npm test
npm run test:electron
npm run test:electron -- --canvas
npm run test:electron -- --drag
npm run test:electron -- --first-run
npm run test:electron -- --codex
npm run verify:assets
```

`--codex` 使用真实 CLI、临时 Codex 配置和本地模拟模型，验证通知对动画的影响并核实 App Server 的插件加载。其余 Electron 冒烟测试清空子进程 PATH，覆盖没有 Codex 可执行文件的桌宠启动。真实桌面体验仍需在目标机器检查跨显示器拖动与点击穿透、登录自启、Desktop 信任后投递和安装/卸载。
