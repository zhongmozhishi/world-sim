# 「＋1 月」步进实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 课堂「推演控制」新增固定 30 日的 `+1 月` 按钮，整段只写一次存档。

**架构：** 复用 `POST /api/step`：给它加可选 `autosave`（缺省 true）；前端用 `web/monthStep.ts` 的纯计划把 720 tick 拆成 4×7 日 + 2 日，前四块 `autosave:false`，最后一块才存。结果与手动点 30 日同一代码路径、同一确定性。

**技术栈：** TypeScript、React、Vitest、Playwright。

---

### 任务 1：步进计划纯函数（`web/monthStep.ts`）

- [x] 新增 `MONTH_DAYS=30`、`MONTH_STEP_DAYS=[7,7,7,7,2]`、`MONTH_TICKS=720`、`monthStepPlan()`、`monthProgressLabel(doneDays)`。
- [x] `tests/monthStep.test.ts`：计划 5 块 tick 合计 720、只有最后一块 autosave、进度文案 0/7/30 日。
- [x] 运行 `npx vitest run tests/monthStep.test.ts` 确认先红后绿。

### 任务 2：`/api/step` 的 autosave 开关（`src/server/index.ts:236-255`）

- [x] 读 `body.autosave === undefined ? true : body.autosave`；非 boolean 返回 400 `autosave must be a boolean`，不推进。
- [x] `autosave=true` 且跨过日界时才 `saveNow()`；`false` 返回 `saved: null`，内存 tick 正常前进。
- [x] `tests/api.test.ts` 用例：非法值 400；连续 [168,168,168,168,48] 前四块没有 latestMeta，最后一块 tick=720 且写入一次。

### 任务 3：UI 入口和进度（`web/App.tsx`、`web/api.ts`、`web/styles.css`）

- [x] `api.step(ticks, options?)`：仅 `options.autosave === false` 时多带 `autosave:false`，既有调用不变。
- [x] `doMonth()` 设 `busyRef`、`setRunning(false)`、`setBusy('step')`、`monthProgress=0`；逐块 await；每块后 `setState`，完成时更新 `monthProgress=doneDays`，最后块记录 `lastSaved`；每块后刷新选中人物详情。
- [x] 出错文案说明停在几/30 日、未确认最终存档；`finally` 释放 busy/progress。
- [x] `+1 月` 按钮在 `.step-row` 最后，与其他按钮同 disabled；`.step-row` 四列，`.step-progress` 金色进度行；运行按钮在跨月时显示「正在跨过这个月……」。
- [x] `npm run typecheck` 通过；用浏览器脚本验证 1440/390 截图、逐块进度 7/14/21/28/30、按钮禁用、只保存一次。

### 任务 4：版本同步

- [x] `package.json`、`package-lock.json`、`SIM_VERSION` 升 `0.7.1`；更新测试断言（`tests/civ.test.ts`、`tests/weather-integration.test.ts`）与当前版 README / 《课堂展示-使用说明》 / 三个 `.cmd` 启动器。
- [x] `npm run build`；重生成 `world-sim-classroom-v0.7.1.zip` 和 `world-sim-v0.7.1-source.zip`，核对 sha256、课堂 zip 启动自检。
- [x] commit + push origin main，打 tag v0.7.1，上传 GitHub release（source zip、课堂 zip）；旧 v0.7.0 保留。
- [x] 新包首次启动自动解到 `%LOCALAPPDATA%\WorldSimClassroom\world-sim-classroom-v0.7.1`，清掉本机旧缓存（或至少不再使用）；课堂 zip 内演示快照 tick7200 保持原数据。

### 验收命令

- `npm run typecheck`
- `npm test`（全部文件与测试数）
- `npm run build`
- `npm run verify:civic`
- 浏览器脚本 + 截图检查：`+1 月` 从 tick 7200→7920，进度 7→14→21→28→30，存档次数 1；1440/390 无横向溢出。
