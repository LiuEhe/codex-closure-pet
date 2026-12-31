# 分期验收与回归计划

[计划总览](README.md) · [仓库验收标准](../../ACCEPTANCE.md) · [素材与动作](spine-guide.md)

本页列出后续实施时应执行的检查，不代表测试已经通过。仅修改本批 Markdown 时核对链接、命令参数、源码描述和差异格式，无需启动应用。产品行为有意变化时同步更新仓库验收标准、测试和使用说明。

## 交互优先级

动作与气泡分别仲裁。优先级用于判断新功能是否允许进入，不应直接替换已有 Codex 状态机、提醒队列或原版动画混合规则。

| 顺序 | 场景 | 预期结果 |
|---|---|---|
| P0 | 用户拖动、窗口操作 | 指针和位置稳定，取消临时手势，任务状态照常更新 |
| P1 | 审批、重要任务结果 | 优先于普通气泡，其他活动任务存在时保留活动状态 |
| P2 | Codex 工作 | 保持工作动画，点击显示汇总 |
| P3 | 定时提醒、番茄钟 | 不抢工作动画，气泡不可用时走系统通知或未读 |
| P4 | 额度提醒 | 沿用阈值、过期和恢复规则，不覆盖更重要消息 |
| P5 | 用户互动 | 空闲才播放，新的工作可以接管新增动作 |
| P6 | 升级、成就、赠礼 | 先保存，再反馈，必要时合并为终端标记 |
| P7 | 自主搭话、随机事件 | 无合适时机直接跳过，不积压 |
| P8 | 待机、打盹、视线 | 可随时退出，退出后无骨骼偏移残留 |

## 已有检查入口

使用 Node.js 22.12+。按[开发说明](../../README.md)准备依赖和授权素材。每条 Electron 命令单独运行，[测试入口](../../tests/run-electron.mjs)使用临时用户数据和 Codex 目录。不能为通过测试修改真实插件信任、通知或登录启动设置。

