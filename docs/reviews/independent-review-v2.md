# 世界模拟设计 v1.0 第二次独立复评

- 复评人：reviewer-v2（独立复评，不参与修复）
- 日期：2026-12-23
- 复评对象：`docs/design-workstreams/00-integration-contract.md`（v1.0.1，最高权威）与 `01`–`13`，`docs/object-innovation-rules.md`，`docs/design-state.md`，`README.md`，`docs/discussions/round-15-review-fixes.md`
- 原评审：`docs/reviews/independent-review.md`（未改动，仍为 3.0/5「有条件不通过」）
- 方法：逐份阅读原评审、00 的 A–H、01–13 关键接口与 BM 节；对文档做只读扫描；实跑三个校验器并比较运行前后报告 hash/mtime；独立复算关键数据。

## 1. 结论

**不通过（待两处 P1 最小修复后可通过）；原评审 #1–#16、BM 与建议在主体设计上已关闭，但 09 与 10 的晚到收口引入了新的健康接口冲突，C1 的「基础伤病/营养/出生/死亡」闭环尚不能按一套 schema 实现。**

- 旧问题：**无 P0 残留**。原评审的时基、随机、全员状态、两阶段试制、Integrated MVP-0、Tie/声誉、产权、CheckResolver、08–13 新规格、校验器只读，均已按 00 A–H 落文并交叉对得上。
- 新问题：**P1 × 2 组**（10 §2 状态词条/实例字段与 09、02 不一致；09 的持久健康表未进入 02），见 §4。
- **C0 内核可以开始**：整数时钟、日历钩子、七参 R、事件桶、checkpoint/replay 的唯一口径已冻结且不依赖健康表（00 A/B/E，01:136、01:174–183）。
- **C1 MVP 的规格还不够**：总范围清楚（00:42–49，01:136），但健康是 00 E 必含内容（伤病/营养/出生/死亡），而这两组 P1 正好落在该闭环的数据与检定接口上。修掉后 C1 规格即可视为足够开始实现。

| 维度 | 分数 | 依据 |
|---|---:|---|
| 覆盖 | 4.6 / 5 | 原评 16 项、BM、A–D 建议均有落点；新增 08–13 六份规格 |
| 一致性 | 3.4 / 5 | 00 A–H 主口径基本贯通；09/10 健康状态与 02 缺表破坏 C1 闭合 |
| 数据 | 3.7 / 5 | 567/139/88/156/260×3 复算一致、校验 PASS；但 393 新数字错误、150 条材料链接未解析 |
| 可实现性 | 3.9 / 5 | C0 可开工；C1 需先补健康 schema 与词条映射 |
| 可验证性 | 4.4 / 5 | BM 均有 C0–C3 标级、E2E-1/E2E-2 保留且可判；尚未运行 |
| 风险 | 3.6 / 5 | 09/10 最后并行交付、缺少一次互校；文档多处「全部收口」的自我陈述过头 |

**综合分：3.9 / 5（不通过，修订后可通过）。** 这与 3.0 的差别在于：结构性问题确实修了，剩下的是两组边界清楚、可在文档层一次修完的接口错误，不是推倒重来。

## 2. 实测证据（只读校验与数据复算）

### 2.1 校验器

| 命令 | 结果 |
|---|---|
| `python -X utf8 scripts/validate_knowledge.py` | exit 0；`PASS counts: tech=567 books=139 skills=88 edges=962`；`zero_skill=11 books_with_link=67 incoming_techs=55`；`report: (not written; use --report PATH)` |
| `python -X utf8 scripts/validate_resources.py` | exit 0；`PASS resources=156 categories=6 tech_rows=567/567 inputs=2860 with_inputs=534 no_direct_inputs=33 avg=5.04 referenced_resources=145/156 dangling_refs=0 checks=27/27 passed` |
| `python -X utf8 scripts/validate_objects_catalog.py` | exit 0；`PASS（硬错误 0）: 物件 260，配方 260，工艺 260，覆盖 567`；Warnings=[]；`report: (not written; use --report PATH)` |

运行前后比较（SHA-256 前 16 位、mtime、字节数均不变），确认**默认不写校验报告**：

