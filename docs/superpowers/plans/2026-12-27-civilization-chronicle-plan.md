# 《文明史》与观察台跳转 实施计划（已完成）

设计规格：[2026-12-27-civilization-chronicle-design.md](../specs/2026-12-27-civilization-chronicle-design.md)。验收结果与数据见[第 64 轮记录](../../discussions/round-64-civilization-chronicle.md)。

状态：2026-12-28 已实施并验证（v0.8.0，45 个测试文件 488 项通过）。原则：观察层只读，不改模拟 RNG、tick 或账本；缺字段不补造时间。

## 1. 条件时间与进度栏链接
- [x] `contracts.ts`：`CivicEvidence` / `WorldProgressGate` / `WorldProgressMilestone` 带 `metTick` 和解析好的 `refs`；旧档证明不了的字段为 null，不改判定。
- [x] `civ.ts`：`evidenceTimesForSettlement` 从已有状态的重置时刻、户册、田册、公仓流水与债劳来源重放每个条件「何时首次满足」；账本重复往来不冒充第一次。
- [x] `progress.ts`：里程碑带人物、聚落、家户、田块、借据、债劳引用；保留现有字段、阶段与文本，不改变门槛判定；`timeLabel` 显示具体时刻。
- [x] `CivicDossier`：证据与门槛显示达成时刻，裁断者成为可选人物按钮。
- [x] `WorldProgress`：加入完整的在册聚落列表、每行裁断者入口；里程碑/门槛带可点击主体并驱动地图聚焦或打开档案。

## 2. 纯只读编年索引 `src/core/chronicle.ts`
- [x] `buildChronicleIndex(sim)` 汇总 `people.history`、聚落成立、家户、田、债据/债劳/裁断者/公仓账本、适应与生计流水、真实伤痛。每条有稳定 sha1 id、tick、年、卷、题、文、`refs`。
- [x] 对双方各写一份的伴侣与父母共写的出生/妊娠/聚落成立逐人去重；同一 tick 的不同死亡按事实键分开。`settled` 作为每人「安家落户」保留，`settlement` 的逐人长文聚为每聚落一条并带当事人引用。`observed` 不作为编年事实。
- [x] 查询：`year`（1 起，当前年可到）、`volume`（`all` 或 `life / settlement / field / exchange / craft / daily / other`）、`q`（≤80 字）、`page`；每页 60 条、按 tick 降序。`buildCivilizationChronicle` 返回 `entries/total/totalPages/years/volumes/summary`；越界年/页夹回、非法参数 400、空年/无结果无 NaN。
- [x] 不把只保留 800 条的 `events` 当全史底稿；不删除已故者，不把当前状态倒填旧时刻。

## 3. API 与显示
- [x] `GET /api/chronicle`（可选 year/volume/q/page，返回 `WorldChronicle`）；`simulation.getChronicleOverview()`/`getChronicle()` 与 `api.getChronicle()` 类型化调用，同一快照只读。
- [x] `web/CivilizationChronicle.tsx` 实现「概要 / 全史」：概况、本年、七卷统计、领跑与里程碑；全史年份、分卷徽标、搜索、清除、上一页/下一页/首末页/跳页；加载、重试、空态、旧响应丢弃；键盘操作可用。
- [x] `App.tsx` 添加第五个 `railView='chronicle'`；点击同一人也能进入人物档案。`WorldProgress`、`CivicDossier`、`ChronicleRefButton` 共用 `onSelectPerson` / `onRef` / 地图聚焦，已故人物仍打开档案，缺坐标仍保留文字但不伪造地图点。
- [x] `WorldView` 新增 `focusRequest`（聚落/户/人/田，seq 触发、不重建场景）和 `farmland` 模式；耕地压暗地景、提高田块高度、使用专用高对比四态色与十字，near 自动退回豁免；图例/按钮同步；点田切耕地、聚焦田格并开所属户人居档案。

## 4. 验收结果
- [x] 先写红后再绿：新增 `tests/chronicle.test.ts`（6 项）、`tests/chronicle-api.test.ts`（2 项），扩展 `civ`（门槛时刻与 refs）、`mapLayers`（25 项）及旧档相关断言。
- [x] `npm test` 45 文件 488 项通过；`npm run typecheck`、`npm run build`、`npm run verify:civic` 通过（seed hash `c0945077…76e` 与只读改造前一致）。
- [x] 临时端口 8799 + 临时存档（T+8784，第2年，人口3603），Playwright 1440×900 / 390×844 验证：五页签、概要里程碑、年份切换、分卷、搜索、页码 1→25→1、全聚落/裁断者/人群/田/户引用、耕地模式与白屏/控制台零错误；键盘 Enter 打开文明史、Tab 18 个不同控件、Enter 切全史通过。
- [x] 更新 README、规格验收清单、本计划与 61–73 共 13 张截图；准备提交，临时 `.tmp/` 与 8799 进程不进入仓库。
