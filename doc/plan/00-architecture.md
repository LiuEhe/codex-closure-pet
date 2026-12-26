# 准备期 · 技术架构与数据流

[计划总览](README.md) · [动画制作](spine-guide.md) · [验收](acceptance.md)

目标是在现有 Electron + TypeScript + 原生 HTML/CSS/JavaScript 项目上逐期扩展。准备期以保持 v1.2.2 行为为验收条件。下表中的新增模块随功能落地，不预建空目录或空服务。

## 当前实现和改造位置

| 当前入口 | 改造内容与边界 |
|---|---|
| [主进程入口](../../src/main/index.ts) | 保留启动、托盘、服务组装和退出清理，将奖励、统计、环境监听交给各自的服务。 |
| [窗口与 IPC](../../src/main/window.ts) | 保留桌宠和快捷面板，新增 `main/terminal-window.ts` 管理独立终端。各窗口分别校验发送方。 |
| [渲染入口](../../assets/pet.js) | 保留画布、Spine 加载与原版动画接入。按行为逐步抽出手势、姿势和粒子，不一次重写播放逻辑。 |
| [本地协议](../../src/main/resources.ts) | `pet://app` 按文件列出新增脚本、页面、样式及图标。继续拒绝任意路径、跨主机与非 GET 请求。 |
| [台词库](../../src/pet/dialogue.ts) | 保留场景选择、去重与旧调用方式，新增稳定编号和可收藏条目。 |
| [任务记录](../../src/main/task-book.ts) | 在确认终态及补查结果的公共路径生产聚合事件，保留原有恢复、跨日清理和账号隔离。 |
| [计时服务](../../src/reminders/service.ts) | 在计时状态结算处发出实际专注区间和完整轮次事件，不依赖通知展示。 |

## 目标模块图

下列路径相对仓库根目录，包含已有和规划模块。主进程掌管业务数据，桌宠渲染进程只负责表现，终端显示快照并发送用户操作。

```text
assets/pet.js                     角色渲染入口
src/
  main/
    index.ts  window.ts  settings.ts  resources.ts
    terminal-window.ts            单实例终端、页面路由、生命周期
    environment.ts                锁屏、电源、全屏、空闲适配
    task-book.ts  reminders.ts    现有任务和计时接入
  pet/
    state-machine.ts              Codex 活动与反馈
    dialogue.ts  dialogue-catalog.ts
    animation/
      controller.ts  pose.ts  gaze.ts  touch.ts  walk.ts  sleep.ts
    interaction/                   命中检测、手势识别
    effects/                       爱心、星星、金币
  companion/
    service.ts  profile.ts  trust.ts  achievements.ts  collection.ts
    rewards.ts  wallet.ts  shop.ts  inventory.ts  events.ts
  productivity/
    todos.ts  notes.ts  statistics.ts  reports.ts
  storage/
    store.ts  migrations.ts  backup.ts
  reminders/  codex/  bridge/  updates/
  preload/
    index.cts  panel.cts  terminal.cts
  renderer/
    index.html  panel.html  panel.js  timers.js
    terminal/
      index.html  app.js  styles.css  pages/  components/  icons/
tests/                             单元测试和隔离的 Electron 场景
```

浏览器可用的纯 TypeScript 模块由现有 tsc 编译，沿用 `/dialogue.js` 的加载方式，不导入 Node 或 Electron。`src/renderer` 下原生脚本补齐语法检查。同步核对 [TypeScript 配置](../../tsconfig.json)、[构建脚本](../../package.json)、[打包清单](../../electron-builder.yml)和 ASAR 文件一致性测试。保持 CSP、上下文隔离、沙箱和禁用 Node 集成。

## 事件与窗口接口

```text
有效手势 / 实际显示的台词 → 桌宠预加载层 ┐
计时服务 / 待办 / 已核实的任务终态 ────────┼→ 陪伴服务 → 规则计算 → 本地保存
终端中的购买 / 赠礼 / 收藏操作 ────────────┘                         ↓
                                      桌宠短反馈 ← 已提交的变更 → 终端快照
```