| 报告 | SHA-256 前 16 位 | mtime (UTC) | 字节 |
|---|---|---|---:|
| `data/knowledge/validation_report.json` | `453DA9FBF9D93139` | 2026-12-23T07:42:48.2966675Z | 46157 |
| `data/knowledge/validation_report.md` | `F9877343F5CDF6B0` | 2026-12-23T07:42:48.2972319Z | 2399 |
| `data/resources/validation_report.md` | `E93DE3BD569A8579` | 2026-12-23T08:16:08.1880046Z | 9180 |
| `data/objects/validation_report.md` | `7E58F818E5618EC2` | 2026-12-23T08:58:41.7966969Z | 9683 |

结论：原评 C 项「校验器只读却无条件写报告」已关闭；`validate_knowledge.py` 为新增且默认只读。

### 2.2 关键计数复算

| 项 | 文档声明 | 实测 | 判定 |
|---|---|---|---|
| 技术 | 567 | 567 | 一致 |
| 书 | 139 | 139 | 一致 |
| 技能 | 88 | 88 | 一致 |
| 资源 | 156 | 156 | 一致 |
| 物件 / 配方 / 工艺 | 260 / 260 / 260 | 260 / 260 / 260，覆盖 567 | 一致 |
| 技术—资源输入 | README:19、design-state:52 写「393 条」 | `tech_resource_inputs.jsonl` 567 行，`inputs` 共 2860 条，去重后仍 2860；145/156 资源被引用 | **不一致，见 §4 P2-1** |
| 替代配方 / 工艺步骤 | 100 条配方有替代、155 条替代；步骤 1072 | 同 | 一致 |
| 材料解析 | 65 个候选标签：54 `candidate_hint` / 11 `needs_resource_link` | 同；出现级 699/150；`resolved` 为 0 | 一致（仍未解析，非计数错误） |
| 作者重名 / 零挂载技能 | 5 / 11 | 同 | 一致 |

数据侧合格的部分：校验器覆盖了计数、ID、悬空引用、DAG 等；知识校验报告未被默认改动。**数据侧的残留**：393 这个数字在 `README.md:19` 和 `design-state.md:52` 两处仍写错，需改为 567 行 / 2860 条输入（或删掉该数字）。

## 3. 原评审问题逐条关闭矩阵

状态定义：已关闭＝在 00 权威口径和至少一份实现级规格中有对应字段/公式/BM，且旧说法已清除；部分＝有口径但仍有遗漏；未关闭＝冲突仍在。

