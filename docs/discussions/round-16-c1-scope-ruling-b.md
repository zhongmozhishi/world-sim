# 第 16 轮：C1 物件创新范围裁定（方案 B）

- 日期：2026-12-23

## 用户原话

> 现在可以开始设计这个“游戏”了吗？先最后排查一遍是否可行

> B
> （助手给出 A/B 两个选项后，用户选 B：把喂食槽的验证配方→组织采用→stable 与 E2E-2 整段移入 C2，并同步改 00 C1 范围、01 E2E-2、06 BM 级别；12 本来就写 C2。）

## 助手回复要点

- 可行性复核结论：设计资料完备、三套数据校验通过，作为“生成式沙盒”实现可行；但全部是设计文档，尚无内核代码、无实测、无游戏化玩家目标/界面设计（那属 C2）。
- 排查中发现一处阶段口径冲突：01–06 的 C1 把“喂食槽粗原型→验证配方→组织采用→stable（E2E-2）”整条算进 C1，而 12 §6 早已写 C1 只跑 5 条可执行路线（含 `ACT-TRIAL-TROUGH-ROUGH`）与 rough trial 原型闭环、不产 validated mature trough，验证生命周期归 C2。粗原型与验证参数的“两阶段”机制本身一致，冲突只在它们归哪个阶段验收。
- 用户选方案 B（保守收口，C1 最小闭环）：C1 物件创新只到喂食槽**粗原型**；验证配方与组织采用整条归 C2，待 C2 再扩。

## 本轮确定事项

1. **C1 保留**：BM-KNOW-12a 喂食槽粗原型 —— `ACT-TRIAL-TROUGH-ROUGH`、`r0=10`、DC15、1–4 人日/1–5 自然日、draft、仅作者/同户本地试用、不得量产；12 的五条 executable 路线（ACT-FORAGE、ACT-SOW-GRAIN、ACT-HARVEST-GRAIN、ACT-MILL-GRAIN、ACT-TRIAL-TROUGH-ROUGH）不变；书/记录最小样例（05a/06a/07a）与 E2E-1（配水纠纷→明天）仍留 C1。
2. **C2 接管**：BM-KNOW-12b 验证配方（`min_skill=25`、3 有效工作日/次、≥2 次独立成功且≥1 他人复现、关键改善≥10%、四项全过→validated）、BM-KNOW-13a 组织采用/stable、E2E-2 整条；C2 才测 RecipeVersion 验证生命周期与木勺/纸等正式量产。
3. **不改**：D 两阶段机制与两段阈值、10/12/06 的公式与数据文件、首著与书样例、567/139 等基线、12 原文（12 本已写 C2，作为锚点不动）。
4. **同步修订位置**：`00`（升 v1.0.2，新增 §I）、`01`、`06`、`07`、`10`、`13`、`object-innovation-rules.md`、`design-state.md`（升 v1.0.2）。顺带修正 design-state 将粗试制动作误写为 `ACT-TRIAL-ROUGH-PROTOTYPE` 的笔误，统一为全库唯一动作名 `ACT-TRIAL-TROUGH-ROUGH`。
5. **未改旧档**：`reviews/` 两轮独立评审与 `discussions/round-01..15` 是历史存档，保持原样。

## 相关文件

- [00 集成契约 §I](../design-workstreams/00-integration-contract.md)
- [01 核心循环与时序](../design-workstreams/01-core-loop-and-scheduling.md)
- [06 知识、技能与创新](../design-workstreams/06-knowledge-skill-innovation.md)
- [07 事件网络与声誉](../design-workstreams/07-events-network-reputation.md)
- [10 CheckResolver 与行为](../design-workstreams/10-check-resolver-and-actions.md)
- [13 校准与参数登记](../design-workstreams/13-calibration-and-registry.md)
- [物件创新规则](../object-innovation-rules.md)
- [设计现状 v1.0.2](../design-state.md)
