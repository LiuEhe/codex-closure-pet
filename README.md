# 可露希尔桌宠 · Codex Closure Pet

**v1.3.0** · Windows 10/11 x64 · macOS 13+ Apple Silicon

可露希尔在透明窗口中运行，支持自主行走、定时提醒、喝水提醒和番茄钟。这些功能均可离线使用。连接本机 Codex 后，可通过角色动作和气泡查看任务进度、审批请求和执行结果。

**使用指南**　[安装与操作](#安装与操作) · [应用内更新](#应用内更新) · [提醒](#提醒) · [番茄钟](#番茄钟) · [Codex 联动](#codex-联动) · [任务汇总](#任务汇总) · [额度查询](#额度查询) · [状态与动画截图](#状态与动画截图) · [备份与卸载](#备份与卸载)

**开发与维护**　[开发启动](#开发启动) · [插件与事件](#插件与事件) · [持续集成与发布](#持续集成与发布) · [素材授权](#素材授权)

## 安装与操作

从 [GitHub Releases 下载最新版本](https://github.com/LiuEhe/codex-closure-pet/releases/latest)。安装包已内置角色模型、贴图、音效和 Codex 插件，安装后即可离线使用。需要联动时，按 [Codex 联动](#codex-联动) 连接本机 Codex。

| 平台 | 安装方法 |
|---|---|
| Windows x64 | 运行以 `-x64-Setup.exe` 结尾的安装程序。 |
| macOS Apple Silicon | 打开以 `-mac-arm64.dmg` 结尾的镜像，将应用拖入「应用程序」。 |

macOS Intel 的最后一个支持版本是 [v1.2.1](https://github.com/LiuEhe/codex-closure-pet/releases/tag/v1.2.1)，请使用历史发布页的 `-mac-x64.dmg`。

Windows 安装包未签名，macOS 应用采用临时签名，未经 Apple 公证。安装前可对照发布页的 `SHA256SUMS.txt` 核对文件。Windows 使用 `Get-FileHash <文件路径> -Algorithm SHA256`，macOS 使用 `shasum -a 256 <文件路径>`。

Windows 的桌宠图标位于系统托盘，macOS 的桌宠图标位于顶部菜单栏，以下统称「托盘」。手动覆盖安装前请从托盘退出旧版。升级后会保留外观、手动位置和提醒数据。

**右键单击角色**，打开「桌宠」「提醒」「番茄钟」「更新」四个标签页。托盘菜单提供显示、隐藏、置顶、开机启动、退出及各功能的快捷入口。

| 操作 | 功能 |
|---|---|
| 左键单击角色 | 空闲时播放互动，工作时查看执行数、待确认数和已知耗时。重要提醒显示期间点击不会覆盖它。 |
| 按住角色拖动 | 移动桌宠，靠近屏幕边缘松开时自动吸附。透明区域支持鼠标穿透。 |
| 右键 → 桌宠 | 设置镜像、大小（60%～200%）、透明度（30%～100%）、气泡和音效。 |
| 托盘 → 显示桌宠 | 恢复已隐藏的角色。 |
| 托盘 → 桌宠设置 → 重置位置 | 将角色移回主屏幕右下角。 |

### 本地互动

500 条中文台词随桌宠安装，无需联网或调用模型。空闲时单击可触发分时问候、采购部趣事或隐藏台词。间隔不到 1.5 秒连续点击，第 2、5、10 下分别进入连击、玩笑罚单和免单。拖动、取消或打开面板会结束连击。玩笑不会扣款。

**分区互动**　空闲时把鼠标移到角色附近，她会转动视线。单击脸部可看到侧头和星光，单击头顶会轻轻点头。按住头顶约半秒（350 毫秒）再左右移动可连续摸头，松开只计一次互动。长按不动不计次数。按下后直接移动仍可拖动角色。

右键 →「桌宠」→「互动设置」可分别关闭视线跟随、摸头和粒子特效，调整行走半径及活动、搭话间隔。关闭摸头后头部和脸部也沿用普通点击。陪伴记录按实际运行过的本地日期计天，关闭期间不补计。称呼和生日须点击「保存资料」，生日只填月日（如 03-15），可以留空。自定义称呼用于部分问候和互动，用户填写的提醒保持原文。用户与角色生日同日时，在两个空闲搭话时机分别问候。

空闲时每隔 15～30 分钟尝试搭话。专注中、工作中、等待审批、面板打开、隐藏、关闭气泡或已有气泡时跳过，之后不补播。喝水与番茄钟沿用现有日程，自己填写的提醒保留原文。

### 自主活动

「自主行走」和「自主互动」默认开启，可分别关闭。空闲时，桌宠每隔 **60～180 秒**随机选择一项已启用的动作。自主互动不播放点击音效。

- **活动范围**　以最后一次手动放置的位置为中心，大小为 100% 时默认左右各不超过 120 个逻辑像素，可设置为 40～300。范围随角色大小缩放，并受屏幕工作区限制。自动移动不会改写保存的位置。
- **暂停条件**　鼠标靠近、拖动角色、打开设置、隐藏桌宠、显示计时提醒或 Codex 开始工作时，自主活动暂停。

## 应用内更新

v1.2.1 及更早版本需先手动安装 v1.2.2 或此后的正式版。无需连接 Codex。

1. 右键角色，选择第四页「更新」，或点击托盘的「检查更新…」打开该页。点击「检查更新」可立即查询。
2. 发现新版时，查看版本、安装包大小和更新内容，点击「下载更新」。关掉设置面板后下载继续。取消或中断后可重新下载。
3. 校验成功后选择「稍后安装」或「安装并重启」。仅在确认后执行安装，平常退出桌宠不会安装。计时会暂停，重启后可继续。建议等 Codex 任务结束再安装，避免漏掉事件。

安装版默认每 24 小时检查一次 GitHub 的正式版，启动一分钟后及唤醒时检查是否到期。新版仅在「更新」标签和托盘菜单标记。关闭「自动检查更新」后仍可手动检查。自动检查失败时通常一小时后重试，若 GitHub 限流则等待限制解除。离线时原有桌宠功能照常可用。

检查更新不发送会话、账号、用户设置和提醒内容。桌宠使用内置公钥验证发布清单，核对文件大小和 SHA-256，安装前再次校验。请遵循系统的安全提示。如果更新失败，请重新打开「更新」页重试，或从[官方发布页](https://github.com/LiuEhe/codex-closure-pet/releases/latest)手动安装。安装中断后可能需要重新安装原版。

## 提醒

进入「提醒」页，或从托盘选择「提醒管理」。

1. **定时提醒**　选择「＋ 新增」，输入提醒内容（最多 80 个字符），选择倒计时、指定日期时间、每天或指定星期，设置时间后选择「保存提醒」。
2. **管理提醒**　列表按下次触发时间排序。可单独启停、编辑或删除。一次性提醒触发后标为「已完成」。重新启用倒计时将从设定时长重新计时。
3. **喝水提醒**　默认关闭。开启后可设置间隔、时段和星期，修改后选择「保存喝水设置」。默认每天 09:00～18:00，每 60 分钟一次，首次为 10:00，末次为 18:00。

| 指定星期重复 | 提醒列表与喝水设置 |
|:---:|:---:|
| ![周一至周五上午九点触发](docs/images/edit-reminder.png) | ![提醒列表及喝水时段](docs/images/reminders.png) |

计时提醒以气泡依次显示，每条约 6 秒。Codex 工作时保留工作动画。审批与任务结果优先于计时提醒，额度提醒排在计时提醒之后。

当角色隐藏、气泡关闭，或气泡已用于显示审批提示或任务结果时，桌宠改用系统通知。若通知不可用或发送失败，可在「提醒」页查看未读记录。系统勿扰模式可能静默处理已送达的通知。

## 番茄钟

在「番茄钟」页或托盘选择「开始专注」。默认专注 **25 分钟**，随后自动短休 **5 分钟**，每完成 **4 轮**改为长休 **15 分钟**。休息结束后手动开始下一轮。

| 专注中 | 短休中 |
|:---:|:---:|
| ![暂停与结束专注](docs/images/pomodoro.png) | ![完成一轮后的统计与跳过休息按钮](docs/images/short-break.png) |

- **计时控制**　可暂停、继续、提前结束专注或跳过休息。提前结束只累计实际专注时间，不计完成轮次。今日统计在本地时间零点清零。
- **计时设置**　各阶段时长可设为 1～180 分钟，长休间隔可设为 1～12 轮。选择「保存计时设置」后，从下一阶段生效。
- **桌面倒计时**　默认开启，可单独关闭。紫蓝色表示专注，绿色表示休息，灰色表示暂停。气泡出现时倒计时暂时隐藏，剩余时间仍可在托盘查看。

### 后台计时与恢复

完全退出桌宠后，系统不会继续发送桌宠通知。如需保留提醒，请使用「隐藏桌宠」。

| 使用场景 | 定时提醒 | 喝水提醒 | 番茄钟 |
|---|---|---|---|
| 关闭面板或 Codex 工作 | 正常提醒 | 正常提醒 | 继续计时 |
| 隐藏桌宠 | 系统通知 | 系统通知 | 继续计时 |
| 电脑睡眠或正常退出桌宠 | 恢复后每条日程最多补发一次 | 不补发 | 自动暂停，恢复后手动继续 |

## Codex 联动

仅查询额度时，使用 ChatGPT 账号登录本机 Codex 即可。显示任务动画和审批提示还需安装插件，并在 Codex 中信任 Hooks。桌宠钩子不转发对话正文。

### 新电脑首次连接

安装包内置本地插件 `codex-closure-pet` v1.1.0，无需另行下载。首次安装或更新旧版插件时，请按以下步骤操作。已安装并信任该版本插件的电脑可直接升级桌宠。

1. 安装并登录 Codex Desktop，安装 Node.js。运行 `node --version` 确认可用。
2. 在**系统托盘**打开桌宠菜单，选择「连接 Codex…」→「安装插件」。桌宠会先备份现有 Codex 配置。
3. 重启 Codex Desktop，进入「设置 → Hooks」，审阅并信任 `codex-closure-pet` 的钩子。CLI 用户可使用 `/hooks`。
4. 新建本地会话，执行一项需要调用工具的任务，观察桌宠状态。出现审批提示时，返回 Codex 处理。

<details>
<summary>连接故障排查</summary>

| 现象 | 处理方法 |
|---|---|
| 找不到「连接 Codex…」 | 在系统托盘中打开桌宠图标菜单。Windows 可先展开任务栏隐藏图标。 |
| 桌宠找不到 Codex | 确认本机已安装 Codex Desktop。Windows 也可将 `codex.exe` 所在目录加入 PATH 后重启桌宠。 |
| 找不到 Node.js | 将 Node.js 安装目录加入 PATH，重启桌宠和 Codex。macOS 会额外检查 Homebrew 的常见安装位置。 |
| 已显示额度，任务动画未触发 | 检查 Hooks 信任状态，重启 Codex 后新建本地会话。客户端版本、远程执行环境和管理员策略均可能影响事件投递。 |

macOS 若仅在终端中可运行 `node`，请退出桌宠，在该终端执行以下命令后重新连接。桌宠会将找到的 Node.js 路径写入本地插件。

```sh
"/Applications/Codex Closure Pet.app/Contents/MacOS/Codex Closure Pet"
```

</details>

### 任务汇总

- **单击角色**　工作时通过气泡查看正在执行和等待确认的任务数。同一轮并行调用多个工具只计一次。各轮的开始时间都已知时，显示其中最长的耗时。任务详情和审批操作请回 Codex 查看。
- **中断与重发**　收到 Interrupt 后立即响应。重发时，新一轮工作会收起上一轮的结果气泡并接管动作，不必等中断动作播完。
- **待核对**　收到 Stop 后先查结果。同一轮继续时保留原起点。超时或离线时有限重试，不会直接报成功。桌宠重启或电脑唤醒后可再次核对。查询仅覆盖近期线程和有限页数，过旧、已归档或已删除的轮次可能一直无法确认。
- **今日记录**　按本地结束日期保留完成、中断和失败结果。跨日保留未结束任务。重启后只补查曾经收到的未完成任务，不扫描添加离线期间新开的会话，也不会重播已归档结果。关闭期间跨日的旧结果在下次启动时清理。

### 额度查询

右键打开「桌宠」页，或从托盘选择「查看 Codex 额度…」。

| 桌宠设置与额度 | 低额度提醒 |
|:---:|:---:|
| ![5 小时与周限额、重置时间、积分及重置卡](docs/images/panel-preview.png) | ![5 小时额度剩余 20% 的气泡提示](docs/images/quota-alert.png) |

- 进度条显示 5 小时和周限额的**剩余比例**。下方列出重置时间、积分及重置卡数量。「—」表示数据缺失。桌宠不会使用重置卡。
- 启动后、打开面板、电脑唤醒和收到任务结束事件后自动刷新。检测到 Codex 正在工作时每 15 秒查询一次，空闲时每 5 分钟查询一次。选择「↻」可手动刷新。短时间内的重复请求会合并。
- 同时开启「气泡」和「额度提醒」后，两个周期分别在剩余 20%、10% 和用尽时各提醒一次。工作中也会显示提醒，不打断工作动画。一次跨过多档时只提示最紧急的一档。等待审批、任务结果或计时提醒结束时，每个周期只保留最新读数。超过 1 分钟未更新或已到重置时间的提醒不再补发。额度恢复或周期变更后重新计数。
- 已用尽的周期会按预计重置时间再查。只有查到余额从零变为正数才报恢复，同时显示另一周期的余额或「暂未查到」。两项同时恢复时合并为一条。额度以本机 Codex 返回的读数为准，网络故障、服务端入账和轮询间隔仍可能带来延迟。
- 能识别账号时，桌宠保存账号和工作区的摘要以区分记录。检测到账号切换后清空上一账号的任务和提醒状态。接口未返回稳定账号标识时，无法可靠区分账号，重启后不会用上次的余额判断恢复。

## 状态与动画截图

以下截图取自 Windows 版桌宠，展示各动画的代表帧。Codex 事件、计时和额度为演示数据。

### 运行状态

| 待机 | 思考 | 执行工具 | 回答 |
|:---:|:---:|:---:|:---:|
| ![待机 Idle](docs/images/idle.png) | ![思考 Special_B](docs/images/think.png) | ![使用工具 Special_B](docs/images/work.png) | ![说话 Talk](docs/images/talk.png) |

| 等待审批 | 任务完成 | 任务中断 | 任务失败 |
|:---:|:---:|:---:|:---:|
| ![举手等待审批 Special_A](docs/images/approval.png) | ![跳跃庆祝 Happy](docs/images/completed.png) | ![中断反馈 Sad_Begin](docs/images/interrupted.png) | ![错误反馈 Sad_Begin](docs/images/error.png) |

思考和执行工具共用点头动画。中断与失败共用失落动画，气泡文字不同。收到实时输出信号时播放说话动画。缺少实时信号时，若确认任务成功且有回复，先播放约 1.5 秒说话动画，再庆祝。

### 行走与互动

| 向左行走 | 向右行走 | 自主互动 | 点击互动 |
|:---:|:---:|:---:|:---:|
| ![向左迈步](docs/images/walk-left.png) | ![向右迈步](docs/images/walk-right.png) | ![抬手互动 Interact 片段一](docs/images/autonomous.png) | ![点击互动 Interact 片段二，显示当前状态](docs/images/click.png) |

图中展示了两段互动动作。自主互动和点击互动均可随机触发其中一段。

### 提醒与计时

| 定时提醒 | 喝水提醒 | 休息结束 |
|:---:|:---:|:---:|
| ![工作期间显示取快递提醒](docs/images/reminder-bubble.png) | ![喝水提示](docs/images/water.png) | ![提示手动开始下一轮](docs/images/break-end.png) |

| 专注 | 短休 | 长休 | 暂停 |
|:---:|:---:|:---:|:---:|
| ![紫蓝色专注倒计时](docs/images/focus-badge.png) | ![绿色短休倒计时](docs/images/short-badge.png) | ![绿色长休倒计时](docs/images/long-badge.png) | ![灰色暂停倒计时](docs/images/pause-badge.png) |

| 专注完成，进入短休 | 完成第 4 轮，进入长休 |
|:---:|:---:|
| ![专注完成后的庆祝动画](docs/images/focus-end.png) | ![第四轮结束后的长休提示](docs/images/long-start.png) |

### 原始素材姿势

以下两项仅作素材预览。当前版本不将其作为独立运行状态触发。

| 默认姿势 · `Default` | 失落待机 · `Sad_Idle` |
|:---:|:---:|
| ![原始默认姿势](docs/images/pose-default.png) | ![原始失落待机姿势](docs/images/sad-idle.png) |

## 备份与卸载

退出桌宠后，备份或恢复以下目录中的 `settings.json`（外观、位置及额度提醒记录）和 `reminders.json`（提醒、番茄钟进度及统计）。

`companion.json` 保存自定义称呼、生日月日、陪伴日期、生日问候日期和累计互动次数。备份时一并保留。损坏或版本过新的存档会保留原件，恢复前请先退出桌宠。

`updates.json` 保存自动检查开关、检查时间和已验证的更新清单。`updates/` 为可重新下载的缓存，无需备份。

| 系统 | 用户数据目录 |
|---|---|
| Windows | `%APPDATA%\Codex Closure Pet` |
| macOS | `~/Library/Application Support/Codex Closure Pet` |

用户数据目录还包含 `tasks.json`（本地任务标识、标题、状态和时间）、`pet.log` 和手动导入的素材。任务标题可能含有工作信息，请妥善保管备份。桌宠不把会话正文、预览或工具参数存入任务记录。自定义提醒文字保存在本机，也可能出现在系统通知中。

- **Windows**　退出桌宠后，从「已安装的应用」卸载。卸载程序清理启动项，保留用户数据。确认无需保留后，可手动移除上表中的应用数据目录。
- **macOS**　退出桌宠后，从「应用程序」移除应用。
- **Codex 插件**　如需独立移除，请参阅[插件管理](#插件管理)。如果手动配置过 `notify`，仅移除桌宠对应的配置，保留其他修改。

---

## 开发启动

使用 **Node.js 22.12 或更高版本**。公开源码不含角色骨架、贴图和音效。仅使用桌宠时请下载[完整安装包](https://github.com/LiuEhe/codex-closure-pet/releases/latest)，无需访问私有仓库。

在全新检出的公开源码中，可执行以下命令检查编译、单元测试和公开资源。

```sh
npm ci
npm run test:public
```

有素材访问权限的维护者可在项目根目录执行以下命令。将私有仓库检出到已忽略的本地目录，按构建流程锁定的提交准备素材。已有本地素材时可直接从 `npm test` 开始。

```sh
git clone https://github.com/LiuEhe/codex-closure-pet-assets.git .private-assets
git -C .private-assets checkout --detach 3cde6bc3299a4f60e28b0216fcf2d253cea57ff8
node -e "for (const dir of ['audio','spine']) require('node:fs').cpSync('.private-assets/assets/'+dir,'assets/'+dir,{recursive:true,force:false,errorOnExist:true})"
npm test
npm start
```

开发版托盘菜单提供「模拟动画」。请勿将 `assets/spine/`、`assets/audio/` 或 `.private-assets/` 强制加入公开仓库。

### 项目结构

| 路径 | 职责 |
|---|---|
| `assets/pet.js` | 加载 Spine 骨架，调度动画、行走、音效和像素气泡，支持 WebGL 与 Canvas 渲染 |
| `src/pet/animation/`、`src/pet/interaction/` | 临时骨骼偏移、行走步态、像素坐标换算、拖动和连击判断 |
| `src/storage/`、`src/companion/` | 版本化存档、个人资料、陪伴记录与内部事件类型 |
| `src/main/`、`src/preload/` | 窗口、屏幕缩放、托盘、任务记录、资源协议、设置与 IPC |
| `src/updates/` | 版本检查、签名校验、下载缓存及平台安装助手 |
| `src/reminders/`、`src/renderer/` | 本地日程、喝水提醒、番茄钟状态机和设置面板 |
| `codex-plugin/`、`src/bridge/`、`src/pet/` | 事件转换、带令牌的本机回环通信、桌宠状态机和本地台词库 |
| `src/codex/` | 插件安装、App Server 连接、任务结果核对及额度读取 |
| `scripts/`、`packaging/`、`electron-builder.yml` | 配置备份、素材导入与安装包构建 |
| `assets.sha256`、`tests/` | 原始素材校验、单元测试和 Electron 联调 |

<details>
<summary>动画实现与版本变更</summary>

独立版移除了原 Cordis 插件的宿主路由、计费接口、入口和语言包。渲染器沿用 Spine 3.8.99，按覆盖动作、工作状态和基础待机的优先级在 Track 0 混合。行走时逐帧调整双脚 IK、髋部、躯干和手臂，按步幅同步移动窗口。原始素材和运行库保持不变。

| 版本 | 变更 |
|---|---|
| v1.3.0 | 新增视线跟随、分区点击、摸头、粒子特效、互动设置和陪伴资料。 |
| v1.2.2 | 新增第四页「更新」、应用内升级、任务汇总、额度恢复提示和本地互动。macOS 仅发布 Apple Silicon 版。 |
| v1.2.1 | 面板宽度由 324 调整至 292 个逻辑像素，内容缩至 90%，角色与桌面倒计时大小不变。 |
| v1.2.0 | 新增提醒、番茄钟和三页设置面板。 |
| v1.1.0 | 新增自主活动、额度提醒及回复状态识别。 |

</details>

## 插件与事件

### 插件管理

Windows 用户可在源码目录用 PowerShell 管理本地插件。选择所需操作执行，脚本会先备份已有的 `config.toml`。

| 操作 | 命令 |
|---|---|
| 安装或更新 | `.\scripts\codex-plugin.ps1 -Action Install` |
| 卸载插件并移除本地插件市场 | `.\scripts\codex-plugin.ps1 -Action Uninstall` |

安装脚本依次调用 `codex plugin marketplace add` 和 `codex plugin add`。安装后按[首次连接步骤](#新电脑首次连接)审阅 Hooks。更新后如客户端提示，请重新审阅。

<details>
<summary>插件清单与兼容性记录</summary>

项目采用 `.codex-plugin/plugin.json` 原生清单。此前联调使用 Codex Desktop `26.1111.2228.0`。在 Codex CLI `0.169.0-alpha.11.1` 上测试时，App Server 的 `hooks/list` 可以发现插件钩子，初始状态为未信任。使用根目录 `plugin.json` 便携清单时，插件可安装，但钩子列表为空。该结果限于当时的测试版本。

[本地插件安装文档](https://developers.openai.com/plugins/build/plugins) · [便携清单问题记录](https://github.com/openai/codex/issues/47925) · [Codex Hooks 文档](https://learn.chatgpt.com/docs/hooks)

</details>

<details>
<summary>可选配置 · Windows CLI 完成通知</summary>

CLI 的 `notify` 可独立使用，也可与插件并用，仅提供 `agent-turn-complete` 完成事件。在源码目录备份用户配置并生成配置片段。

```powershell
$codexDir = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }
$codexConfig = Join-Path $codexDir 'config.toml'
if (Test-Path -LiteralPath $codexConfig) {
  Copy-Item -LiteralPath $codexConfig -Destination ($codexConfig + '.closure-pet-' + (Get-Date -Format 'yyyyMMdd-HHmmss-ffff') + '.bak')
}
.\scripts\codex-plugin.ps1 -Action NotifySnippet
```

将输出的 `notify = [...]` 放在 `config.toml` 首个 TOML 表之前。已有 `notify` 时，保留原值并使用 Hooks，或由单一命令分发多个通知。CLI 会将事件 JSON 追加为最后一个参数。本机 CLI 已验证该通知方式，Desktop 投递尚未验证。参见 [Codex notify 文档](https://learn.chatgpt.com/docs/config-file/config-advanced#notify)。

</details>

### 状态与原版动画

下表供联调时核对事件。角色外观见[状态与动画截图](#状态与动画截图)。

| 事件或判定 | 处理方式 |
|---|---|
| 无活动 | 循环播放 `Idle` |
| `UserPromptSubmit`、`PreModelRequest` | 进入思考，播放 `Special_B` |
| `PreToolUse`、`PostToolUse` | 连续播放 `Special_B`，最后一个工具结束后恢复思考 |
| `item/agentMessage/delta` | 仅对匹配的会话和轮次播放 `Talk`，工具调用和审批可打断 |
| `PermissionRequest` | 播放 `Special_A` 并显示审批气泡 |
| `Stop` | 核对同一轮的终态，单独收到此事件不会触发庆祝 |
| `completed` 或 `agent-turn-complete` | 播放 `Happy`，其他任务仍活跃时优先展示活动状态 |
| `Interrupt` 或 `failed` | 播放 `Sad_Begin` 并显示对应反馈 |
| `SessionEnd` | 清理该会话的活动状态 |

<details>
<summary>事件传输、终态核对与额度接口</summary>

- **隐私与传输**　Hooks 仅转发会话、轮次、工具调用 ID、事件类型、发送时间和回复存在标记。任务钩子在后台运行，`SessionEnd` 同步发送，命令限时 1 秒，本机回环请求最多等待 160 毫秒。
- **超时与恢复**　状态机处理重复及乱序事件。模型继续、轮次结束或等待超过 2 分钟时收起审批提示。若结束事件丢失，最后一次活动 15 分钟后恢复待机。
- **终态核对**　同一轮在 `Stop` 后仍可能继续。桌宠通过 `thread/turns/list` 仅查询轮次信息，分叉会话按所属会话 ID 查找线程并匹配轮次。独立 App Server 读取其他客户端的进行中任务时可能暂报 `interrupted`。后台查询须同时读到有效结束时间或耗时才确认中断，否则保留实时活动，已停止的任务继续待核对。独立 Desktop 或 CLI 会话通常无法向桌宠连接提供实时文字增量。
- **连接与日志**　桌宠复用 App Server 连接，空闲两分钟后释放。日志记录 Hook 投递、连接启动及终态核对的耗时。
- **额度字段**　`account/rateLimits/read` 返回的 300 分钟和 10080 分钟窗口分别对应 5 小时限额与周限额。积分读取 `credits.balance`，重置卡读取 `rateLimitResetCredits.availableCount`。

[App Server 协议](https://learn.chatgpt.com/docs/app-server) · [额度接口](https://learn.chatgpt.com/docs/app-server#6-rate-limits-chatgpt)

</details>

## 持续集成与发布

[GitHub Actions](https://github.com/LiuEhe/codex-closure-pet/actions/workflows/ci-cd.yml) 在 Windows x64 和 macOS Apple Silicon 上分别运行[构建流程](.github/workflows/ci-cd.yml)。

| 触发方式 | 检查与交付 |
|---|---|
| 向 `main` 提交拉取请求 | 编译、单元测试和公开资源校验。检查原始素材未被提交，不读取私有仓库。 |
| 推送到 `main` 或在 `main` 手动运行 | 获取锁定版本的私有素材，执行完整哈希校验、单元测试和 Electron 功能测试。打包后在空用户目录验证内置素材、插件和首次启动。安装包在 Actions 保留 7 天。 |
| 推送 `v` 开头的版本标签 | 重新构建并验证。两份安装包全部通过后，发布到 GitHub Releases，同时提供 `SHA256SUMS.txt`。 |

私有素材仓库使用只读部署密钥，对应的私钥保存在本项目的 Actions Secret `PET_ASSETS_DEPLOY_KEY` 中。素材缺失或与 `assets.sha256` 不符时，打包会停止。安装包内置素材，不单独发布原始素材包。

首次发布前配置[签名环境并完成双版本验收](docs/updates.md)。正式版还发布 `update.json` 和 `update.json.sig`，签名失败时停止发布。后续发布前同步更新 `package.json`、`package-lock.json` 和文档版本，确认 `main` 的目标提交已通过检查。对该提交创建并推送与 `package.json` 一致的版本标签，如 `v1.2.2`。标签与版本号不匹配时构建会停止，带预发布后缀的版本不使用正式签名密钥，也不会被桌宠推荐。

## 素材授权

《明日方舟》可露希尔角色、贴图及音效版权归上海鹰角网络。[可露希尔 Spine 模型](https://github.com/fengshiyangrouguan/dsh-closure-skin) 为 B 站 UP 主 fengshiyangrouguan 的作品。

项目代码采用 [MIT 许可](LICENSE)。项目维护者确认已获授权，可随本桌宠的完整安装包公开分发模型、贴图和音效。角色素材及第三方运行库适用各自的许可条款，详见 [NOTICE.md](NOTICE.md)。
