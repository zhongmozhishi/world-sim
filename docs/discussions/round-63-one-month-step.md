# 第 63 轮：推演控制「+1 月」——复用 +7 日步进，中间不存档

- 日期：2026-12-27
- 状态：已实现、已升版 v0.7.1，源码与课堂展示包同步更新。
- 产物：`world-sim-v0.7.1-source.zip`、`world-sim-classroom-v0.7.1.zip`（课堂包内含便携 Node.js、离线 `dist/`、预置 300 日快照与 `+1 月` 按钮）。

## 用户原话

> 为了便于课堂展示，加一个能跳过一个月的功能，所有版本同步改上去

> 中间过程只计算不存档可以吗？

> 感觉跳过七天也用不了太久啊

## 本轮确定事项

- **固定 30 个模拟日 = 720 tick**，不是按日历月分别取 28/29/30/31 日。按钮是「推演控制」里的第四个小按钮「+1 月」。
- **不新开一套模拟路径**：复用现有 `POST /api/step` 与 `+7 日` 的 168-tick 推进，拆成 `4 × 168 + 48 = 720` tick 五块；同一份确定性代码、同一顺序的随机数，结果和手点 30 次「+1 日」/ 4 次「+7 日」+ 2 次「+1 日」一致。
- **中间只推演、不存档**：`/api/step` 增加可选 `autosave`（缺省 `true`，非 boolean 返回 400）；前四块传 `autosave:false`，不调用 `saveNow`、响应 `saved: null`；只有最后一块 `48 tick` 让服务端在跨日界时写一次档。前端 `api.step(ticks)` 既有调用不变；只有 `autosave:false` 时才把该字段放入请求。
- **进度可见且全程防重入**：点击后即禁用「+1 时 / +1 日 / +7 日 / +1 月」和运行按钮，主按钮文案变成「正在跨过这个月……」，下方显示「跨月中 · 已走 X / 30 日」，随五块推进显示 0 → 7 → 14 → 21 → 28 → 30 日；最后一块后把 30/30 在画面上留 700 ms 再收掉进度行、恢复按钮。每块后也刷新选中人物详情，免得人物页停在旧时点。
- **错误出口说清楚**：若某块失败，toast 写「跨月停在 X / 30 日，未确认最终存档：…」，不假装成功；已经完成的内存 tick 不回滚，也不会谎称最终存档已落盘。
- **所有对外版本同步到 v0.7.1**：`package.json` / `package-lock.json` / `SIM_VERSION` / 测试断言 / README / 《课堂展示-使用说明》/ 三个 `.cmd` 启动器里的解压目录名；旧 v0.7.0 的 zip 与 release 保留。

## 实现索引

- 新纯函数 `web/monthStep.ts`：`MONTH_DAYS = 30`、`MONTH_STEP_DAYS = [7, 7, 7, 7, 2]`、`MONTH_TICKS = 720`；`monthStepPlan()` 返回 `{ ticks, autosave, doneDays }[]`，只有最后一块 `autosave: true`；`monthProgressLabel(doneDays)` 给中文进度文案。
- `src/server/index.ts`：`/api/step` 校验 `autosave` 是 boolean 或未给（未给按 true）；`autosave === false` 时跳过日界存档。
- `web/api.ts`：`step(ticks, options?)`；仅 `options.autosave === false` 时带 `autosave:false`。
- `web/App.tsx`：`doMonth()` 逐块推进、设置 `monthProgress`、busyRef 防重入、出错提示；新增「+1 月」按钮、进度行与运行按钮跨月文案。
- `web/styles.css`：`.step-row` 四列、`.step-progress` 金色进度行。
- 新增测试 `tests/monthStep.test.ts`（3 个纯计划/文案用例）；`tests/api.test.ts` 新增 `/api/step` autosave 校验与分块只落一次档的实测用例。

## 验证

- **最终代码全量 `npm test`**（版本升到 0.7.1、进度停留补丁之后）：**43 个测试文件、480 项全部通过**（44.20s）。
- `npm run typecheck` 通过（前后端两份 tsconfig）；`npm run build` 通过（`dist/web` 新 hash `index-Bh_N7q3M.js` / `index-DHGRzGp9.css`）。
- **真实浏览器验收**（Chrome/Playwright，独立临时库从课堂预置快照 tick=7200 开始，不动课堂包原档）：
  - 初始 tick 7200、按钮顺序 `+1 时 / +1 日 / +7 日 / +1 月`。
  - 点「+1 月」后进度依次可见 `0 → 7 → 14 → 21 → 28 → 30`；期间四个步进按钮与运行按钮全部禁用，运行按钮文案为「正在跨过这个月……」。
  - 浏览器实际记录的 5 次 `/api/step`：`{ticks:168,autosave:false}` ×4（响应 `saved:null`、`saveError:null`，tick=7368/7536/7704/7872），最后 `{ticks:48}`（走缺省 autosave=true，tick=7920，`saved.tick=7920`）；**只有最后一块产生存档**。
  - 完成后日历从第 1 年 11 月 01 日推进到第 1 年 12 月 01 日、`T+7920`，进度行消失、按钮恢复；`/api/health` 返回 tick=7920、population=3951、restoredFromSave=true。
  - 1440×900 与 390×844 各阶段 `document.scrollWidth === innerWidth`，无横向溢出；console error/pageerror 0。
  - 回归中发现的真实小问题：最初 30/30 在 React 批处理里一闪而过，已被观察脚本漏掉；在最后一块后加 700 ms 停留，重跑后 30/30 与最终态截图都通过。
- **`npm run verify:civic`**：默认种子 20261224 到 T+1440，S0 → S2 → S4，所有证据门槛满足；alive=4470、deaths=530、coldDeaths=432、droughtFailures=42、foodCarried=43781，`hash=c09450778dd9e49d15dc3f18a36461921aa2b83d2a05b27ee0420364a63c476e`。此项与改前一致，因为月步进只改调度/存档，不改逐 tick 模拟。
- **截图**（仓库 `docs/screenshots/`）：`56-round63-month-progress-1440.png`（14/30）、`57-round63-month-complete-30-1440.png`（30/30 与已存标记）、`58-round63-month-done-1440.png`、`59-round63-month-progress-390.png`、`60-round63-month-done-390.png`。
- **发布物验证**：v0.7.1 源码包与课堂包的实际 sha256、课堂包自检、zip 内直点启动器自动解压、`/api/health` 版本/tick 与重新打包后的包内源码一致性，见 `C:\deepseek harness\world-sim-release\RELEASE_NOTES_v0.7.1.md` 与本轮交付说明。

## 边界与未做

- 「+1 月」是固定 30 日的快进，不是可选择任意天数、暂停/继续、后台任务或断点续跑。中途关闭页面/断线时，已经完成的那几块可能留在服务端内存里但不会确认最终存档；重新连接看到的以最近一次成功存档为准。
- 无新模拟规则、无新随机数、无新存档格式；旧存档直接用 0.7.1 打开，`SIM_VERSION` 字段随新存档写 0.7.1。
- 超长月推演仍是同步 HTTP（每块约 30s 级，五块总约 2–4 分钟，取决于机器）；本轮不把推进改成异步任务队列。

## 下一步 / 待办

- v0.7.1 打 tag、上传 GitHub Release 并同步 `main`；旧 v0.7.0 release 保留。
- 若之后要把每块耗时继续压低，可在不改语义前提下研究快照/分段缓存；当前先保证课堂展示可用、可重复、只存档一次。