| # | 原问题 | 状态 | 关闭证据（新文件与行号） |
|---|---|---|---|
| 1 | 时基三分裂；tick/日/年、L_aud、BM-EN-4 混用 | **已关闭** | 00:9 唯一 `1 tick=1 游戏小时`，720/2160/8640；01:21–25、01:38 日历/速率；02:173–179 `TimeUnit`、`days_to_ticks(d)=ceil(d*24)`、禁浮点 tick/365 年；05:745 `t'=t+720`；07:629 BM-EN-4 `T0+720`（30 日） |
| 2 | 五套随机键 + `rng.random()` | **已关闭** | 00:16–22 唯一 `R(domain,tick,actor_id,action_id,step_no,attempt_no,draw_tag)`，种子隐式；01:142–158 七参 SHA-256、域白名单、d20 与 attempt_no；04:239–259 decision/resolve/collective 调用；05:23 `domain="law"`；06:883、07:676、08:99/273 均引 01/R 白名单；全文无 `rng.random()` 调用（仅 00:20 裁定、01:123/156 等价别名与禁例） |
| 3 | 四个互相冲突的 MVP | **已关闭** | 00:42–49 Integrated MVP-0=C1：1 河谷/3 聚落/5000 轻量/≤64 细算/8 年 T=0..69120、next_tick=69121、10–20 ActionDef；00:47 把 03 `ECO-MVP-0` 降为 C1 子系统夹具、10k×100 年降为 C3；03:629–642 与 03:715 已改口；01:136–137、01:201–204 冻结 C0/C1/C2/C3；07:637 `N≥10,000` 标 C3；03:652 性能只 C3 profiling |
| 4 | 试制门槛与 06/object 规则冲突（25 vs 10、一次成功） | **已关闭** | 00:36–40 两阶段；06:518 粗原型 DC15；06:535 验证≥2 次独立成功含≥1 他人复现；06:863–864 BM-KNOW-12a/12b 两段；`docs/object-innovation-rules.md:85–87` r_s(T) 仅技术发现、r0=10/DC15、验证 25；:119 明写「r_s 与 min_skill 不同阶段」；:192–196 C1/C2 分级 |
| 5 | 轻量是否存完整属性/情绪相反，q 刻度不一 | **已关闭** | 00 §C 全员权威；02:181–212 `persons` 的 `attributes_u8[24]`(3–18)、`emotion_pack_u16[12]`(0–10000)、`emotion_last_tick`、稀疏 skills；02:214–229 细算层只新增可重算；01:121–124 同口径；02:208 同 tick 同事务同步 `emotions`；`emotion_details` 全文仅 00:95 裁定改名；01:131 观察者不在 WorldState |
| 6 | 声誉四维与 Tie 形状不统一，05 另立 50/100 | **已关闭** | 00 §C.4 声誉权威归 07、02 `reputation_proj_q` 为投影；02:581 `reputation_proj_q`、02:483 `ties`（五权+types+formal_refs+revision）；07:462 四维 recognition/esteem/trust/infamy；07:423 `Δw=clip(κ_w s e_w habituation,±Δmax)`；05:755 只消费读数；旧 `fame/prestige/notoriety` 仅迁移/否定语境 |
| 7 | `collective_decide` 返回形状不闭合，05 制度无对应算法 | **已关闭** | 04:454–484 唯一 `collective_decide` 返回 13 字段 `CollectiveDecision`；04:254/259 平票/抽签的七参 R；05:151 只校验落表、不自算；00:54 列 13 字段与 `outcome` 五值；04 `decree/sortition/mixed` 映射与 C1 最小算法已写入 |
| 8 | 02 无 RightHolding/Transition/Claims；ResourceStock 缺生态字段 | **已关闭** | 00:55 产权三表入 02；02:604 `right_holdings`、02:630 `rights_transitions`、02:658 `claim_records`、02:678 三表不变量；02:315–360 `resource_stocks` 已补 `standing_stock_q/flow_state/ecological_state/regen_rate/depletion_state`；05:301 引 02、05:636 删旧「待合并」；00:88–90 H2 枚举与 `regen_rate` 万分比/年；02:997 生态池夹具 |
| 9 | 资源/配方/库存三层无桥，单位未定 | **已关闭（设计层）** | 00:62；12:43 `UnitRegistry`；12:316–414 `CompileRecipe`/`ExecutableRecipe`；12:430 NormalizedRecipe=12 输出、06 包 wrapper；12:438 valid_tech_ids gate；12:10/24 数据缺口明确列为 unresolved；仍需实现与补链（§5） |
| 10 | 05 用 LOD 聚合期望案件数当权威 | **已关闭** | 00 §F.3 明令期望只可离线/展示、规范逐人抽样；03:309 只有期望作离线锚点；05 已删 LOD 期望写法（全文不再出现作为规则）；01:124、02:124 期望不写权威 |
| 11 | 技能加值公式无主、无 CheckResolver、状态无词条 | **已关闭（健康接口另见 P1）** | 10:15–41 唯一 `CheckResolver`：`total=d20+floor((attr−10)/2)+floor(skill_grade/10)+status_mod+context_mod`、四档；00:57；03:42/381 调用并只消费 tier；04/06 不再自定加值（06:576、04 决策节）；02:706 只引用 09/10 的 effect_profile；09 给出 10 条 status_def |
| 12 | 缺世界生成、健康人口、行动模板 owner，闭环断 | **已关闭（表落点见 P1）** | 00:58–61；08 文件（547 行，含 `C1_RIVER_VALLEY` 24、BM-WORLD-1..8 469–510、5000 初始人口 366）；09 文件（健康/人口 445 行，10 条 status_def、受孕/出生/成长、10 动作）；10:234–353 19 个 ActionDef；02:231–234、08:460 列接口 |
| 13 | 06 与 03/07/05 仅文字对接，无时序/门槛/荣誉字段 | **已关闭** | 06:652–700 跨流时序 schema（`ReputationSignal` 等）；06:237 06 只产生待投递 `ReputationSignal`、不写声誉；06:213 首著唯一性；06:535 采用后 stable；06:863–864 门槛；01:266–291 E2E-1/2 串起事件→情绪→关系→规则→决策 |
| 14 | EV-SOC-001 直写 trust+2/tension−3 | **已关闭** | 07:353 该卡改列 `Evidence{type,sign,strength}` 候选，不预写权重；07:423 统一 §3.3 Δw 公式；07:340–352 卡流程保留「先走制度优先级」 |
| 15 | L_aud 无单位/初值，日季混用 | **已关闭** | 05:745–755 L_aud∈0–1、月结 720/季税 2160、t+720、事件驱动；05:755 归 07 受众读数、不另立声誉权威；00:86 H8 徭役改「每户每 2160 tick=2 成年成员日、1 日=8 有效劳动小时」 |
| 16 | 旧句「物件目录未产出/为空」+旧字段 f/m/r/pr/par | **已关闭** | 02:12 明示目录已落盘、旧别名废止；06:486 绑真实 `data/objects` schema；实测 objects 有 `id,name,aliases,category,scope,kind,description,functions,materials,recipe_ids,process_ids,parameters,era,confidence`；BM-DATA-8（02:968 附近）改真实 ID；data 260/260/260 |

