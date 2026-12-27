# 第 61 轮实施计划：工具全套、随身负重与捕鱼

规格：`docs/superpowers/specs/2026-12-27-full-tools-and-encumbrance-design.md`（commit ceca042）。
工作目录：`C:\deepseek harness\world-sim`（分支 feat/first-civilization-slice）。

## 任务 0（lead）：共享类型地基
- `src/core/livelihood.ts`：`OccupationKind` 加 `'fisher'`（渔户）；`ToolKind` 扩到 10 种；`LivelihoodLedgerKind` 加 `'fish'`；`LivelihoodState.fishStock: Record<string, number>`，create/normalize 给 `{}`。

## 任务 A（fishing）：新文件 `src/core/fishing.ts` + `tests/fishing.test.ts`
- 导出 `FISH_CAP = 12`、`FISH_REGEN_PER_DAY = 1`、`fishHour(sim, person, T): boolean`、`fishDawn(sim): void`；按规格 §4。
- 只建/改这两个文件。lead 负责在 simulation.ts 的 act/dawn 接线。

## 任务 B（tools-core）：`src/core/items.ts`、`src/core/adaptation.ts`、`tests/items.test.ts`、新 `tests/tools-coverage.test.ts`
- `TOOL_SPECS` 扩 10 种并加 `weight` / `capacityBonus?`；导出 `BASE_CARRY_CAPACITY = 18`、`toolWeight(state, pid)`、`carryCapacity(state, pid)`、`foodRoom(state, pid)`。
- `huntHour`：持弓 → 检定 +2、成功 +1 皮、**每次出猎**耗 1 弓（若弓用坏也当次有效）；否则石矛原逻辑；两者都有只用弓。
- `craftToolsHour`：需求优先级重排（规格 §5）与石凿省 1 木料。
- `adaptationHour`：骨针把雨蓑纤维 4→3、皮裘兽皮 3→2，做一件耗针 1 耐久；无针路径文案/行为不变。
- 不改其它文件。

## 任务 C（ui）：`src/core/contracts.ts`（仅 PersonNowView）、`src/core/present.ts`（buildPersonNowView）、`web/PersonNowDossier.tsx`、`tests/present.test.ts`
- 契约字段与 UI 按规格 §7；空态、旧快照、无工具都要有文案。
- 只用 `items.ts` 已约定的导出（`TOOL_SPECS`、`carryCapacity` 等）。

## 任务 D（occupation）：`src/core/occupation.ts`、`tests/occupation.test.ts`
- `chooseOccupation`：artisan → hunter(F02) → **fisher(F03)** → farmer(F04) → forager(F01) → laborer；`ensureOccupations` 改行条件加 fisher。`shouldForage` 不用改。只改这两个文件。

## 任务 E（lead）：simulation.ts 接线
- `tryForage` 的 18 上限换成 foodRoom；成功入账封顶 foodRoom。
- `act()`：`huntHour(...) || fishHour(...)`。
- `dawn()`：forage 回补后调 `fishDawn(this)`。

## 任务 F（lead）：全量验证、真实探针、文档、提交
- `npm test`、`npm run typecheck`、`npm run build`、`npm run verify:civic`。
- 5000 人真实档跑到 T+1440：十种工具都有 craft、渔户 > 0、鱼账 > 0、鱼量变化；截图 1440/390。
- 写 `docs/discussions/round-61-full-tools-and-encumbrance.md`、README 索引；提交。
