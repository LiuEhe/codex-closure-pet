# 可露希尔桌宠增强版交付记录

本次为 Windows x64 本地验证构建，沿用 1.2.1 版本号。安装包文件名以 `enhanced-three-tabs-x64-Setup.exe` 结尾。安装前从托盘退出旧版。操作和本地数据说明见[使用指南](../README.md#任务汇总)。

## 七批改动与验证

| 批次 | 主要文件 | 验证结果 |
|---|---|---|
| 1　轮次与耗时 | `src/codex/integration.ts`、`src/pet/state-machine.ts`、`tests/task-metadata.test.mjs` | 用合成线程测试唯一匹配、分叉歧义和工具去重。真实 CLI 联调核实了已保存轮次的终态。 |
| 2　当天任务记录 | `src/main/task-book.ts`、`codex-menu.ts`、`index.ts`、`tests/task-book.test.mjs` | 验证三路并发、第四项排队、Stop 后继续、重启补查、跨日、离线、账号切换和写入失败。 |
| 3　点击汇总 | `src/main/window.ts`、`src/preload/`、`src/renderer/`、`assets/pet.js` | 单击气泡区分待确认和执行中的任务。设置面板只保留桌宠、提醒和番茄钟，托盘同步移除任务入口。 |
| 4　按周期恢复 | `src/codex/quota.ts`、`quota-monitor.ts`、`src/main/settings.ts`、`index.ts`、`tests/quota-recovery.test.mjs` | 模拟 6% 变为 0%、审批期间排队、重置后查证、空读数、分别与同时恢复。界面替换以收到新读数为起点。 |
| 5　本地台词 | `src/pet/dialogue.ts`、`src/main/resources.ts`、`tests/dialogue.test.mjs` | 校验 500 条文本，覆盖去重、长度、场景选择和日期边界。 |
| 6　互动与关怀 | `assets/pet.js`、`src/reminders/pomodoro.ts`、`service.ts`、`tests/reminders-smoke.mjs` | 完成十次连击、生日问候、专注静默、跳过闲聊、自动休息、通知回退及重要提醒保护测试。 |
| 7　整体验收 | `tests/electron-smoke.mjs`、`README.md`、`ACCEPTANCE.md` | 完整素材测试和无私有素材副本各通过 43 项，原素材校验、Windows 打包及归档首次启动通过。 |

## 环境与限制

- Node.js 22.18.0、Electron 45.4.1、electron-builder 26.18.0。使用已有依赖，未变更授权素材。构建沿用 Windows NSIS 流程，单独指定文件名，不发布。
- [桌面验收](../ACCEPTANCE.md)通过默认 WebGL、Canvas、拖动、首次素材导入、CLI、计时提醒、升级交互、陪伴和打包后首次启动共九组场景。检查过测试进程回收和桥接文件清理，29 个归档运行文件与源码或构建输出逐字节一致。
- 测试使用临时用户数据、合成标题、模拟额度和本地模型。没有动用个人额度或更改真实插件信任。没有在真实 Desktop 账号上等待耗尽和恢复，也没有验证全部客户端版本是否提供标题或稳定账号标识。
- 视觉复核覆盖静态截图，动作连续性由自动化检查帧数、轨道时间与状态切换。未人工连续观看完整动作，未实测多显示器穿透、完全断网或卸载 Codex 的系统。
- Windows 安装包未签名。验证覆盖解包资源与 ASAR 启动，没有运行安装向导覆盖现有安装。旧设置由临时数据测试覆盖。当前环境无法实测 macOS。
