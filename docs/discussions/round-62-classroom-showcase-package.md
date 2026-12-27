# 第 62 轮：课堂展示包

- 日期：2026-12-27
- 状态：已实现；仅打包与展示层，不改模拟规则。初版发出后收到“压缩包预览里直接点启动器报缺文件”的反馈，已补上自动解压兜底并重新打包（见文末补记）。
- 产物：`world-sim-classroom-v0.7.0.zip`（含便携 Node.js、离线构建、预置 300 日课堂快照、三个双击入口与《课堂展示-使用说明》）。

## 用户原话

> 嗯，我需要把整个文件打包发给助教，以在课堂展示中展示相关内容。你做一下打包工作，在包体里放一个快捷启动工具，并放一个自检程序以确认设备上有你需要的node.js

> 嗯，我需要把整个文件打包发给助教，以在课堂展示中展示相关内容。你做一下打包工作，在包体里放一个快捷启动工具，并放一个自检程序以确认设备上有你需要的node.js版本，如果没有请从公开信道拉取

## 做了什么

### 1. 三个双击入口

根目录新增三个 `.cmd`，普通 Windows 用户不需要碰命令行，也不需要 `npm install`：

| 入口 | 作用 |
|---|---|
| `1-检查Node环境.cmd` | 只做自检：找可用的 Node.js 24+、确认内置 `node:sqlite` 可用、确认程序文件齐全。 |
| `2-启动课堂展示.cmd` | 启动预置的课堂存档 `data/saves/world.sqlite`，接着上次的进度继续。 |
| `3-全新开始.cmd` | 默认种子、第 0 天、5,000 人新世界，另存为 `classroom-fresh-*.sqlite`，不覆盖课堂档。 |

三个入口都调用 `tools\classroom\bootstrap.ps1`（PowerShell 5.1 可运行，`-ExecutionPolicy Bypass`），再调用零依赖的 `tools\classroom\launch.mjs`：