### 3.1 BM 基准

- 以标题行扫描，01–13 的 BM 全部带 C0–C3 阶段标签（01 9、02 14、03 12、04 10、05 15、06 20、07 13、08 8、09 10、10 16、11 11、12 10、13 10 条标题，共约 158 条；含 LLM/OBS 与 E2E 子项）。**原评「BM 未分级」关闭。**
- 原评点名的三条：**BM-EN-4** 07:629 用 `T0+720`（30 日）作到期；**BM-DATA-4/5** 已重组，02:962 为「晋升/降级数据不丢」、02:984 `BM-DATA-11` 计量纲与情绪 q（C0）；**BM-KNOW-12** 拆为 06:863 的 12a（粗原型 C1）与 06:864 的 12b（验证 C1）。
- 原评「BM 没有性能阶段」：现在 01:213 `BM-CORE-8` 标 C3、07:637 `BM-EN-12` 标 C3 profiling、03:652 C3 only，C1 不再背未测毫秒承诺。**关闭。**
- 原评「无 E2E」：01:266–291 保留 E2E-1（配水纠纷）与 E2E-2（喂食槽→可复制工艺），并标 C1、给出 tick 与判据。**关闭（设计目标，尚未运行）。**

### 3.2 原评建议 A–D

- A 待拍板项：A1 时基、A2 试制两阈值、A4 MVP、A5 首著唯一性均已由 00 裁决；A3「首著唯一性」= `unique-first-authorship`。**已关闭。**
- B 补设计：08/09/10/11/12/13 六份新规格全部存在；CheckResolver、ActionDef、Units/RecipeCompiler、LLM/观察者、校准登记均有接口与 BM。**已关闭（除 09/10 互校缺口）。**
- C 快修：声誉/关系/CollDecision/产权表/旧句/校验器只读均已落实（见上表与 §2）。**已关闭。**
- D 留实现：性能、隐因子、遗传率、Σ 等继续留作实现/标定，未冒充完成。**处理正确。**

## 4. 本次复评发现的新矛盾与残留冲突

### P1-1（阻塞 C1）：09 与 10 是两套 `status_def`，实例字段也不是同一套