| 运行命令 | 用途或前置条件 |
|---|---|
| `npm run test:public` | 公开检出，无私有素材时的单元和公开资源检查 |
| `npm test` | 完整检出的构建、脚本语法和单元测试 |
| `npm run verify:assets` | 核对受保护资源集合和哈希 |
| `npm run test:electron` | 默认 WebGL 桌宠基础行为 |
| `npm run test:electron -- --canvas` | Canvas 回退路径 |
| `npm run test:electron -- --baseline` | [动作与性能基准](baseline.md)，追加 `--canvas` 单独复测。另加 `--record` 录制时不计性能 |
| `npm run test:electron -- --touch --capture --record` | [互动实测](01-interaction.md#开发版实测)，追加 `--canvas` 单独复测。检查三档缩放、镜像、分区、捕获、打断和资料 |
| `npm run test:electron -- --drag` | 拖动和吸附 |
| `npm run test:electron -- --upgrade --capture` | 行走、面板、额度、回复短播及静态截图 |
| `npm run test:electron -- --companion` | 本地台词、专注静默、生日和打断 |
| `npm run test:electron -- --environment` | 低帧率采样、打盹打断、免打扰、锁屏与全屏叠加。另测 `--canvas`，加 `--capture --record` 单独录制，见[回放说明](../../ACCEPTANCE.md#性能与稳定性) |
| `npm run test:electron -- --terminal --shop --capture --record` | 采购、背包、收支、两种装饰效果和收礼打断。另测 `--terminal --shop --canvas` 与打包后的 `--first-run --asar --terminal --shop` |
| `npm run test:electron -- --terminal --level --capture --record` | 采购部终端、信赖升级与收藏。打包后另测 `--first-run --asar --terminal` |
| `npm run test:electron -- --timers --capture` | 提醒、番茄钟、通知回退和截图 |
| `npm run test:electron -- --terminal --work --capture` | 待办、专注、便签、休息设置、报告和小窗口。另测 `--terminal --work --canvas` 与打包后的 `--first-run --asar --terminal --work` |
| `npm run test:electron -- --codex` | 需要本机 Codex CLI，临时配置与模拟模型，不替代真实 Desktop 投递验证 |
| `npm run test:electron -- --updates --capture` | 更新流程及界面回归，完整升级另按[双版本验收](../../docs/updates.md) |
| `npm run test:electron -- --first-run` | 首次启动和本地素材导入 |
| `npm run dist:win` 或 `npm run dist:mac` | 在对应目标平台生成安装包 |
| `npm run test:electron -- --first-run --asar` | 先完成本平台打包。验证归档文件与首次启动，不等同安装或覆盖升级 |

## 按期增加的检查

以下测试文件放在 `tests/` 下，已实现的用例附有链接。扩展 [Electron 场景](../../tests/electron-smoke.mjs)时同步维护测试入口和资源一致性检查，新增参数在实现后再写入命令清单。

| 版本 | 单测 | 专项场景与必须观察的结果 |
|---|---|---|
| 准备期 | [迁移](../../tests/migration.test.mjs)、[动画](../../tests/animation.test.mjs) | v1.2.2 临时旧档、未来版本、损坏、备份、写入中断，原位置和提醒保留 |
| [v1.3](01-interaction.md) | [手势](../../tests/interaction.test.mjs)、[陪伴资料](../../tests/companion.test.mjs) | 摸头和拖动边界、镜像、回正、粒子、连击、缩放及中途打断 |
| [v1.4](02-companion.md) | [成就与迁移](../../tests/achievements.test.mjs)、[台词](../../tests/collection.test.mjs)、[事件结算](../../tests/rewards.test.mjs)、[终端](../../tests/terminal-smoke.mjs) | 跨日、信赖封顶、收藏迁移、终端焦点与重复开关 |
| [v1.5](03-shop.md) | `economy.test.mjs` | 快速双击、过期报价、负值、重复赠礼、断电恢复、装备与收礼动画 |
| [v1.6](04-productivity.md) | [工作助手](../../tests/productivity.test.mjs)、[统计](../../tests/statistics.test.mjs)、[终端实测](../../tests/work-smoke.mjs) | 重复待办、跨午夜计时、延迟确认、账号隔离、图表和通知回退 |
| [v1.7](05-environment.md) | [环境策略与打盹](../../tests/environment.test.mjs)、[桌宠实测](../../tests/environment-smoke.mjs) | 锁屏、唤醒、全屏与手动隐藏叠加、会议、节能、打盹退出 |
| [v1.8](06-customization.md) | 扩展迁移、台词、成就与陪伴用例 | 备份轮换、隐私、恢复、经典模式、纪念日与快捷键冲突 |

## 每期交付记录模板

- [ ] **版本和环境**　填写提交、系统、架构、缩放、渲染模式、测试数据来源。先核对旧版本升级和未连接 Codex 的离线路径。
- [ ] **自动验证**　逐项记录命令和结果、失败位置、修复与同场景复测。所有正式版覆盖单元、完整素材、双渲染、拖动、提醒、Codex、迁移和打包回归。
- [ ] **视觉复核**　打开本次生成的截图，检查文字、滚动、长内容、边界及操作可达。涉及动作时按真实速度连续观看待机、进入、循环、退出、打断和恢复，标记时间点。静态截图不能验证步态。
- [ ] **性能**　同设备同场景对比改动前后帧间隔、CPU、内存和任务响应，写明观察时长。检查反复开关终端、隐藏、退出后无残留进程和监听器。
- [ ] **目标平台**　Windows x64 和 macOS Apple Silicon 各自记录安装、覆盖升级、卸载数据保留、托盘、跨屏和不同 DPI。涉及 Desktop 时记录实际客户端版本与事件投递结果。
- [ ] **未验证与风险**　单列受阻项目、原因和复测方法。测试数据、截图和报告不得包含真实对话、工具参数、令牌或个人任务信息。