| 规划事件 | 来源与最小内容 | 结算条件 |
|---|---|---|
| `daily.firstSeen` | 主进程，本地日期 | 当日首次运行或运行中跨日只计一次 |
| `pet.touched`、`pet.dialogueShown` | 手势类别、交互编号或台词编号 | 有效手势完成、台词实际展示后分别上报，不能逐帧计数 |
| `focus.completed`、`todo.completed` | 稳定轮次编号或待办实例编号、完成时间 | 自然结束或该实例首次完成 |
| `codex.completed`、`codex.interrupted`、`codex.failed` | 任务服务在主进程内映射已知结果、结束时间、去重键 | Stop、超时、丢失活动和未知结束日期均不能推断成功 |
| `gift.used`、`achievement.unlocked` | 交易编号和物品编号，或成就编号 | 事务提交后通知，不能递归触发同一奖励 |

桌宠只可上报已知交互及读取表现参数。快捷面板只增加打开终端的命令。终端预加载接口提供 `initialize()`、`command(input)` 和返回取消订阅函数的 `onChange(callback)`。主进程验证窗口、主框架 URL、命令和参数，返回带修订号的页面快照或明确错误。拒绝前端指定价格、奖励、等级、余额与任意文件路径。

Hook 和回环桥保持现有鉴权、时效、来源和元数据限制，不新增正文采集。额度只读。任务标题、会话正文、工具参数、令牌和任务明细不进入终端、奖励存档、日志或测试截图。

## 存档、迁移与失败处理

| 本机用户数据 | 责任与兼容要求 |
|---|---|
| `settings.json`、`reminders.json` | 继续使用现有解析和默认值，保留手动位置、提醒和计时状态。 |
| `tasks.json`、`updates.json` | 维持各自生命周期，不能用任务明细代替长期统计。 |
| `companion.json` | 资料、陪伴日、信赖、收藏、成就和每日上限。 |
| `economy.json` | 余额、背包、折扣、交易流水和已装备物品。 |
| `productivity.json` | 待办、重复实例、便签、当前专注关联。 |
| `statistics.json` | 本地自然日聚合，Codex 计数按已确认的账号范围隔离。 |
| `backups/` | 迁移前快照与自动备份，保留规则见[第六期](06-customization.md)。 |

- 每份新增存档包含版本号。迁移前备份，逐版迁移并校验。遇到坏档或未来版本保留原件，提示恢复，其他独立功能继续可用。
- 复用[原子写入方法](../../src/main/settings.ts)。由主进程串行结算，普通统计合并写入并在退出前刷新。首次奖励、交易、赠礼和完成状态立即持久化。
- 需要跨文件写入时，在替换首个文件前原子保存待提交记录，包含操作编号、目标版本和变更后的快照。全部落盘再清除记录并通知界面。中断后先按相同编号恢复，不能再执行加减法。恢复失败时暂停相关写操作并提示重试。
- 事件在来源端持有稳定去重键，直到消费确认。补查、重启或重复投递不重复发奖。任务键留在主进程，不向界面公开。统计跨日按实际发生时间切分，升级前没有的数据标记为未记录。

## 准备期任务

- [x] 用临时目录记录原版待机、行走、互动、审批、专注和打断场景，保留[双渲染基准与性能观察条件](baseline.md)。
- [x] 按动画指南验证骨骼、坐标换算和编辑工程恢复，分开记录运行时路径和编辑器路径的结论。
- [x] 抽出可测试的姿势偏移和手势判断，先等价迁移现有行走，再加新动作。核对构建、协议和打包入口。
- [x] 建立版本化存档读写与测试夹具，覆盖旧设置、数据损坏、写入失败和重启恢复。
- [x] 为后续各期保留[最小事件类型](../../src/companion/events.ts)，按[验收表](acceptance.md)复测 Windows 现有行为。
- [ ] 在 macOS Apple Silicon 上复测。按[准备期记录](baseline.md)完成原速连续观看和跨屏检查。