- 09:182 一带的 canonical 十条：`wrist_sprain、shoulder_contusion、crush_injury、internal_bleeding、enteric_fever、dehydration、post_enteric_immunity、malnutrition、wound_infection、childbirth_complication`；09:91 实例用 `status_id, subject_ref, status_def_id, category, severity_q, started_tick, expected_end_tick, resolved_tick, effect_profile_ref`。
- 10 §2（10:184–232）另有十条：`malnutrition_mild、malnutrition_severe、fatigue、injury_light、injury_severe、fever_infection、poisoning、hypothermia、heat_stroke、blindness`；实例字段是 `status_instance_id, person_id, def_id, stacks, expires_tick…`。
- 02:685–706 的 `statuses` 权威表用 `status_id / subject_ref / status_def_id / severity_q / expected_end_tick / resolved_tick`；没有 `stacks`、`expires_tick`。
- 10:188 还写「09 详细规格尚在编写」「02 §4.19 没有字段细纲」，10:230 写「旧 ID 没有自动等价」；这两句与 09 已交付、00:101 H11 与 design-state:55 的「10 个 status_def 与 10 一致」直接矛盾。07:302 的 `wrist_sprain_mild` 只对 09 的别名表成立，对 10 的十条不成立。
- 影响：C1 的伤病/营养/中毒状态无法决定「用哪个 def_id、落哪张实例字段、10 的 DC/效果取哪份」。BM-EN-4 用 `shoulder_contusion_moderate`，也只在 09 别名体系下能解析。这是当前版本的新 P1，不是标定问题。

### P1-2（阻塞 C1）：09 要求的持久健康表没有进入 02，也没有归口条款

- 09:357、09:428、09:435 要求 `person_health`、`pregnancies`、`birth_records`、`health_events`（及 `genetics` 等子账），并自承这些表要「由 02 收编」。
- 02:231–234 只写「遗传易感等先天隐因子由 09/04 子账（如 genetics）存」「疾病/伤/营养状态存 statuses」——没有这四张表的字段、主键、外键或初始化；02 全文没有 `person_health|pregnancies|birth_records|health_events` 任一名。
- 08:460 明确把「09 建 person_health/statuses/pregnancies」写给下游；00 H4 只收口了 08 的 Worldgen 中间表（02 不需重存），并未对 09 的表说「谁是权威、放哪、init 谁填」。00:101 H11 只说「10 已定稿、09 已交付」，没有新增表收口。
- 影响：C1 的出生/妊娠/健康初始化（E2E-1 的 3 家户、5000 人的初始健康）没有落点。实现者必须自行造表名/字段，等于把接口决定推回给实现。**P1。**

### P2-1（数据表述错误）：393 与实测不符

- `README.md:19`、`design-state.md:52` 均写「156 条资源、资源—技术输入 393 条」；实测 `tech_resource_inputs.jsonl` 为 **567 行**（技术行）、`inputs` **2860 条**，按 (tech_id, input) 去重仍 2860，资源被引 145/156。任何算法都没有 393。
- 建议改为「567 条技术输入行 / 2860 条材料引用（145/156 资源被覆盖）」，或删去该数字只留 156。`validate_resources.py` PASS 不能替这两行背书。**非 C1 阻塞，但会误导读者对「资源—技术已接通程度」的判断。**
- 注：`validate_resources.py` 输出本身写的是 `tech_rows=567 inputs=2860`，与文档不一致的是 README/design-state 的摘要行，不是校验器。

### P2-2（状态陈述过头 / 过期句）

- `design-state.md:4`「评审 P0/P1 冲突已按 A–H 逐项收口」、`round-15-review-fixes.md:24`「之前各工作流里……全部收口」、`round-15:18`「10 条 status_def 与 10 一致」与上述 P1-1/P1-2 矛盾；应改为「除健康词条/健康表外」或修复后再保留原句。
- `10:188`「09 详细规格尚在编写」、`10:230`「旧 ID 没有自动等价」是过期自述；10 既已 v1.0.1，就应引用 09 词条或给出映射。
- `design-state.md:55` 的「10 个 status_def 与 10 一致」是事实错误，建议与 P1-1 一起改。

### P3（可选清理，不阻塞）

- 06:613–622 的 `prestige` 是采用模型内部由 07 声誉信号聚合的 0–1 输入变量，不是旧字段；文中 06:622 已注明。为避免与已删除的 `prestige` 字段混淆，建议改名 `esteem_signal_0_1`。
- 01:270 的 E2E 判据仍出现「全局 fame/recognition」字样，语义是否定性的（不写全局 fame）；可顺手改为「不写 07 的全局声誉字段」。
- `design-state.md:67` 仍提「第 12–14 轮…确定 260 物件/156 资源基线并做独立评审（3.0/5）」是历史记录，无冲突。

