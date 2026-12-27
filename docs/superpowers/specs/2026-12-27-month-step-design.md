# 「＋1 月」步进设计

**日期：** 2026-12-27
**状态：** 已确认（用户要求复用现有 +7 日步进；中间只计算、不存档）

## 目标

在课堂展示的推演控制里新增一个「＋1 月」按钮。一次点击从当前时刻
固定推进 30 日（720 tick），不改变任何模拟规则，结果与连续手动推
30 日完全一致。所有对外发布的版本同步到 v0.7.1。

## 语义与约束

- 1 tick = 1 游戏小时；24 tick = 1 日；30 日 = 720 tick。点击后
  `state.tick` 必为点击前值 + 720。
- 复用现有步进入口 `POST /api/step`，单次仍只接受 1–168 tick。
  前端把 30 日拆成 5 块：7 + 7 + 7 + 7 + 2 日
  （168 + 168 + 168 + 168 + 48 tick）。不新增模拟引擎或服务端长任务。
- 为让中间块不写盘，`/api/step` 接受可选 `autosave: boolean`，默认
  `true`（既有调用完全不变）。`autosave: false` 时只做内存推演、返回
  最新快照，不调用 `saveNow()`，响应的 `saved` 为 `null`。
- 前端依次请求 5 块；前 4 块传 `autosave: false`，最后一块传默认
  `true`（必须跨过日界才会保存，5 块均为整天所以一定会保存）。
  整段只写盘一次。中途失败时，未写的中间状态只留在内存，磁盘仍是
  跨月前版本；提示「已走 X / 30 日，本月尚未存档」。服务重启会回到上次存档。
- `＋1 月` 与 `+1 时`、`+1 日`、`+7 日` 共用 `busyRef` 防重入；
  推演期间按钮全部禁用，空格暂停/继续仍有效。
- 推演中显示进度：「跨月中 · 已走 X / 30 日」，每块完成后更新
  X = 7、14、21、28、30 并在等待下一块时渲染按钮与进度。
  最后一块完成后隐藏进度、刷新 `lastSaved` 与选中人物详情。
- 推演中 `setState` 每块更新，以便看到日历前进；结束时照旧只在
  整段成功且 `saved` 非空时更新 lastSaved。

## 接口与代码边界

- `web/api.ts`：`step(ticks: number, options?: { autosave?: boolean })`；
  只有 options.autosave === false 才在 JSON 里带 `autosave: false`，
  原调用序列化不变。
- `src/server/index.ts` `/api/step`：解析 body.autosave；非 undefined
  时必须是 boolean，否则 400 `autosave must be a boolean`；
  `if (autosave !== false && autoSave && ...)` 才存盘。其它响应字段不变。
- `web/App.tsx`：新增状态 `monthProgress: number | null`；新增
  `doMonth()`，拆块调用 `api.step(block, { autosave: i < 4 ? false : undefined })`，
  每块后 `setMonthProgress`，最终块 `setState` 接收结果。错误时停止
  后续块、提示已走天数与未存档，并清理状态。按钮和进度放在 `.step-row`
  与 `.run-button` 附近；给 `.step-row` 设 `flex-wrap: wrap`，新增
  `step-progress` 提示行（桌面与 390px 均无横向溢出）。

## 测试与验收

- 单测（`tests/lifecycle-api.test.ts` 或既有 API 测试）：autosave
  缺省仍保存；autosave:false 推进后 tick 增长且 `saved: null`；
  非法 autosave 返回 400 且不推进；连续 5 块（4×168+48）只存一次，
  最终 tick 恰好 +720。
- 浏览器验证：在 1440 与 390 宽度下有 `+1 月` 按钮；点击后按钮全禁用、
  进度从「已走 7 / 30 日」推进到「已走 30 / 30 日」，结束后恢复可用、
  日历前进 30 日、`last saved` 仍是旧时间只更新一次。截图 review。
- 全部既有 `npm test`、`npm run typecheck`、`npm run build`、`npm run verify:civic` 通过。

## 版本同步

- 版本号统一升为 `0.7.1`：`package.json`、`package-lock.json`、
  `src/core/simulation.ts SIM_VERSION`、对应测试断言与文档示例。
- 重新构建 `dist/`、课堂包（文件名 v0.7.1）、源码 zip、sha256 清单、
  GitHub main、tag/release v0.7.1（source zip）；旧的 v0.7.0 保留不动。
- 首次运行课堂新包时，`+1 月` 逐块显示进度并在整段结束后只存档一次；
  旧课堂 v0.7.0 不再修改。