- 先找 `runtime\node\node.exe`、系统 Node 24+；没有或版本太旧时，从 nodejs.org / npmmirror 下载 Windows 对应的 Node.js v24.24.0 压缩包，**校验官方 SHA-256** 后解压到 `runtime\node\`。
- 不写注册表、不改系统环境变量、不装全局 npm；便携运行时只留在包目录内。
- 启动器自己选空闲端口（不依赖 8788）、等 `/api/health` 通过、默认打开浏览器，并支持 `WORLD_SIM_CLASSROOM_NO_OPEN=1`（自动化测试用）；`--fresh`、`--port`、`--no-open` 也可直接用。
- 包内自带 Windows x64 的 Node.js v24.24.0（`runtime\node\`），正常启动不联网。`runtime/` 已加入 `.gitignore`，不进源码仓库。

### 2. 预置课堂快照：不是空白开局

旧存档只有 round 60 的旧特征（没有新工具/捕鱼），不适合展示。用当前构建从 `seed=20261224`、5,000 人重新自然推演：

- 先到 T+1440（60 日），再到 **T+7200（第 1 年 11 月 1 日 00:00，300 个模拟日）**，保存为 `data/saves/world.sqlite`（约 72.9 MB）。
- 此刻（不推进时）读数：

| 指标 | 数值 |
|---|---:|
| 活着 / 成年 / 孩子 | 3,871 / 2,610 / 1,261 |
| 被观测为聚落 / 已定居 | 90 / 2,712 |
| 已离世 | 1,231（受寒 690、未满一岁幼殇 20、难产 0） |
| 这一局出生 / 此刻妊娠 | 102 / 376 |
| 在世伴侣对 / 已举行婚礼 | 1,023 / 190 |
| 双胎或三胎胎次 / 在册不孕 | 2 / 157 |
| 平均饱食 | 80.1 |

- 十种工具都真实出现在存活人口中（共 6,881 件），出现农人、匠人、猎户、渔户、采食者与孩子；皮裘、蓑衣、渔网、鱼钩都能在个人「此刻」里看到。工具会磨损，不是永久加成。
- 课堂说明给出可直接照着点的例子：默认选中 **P000001 小山**（37 岁、农户、六件工具、负重 21/24）；**P000007 风儿**（33.7 岁、户主，在 T+7200 生下 **P005001 阿月**）的「此刻 → 家与新生」；以及皮裘示例 P001198、P002102、P004335。
- 课堂包只保留这一份演示存档（其他旧快照、测试库、`.superpowers`、`node_modules`、`.git`、设计截图不进包）。

### 3. 文档与课堂说明

- 新增根目录 [`课堂展示-使用说明.md`](../../课堂展示-使用说明.md)：30 秒开始、三个入口、三分钟展示路线、快照数字与示例人物、常见问题、包内容与卸载。
- 新增本轮记录并更新 `docs/discussions/README.md`、`README.md` 的状态与入口。
- README 的课堂小段与使用说明明确：这是可观察的本地文明模拟实验，不是完整游戏，也不做科学预测；课堂包不含设计截图，完整仓库仍在 GitHub。

### 4. 补记：压缩包预览里直接点启动器（用户反馈后修复）

- 用户反馈原话：「点击启动课堂展示」，并贴出红字：`The argument '...Temp\...world-sim-classroom-v0.7.0.zip.a94\world-sim-classroom-v0.7.0\tools\classroom\bootstrap.ps1' to the -File parameter does not exist.`
- 根因：在资源管理器的压缩包预览里直接双击 `.cmd`，Windows 只把这一份批处理临时抽到 `Temp\...zip.a94\...`，同目录的 `tools\classroom\bootstrap.ps1` 并没有被解压，所以 `-File "%~dp0tools\classroom\bootstrap.ps1"` 找不到。
- 修复：三个入口文件开头先检测 `%~dp0tools\classroom\bootstrap.ps1` 是否存在。正常完整解压路径原样执行；不存在时（zip 预览），入口调用内嵌的 PowerShell 兜底脚本：在桌面、文档、下载、OneDrive、`C:\deepseek harness\world-sim-release` 和最近快捷方式指向处寻找最新的 `world-sim-classroom-*.zip`，把整包解到 `%LOCALAPPDATA%\WorldSimClassroom\world-sim-classroom-v0.7.0`，再调用该副本中的同一个入口继续自检/启动。兜底脚本压缩后内嵌在 `.cmd` 里，不依赖额外文件；找不到压缩包或解压失败时会 `pause` 并打印中文提示，不会闪退。若此前已解出旧缓存，会先替换为当前压缩包的内容。
- 验证：把 `1-检查Node环境.cmd` 单独放进 `%TEMP%\...zip.a94\world-sim-classroom-v0.7.0\` 模拟 zip 预览，首次自动找到新包、解压并自检通过；第二次直接用已解出的副本通过。再把 `2-启动课堂展示.cmd` 单独放在同样的模拟目录并清掉本机缓存，自动解压后成功启动：`/api/health` 返回 `ok=true, tick=7200, population=3871, restoredFromSave=true`，`/api/state` 的 `people` 为 3,871，随后正常停止服务。原版完整解压后的入口也照常通过。无头浏览器验收（v0.7.0 预置快照）仍通过。本次只改三个 `.cmd` 启动器与文档，不改 `src/`、`tests/`、模拟算法与课堂存档内容。

## 验证

- **Node 环境自检**：`bootstrap.ps1 -Mode Check -SkipInstalledNode` 用包内 Node v24.24.0 通过；把 `runtime\node` 临时挪走后重跑，脚本从 nodejs.org 下载 36.1 MB，SHA-256 校验通过，解压进包内并再次自检通过（没有改系统环境）。
- **真实 `2-启动课堂展示.cmd`**：设置 `WORLD_SIM_CLASSROOM_NO_OPEN=1` 后启动，不自动开浏览器，健康检查 `/api/health` 返回 tick=7200、population=3871、restoredFromSave=true、persistence=true；`/api/state` 读到 3,871 人、102 新生、376 妊娠。
- **`3-全新开始.cmd`**：在同目录生成 `classroom-fresh-*.sqlite`，不改 `world.sqlite`；服务返回 tick=0、population=5000。
- **浏览器实测**（`classroom-ui-check.cjs`，Chrome/Playwright）：总览出现 3,871 / 102 / 376；P000001 的「此刻」显示负重与六件工具及耐久；P000007 的「此刻」显示「家与新生」并列出阿月；P005001 的新生儿档案能打开；1440 与 390 宽度无横向溢出；console/page error 0。
- **截图**：总览、小山随身工具、风儿家与新生、阿月档案与 390 视口截图存放在桌面临时输出，不入仓库；课堂包内不含截图。
- 测试基线未动：本轮收尾重新跑 `npm test` 42 个文件 476 项通过，`npm run typecheck` 通过；模拟代码自 round 61 起没有改动。

## 本轮确定事项 / 待办

- 课堂包交付物按用户要求做成给助教的双击包；不改变模拟规则、不新增游戏功能。
- 待办：后续如果打包分发方式从本机压缩包改为 GitHub Release，只需上传 zip；`data/saves/world.sqlite` 与 `runtime/` 始终不入源码仓库。