### 已扫描且未再发现冲突的旧词（供 lead 复核）

`emotion_details` 仅 00:95 作改名裁定；`rng.random` 仅 00:20 裁定与 01:123/156、04:245 的禁例；`H(seed…` 仅 00:20 与 01 的等价别名；`期望案件`/`LOD 聚合层` 仅 00 §F.3、05 的关闭表、13:218；「尚未产出/为空」仅 00 与 02 的迁移说明；`fame/prestige/notoriety` 仅旧名对照、迁移或否定语境；`intact` 仅 02 对象生命周期/实例状态（非生态枚举），08 的生态初值用 `healthy/none`。这些不构成新冲突。

## 5. 只属于标定/实现/测试的遗留项（不是接口冲突）

1. **材料数据链仍未接通（既有数据债）**：12:9、12:24 明示 54 个 `candidate_hint`、11 个标签的 150 条 `needs_resource_link`、`resolved=0`；12:10 只有 9 条白名单、5 条当前 `executable`、4 条 blocked/unresolved、其余 270 条 `non_executable`；11 项技能零挂载、77 个 loose 标签、5 个重名作者仍在。设计层已把它们标成 unresolved/候选而非假装通过，属数据补齐与（C2 前）审链工作，**不阻塞 C0，也不阻塞 C1 走 5 条 MVP 路线**；但不得对外称「260 配方可量产」。
2. **标定队列**：13 已登记 `param_id/value/range/owner/status`，但 h²、外显率、情绪半衰期、权重、生态再生、定额、健康带、死亡率、发现率等全部仍是默认值，要在试跑后填。00 H10、design-state:61 已明确「不宣称已标定」。C1 可先用默认并记 `parameter_version`。
3. **实现工作**：C0 内核尚未编码（design-state:4、:62）；C1 的 E2E-1/E2E-2（01:266–291）只是验收目标，尚未运行；09 的健康动作、10 的 ActionDef 模板、11 的 UI/LLM、12 的 compiler 都还没有代码；这些属正常下一阶段，不是设计矛盾。
4. **性能与规模**：01:213、07:637、03:652 把 100k/10k 户×100 年/大规模传播列为 C3 profiling，不设未测毫秒承诺；需 C3 才有数。**不是 C1 门槛。**
5. **C2/C3 完整功能**：完整市场/货币/贸易、六类组织与税役公共工程、完整事件卡 UI/LLM、抽签/混合程序、大批量传播/瘟疫均按 00 E 留到 C2/C3；C1 只要 hand-authored 河谷、3 聚落、最小法例与一条纠纷，不能把 C2 功能当作 C1 缺失。

## 6. 最小修复清单（只动这几处即可再审）

### 必需修复 A（P1-1）：把健康状态收成一套

1. 在 00 H 增一条（或改 09/10 两节）：**09 §3.2 的十条为唯一 `status_def_id` 词表**；10 §2 的十条不是新 `def_id`，而是 09 词条的执行/别名视图（或给出逐条 `alias → canonical_status_def_id` 映射，全部覆盖）。
2. 以 02 §4.19 的 `statuses` 实例字段为准（`status_id, subject_ref, status_def_id, severity_q, started_tick, expected_end_tick, resolved_tick, effect_profile_ref, source_event_id`）；10 §2 的 `status_instance_id/person_id/def_id/stacks/expires_tick` 改为对齐后者，或明确写成只读视图且给出派生公式。`stacks` 若确需多人/多层叠加，须在 02 增字段，不得只写在 10。
3. 删改 10:188「09 详细规格尚在编写」「02 §4.19 没有字段细纲」，删改 10:230「旧 ID 没有自动等价」；07:302 的 `wrist_sprain_mild` 明确注明是 09 别名，BM-EN-4 的 `shoulder_contusion_moderate` 同样落 09 canonical id。
4. 同步 `design-state.md:55` 的「10 个 status_def 与 10 一致」为可验证的表述。

