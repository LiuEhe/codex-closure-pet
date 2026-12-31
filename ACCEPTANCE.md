# Codex Closure Pet 验收标准

按改动影响选择检查，跨模块改动合并相关项。产品行为以本次需求和 [README.md](./README.md) 为依据。下表列出已有命令，后文列出需要核对的结果。截图、连续观看和性能对比需要另行复核。

## 选择检查

在仓库根目录使用 Node.js 22.12+。首次准备依赖可运行 `npm ci`。全新公开检出使用 `npm run test:public` 检查公开资源与单元测试。完整验收按[开发启动](README.md#开发启动)准备授权素材，再运行 `npm test`，它会构建、检查脚本语法并运行 `tests/*.test.mjs`。再按下表补充检查。

| 改动范围 | 运行或检查 | 重点 |
|---|---|---|
| 仅文档 | 核对链接、命令、参数及描述与源码一致，检查差异格式 | 无需启动应用 |
| 素材清单、加载或打包资源 | `npm run verify:assets` 和 `npm run test:electron -- --first-run` | 文件集合和哈希一致，错误目录被拒绝，正确目录可导入 |
| 桌宠渲染、动画、音效 | `npm run test:electron` 和 `npm run test:electron -- --canvas` | 默认渲染与 Canvas 回退，另做连续观看 |
| 步态与性能基准 | `npm run test:electron -- --baseline` 和 `npm run test:electron -- --baseline --canvas` | 记录同一场景的帧间隔、渲染进程 CPU 时间与工作集。另加 `--record` 生成[动作回放](doc/plan/baseline.md)，录制时不计性能 |
| 自主行走、设置面板、额度、回复短播 | `npm run test:electron -- --upgrade --capture` | 双向移动、打断、缩放、额度和短播时序 |
| 本地陪伴与提醒优先级 | `npm run test:electron -- --companion` | 模拟跨时段、专注静默、工作中跳过、生日问候和额度打断 |
| 作息、免打扰与节能 | `npm run test:electron -- --environment`，另测 `--environment --canvas`。另加 `--capture --record` 单独录制 | 系统空闲、唤醒伸展、工作接管、静默审批与计时、锁屏和全屏叠加、穿透、订阅回收。打包后检查 `--first-run --asar --environment` |
| 采购部终端与成长 | `npm run test:electron -- --terminal --level --capture --record` | 临时历史、双入口、重复开关、小窗口、资料同步、收藏、气泡可见性和升级反馈。查看 `build/terminal-*.png` 和 `build/terminal-level.webm` |
| 采购与收礼 | `npm run test:electron -- --terminal --shop --capture --record`，再单独测 `--terminal --shop --canvas` | 查看 `build/terminal-shop.png`、`terminal-bag.png`、`terminal-wallet.png`、`terminal-partial.png`、`shop-*.png` 和 `shop-gifts.webm`。检查特惠、重复点击、装备、赠礼上限与审批打断 |
| 大涨价彩蛋 | `npm run test:electron -- --terminal --shop --prank --capture --record`，另测 `--terminal --prank --canvas` | 真实等待 15 秒，检查原版闭眼微笑、待机复位、九件标价、拒绝扣款、重开倒计时、原价恢复、玩笑回应与审批接管。复核 `build/terminal-prank.png`、`build/prank-smile.png`、`build/prank-late.png`、`build/prank-reveal.png`、`build/prank-interrupt.png` 和 `build/prank.webm` |
| 打包后的采购部终端 | `npm run test:electron -- --first-run --asar --terminal` | 核对归档、图标、桌宠和终端隔离，确认原五页可操作。另测 `--first-run --asar --terminal --shop` 验证新增三页与收礼 |
| 视线、摸头与资料 | `npm run test:electron -- --touch --capture --record`，再追加 `--canvas` 单独复测 | 真实面板缩放、镜像、长按、粒子、失去捕获、审批接管和生日校验，查看 `build/touch-*.png` 和 `build/touch-*.webm` |
| 窗口、拖拽、吸附、坐标换算 | `npm run test:electron -- --drag` | 拖动过程、松开吸附，另做真机穿透和跨屏检查 |
| 提醒、番茄钟、通知 | `npm run test:electron -- --timers --capture` | 面板、托盘、倒计时、气泡优先级和通知回退 |
| 工作助手 | `npm run test:electron -- --terminal --work --capture`，另测 `--terminal --work --canvas` 和打包后的 `--first-run --asar --terminal --work` | 检查重复待办、关联与解除专注、独立便签窗口、日周月统计、空列表、长文本和小窗口滚动 |
| Hook、桥接、App Server、会话状态 | `npm run test:electron -- --codex` | 真实 CLI、临时配置和本地模拟模型联调 |
| 安装包、首次启动、升级 | 在目标平台执行下文的打包与真机检查 | 内置素材、安装体验和用户数据保留 |
| 应用内更新 | `npm run test:electron -- --updates --capture` 和[双版本验收](docs/updates.md) | 静默检查、下载取消、进度恢复、签名校验和安装确认 |

各条 Electron 命令单独运行。测试入口 [run-electron.mjs](./tests/run-electron.mjs) 创建临时目录，退出后检查子进程和桥接文件是否清理。回环桥测试需要本机回环通信，GUI 测试需要桌面会话，`--codex` 需要可用的 Codex CLI。环境受限时记录失败点和复测结果。

## 动画与交互

1. **看完整动作。** 在实际播放速度下，从待机看到动作开始、循环或结束、回到待机。对变更的动作再看一次中途被打断的过程。可现场观看或回放仅包含测试窗口和必要背景的录屏。记录触发方式、渲染模式及异常出现的时刻。
2. **检查步态。** 左右各走一段，画面中保留静止的地面参照。支撑脚落地期间无明显滑移、悬空或穿地，重心随步伐转移，四肢无异常扭曲或穿模。起步、落步、转向和取消时无跳位、闪帧或残留姿势。
3. **检查边界。** 自主活动以最后一次手动位置为中心，左右半径各为设置值（默认 120 个逻辑像素）乘以角色缩放比例，受屏幕工作区限制。自动行走不改写手动位置。鼠标靠近、拖动、打开设置、隐藏或收到 Codex 活动时，自主动作应取消。
4. **检查反馈。** 点击角色能播放原版互动，长按和拖动时动画继续，松开后平滑吸附。快速重复的工具事件不能反复重启工作动画。涉及声音时核对触发时机、静音和音量，避免重复播放。

[`--capture` 的实现](./tests/electron-smoke.mjs) 会保存静态 PNG，无法据此判断连续步态。复核动态问题时，保留复现步骤或录屏时间点，修复后按相同条件重新观看。

## 面板、提醒与计时

- 打开 `build/terminal-todos.png`、`terminal-editor.png`、`terminal-breaks.png`、`terminal-notes.png`、`terminal-pin.png`、`terminal-reports.png`、`terminal-calendar.png` 和对应的 `terminal-small-*.png`。确认未连接账号时隐藏 Codex 分类，长便签按纯文本显示，置顶窗口关闭后可重开。报告区分未记录和零，热力图月初对齐星期，切换月份不影响今日数据。
- 待办首次完成才计奖，撤销后原日统计同步修正。删除专注目标不结束计时。检查 `build/snooze.png`，确认提醒记录可延后 5、10 或 30 分钟，同一次投递只能延后一次。锁屏与睡眠不计入陪伴和休息提醒的工作时长。

- 打开本次生成的 `build/panel-preview.png`、`build/walk-*.png` 或 [计时测试](./tests/reminders-smoke.mjs) 生成的 `build/reminders.png`、`build/pomodoro.png`、`build/focus-badge.png` 等相关截图。确认文字清晰，控件无重叠或意外裁切，长内容可滚动查看，必要操作可达。
- 涉及尺寸和定位时，检查角色缩放 60%、100%、200% 以及屏幕两侧。面板留在工作区，倒计时不挡角色或拦截点击，显示气泡时暂时隐藏。
- 提醒增删改、停用和排序正确。睡眠或重启后，错过的定时提醒每条日程只补一次，喝水提醒跳过。番茄钟暂停，恢复后不计入暂停时间。
- 默认专注 25 分钟、短休 5 分钟，每 4 轮长休 15 分钟。提前结束只计实际专注时间，休息结束后手动开始下一轮。检查跨午夜统计。
- Codex 工作期间提醒不抢工作动画。审批和任务结果优先于计时提醒，额度提醒排在其后。气泡不可用时尝试系统通知，投递失败时可查未读记录。

## 任务汇总、额度和本地台词

1. 右键面板显示「桌宠」「提醒」「番茄钟」「更新」，左右方向键可循环切换，托盘无任务入口。设置窗口不接收任务明细。用临时目录发起三轮任务，其中一轮多次调用工具，另一轮等待审批。检查单击汇总显示 2 项执行和 1 项待确认。重复 Stop、乱序事件、同根分叉、四项同时结束和原轮次继续时，不应新增重复记录。
2. 保留一个未完成任务，模拟退出、离线、跨午夜、唤醒和重启两次。核对已完成结果按本地结束日期归档，无结束依据不猜日期。补查仅针对已知轮次，不重播历史结果。写入失败应记录警告，当前任务仍计入气泡汇总。检查账号切换和标题隔离。
3. 工作时将 5 小时额度从 6% 改为 0%，确认气泡立即更新且工作动画仍在继续。审批期间再触发休息提醒，检查系统通知或未读记录，审批结束后只出现有效的最新额度。分别模拟单周期、双周期恢复、缺失、过期、失败与重启，检查每次恢复只提醒一次。
4. 校验 500 条台词的数量、去重、分时、节日和连击分档。连续点击十次，再检查拖动、取消和打开面板会中止连击。专注、工作、隐藏和关闭气泡时跳过主动搭话，不积压。自定义提醒不改写。
5. 复核 `build/panel-preview.png`、`build/parallel-summary.png`、`build/quota-working.png` 和 `build/quota-recovery.png`。打包后用 `--first-run --asar` 核对任务模块、台词库、面板和桌宠脚本与本次构建一致。

## Codex 联动与隐私

- 按 [状态与原版动画](./README.md#状态与原版动画) 核对受影响事件。覆盖并行会话、重复与乱序事件。审批可被后续活动解除，活动结束或超时后能恢复。
- 单独收到 `Stop` 不能庆祝。核实对应轮次成功或收到有效完成通知后才播放完成反馈。无法核实终态时不误报。其他活跃任务优先于延迟反馈。
- 用 `--codex` 在同一临时会话中开始、中断并立即重发。执行端保持新轮次进行中，桌宠端独立读取轮次。只有 `interrupted` 且缺少结束时间与耗时的查询不能终止工作。确认新工作动画及时接管、中断气泡收起，工具与审批事件仍可即时切换。记录测试桥发送开始事件至检测到工作动画的时间，单独区分真实 Desktop 的 Hook 调度耗时。
- 回环桥拒绝未授权、过期和跨来源请求。用模拟敏感内容检查事件过滤，确认 Hook 不传正文。额度缺失和剩余 0% 显示不同，跨过多个提醒阈值时只提示最紧急的一档。
- CLI 联调未覆盖 Desktop 真实投递。涉及 Desktop 时，在已信任插件的新本地会话中实测工具调用、完成和中断，记录客户端版本与结果。

## 性能与稳定性

用 `node tests/run-electron.mjs --replay` 回放本次 `build/environment-gl.webm`，加 `--canvas` 查看 Canvas 录像。观察进入、完整呼吸循环、唤醒伸展、再次入睡和工作打断，检查闭眼和手臂是否复位。核对 `build/environment-*-review-*.png` 连续帧、`build/environment-gl.png` 设置页与 `nap-*.png`、`stretch-*.png` 姿势。录制和回放不用于测量性能。

单独检查全屏自动隐藏默认关闭。双平台真机分别测试普通最大化、同屏全屏、其他屏全屏、切换应用、锁屏解锁以及手动隐藏叠加。确认退出全屏不改写位置或解除手动隐藏，取消穿透后恢复像素命中。切换电源后检查待机帧率，隐藏时帧数停止增长，提醒和工作仍能送达，系统睡眠时番茄钟暂停。

涉及渲染、事件频率、定时器或进程生命周期时，在同一设备、缩放和渲染模式下重复相同场景，对比改动前后的表现。记录观察时长及相关指标，例如帧间隔、CPU、内存或事件响应耗时。检查重复开关面板、隐藏再显示、退出后有无持续卡顿、资源持续增长或残留进程。可复现的退化需定位并复测。没有可比基线时注明限制，避免宣称性能提升。

## 打包与真机检查

1. Windows 10/11 x64 运行 `npm run dist:win`，macOS 13+ Apple Silicon 运行 `npm run dist:mac`。仅发布这两种架构的安装包。
2. 打包后运行 `npm run test:electron -- --first-run --asar`。空用户目录应能直接渲染内置素材，无需选择目录。此项只验证打包资源加载。
3. 在目标机器的测试环境安装并启动，核对托盘或菜单栏、显示与隐藏、透明区点击穿透、跨屏拖动及不同 DPI 下的命中。涉及登录启动时验证重新登录后的行为。
4. 涉及升级时用旧版测试数据核对设置、手动位置、提醒和计时状态。卸载时核对启动项清理和数据保留。记录实际系统及架构，未实测的平台单列。

## 交付记录

按实际范围简要报告。与改动无关的项目可省略。

- **改动与结果**　用户可观察到的变化及对应场景。
- **自动验证**　执行的命令、通过或失败结果，必要时附失败位置。
- **视觉与真机复核**　实际看过的动作、截图路径或录屏时间点，以及平台、缩放和渲染模式。
- **未验证项**　具体原因、受影响的行为和复测方法。未运行或无法观察的项目标为未验证。
