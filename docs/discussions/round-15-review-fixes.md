# 第 15 轮：按独立评审逐项修复设计冲突

- 日期：2026-12-23

## 用户原话

> 把这些都修复好

## 助手回复要点

独立评审给出 **3.0/5、有条件不通过**：数据底账（567 技术、139 书、88 技能、156 资源、260 物件/配方/工艺）复算一致，但 01–07 的设计接口彼此冲突，缺世界生成、健康人口、CheckResolver、LLM/观察者、配方编译器与校准登记。本轮按评审逐项修：

1. **时基统一**：唯一 `1 tick = 1 游戏小时`；24 tick/日、720/月、2,160/季、8,640/年（360 日）。所有时长、到期、冷却、税期、衰减按 int64 tick；04 的浮点日只作派生显示。
2. **唯一随机服务**：禁用共享 RNG/`rng.random()`/按调用顺序流；统一七参 `R(domain,tick,actor_id,action_id,step_no,attempt_no,draw_tag)->u64`（SHA-256 规范输入）。期望只做离线校验，规范结算逐行动者/逐单位抽样；噪声仍在全员，不因没被观察就消失。
3. **全员权威状态与量纲**：所有活着轻量人的 `persons` 也保存 `attributes_u8[24]`、`emotion_pack_u16[12]`（0–10000）、`emotion_last_tick`、稀疏技能；LOD 只决定细算缓存/文本/展开。情绪 q 唯一刻度；`emotion_details` 改名 `emotions`。关系和声誉统一归 07：`Tie` 五权重、四维 recognition/esteem/trust/infamy；02 的 `reputation_proj_q` 是带 as_of/scope/audience 的投影，无印象 unknown 不等于 0。产权三表、资源扩展字段、owner 单槽统一。
4. **两阶段物件创新**：粗原型（技能 grade≥10、DC15、1–4 人日、draft、只可作者/同户试用）→ 验证配方（grade≥25、每次 3 有效工作日、≥2 次独立成功含≥1 他人复现、改善≥10%、安全/功能/经济/可复制四项全过）才可传播。删掉“一次成功便 stable”的旧说法。
5. **冻结范围**：Integrated MVP-0 = C1：1 个手编小河谷、3 聚落、5,000 轻量活人、≤64 细算缓存、8 游戏年（T=0..69120，next_tick=69121）；10–20 个 ActionDef；家户法、一条成文规范、一次纠纷；一条物件创新路径（喂食槽）和一项书记录传播；无 UI/LLM 也能跑。完整 567 技术/六类组织/税役等归 C2；规模压测归 C3。首著默认 `unique-first-authorship`。
6. **新建/补全六份规格**：08 世界生成（地形/气候/水文/资源斑/手编河谷）、09 健康人口（生命阶段/受孕/出生/伤病/死亡/10 条 status_def）、10 CheckResolver 与 19 个 ActionDef 模板（其中 5 条显式可执行）、11 LLM/观察者接口、12 RecipeCompiler/单位、13 校准参数登记。重做 01–07 并统一接口引用。
7. **关键收口**：CheckResolver 唯一公式 `d20+floor((attr−10)/2)+floor(skill_grade/10)+mod`，四档结果；`ACT-MILL-GRAIN` 保留 `valid_tech_ids=["T0065"]`；06 的 `script_equiv` 默认启用；05 徭役每户每 2,160 tick 为 2 成年成员日（1 成员日=8 有效劳动小时）；`regen_rate` 为万分比/游戏年；`ecological_state`/`depletion_state` 枚举与 08 对齐；`w08.worldgen` 归 08；`skill_bonus_candidates` 不采用；`facts_estimate_m=64`。
8. **工具与文档**：`validate_objects_catalog.py` 默认只读、可选 `--report PATH`；新增只读 `validate_knowledge.py`；三校验保持 PASS（知识：567 技术/139 书/88 技能/962 边；资源 27/27；对象无硬错误）。重写 `docs/design-state.md` 为 v1.0（旧 v0.6 的命令、期望值、旧随机式等过期口径清理）；更新 README。旧独立评审不改，新写复评 `docs/reviews/independent-review-v2.md`。

## 本轮确定事项

- 00 集成契约（v1.0.1）为最高权威；01–13 按它统一。第二轮独立复评 v2 给出 3.9/5，指出两组 P1（09 与 10 的健康状态词表、02 健康表）及两处文案 P2；两组 P1 已由健康对齐修订补齐（09 §3.2 唯一词表、02 §4.19–4.23 四张健康表），README/design-state 的 393 与过头表述也已改。剩余仅是对标定数值、实现和验收的待办，不能宣称已实测或已实现。
- C0 内核可开始；C1 范围以 00 E 节为唯一口径；C1 验收仍需将来实际跑出 E2E-1/E2E-2 等，不是本轮文档修改等于通过。

## 相关文件

- [00 集成契约](../design-workstreams/00-integration-contract.md)
- [01–13 工作流目录](../design-workstreams/)
- [设计现状 v1.0](../design-state.md)
- [独立评审原件](../reviews/independent-review.md)
- [复评 v2](../reviews/independent-review-v2.md)

## 复评 v2 后的补记

- 独立复评 v2 报告：初次 3.9/5、有条件不通过，仅余健康词表/健康表两组 P1 与两处文案 P2；已修。**reviewer-v2 最终只读小复核通过 / 无阻塞（P0、P1 均无；结论已追加到复评 v2 §9）。**
- 09 §3.2 的 10 个 `status_def_id` 为唯一词表；10 §2 改读 09 `effect_profile/check_mods`；02 §4.19 增 `resolution`，新增 §4.20–4.23 `person_health/pregnancies/birth_records/health_events`。
- 三条只读校验器重跑：知识 PASS（567 技术 / 139 书 / 88 技能 / 962 边）、资源 PASS（27/27，567 行 / 2860 条输入 / 145 资源被引）、物件硬错误 0。
