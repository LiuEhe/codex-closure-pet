# Codex Closure Pet

支持 Windows 10/11 x64 和 macOS 13+ 的桌宠。可露希尔在独立透明窗口中运行，未连接 Codex 时播放原版待机动画。已启用并信任 Hooks 的本地 Codex 会话可以驱动思考、工具执行、审批提醒和中断反馈。

## v1.2.0 提醒与番茄钟

右键可露希尔，默认显示「桌宠」页，原有外观、动作和 Codex 额度设置都在这里。切换到「提醒」或「番茄钟」即可使用本地计时功能，也可以从托盘直接进入。无需连接 Codex，从 v1.1.0 升级无需重新安装插件。

- **定时提醒**　在「提醒」页点「＋ 新增」，输入最多 80 个字符，选择倒计时、指定日期时间、每天或指定星期，保存后按下次触发时间排序。可编辑、停用或删除。一次性提醒触发后显示「已完成」。重新启用倒计时会从设定分钟数重新开始。
- **喝水提醒**　默认关闭。开启后每天 09:00 至 18:00 每 60 分钟提醒一次，首次 10:00，最后一次 18:00。可更改间隔、当日时段和星期，点「保存喝水设置」生效。睡眠和退出期间错过的喝水提醒会跳过。
- **番茄钟**　点「开始专注」开始 25 分钟专注，结束后自动短休 5 分钟，每 4 轮改为长休 15 分钟。可暂停、继续、提前结束或跳过休息。休息后手动开始下一轮。时长可设为 1 至 180 分钟，长休间隔可设为 1 至 12 轮，修改后从下一阶段起生效。提前结束仅累计实际专注时间，不增加轮数。今日统计按本机时间在零点清零。
- **桌面倒计时**　默认开启，专注时紫蓝色，休息时绿色，暂停时灰色。气泡出现时倒计时会暂时隐藏。可在「番茄钟」页关闭显示，也可以在托盘查看剩余时间并控制计时。

关闭面板、隐藏桌宠或 Codex 工作时计时继续。电脑睡眠或正常退出桌宠会暂停番茄钟，回来后点「继续」。桌宠完全退出时无法发送通知，唤醒或重启后会补发错过的定时提醒，每条重复日程只补一次。

提醒气泡约显示 6 秒，多条依次展示。Codex 工作时保留工作动画。审批和任务结果优先，额度提醒在计时提醒后展示。隐藏桌宠、关闭气泡或审批和任务结果占用气泡时改用系统通知。系统通知不受支持或投递失败时，可在「提醒」页查看未读记录。操作系统的勿扰模式可能静默处理已投递的通知。

## 安装与旧版升级

- Windows 下先退出旧桌宠，运行 `dist/Codex-Closure-Pet-1.2.0-x64-Setup.exe`。旧设置和手动位置会保留。右键角色可以分别关闭自主行走、自主互动和额度提醒。
- 如需从早于 1.1.0 的插件升级，在新桌宠托盘中再次选择「连接 Codex」，确认后重启 Codex，进入「设置 → Hooks」复核并信任桌宠钩子，再开新对话。插件 1.1.0 增加了回复存在标记，旧插件仍可用原有状态动画。
- 空闲时每隔 60～180 秒随机走几步或安静地播放一段互动。左右范围为上次手动位置两侧各 120 个逻辑像素乘以角色缩放比例，受当前屏幕工作区限制。手动拖拽和重置位置会更新中心，自动移动不会。鼠标靠近、开始拖动、打开设置、隐藏或收到 Codex 活动时取消自主动作。
- 行走通过 Spine 运行时对双脚 IK、髋部、躯干和手臂进行逐帧偏移。原始素材及运行库继续按 SHA-256 校验。

## 开发启动

需要 Node.js 22.12+。从包含原始本地素材的源码目录执行：

```powershell
npm ci
npm start
```

安装依赖时 Electron npm 包会下载当前平台的运行时。桌宠菜单位于 Windows 系统托盘或 macOS 顶部菜单栏，开发版菜单含「模拟动画」。左键点击角色会随机播放原版 `Interact` 的一段。长按和拖动时动画继续播放，松开后平滑吸附到边缘。透明像素支持鼠标穿透。右键角色或从桌宠菜单打开设置。置顶、隐藏、显示、退出和安装版的登录启动都在菜单中。

## 连接 Codex

### 安装官方本地插件

