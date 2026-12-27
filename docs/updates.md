# 桌宠应用内更新与发布

v1.2.2 是首个内置更新公钥的版本。仅向 Windows x64 和 macOS Apple Silicon 推送正式版。保留 v1.2.1 的历史标签、安装包与校验值。

## 首次发布配置

1. 核对受信任提交中的 [公钥文件](../packaging/update-public.json)。其中 `UPDATE_PUBLIC_KEY` 是清单验证用的 Ed25519 SPKI 公钥，`SPARKLE_PUBLIC_KEY` 是 Sparkle 的 32 字节原始 Ed25519 公钥，两者均使用 Base64 编码。打包脚本把它们写入应用归档，macOS 还将后者写入 `SUPublicEDKey`。
2. 在 GitHub 仓库 Settings → Environments 中创建 [release-signing 环境](https://github.com/LiuEhe/codex-closure-pet/settings/environments)。限制部署来源为标签 `v*`，设置发布审核人，在仓库规则中限制版本标签创建与移动权限。批准前核对目标提交、工作流、签名脚本和公钥。参见 [GitHub 环境配置](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)。
3. 环境内添加 `UPDATE_PRIVATE_KEY` 和 `SPARKLE_PRIVATE_KEY` 两个 Secret，内容分别来自维护者保管的同名文件，均为单行 Base64 编码的 PKCS#8。使用环境级 Secret，禁止放入源码、构建产物、日志或普通仓库变量。完成后保留安全的离线备份。

首次初始化工具 `node scripts/update-signing.mjs generate` 仅供独立发行方建立全新的信任关系使用。它会在用户主目录下新建 `.closure-pet-release-keys` 并打印两把公钥，目录已存在时拒绝覆盖。**本项目已有公钥，请勿重新生成。** 如果丢失清单私钥，旧客户端无法信任换钥后的清单，需要手动安装可信新版本。

已登录 GitHub CLI 且确认环境保护规则生效后，维护者可在 PowerShell 中从本机密钥文件直接设置两个环境 Secret。仅用于首次设置，重复运行会覆盖同名 Secret。

```powershell
$keys = Join-Path $HOME '.closure-pet-release-keys'
foreach ($name in 'UPDATE_PRIVATE_KEY','SPARKLE_PRIVATE_KEY') {
  Get-Content -Raw -LiteralPath (Join-Path $keys $name) -ErrorAction Stop |
    gh secret set $name --repo LiuEhe/codex-closure-pet --env release-signing
  if ($LASTEXITCODE -ne 0) { throw "设置 $name 失败" }
}
```

## 构建与发布

- Windows 打包使用系统 .NET Framework 4 的 x64 C# 编译器构建更新助手。助手从应用资源目录启动，核对注册的安装目录和范围，持有只读文件句柄复验 SHA-256，通过系统外壳启动可见的 NSIS 更新程序。所有用户安装需要管理员许可。桌宠收到启动成功回执并确认助手正常退出后才退出。安装完成页可选择运行桌宠。
- macOS 构建使用 Xcode 命令行工具和固定 SHA-256 的 [Sparkle 2.11.1](https://github.com/sparkle-project/Sparkle/releases/tag/2.11.1)。仅在用户确认安装后启动本地助手，通过临时回环端口读取已校验的 DMG 和 appcast。该通道独立于 Codex 桥，凭据仅经标准输入交付，五分钟后失效。Sparkle 在解包前再次核对归档签名。应用仍使用临时签名，受系统安全策略限制。
- 完成下方双版本验收后，从已验证的主分支提交发布与包版本一致的标签。正式版工作流从两份安装包计算大小和 SHA-256，对 DMG 生成 Sparkle 签名，再签署完整的 `update.json` 字节。只有受保护的签名步骤能读取私钥，且会验证密钥与公钥匹配。预发布不进入签名任务。
- 在正式发布页检查两份安装包、`SHA256SUMS.txt`、`update.json` 和 `update.json.sig`。保持文件名和签名清单格式兼容旧客户端。不要手动更换已发布的安装包或重新格式化清单。出现问题时发布更高版本进行修复，客户端拒绝降级。

## 双版本验收

使用 Node.js 22.12+、本项目依赖和完整授权素材。在两个目标平台分别执行。

```sh
npm test
npm run test:electron -- --updates --capture
node tests/prepare-native-update.mjs
```

- 单元测试涵盖版本判断、签名、缓存、断网、调度和回环鉴权。Electron 测试使用临时配置及模拟安装交接。检查 `build/update-*.png` 中的错误、最新、可下载、下载中和待安装页面。确认切换四个标签、关闭重开、取消、进度恢复和稍后安装都正常。
- 最后一条命令在独立目录用临时密钥构建 v1.2.2 和 v1.2.3，模拟发布源提供实际安装包。它验证下载、签名及重启后缓存复验，输出 `dist/private-upgrade-*/`。该目录只供本地验收，切勿发布，也不要把缓存放进个人数据目录。
- 在同架构的一次性虚拟机或独立测试机安装该目录内的 v1.2.2。macOS 先把应用拖到「应用程序」。使用测试数据设置位置、外观、提醒和计时，退出桌宠。把输出目录里的 `updates.json` 和 `updates/` 一起复制到[测试用户数据目录](../README.md#备份与卸载)。测试缓存的自动检查已关闭。
- 重新打开后确认「更新」显示 v1.2.3 已就绪。先选择稍后安装，正常退出并重开，核对版本仍为 v1.2.2。再启动番茄钟，选择安装并重启，确认暂停提醒和系统授权。检查新版本号、安装位置、原数据、暂停状态和缓存清理。对 Windows 的两种安装范围分别验证。
- 在干净快照中重复测试取消授权、篡改缓存和断网。Windows 取消系统授权时，确认桌宠仍在运行，更新页可重新安装且无需重新下载。授权成功时检查安装进度和完成页可见，保留运行选项并点击完成。任何签名或哈希错误都不能启动安装。系统拒绝或中途中止时应能重试或从官方页面手动恢复。使用实际安装结果记录平台、架构与限制，区分自动测试和真机验收。