**定位**：`00-integration-contract.md` H 末；`09-health-population.md` §3.2（约 182）与 §3.3；`10-check-resolver-and-actions.md` §2（原 184–232）；`02-state-data-model.md:685–706`；`07-events-network-reputation.md:302`；`design-state.md:55`。

### 必需修复 B（P1-2）：给健康表一个权威落点

1. 在 02 §4.1.2 增表定义：`person_health`、`pregnancies`、`birth_records`、`health_events`（字段直接取 09 §4、§7 的规格），包含主键、指向 `persons.person_id` 的外键、`tick` 字段、初始夹具（08 的 5000 轻量初始行由谁生成）与迁移/生命周期；或者，若决定单独由 09 持有，则在 00 H 明写「09 是这四表的权威 owner，02 只存引用不重复保存、init 由 08 按 09 契约生成」，并在 02/08 各留一句。
2. 修订 09:428/435 的「新表待 02 收编」为「已收编/已定 owner」；对齐 08:460 的「09 建 person_health/statuses/pregnancies」表述。
3. 在 00 H4 补一句「08 的 generation-stage 表不进 02；09 的持久健康表按上述落点保存」，避免下一个实现者再猜。
4. 更新 `design-state.md:4`、`round-15-review-fixes.md:18,24` 的「全部收口 / 与 10 一致」表述（修复完成后可不改；现在应先标注例外）。

**定位**：`02-state-data-model.md:231–234`（§4.1.2）、`09-health-population.md:357,428,435`、`08-world-generation.md:460`、`00-integration-contract.md` H4/H11、`design-state.md:4,55`、`docs/discussions/round-15-review-fixes.md:18,24`。

### 必需修复 C（P2-1）：数字

- `README.md:19`、`design-state.md:52` 把「资源—技术输入 393 条」改成与 `validate_resources.py` 实测一致的 567 行 / 2860 条（或删去）。**不影响 C1 阻塞判定。**

### 可选清理

- `06-economy-innovation-learning.md:613–622` 的局部变量 `prestige` 改名，`01-core-loop-and-scheduling.md:270` 的 `fame` 字样去掉。**不阻塞。**

### 修复后复核口径

- 跑三条校验器：仍 PASS、默认不改报告（本报告记录的报告 hash 可作对照）。
- `grep status_def_id`：09/10/02/07 只应出现一套 `status_def_id`（加别名表）；10 §2 的实例字段是 02 §4.19 的子集或明确视图。
- `grep -E "person_health|pregnancies|birth_records|health_events"`：在 02（或 00 指定的 owner）有表定义，08/09/02 三处指向同一 owner。
- 可判：00 H 新增条款、02 §4.1.2 更新、10 §2 更新、design-state:4/55 与 round-15 的陈述一致。
- 完成后本次两条 P1 关闭，复评结论即可写「无阻塞复评通过」（C0 可开工、C1 规格闭合），无须重开 00 A–G。

## 7. 仍不能宣称的事项

即使上述最小修复完成，以下也不能宣称（本轮已确认的边界，不是缺陷）：

- **未实现**：没有任何 C0/C1 代码；`design-state.md:62` 明说「编码尚未开始」。设计通过不等于系统可运行。
- **未实测**：所有 BM（含 BM-CORE、BM-EN、BM-RCP、BM-WORLD、BM-HEALTH、BM-LLM/OBS、E2E-1/E2E-2）都只是验收目标，未运行、无耗时/内存数据。
- **未标定**：13 的参数是默认值；健康带/死亡率/h²/衰减/权重/定额等尚无校准轮次与试跑结果。
- **未接通**：150 条材料 `needs_resource_link` 与 54 个 `candidate_hint` 仍未解析；只有 5 条显式可执行路线；11 项技能零挂载、77 个 loose 标签、5 个重名作者。
- **C1 不是全量**：567 技术、139 本书、六类组织、税役公共工程、完整市场/货币、完整知识闭环、传播/瘟疫、完整事件卡 UI/LLM 都是 C2/C3 或后续，不能把 C1 通过当作全部设计完成；当前复评也不能当作 C1 通过。
- **数据文档**：393 修正前，README/design-state 的该摘要行不可引用为事实；以校验器 567 行/2860 条为准。

## 8. 复评边界声明