保持桌宠运行，从桌宠菜单选择「连接 Codex」并确认安装。安装版自带插件。Windows 上请保证 `node.exe` 在 Codex 客户端的 PATH 里。macOS 上桌宠会查找 PATH 及 Homebrew 的常见安装位置，并将找到的 Node.js 路径写入本地插件。如果 Node.js 只在终端的版本管理器中可用，请先退出桌宠，再从能运行 `node` 的终端直接启动桌宠后安装插件。

Windows 也可以从源码目录执行：

```powershell
.\scripts\codex-plugin.ps1 -Action Install
```

脚本先备份现有 `config.toml`，再调用 `codex plugin marketplace add` 和 `codex plugin add` 安装。重启客户端，在 CLI 输入 `/hooks`，或在 Codex Desktop 打开 **Settings → Hooks**，审阅并信任 **Codex Closure Pet** 的钩子。随后以新本地会话验证。插件更新后按客户端提示重新审阅。

本机 CLI 为 `0.169.0-alpha.11.1`。它能安装原生 `.codex-plugin/plugin.json` 插件，内置 App Server 的 `hooks/list` 能发现包中的 Hooks，安装后状态为未信任。测试中，便携格式根 `plugin.json` 可以安装，但本机 `hooks/list` 返回空列表，因此本项目采用 Codex 原生清单。[OpenAI 插件本地安装说明](https://developers.openai.com/plugins/build/plugins) · [便携清单 Hooks 上游问题](https://github.com/openai/codex/issues/47925)

Codex Desktop 本机安装版本为 `26.1111.2228.0`。官方文档说明 Desktop 与 CLI 支持审阅本地 Hooks。Desktop、VS Code 扩展和远程会话的实际投递取决于各客户端版本、执行环境及管理员策略。[Codex Hooks 文档](https://learn.chatgpt.com/docs/hooks)

### Windows 上启用 CLI 完成通知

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
| `Stop` | 结束当前活动并开始核对同一轮的终态 |
| App Server 确认同一轮 `completed`，或收到 `agent-turn-complete` | `Happy`、原版音效和气泡，随后待机 |
| `Interrupt` | `Sad_Begin`、原版中断音效和气泡 |
| `SessionEnd` | 清理对应会话的活动状态 |
| App Server 确认同一轮 `failed` | `Sad_Begin` 错误反馈 |
| 收到对应活动会话和轮次的 `item/agentMessage/delta` | 播放 `Talk`，工具和审批等事件可打断 |
| 未收到实时信号，有回复且确认成功 | 短播约 1.5 秒 `Talk` 后庆祝，其他任务活跃时优先显示其状态 |

钩子只转发会话、轮次、工具调用 ID、事件类型、发送时间和是否有回复的布尔标记。不会转发回复正文。任务期间的钩子在后台运行，Codex 在会话关闭时同步发出 `SessionEnd`，该命令由 Codex 限时 1 秒，本地回环请求最多等 160 毫秒。桌宠处理重复和乱序工具事件，并在其他轮次活跃时优先展示活动。审批指示在模型继续、轮次结束或两分钟超时后收起。强制杀死 Codex 或丢失结束事件时，桌宠在最后活动 15 分钟后回到待机。

普通 `Stop` 可以继续同一轮。桌宠收到 Stop 后，通过官方 App Server 的 `thread/turns/list` 复核该轮终态，请求省略会话条目。分叉会话通过所属会话 ID 找到对应线程，再匹配确切轮次。读取不到终态时直接回到待机。已保存轮次可使用此方式确认完成、中断或错误。实时活动由 Desktop 或 CLI 的本地 Hooks 驱动。桌宠复用自己的本地 App Server 连接，空闲两分钟后释放。独立的 Desktop 和 CLI 会话通常不会把实时文字增量发送到这条连接，默认依赖 Stop 的回复标记及终态确认。桌宠不会主动接管其他会话，也不会把思考阶段当作正在回答。日志中的投递时间从 Hook 进程内部计时，连接启动与终态核对分别记录毫秒耗时。[App Server 协议](https://learn.chatgpt.com/docs/app-server)

### 查看 Codex 额度

右键角色或在托盘选择「查看 Codex 额度」，在设置面板中查看 5 小时、周限额的剩余百分比和重置时间、积分、剩余重置卡。右上角 ↻ 可手动刷新。桌宠调用 `account/rateLimits/read`，按 300 和 10080 分钟识别周期，读取积分余额及 `rateLimitResetCredits.availableCount`，缺失项显示「—」。仅查询，不使用重置卡。

启动后、每 5 分钟、任务结束后及打开面板时自动刷新，合并并发及短时间内的请求。开启气泡与额度提醒时，两个周期各自按剩余 20%、10%、0% 提醒，跨档只提醒最紧急的一档，记录保存在设置文件中。额度恢复或周期变更后重新计算。使用 ChatGPT 登录时可用，查询独立于插件信任状态。[官方额度接口](https://learn.chatgpt.com/docs/app-server#6-rate-limits-chatgpt)

## Windows 本机安装

```powershell
npm ci
npm run dist:win
```

运行 `dist/Codex-Closure-Pet-1.2.0-x64-Setup.exe`。安装程序未签名。安装器会更新桌面快捷方式的头像 ICO 路径。桌宠首次启动时会校验并直接读取安装目录 `resources\assets` 中自带的素材，无需手动导入。

内置素材缺失或校验失败时，桌宠会尝试读取 `%APPDATA%\Codex Closure Pet\assets`。如果该目录也无法通过校验，会弹窗让你选择个人持有的原项目目录或 `assets` 文件夹，校验并导入素材。也可用 `npm run assets:import` 提前导入仓库素材。含现有素材的安装包仅供个人本机自用。素材授权见 [NOTICE.md](NOTICE.md)。

桌宠设置保存在 `%APPDATA%\Codex Closure Pet\settings.json`。提醒文字、时间安排、喝水设置、未读记录、番茄钟进度及当日统计保存在同目录的 `reminders.json`。这两个文件只在本机保存，备份或恢复前先退出桌宠。卸载时先退出桌宠，再从 Windows「已安装的应用」卸载；安装器会清理本应用的启动项。独立移除 Codex 插件可运行：

```powershell
.\scripts\codex-plugin.ps1 -Action Uninstall
```

如果手工配置了 `notify`，卸载时只移除本应用添加的那一行。配置恢复时优先从备份取回本应用改动涉及的键，保留备份之后的其他修改。Windows 卸载会保留设置、本地素材和日志，确认无需保留后可手动移除对应应用数据目录。

## macOS 本机打包与测试

目前已在 Windows 验证共享代码和素材校验。macOS 的 DMG 构建、安装和桌面交互待按下面的步骤在 Mac 实机验证。

### 准备项目并运行开发版

在 macOS 13 或更高版本上准备 Node.js 22.12+。把当前项目目录拷到 Mac，包含 `assets/`、`assets.sha256`、`packaging/` 和 `codex-plugin/`。如果 macOS 改动还在工作区里，请一起复制新增文件和未提交的修改。`node_modules/`、`build/`、`dist/` 和本地缓存可以跳过，Mac 会重新安装依赖和构建。

在项目根目录执行下面的命令。`node` 应显示 `darwin arm64`（Apple Silicon）或 `darwin x64`（Intel）。如果 Apple Silicon Mac 显示 `x64`，当前 Node.js 正通过 Rosetta 运行。建议换成原生 arm64 Node.js 后再安装依赖和测试。

```sh
node --version
node -p 'process.platform + " " + process.arch'
npm ci
npm test
npm start
```

开发版启动后，桌宠应播放待机动画，顶部菜单栏应出现头像图标。可从菜单的「模拟动画」检查思考、工作、等待审批、完成和中断。确认后从菜单退出桌宠，再打包。

### 构建并安装 DMG

在 Mac 上运行以下命令。默认构建当前 Node.js 的架构。

```sh
npm run dist:mac
npm run test:electron -- --first-run --asar
```

第二条命令用空的临时用户数据目录运行打包版，验证内置素材能直接渲染，且启动时未弹出素材选择器。测试读取与当前 Node.js 架构对应的 `dist/mac-arm64/` 或 `dist/mac/`。如需为另一种架构打包，可用 `npm run dist:mac -- --arm64` 或 `npm run dist:mac -- --x64`，再在对应架构上验证。

打开 `dist/Codex-Closure-Pet-1.2.0-mac-arm64.dmg` 或 `dist/Codex-Closure-Pet-1.2.0-mac-x64.dmg`，把 `.app` 拖到「应用程序」，再从那里打开。本机测试包采用临时签名（ad hoc），未经 Apple 公证。含现有素材的安装包仅供个人本机自用。 [素材授权说明](NOTICE.md)

### 真机检查清单

- [ ] **首次打开。** 直接显示桌宠并播放待机动画，无需导入素材。屏幕顶部有桌宠菜单，可以隐藏、显示和退出应用。
- [ ] **窗口交互。** 点角色能播放点击动作，点透明区域能操作后方窗口。拖到屏幕边缘并松开时会吸附。有外接屏时，再检查跨屏拖动和不同缩放比例下的点击位置。
- [ ] **设置与重启。** 修改大小、音量或置顶状态，退出重开后检查设置和位置。需要验证登录启动时，开启菜单里的「开机启动」，在系统设置搜索「登录项」，再注销并重新登录检查。
- [ ] **Codex 联动。** 先确认安装了 Node.js 和 Codex，再用菜单里的「连接 Codex」。重启 Codex，在 Hooks 设置里审阅并信任桌宠插件。在新本地会话里发一条会调用工具的请求，观察思考、工作和完成反馈。再试一次中断，确认桌宠能回到待机。

设置、`reminders.json`、日志和手动导入的素材位于 `~/Library/Application Support/Codex Closure Pet`。遇到问题时，可在终端查看最近的桌宠日志。

```sh
tail -n 80 "$HOME/Library/Application Support/Codex Closure Pet/pet.log"
```

如果终端能运行 `node`，但桌宠菜单提示找不到 Node.js，可以先退出桌宠，再从该终端启动 `"/Applications/Codex Closure Pet.app/Contents/MacOS/Codex Closure Pet"`，然后在菜单里重新连接。需要手动导入素材时，从源码目录运行 `npm run assets:import`。卸载时先退出桌宠，再从「应用程序」移除它。

## 源码与验证

| 部分 | 职责 |
|---|---|
| `assets/pet.js` | 原版 Spine 加载、WebGL 与 Canvas 渲染、动画调度、点击段、音效及像素气泡 |
| `src/reminders/`、`src/renderer/timers.js` | 本地日程、喝水提醒、番茄钟状态与计时面板 |
| `src/main/`、`src/preload/` | 自定义本地资源协议、透明窗口、DPI、托盘、设置、最小 IPC |
| `codex-plugin/`、`src/bridge/`、`src/pet/` | Hook/notify 转换、带令牌的回环桥、独立 TS 状态机 |
| `scripts/`、`packaging/`、`electron-builder.yml` | 插件安装与备份、本地素材导入、Windows 和 macOS 安装包 |
| `assets.sha256`、`tests/` | 原始素材基线、状态机与桥测试、Electron GUI/CLI 联调 |

改造前，Cordis 的 `apply(root)` 注入前端并注册 `agent/assistant-stream`、`tools/result`、`agent/error`、`agent/status` 和 `session/event`，还负责余额、计费与配置接口。原前端通过定时 HTTP 拉状态，使用 alpha 命中、浏览器拖动拦截及 Web Animations 气泡效果。独立版移除了这些宿主路由、计费逻辑、Cordis 入口和语言包。

模型为 Spine 3.8.99，实际动画是 `Default`、`Happy`、`Idle`、`Interact`、`Sad_Begin`、`Sad_Idle`、`Special_A`、`Special_B`、`Talk`。原版 `base / work / overlay` 是软件层级，最终在 Spine Track 0 混合。原始待机是 `Idle` 循环。随机时序出现在 `Special_B` 点头循环和点击段，调度逻辑随渲染器保留。

```powershell
npm test
npm run test:electron
npm run test:electron -- --canvas
npm run test:electron -- --drag
npm run test:electron -- --upgrade --capture
npm run test:electron -- --timers --capture
npm run test:electron -- --first-run
npm run test:electron -- --first-run --asar
npm run test:electron -- --codex
npm run verify:assets
```

`--first-run --asar` 在打包后验证应用用空用户数据目录直接读取内置素材。`--first-run` 验证没有内置素材时的手动导入。`--codex` 使用真实 CLI、临时 Codex 配置和本地模拟模型，验证通知对动画的影响并核实 App Server 的插件加载。所有 Electron 冒烟测试都使用临时桌宠设置和 Codex 目录。`--upgrade` 使用模拟时间、额度与联动事件验证面板、双向行走、中断与短播。`--timers` 使用临时数据和模拟的睡眠事件、系统通知验证提醒、倒计时、优先级和未读记录。`--capture` 将面板和步态测试截图保存至 build 目录。配合 `--codex` 可用本地模拟模型验证真实 App Server 的增量通知，并对比冷启动加旧等待时间与复用连接立即核对的耗时。真实桌面体验仍需在目标机器检查跨显示器拖动与点击穿透、登录自启、Desktop 信任后投递和安装/卸载。