本轮只新建本文件，未修改原评审 `independent-review.md` 及其他任何文档、数据、脚本。所有结论基于 2026-12-23 盘面版本的阅读与上述只读命令；我逐节读了 00、01、02、04–10 的接口/BM 关键段，并用脚本对 03、12、13 及标题行做了定位。未运行的验收测试与未读取的 03/12/13 细节不作为「已验证」依据。复评不替代实现后的测试。若 lead 修改上述 P1 两处，可只对本报告 §4 与 §6 复验，无需重做全部矩阵。

## 9. 最终只读小复核（2026-12-23，v1.0.1 补记后）

**最终复核通过 / 无阻塞。** 本节取代 §1 的「不通过（待修）」状态：§4 的 P1-1、P1-2 与 P2-1 均已关闭，C0 可开始、C1 规格已闭合；原 §4–§6 的整改要求作为历史记录保留。本次只读核对，未改数据、代码或其他文档。

| 复核项 | 结果与证据 |
|---|---|
| P1-1 状态词表归口 | **已关闭**。00:57–58 F.4 写明 09 §3 的 canonical status registry/`effect_profile` 是唯一 owner，10 只做 `check_mods` 归一化、不另立词条。09:182–195 的十条 canonical `status_def_id` 与别名表保留；10 §2（186–208）改为只读 09，旧 10 词条/旧实例字段已删；02:708 写明旧 `injury_light`、`stacks`、`expires_tick` 不再作状态字段（仅否定说明）；07 旧伤病名落 09 别名。全文扫描无第二套 `status_def_id`。 |
| P1-1 附：`check_mods` 形状 | **一致**。09 §3.1 的 `{check_tag:string, mode?:string, value?:int}` 与 10 §1.6（145–159）的 `{check_tag:string, mode?:"advantage"|"disadvantage", value?:int}` 同形；09 实际使用只有 `strength`（shoulder_contusion）与 `CON`（dehydration/malnutrition/wound_infection），均为合法 AttrCode 或唯一特例 `strength→STR`；10 收紧 mode 枚举并校验 mode/value 恰一，双方不冲突。10:197–208 只调 09 的 `Health.apply_*`，`status_terms` 也为引用 09 词条；`expires_tick` 余下命中仅为 07 记忆到期/10 食物过期，与状态实例无关。 |
| P1-2 四张健康表 | **已关闭**。02:89 `WorldState.tables` 已登记 `statuses, person_health, pregnancies, birth_records, health_events`；02:107 说明行内容与词条语义归 09、02 持表与引用边界。02:685–742 §4.19 `statuses` 增 `resolution`、`phase`、`source_event_id`、`effect_profile_ref`、`rule_version` 等；02:744–763 `Pregnancy`（active/birthed/maternal_death/ended）、02:765–783 `BirthRecord`、02:785–811 `HealthEvent`，并说明与 01 `events` 通过 `event_id` 互引。与 09 §1.3（44–88）、§4.2（274–286）所用字段对齐；足够的 C1 健康/出生/死亡落点。02:1118 补收口条。 |
| P2-1 数字 | **已关闭**。README:19 改「567 条技术输入行 / 2860 条材料引用（覆盖 145/156 项资源）」；design-state:52 同；`docs/discussions/round-15-review-fixes.md:24,37–39` 与 design-state:4/55、:69 的 v1.0.1 补记已同步；全文无「393 条」「与 10 一致」旧错。 |
| 校验器复跑 | 仍只读 PASS：knowledge `tech=567 books=139 skills=88 edges=962`、`zero_skill=11`；resources `resources=156 tech_rows=567/567 inputs=2860 referenced_resources=145/156 checks=27/27`；objects `硬错误 0；物件260，配方260，工艺260，覆盖567`，warnings []。三次均 `report: (not written; use --report PATH)`。 |

- P0：无。P1：无。原 §4 的 P2 也已关闭；仅 §5 的非阻塞数据/标定/实现事项保留，§7「仍不能宣称」继续有效。
- 仍未变：未实现、未实测、未标定。这次通过仅指设计规格的自洽与 C1 可开工/可实现，不表示已经运行过 BM、E2E-1/E2E-2 或任何性能测试。
