# 物件自创、试制与传播规则

> 集成修订 v1.0（2026-12-23）。本稿与 `docs/design-workstreams/06-knowledge-skill-innovation.md` v1.0 同一套规则：静态目录只读，运行时以 06 的 `ObjPrototype`、`RecipeVersion`、`TrialRecord`、`ValidationRecord`、`Adoption` 与 12 的 `ExecutableRecipe` 为准。本文件是“物件创新”的聚焦规则卡，不是另立一套字段；与 00 契约/06 冲突时以 00、06 为准。
>
> 输入：`docs/design-workstreams/00-integration-contract.md` v1.0、06 v1.0、12 RecipeCompiler、10 CheckResolver、03 库存/生产、`data/objects/*.jsonl`、`data/resources/*`。设计稿，不含引擎代码；数值默认可标定，但单位、门槛与随机入口不可另改。
>
> Closed review issues: #1（tick 口径统一为 1 tick = 1 游戏小时；删除按日/年混用）、#2（随机只用契约 B `R("knowledge", …)`；废除共享流、全局可变 RNG 与旧哈希派生）、#3（按契约 E 给 C0/C1/C2/C3 分级；C1 范围按 Lead 2026-12-23 方案 B 只到喂食槽粗原型，验证/采用归 C2，见 00 §I）、#4（粗原型 `r0=10` 与验证 `min_skill=25` 分两段，删除“一次成功=成熟蓝图”与“合并时由 lead 选定”）、#9（`RecipeVersion` 只包 `compiled_recipe_id`；`NormalizedRecipe` 指向 12 编译输出）、#11（试制判定只调用 10 `CheckResolver`，不自算 d20/技能加值）、#13（跨流时序与 03/04/05/07/12 字段在 06 §6.1 表对齐）、#16（清除目录缺口的旧说法与旧 `f/n/m/r/pr/par` 权威；改真实字段）、评审未决项（首著唯一性，已裁定 `unique-first-authorship`：书本首著规 06 §2.2，物件原型不是书著）。

> **阶段修订（Lead 2026-12-23 方案 B，[00 §I](design-workstreams/00-integration-contract.md)）**：C1 只到喂食槽**粗原型**（BM-KNOW-12a，`draft`、仅作者/同户本地试用）；验证配方→组织采用→stable 与 E2E-2 整条归 C2。上文 Closed review issues 中的旧阶段表述以本修订和 00 §I 为准；两阶段阈值与机制本身不变。

## 0. 权威边界与一句话规则

| 内容 | 权威/写入口 | 本稿怎么用 |
|---|---|---|
| 静态物件/配方/工艺 | `data/objects/objects.jsonl`、`object_recipes.jsonl`、`craft_processes.jsonl`、`object_tech_links.jsonl`，只读 | 给原型、原材料、工序与参考工时；**不是**“已掌握”“已生产”的运行时事实 |
| 技能、知识、掌握、技术发明、配方版本、验证、采用 | 06（本稿为其规则卡） | 试制资格、技能/知识账本、`RecipeVersion`、`TrialRecord`、`ValidationRecord`、`AdoptionTrial/Adoption` |
| 可执行配方 | 12 `RecipeCompiler` 的 `ExecutableRecipe` | `NormalizedRecipe` 指向 12 的编译输出；06 只包 `compiled_recipe_id`，不重定义用量/技能/时间 |
| 试制/制作判定 | 10 `CheckResolver` | 06/本稿调用并消费 `CheckReceipt`/`check_result`；不自算加值或第二套 DC |
| 库存/生产实耗 | 03（`InventoryPosting`、`ProductionReceipt`） | 每次真扣料/真用工必须有 03 回执；06 不写库存 |
| 行动选择与回执 | 04（`ActionReceipt`，执行/结算层写） | 04 选择层不伪造成功；06 只在收到成功检定与真实回执后写产出 |
| 组织采纳/法令 | 05 `CollectiveDecision`/`Decree`；06 写 `AdoptionTrial`/`Adoption` | 05 不建 Adoption；`authority_ref` 指向 05/04 的决议 id |
| 名声传播/接收 | 07 `PROP.enqueue_signal`→`PROP.deliver`→`ReputationSignal.received`；`REP.apply_received` | 06 只发信号请求、只读 `received` 聚合；不写全局声誉 |

**一句话**：一个真实的人，有真实需求、相关技能、可用材料/工具与排出的工时，可以在既有无技能门槛的“粗原型”段试一次；普通成功只得到原型与限于 author/同户的试用样机；要成为可复制、可量产的 `stable` 配方，还须达到 25 的相关操作者按记录完成多次独立成功/他人复现，经 ≥10% 改善与四项全过，再经组织实际采用。任何一步都不因“年份到了/目录有这条”自动发生。

## 1. 先分清三层：原型、配方、实例

| 层 | 是什么 | 喂食槽例子 | 真实承载 |
|---|---|---|---|
| **原型/知识** | 一类东西的形态、用途、关键结构、参考做法；可被命名、教授、模仿、改良、失传 | 静态 `O0069 喂食槽`；某户自创的“加长带隔板木槽（甲家款）”是运行时 `ObjPrototype` 变体，**不是新占一个全局 `O####`** | 静态对象表；运行时 `ObjPrototype{proto_id, base_object_id? → O####, …}`；写作传播时用 06 的 `Blueprint` |
| **具体配方** | 为做某原型选用的材料、数量、工具、工序、条件；同一原型可有许多变体 | 静态 `R0069` 主配方与 `alternatives`；`P0069` 木槽工序及石槽替代工序；运行时某版 `RecipeVersion` | 静态 `R####`/`P####` 只读；运行时 12 `ExecutableRecipe{compiled_recipe_id,…}` + 06 版本外壳 `RecipeVersion{recipe_version_id, compiled_recipe_id,…}` |
| **具体实例** | 某时某地实际造出的那个物件，有主人、位置、材种、尺寸、质量、耐久、来历 | 某户院里凿好的那条粗糙木槽 | 02 `ObjectInstance`（`OBJ…`）；书/副本是 `BookCopy` 子类型（06 §2） |

**不能混成一条表**：`O0069` 不是“某户已有一条槽”；`R0069` 不是“每家按同一比例做”；`functions` 写在对象原型上，不等于每个实例满值。静态 `O####/R####/P####` 永远只读，运行时新增写在 06 的运行时记录/另存表，不回写目录。**新原型不得抢注 `O####`**（它是静态目录 id）；也不存在“必须先经 lead 手审、晋升全局条目才能继续用”的运行时门槛——运行时用 `ObjPrototype.proto_id` 即可传播/采用；未来若要把某变体收入正式静态目录，是目录版本更新，不在 C1 流程，也不是发明生效条件。

**三层不是“书目体系”**：物件创新不是“发明一本名著”。书著、抄本、首著唯一性按 06 §2；不能用物件 `ObjPrototype` 冒充 `Blueprint`/`FirstAuthorship`，也不能靠给物件起名取得首著荣誉。反过来说，把喂食槽做法写成技术记录/手册，是 `Blueprint(kind=technical_record|recipe_manual)`，受 06 写作/质量/复制规则管。

## 2. 静态目录真相与真实字段（stale sweep）

`data/objects/objects.jsonl` **已有 260 条对象**（配方 260、工艺 260、对象—技术连线 260；含 `O0069 喂食槽`、`R0069`、`P0069`）；以下真实字段为唯一权威：

`id, name, aliases, category, scope[], kind, description, functions[{type,effect,note}], portability, portability_detail, typical_owner, materials[], parameters{名:文本}, era, confidence, confidence_note, recipe_ids[], process_ids[]`。

配套：`object_recipes.jsonl` 有 `recipe_id, output_object, output_name, quantity, unit, inputs[{type,name,min,max,unit}], alternatives[{label,inputs[],note}], yield, byproducts[], waste, note, confidence`；`craft_processes.jsonl` 有 `process_id, recipe_id, object_id, object_name, process_name, steps[], skill_ids[], skill_names[], tools[], workstation, labor_days{min,max}, duration_days{min,max}, site_conditions, quality_factors[], tech_refs[], tech_ref_names[], unlinked_tech_labels[], alternative_processes[], confidence, tool_object_refs[...]`；`object_tech_links.jsonl` 有 `object_id, object_name, recipe_id, process_id, tech_refs[{id,name,match_basis}], loose_tech_labels[], namesake_matches[], material_links[{material,status,candidates[...], note}], gaps[...]`。`catalog_meta.json`：schema 0.2；对象/配方/工艺/连线各 260，技术 567，材料 65，`candidate_hint` 54，`needs_resource_link` 11，含替代路线配方 100（155 条 alternatives，覆盖 100 个主物件）。

旧草案别名只在下面这张只读映射表出现，**不得再当 schema 使用**（映射不是第二套字段）：

| 旧别名 | 权威真实字段 |
|---|---|
| `n` / `a` / `c` / `k` / `d` / `sc` | `name` / `aliases` / `category` / `kind` / `description` / `scope` |
| `f` | `functions[{type,effect,note}]` |
| `pt` / `ow` / `er` / `cf` | `portability`+`portability_detail` / `typical_owner` / `era` / `confidence`+`confidence_note` |
| `m` | `materials[]`（配方投入在 `inputs[{type,name,min,max,unit}]`） |
| `par` | `parameters{名:文本}`（描述性文本，非结构化数值） |
| `r` | `recipe_ids[]` → `object_recipes.jsonl.recipe_id` |
| `pr` | `process_ids[]` → `craft_processes.jsonl.process_id` |
| 配方投入 `M/O/A` | `inputs[{type,name,min,max,unit}]` / `alternatives[{label,inputs[],note}]`；`output_object`、`tool_object_refs[].object_id` |
| 工艺 `P` | `steps, skill_ids, tools, workstation, labor_days, duration_days, site_conditions, quality_factors, tech_refs, alternative_processes` |

抽查（真实数据，只读）：`O0069` 喂食槽，别名食槽/猪槽/饲槽，`functions` 含饲喂/减少损耗/易清洁，`materials` 木材、建筑石料、陶土等，`parameters` 长约 0.8–3 米、深约 15–35 厘米；`P0069` `labor_days` 0.5–1.5、`duration_days` 1–3，技能 `C01/L06`；`R0069` 木槽 `inputs` 木材 0.02–0.06 m³，`alternatives` 另有石槽 20–50 kg、陶槽普通黏土 10–20 kg 等路线。`materials` 是不定量、未必然连到库存资源的名字；**能扣库存的只有 12 编译后带 `resource_id` 的输入**。`needs_resource_link` 候选不算已联结；`candidate_hint` 不是可用结论；未解析路线不得编译成可执行配方。`O0069` 存在≠某户已知道/已拥有它。

## 3. 时基与随机（契约 A/B，唯一入口）

- **时钟**：1 tick = 1 游戏小时；24 tick = 1 日；720 tick = 30 日 = 1 月；8640 tick = 360 日 = 1 年（8 游戏年 = 69120 tick，next_tick=69121）。所有字段时间是 `int64 tick`；不依真实历史年份/外部系统钟。`labor_days`、`duration_days` 是静态现实日历文本，只作标定输入：读目录时 `×24` 换算为 tick（`labor_days` 0.5–1.5 → 12–36 tick；`duration_days` 1–3 → 24–72 tick）；最终 `duration_ticks` 由 12 编译给定。演示/试行里的“日”都指 24 tick 游戏日；时钟始终以小时 tick 计。
- **随机唯一入口**：06 域只用 `R("knowledge", tick, actor_id, action_id, step_no, attempt_no, draw_tag)`（契约 B）。本规则用到的 `draw_tag` 仅 `trial`（粗原型质量分档、验证质量的微小分档；不改成功判定）以及当本流程调用 06 的 `learn/copy/read/adopt/leak` 时对应的白名单标签（定义在 06 §3.4，不在此另造）。不得出现全局/共享可变 RNG、时间种子、旧哈希派生、旧乘性噪声或旧的月初重置调度名。
- **对象/动作键映射**：粗原型质量分档 `R("knowledge", T, 试制者_person_id, proto_id, 0, n, "trial")`；验证段质量分档 `action_id=recipe_version_id`、`attempt_no` 独立递增；`step_no=0`。`attempt_no` 是该 `(tick, actor, action_id, step, draw_tag)` 连续尝试号，已落盘不可重掷/回退，重放同参数同结果。若一次尝试状态重开须用新 `attempt_no`。`u = R(...) / 2^64` 才可作 [0,1) 抽样。
- **成功本来不是 `trial` 掷**：粗原型/验证的成功判定只由 10 `CheckResolver` 决定；`R(...,"trial")` 只在 10 判成功后决定质量档或微小学习增益，不能把 `failure` 变 `success`。随机调用失败/不调用都不能改变成功事实。若需在某个验证环节补抽（只在 06 §3.4 白名单有定义时）也只用同一键形，不新造域。

## 4. 进入试制的五道门（缺一不可）

试制是“带进度的真实行动”，不是许愿。先判断是否允许掷骰，再排工期与材料；不得先掷骰后解释。

1. **真实需要（need）**：家户/工匠/组织实际遇到缺口或摩擦（生产瓶颈、损耗、竞食、市场需求、既有物件不合用等）。必须有 `InnovationNeed{need_id, problem_key, context, magnitude, affected_ids, detected_by, tick, status: open|addressed|abandoned}` 这类可观察记录：谁需要、为何现做法不够、期望改善什么。纯粹“我想刷一个新东西”只能停在 `idea`/观察；没有可用产出的许可。
2. **可及材料（materials）**：至少一条可行变体的材料当下拿得到、拿得够且状态可用（自有、借、买、共出资均可，但必须真扣账）。只能先试有料的变体（例：只有木料先试木槽）；不能在未备料时随口把石/陶/土坯一起“发明”。缺料时改路线或先备料；`needs_resource_link` 未解析的料不算可用资源。
3. **相关基础经验（foundation）**：至少一项相关技能达到粗原型门槛 `r0 = 10`（0–100 标度；如木槽 `C01 木结构与木作` 或 `L06 日用木作与编织`，陶槽 `H01 陶艺与玻璃`，以 12 的 `required_skills` 与 `object_tech_links` 的具体路线为准）。或由有该技能者实际在场、投入工时的协作；不能虚报合作者。只有高属性而无材料手感、无工具经验、无可请教者，可以提出需求/找匠人，不能独自把木料变合格槽。不必先会“喂食槽制造”这个具体技能或已有某技术节点。
4. **最低工具/工位（tools）**：能基本成形与验收。可以因陋就简，但须按所选变体的真实工具/工位（例：整木凿槽要凿/斧，拼板槽要锯/刨/凿/钻与夹持；缺关键工具可选更简陋路线并付工时/质量代价）。没有工具时先借、找匠人合作或换路线；不得用高技能“无限抵”缺工具。
5. **真实的投入承诺（time & material）**：愿划出材料与连续可计的有效工时，期间占用 01 日程、不能同时干别的；首次会失败并耗料。没有余粮、无可支配工时或料被别用，不得超时空试制；可先备料/攒工/找人再开。

> 五道门是“可否开始”的硬过滤；需求和合作可分离（提出需要的养老户＋有技能的匠人共同做），但技能、材料、工具、工时都要真实落到人。门槛 `r0=10` 只用于粗原型资格；验证门槛另见 §5B，不用 `10` 或 `min_skill=25` 混算。

## 5. 两阶段试制：粗原型（`r0=10`）→ 验证（`min_skill=25`）→ 采用后 stable

**两个阶段不合并**。一次普通成功只进入粗原型；成为 `validated` 需要多次独立成功与四项全过；`stable` 还要组织采用周期。三处门槛各管一段：

| 阶段/用途 | 符号与数值 | 判据 | 失败/未达产物 |
|---|---|---|---|
| 技术 T 的候选/个人掌握 | `r_s(T) = min(75, 25+5×depth)` | 06 §3.3 的概率/硬闸门；**无 DC** | 与物件试制无关，不用来替代下面两段 |
| 粗原型（RoughPrototype） | `r0 = 10` | 10 `CheckResolver` 对 DC15 一次普通成功；1–4 实际人日；1–5 自然日内；仅 author/同户本地试用 | `idea` 或 `prototype`；失败耗材，无 validated/stable |
| 验证段（validation） | `min_skill = 25` | 每次 3 有效工作日/参与者；≥2 次独立成功且≥1 次他人按记录复现；关键改善≥10%；安全/功能/经济/可复制全过 | `validated` 前仍是 prototype；失败耗材不采用 |
| 组织采用→稳定 | 沿用已验证配方，不另设新阈值 | 组织采用并在完整 720 tick 常规使用周期无严重失败 | `AdoptionTrial` 失败/未连续使用不得到 `Adoption.status=adopted`/`stable` |

### 5A. 粗原型（`RoughPrototype`；`r0=10`）

| 项 | 规则 |
|---|---|
| 资格 | 试制者至少一项相关技能 ≥ **`r0=10`**；有基型/变体所需工具、工位与至少一条可得材料路线。由 `12 required_skills` 与对象—技术连线选相关技能，不要求先会同一名字的 O/T 节点 |
| 检定 | **只调用 10 的 `CheckResolver`**：一次常规检定，默认 `DC 15`；加值、属性、优势/劣势与天然 1/20 全由 10 唯一实现，本稿不写 `1d20+CRE+floor(技能/10)` 之类公式。普通成功（`check_result=success` 或以上）即可，不要求大成功，不再叠“DC+5 更成熟”等私房档；也不因天然失败自动破产 |
| 投入 | **1–4 个实际人日**（每个实际人日 = 24 tick 有效工作，落在 01 日程；24–96 tick），在 **1–5 个自然日（≤120 tick）**内完成，可含等待/干燥/修整；最终以 12 编译的 `duration_ticks` 落在区间为准 |
| 产出 | 一个试制实物 `ObjectInstance`（或实例内存量，必须有不冒充成品的标记）+ `TrialRecord(stage="rough")` + `RecipeVersion(status="draft", rough=true)` + `ObjPrototype(status="prototype")`。`RecipeVersion.compiled_recipe_id` 可为草稿编译的 12 输出或 `null`（未编译的本地试制，不可正式量产） |
| 允许 | **仅 author 本人或同户成员在本户本地试用**，记录安全/功能/改善的粗略观察；可在户内教同户者看/试用（属 06 学习渠道） |
| 禁止 | 不得进入广泛/稳定传播；不得被组织规模化采用（最多户内 trial）；不得记 `stable`；不得被买卖/复制为量产配方；不得写成“已验证手册”；不得发首著式荣誉（可记私下经验） |
| 失败 | 失败也耗材、给经验与失败计数 `k`；不能“同批次免费重掷”；重试须新 `attempt_no`、新材料与新排工时。失败件不能被当合格成品销售/用于验证成功批次 |

**粗原型检定回执**（来自 10，06 消费/存储）：`CheckReceipt{check_receipt_id, check_domain:"object_innovation", actor_id, action_id: proto_id, tick:int64, attempt_no, check_result: critical_success|success|failure|critical_failure, roll_total, target, modifier_details, resolver_version, event_id}`。只有 10 返回的回执可作成功/失败的证据。`R(...,"trial")` 仅在成功后做质量分档（如“有毛刺/隔板偏斜”）或微小学习增益，不反转结果。10 的加值和 d20 规则不在本稿重述。

### 5B. 验证配方（`validated`；`min_skill=25`）

验证是**按已有记录再次独立试制**，不是“一次成功就成熟”。作者可参与，但至少要有一名他者按记录复现；`stable` 不在这一步给出。

| 项 | 规则 |
|---|---|
| 资格 | **每次验证试制的主操作者相关技能 ≥ `min_skill = 25`**（这个名称只属验证段，不再用于粗原型/技术发现）；满足 12 `required_skills` 与此工艺工序要求。作者技能 <25 时可做粗原型，但验证须由达到 25 的合格者做，否则停在 `prototype` |
| 投入 | **每次验证试制：每名参与者 3 个有效工作日 = 72 tick 有效工作**，落在 01 日程；可跨自然日（天数按 tick 计，不设额外 1–5 日硬顶）；使用记录化的 `RecipeVersion`、同规格材料和可复核条件，有实测数据 |
| 有效成功 | **≥2 次独立成功**：不同批次（独立领料/开工/结算）或不同合格者；每次走 10 `CheckResolver` 并留存 `check_receipt_id`。其中 **≥1 次由他人按当时的书面记录复现**：`reproducer_person_id ≠ author_person_id`，照记录参数/步骤做（不是作者手把手替做）；复现者同样 ≥25。至少一次他人复现缺了→不能 validated |
| 关键改善 | 关键指标相对基型有可重复改善，**默认 `improvement_min = 10%`**（例：饲料浪费 20%→12%，相对改善 40%≥10%；省工/省料同理）。须同条件 A/B 或前后对照并有两独立批次支持；<10% 或只靠名义声称 → 不通过/继续改 |
| 四项全过 | **安全**（无伤人/畜死亡、无锐边/倾倒等，一票否决）、**功能**（达成目标用途）、**经济**（省料省工抵成本，用 12 投入产出与 03 实际挂牌价核算）、**可复制**（另一位合格者按记录做出达标成品）。四项缺一不可 |
| 产出 | 写 `ValidationRecord{validation_id, proto_id, recipe_version_id, baseline_ref, trial_ids[], check_receipt_ids[], metrics{}, improvement_q, improvement_min:0.10, safety, function, economy, reproducibility, validator_person_ids[], reproducer_person_id?, reproducer_is_other, outcome:"validated", tick, event_id}`；`RecipeVersion.status="validated"`（`rough=false`）、`ObjPrototype.status="validated"`；此时可生成/确认正式 `compiled_recipe_id` 并写 `Blueprint(kind=recipe_manual|technical_record)`。**到这一步才可进入组织采用、传播、市场** |
| 失败 | 安全一票否决须重做设计另测；验证失败保留 prototype/改新版本、耗材记 `k`，不记 `Adoption`；不能拿失败批次充作 ≥2 成功之一 |
| `stable` 资格 | `validated` 只是“可 stable 采用”的资格。**须有组织采用 `Adoption.status="adopted"` 且走过完整 720 tick 常规使用周期无严重失败，才 `RecipeVersion.status="stable"`**；同一配方在其他组织仍须各自暴露/试用/采用，不因一家 stable 全体自动采用 |

**反混用速记**：`r_s` 是技术 T 概率硬闸门，技术发明无 DC；`r0=10` 只用于粗原型；`min_skill=25` 只用于验证段。三者不可互换，不可拿 `min_skill` 去挡粗原型，也不可用 `r0` 去验证。技术首次成功写 `Invention`；物件创新的运行时产物是 `ObjPrototype/RecipeVersion`，**不要写成 `Invention`**（除非另附有新技术 T 的独立发明证据——物件本身不算技术发明）。

## 6. 与 10 `CheckResolver` 的唯一接口

- 调用入口、随机数、加值、优势/劣势、天然 1/20、困难/成功档位 → **全部归 10**。06/本稿仅传 `actor_id`、`action_id`、`check_domain:"object_innovation"`、`tick`、`attempt_no` 与所需上下文，并接收 `CheckReceipt`。无 `CheckResolver` 实现/未登记该 domain 时，不能以别的判定偷偷代替，也不自称成功。
- 06/本稿不出现 `1d20 + CRE 调整 + 技能加值 ≥ DC` 的伪代码，不写 `floor(技能/10)` 或“讨论稿 +3”，不写自设的 DC 档位表。**唯一固定默认**：喂食槽粗原型 `DC 15`（契约 D）；其他物件/工序的难度由 10 的统一标尺与 12 的输入条件定，本稿不另立表、不挑战 10。验证段同样走 10 的同一判定，复现的 DC 由 10 给定且不高于原创（实现细节待 10 定稿）。
- 判定结果只取 10 的 `check_result`（critical_success / success / failure / critical_failure）。`critical_success` 不另开物件新阶段，也不跳验证；`critical_failure` 不自动让人破产；`failure` 不等同大失败。质量档由 §5A 的 `trial` 抽样决定，只影响展示/微小学习/价格等有界因素，不把失败改成成功。**不另加乘性噪声、没有额外创新暴击。**

## 7. 与 12 `RecipeCompiler` 的接口（唯一可执行配方来源）

- 12 产出 `ExecutableRecipe{compiled_recipe_id, normalized_recipe_id?, process_ref, inputs[{resource_id|stock_kind, qty_min, qty_max, unit_code, role, substitute_group}], outputs[], byproducts[], loss[], required_skills[], tools/stations[], duration_ticks, valid_tech_ids[]}`（最终字段以 12 定稿为准）；`NormalizedRecipe` 是 03 指向 **12 编译输出**的归一化表示。06 `RecipeVersion` 只是版本外壳：`RecipeVersion{recipe_version_id, compiled_recipe_id → ExecutableRecipe.compiled_recipe_id, base_object_id?→O####, base_recipe_id?→R####, proto_id?, version, parent_recipe_version_id?, rough:bool, status: draft|validated|stable|deprecated, author_ids[], created_tick, validated_tick?, stable_tick?, trial_ids[], validation_ids[], evidence_refs[]}`。**06 不重定义** `inputs/alternatives/required_skills/min_skill/tools/duration_ticks/单位/用量`。
- 静态对象配方不能直接扣库存；先由 03 归一化 → 12 编译为带 `resource_id`、`qty_min/qty_max`、`unit_code`、`duration_ticks` 的 `ExecutableRecipe`（并得到 `compiled_recipe_id`）。**只有** 静态目录中 `needs_resource_link` 已解析为 `resolved` 的路线才可编译；`candidate_hint`/`needs_resource_link` 不算已连接。**MVP 只强制编译 5–10 条明确路线（含喂食槽木/陶/石槽等），其余为 `non_executable`，不得假称可执行。**
- 实耗数量 `qty_actual ∈ [qty_min, qty_max]`，缺省取下界；单位和数量由 12 归一化到资源库存，**不靠 `materials[]` 中文名直接扣**。每次实际领用/耗损都由 03 `InventoryPosting` 记账（一张 posting 对应一条 `stock_ledger` 行；`InventoryPosting{ledger_id, tx_id, tick, stock_id, resource_id, unit_code, delta:int, reason, event_id, counterparty_stock_id?}`）；06/本规则只读引用 `ProductionReceipt`/posting ids 作“真做了、真耗了”的证据，不写库存、不造回执。03 的成功/部分/失败输出用 `ProductionReceipt.status: completed|partial|failed`。
- 静态 `P0069 labor_days 0.5–1.5`、`duration_days 1–3` 只是读取目录时按 §3 `×24` 的标定输入；`duration_ticks` 最终由 12 编译给出。粗原型/验证段的工时上限与验证每轮 72 tick 须同时满足，按 D 口径排 01 日程，不能拿静态一行数字直接替代。

## 8. 谁在何时写什么（跨流时序摘要；完整表见 06 §6.1）

主链：**03 产出与入库 → 04 选择并提交行动 → 06 学习/发明/采用 → 07 传播 `ReputationSignal` → 05 组织采纳/法令 → 03 再产出**。所有引用必须是真实外键；06 不复制 03/04/05/07/12 的权威字段。

| 步 | 谁/时机 | 关键记录与写入口（06 消费视图） |
|---:|---|---|
| 1. 03 产出与入库 | 生产/试制批次结算 tick；03 调用 02 库存账 API，同 tick 原子提交 | `ProductionReceipt{receipt_id, event_id, tick, actor_id, action_instance_id, attempt_no, recipe_version_id, compiled_recipe_id, status, input_posting_ids[], output_posting_ids[], loss_posting_ids[], tx_id}`；`Transaction{txn_id, tick, reason, event_ref, postings[]}`；每条 `InventoryPosting{ledger_id, tx_id, tick, stock_id, resource_id, unit_code, delta, reason, event_id, counterparty_stock_id?}`。06 `TrialRecord` 引用 `production_receipt_id/inventory_txn_id/posting_ids[]/event_id`；06/本稿不写库存、不伪造 receipt |
| 2. 04 选择与行动回执 | 04 只提交 `ActionInstance`；执行/结算层写 `ActionReceipt`（以 04 最终 §1.8/§1.9 为准） | `ActionReceipt{receipt_id, action_instance_id, actor_id, template_id, decision_key, step_no, attempt_no, started_tick, settled_tick, terminal_status: completed|failed|cancelled, check_result?: critical_success|success|failure|critical_failure(10), inventory_posting_refs[], evidence_ids[]}`。06 只有在 receipt `terminal_status=completed` 且有成功 CheckReceipt 时才写 `TrialRecord` 的 success/`ValidationRecord`/粗原型产出；`attempt_no` 对齐 R 并落盘 |
| 3. 06 学习/发明/采用 | 日界 `T%24==0`；月界 `T%720==0` 按 `(tick, org_id)` 稳定分槽；试制结算于 `settled_tick` | 06 写 `persons.skills[s].{grade,xp}`、`SkillStateExt`、`Knowledge`、`TechPractice`、`Invention`（带 `random_ref`/`draw_value`/`attempt_no`）、`RecipeVersion`、`ObjPrototype`、`TrialRecord`、`ValidationRecord`、`AdoptionTrial`、`Adoption`（唯一写入口 `KNOW.record_adoption(adoption)`）、`FirstAuthorship`；并用 `PROP.enqueue_signal(signal, channel_ref, due_tick)` 发声道。**06 从不写 `ReputationSignal.received`/07 声誉数值/05 的 `CollectiveDecision`** |
| 4. 07 传播名声 | 传播/接收发生 tick（不保证到达）；07 `PROP.deliver(envelope_id)` 同事务写 `received`，之后 `REP.apply_received(received_id)` 只写接收者私人印象 | 06 发的 `ReputationSignal{signal_id, subject_ref, source_tick, cause_ref, request_id, dimension: recognition|esteem|trust|infamy, audience_scope, evidence_refs[], visibility: private_report|public_announcement}`（07 §1.5 定稿字段）；07 写 `ReputationSignal.received{received_id, signal_id, request_id, receiver_person_id, received_tick, evidence_id, envelope_id, hop}`；幂等键 `(signal_id, receiver_person_id, envelope_id)`。06 只读 `received` 聚合 `prestige`，不写它 |
| 5. 05 组织采纳/法令 | 05 会议/决策 tick；`collective_decide` 返回并同事务写契约 F.1 完整 13 字段 `CollectiveDecision`（`outcome: passed|rejected|invalid|tabled|no_op`，`closed_tick` 必填），并写 `ActFact`/`Decree` | 05 **不建 Adoption**；06 的 `AdoptionTrial.authority_ref`/`Adoption.authority_ref` 指向其 `decision_id`/`decree_id`。有法令≠采用仍需真实试用/周期；05 读 06 的 `Adoption`/`adopted_org_ids` 作组织状态输入。04 的 `ActionReceipt` 以 04 最终稿为准（与 07 旧引用的 ActionReceipt 差异待 lead 统一） |
| 6. 03 再产出 | 采用后下一生产 tick；03 按 12 的 `ExecutableRecipe` 与 `recipe_version_id`/`compiled_recipe_id` 生产 | 复用步骤 1 的 `ProductionReceipt`/`InventoryPosting`。06 只读：连续 ≥720 tick 常规使用无严重失败 → 写 `Adoption{status:"adopted"}`（`KNOW.record_adoption`）、可置 `RecipeVersion.status="stable"`。**只有 `validated` 配方可进入正式生产；`draft/rough` 只许 author/同户试制消耗。** 年份不自动改任何状态 |

**Adoption/AdoptionTrial 当前字段（与 07 §1.5 对齐）**：
`Adoption{adoption_id, org_id, tech_id?, recipe_version?（=recipe_version_id）, started_tick, users[], cycles_ok, status: adopted|abandoned, abandoned_tick?, recipe_version_id?, trial_ids[], validation_ids[]?, last_cycle_tick?, authority_ref?}`；唯一写入口 `KNOW.record_adoption(adoption)`。
`AdoptionTrial{adoption_trial_id, org_id, tech_id?, recipe_version_id?, cycle_no, attempt_no, started_tick, status: trial|passed|failed|abandoned, trial_ids[], authority_ref?}`。**Adoption 只有 adopted/abandoned（07 读模型不认 trial）；试用中间态只写 AdoptionTrial**。组织采用周期由 06 §5.2 的 `adopt` 抽签驱动：`R("knowledge", T, org_id, obj.action_id, 0, cycle_no, "adopt")`；`attempt_no=cycle_no`，`obj.action_id` 是 `tech_id` 或 `recipe_version_id`，两者不混。只有 `AdoptionTrial.status="passed"` 且连续 720 tick 常规使用无严重失败后才 `Adoption.status="adopted"`。

**两个具体字段闭环（与 06 §6.1 一致）**：`ReputationSignal.received` 由 07 `PROP.deliver(envelope_id)` 写、`REP.apply_received(received_id)` 只写私人印象（不直写 Tie/投影）；06 只读 `dimension=esteem|recognition` 的接收记录供组织 `prestige` 聚合；`Adoption.authority_ref` 只指 05 的 `decision_id/decree_id`（或 04 `collective_decide` 的 `decision_id`）；`action receipt` 由 04 执行/结算层写、06 读；`inventory posting` 由 03 写、06 读。

## 9. 示例：O0069 喂食槽的粗原型→验证→采用

某养猪家户有真实需求：现有破陶盆/地面撒料导致浪费、争食、瘦弱；母猪/肉猪日增重与饲料成本有可测改善空间（`InnovationNeed{problem_key:"feed_waste"}`）。他见过木盆/木桶/独木槽，有干木料（至少 0.04 m³ 左右，在 `R0069` 主配方木材 0.02–0.06 m³ 内）与斧、锯、凿等工具；若是只有 CRE 高而无木作经验/工具，只能提需求并请木匠合作，不能独自成功。

- **选变体与新意**：先做木制矩形槽（`R0069` 木槽线、`P0069`），不空想石/陶/土坯同时成功。它是 O0069 既有原型的局部改良（例：`resize` + `add_part` 加倍食隔板或抬口沿），或按木槽路线自做；不是“目录里没有、从零发明一个新品类”。`InnovationNeed` 与算子必须落到 `parameters/材料/functions` 与配方增量，不得无中生有。工具/技能路线以 12 与对象链接为准。
- **粗原型（`r0=10`）**：户主有 `L06` 或请木匠（`C01/L06` 至少一项 ≥10）操作；备料并排 1–4 实际人日（24–96 tick 有效工作），在 1–5 自然日内完成；把“多食位/抬沿”对猪的采食影响试一试。**只调用 10 `CheckResolver`，默认 DC 15**；普通成功 → 1 件试制样品、`TrialRecord(stage="rough")`、`ObjPrototype(status="prototype")`、`RecipeVersion(rough=true, status="draft")`（`compiled_recipe_id` 可 null）。**试用只限 author 或同户本地**；不得量产、不得 `stable`、不得公开作为“已验证手册”、不得发首著类荣誉。若失败：耗材/工时已发生，可记失败经验，不许同批免费重来。
- **验证（`min_skill=25`）**：作者/同户或请合格木匠；验证主操作者相关技能 ≥25。按记录的槽型/工序做 **≥2 次独立成功**（例：批次 1 作者做、批次 2 邻居合格木匠按书面记录复现，`reproducer_person_id≠author_person_id`）；每次 3 有效工作日（72 tick/参与者），走 10 `CheckResolver` 并留回执。测饲料浪费由 20% 降到 12%（相对改善 40%≥10%）；安全/功能/经济/可复制四项全过得证 → 写 `ValidationRecord(outcome="validated")`，`RecipeVersion.status="validated"`。**若只成功一次、无他人复现、改善<10% 或缺任一项→仍不能 validated。**
- **采用后 stable**：家户/工坊组织经暴露与真实试用（`AdoptionTrial`），`adopt` 抽中并投入 → 试用成功 → 连续 720 tick 常规使用、生产回执连续且无严重失败 → `KNOW.record_adoption` 写 `Adoption{status:"adopted", cycles_ok≥1,...}`，此时 `RecipeVersion.status="stable"`；其他组织仍需各自采用，不自动全球 stable。
- **传播/抄写/改良**：邻居看样品只能学其形；要学会需要 06 的师承/文本/观察与练习渠道（`learn/read` 等），不是再掷一次“发明骰”。复制/印刷/手册传播按 06 §2/§5；手册 Q 与读者 `u` 决定能不能学到（有书≠会）。改良→新 `RecipeVersion`（`parent_recipe_version_id` 指旧版），同走粗原型→验证；旧版仍在。规模生产只在 valid/stable 后，按 12 编译配方与 03 批量制作，不再按首次发明重掷。
- **不会发生**：不因 `T.year` 到点而自动有喂食槽；目录有 `O0069` 不代表人人都知道/拥有；粗原型一次成功不等于 validated/stable；所有判断都基于真实目录条目。

## 10. 成功后：家户、邻里、改良与规模（速查）

| 阶段 | 靠什么 | 是否再次按“首次发明/试制”计 | 代价/传播 |
|---|---|---|---|
| 粗原型（自创/变体） | 真实需要＋可及材料＋相关技能≥10/合作者＋工具＋工时；10 `CheckResolver` DC15 一次普通成功；1–4 人日/1–5 自然日 | 一次新的 `attempt_no`；产出 `ObjPrototype/RecipeVersion(draft)` 与试制实物 | 真扣料/工时；失败耗材；仅 author/同户本地试用，不量产不 stable |
| 验证（validated） | ≥25 主操作者；按记录再试；≥2 次独立成功且≥1 次他人复现；改善≥10%；四项全过 | 每次独立试制都走 10 与 03 回执；不以粗原型成功抵 | 每参与者每次 3 有效工作日（72 tick）；产 `ValidationRecord`/`validated`；仍未 stable |
| 家人/邻居模仿/学习 | 06 的 `u/L` 学习渠道、师承/文本/观察、实作；相关技能/资格 | 否（不掷“首次发明”骰；需要练习与真实工时） | 需看/听/做、可能付费/学徒工时；有书≠会；`Knowledge/TechPractice` 另记 |
| 组织采用→stable | `AdoptionTrial` 真实试用；`adopt` 抽签（720 tick 周期按 `(tick,org_id)` 分槽）；连续一整周期常规使用无严重失败 | 否；仍需 03 实际生产回执验证周期 | 写 `Adoption`（06）/`RecipeVersion stable`；其他组织各自采用，不自动扩散 |
| 规模化生产 | validated/stable 后的 12 编译配方、工装/学徒/稳定料/销路；按批量制作与质检 | 否；按已有配方批量制作与品质控制 | 需资本、培训、组织与时间；每批质量受材料/工具/技能/工匠影响，仍须常规检验；未 stable 的 draft 不得卖/量产 |

**传播与改良细则**：邻居/学徒可从实物、口述步骤、一起做工等真实接触中学，但只是 06 学习渠道（观察较低 `U`、文本/师承有上限）；不因“看见槽”就获得完整配方/`can_do`。抄写/复制按 06 §2.5：每抄一份才增一 `BookCopy`，需母本、写材、抄手技能与真实工时；抄错可能传偏，质量、condition、可读性影响学习。禁止把“拟造新物件”直接记成技术 `Invention` 或书 `FirstAuthorship`；只有真的独立发明某 T 才写 06 `Invention`，只有合格作者写成书稿才涉及首著规则。改良保留谱系：新版本可写 `parent_recipe_version_id`、新的 `recipe_version_id`；旧 `stable` 不因出现 v2 自动消失。版本比较用 03 实测省工/省料/合格率/安全，不靠年份或目录序号。

## 11. 反“创意魔法”硬约束清单

- 无真实需求/可观察 `InnovationNeed`：不得进入成功判定；好奇只能先观察、记录、请教。
- 无材料或材料不足：不得进入该变体；不许用“替代料”三个字绕过真实投料；不同材料要分别备料/试制；静态 `materials` 不是可扣库存，未编译 `resource_id` 的路线不算可用。
- 无相关技能且无有技能合作者：不开放有效试制；高 CRE/高属性不代替工艺门，不产生合格件；也不要求先有同名静态 O/T。
- 无工具/工位：先借、找人、换更难变体；不得用技能无限抵消。
- 无投入（工日/材料）：不得发生；试制占 01 时段与 03 库存；失败材料不返还；不得无限免费重试；`duration_ticks` 与 1–4 人日/1–5 日（粗原型）或 3 有效工作日/次（验证）必须真排进日程。
- 一次成功≠validated，更≠stable，更不等于全村/全世界会做；已验证也要组织采用周期。
- 不得用创造冒名历史技术：只是目录已有原型的材料变体就记 `variant_of`/`base_object_id`；若依赖本世界未观察到的自然原理/前置器材（如凭口号造内燃机/芯片），按 06/12 的技术边界判不可行或超出现有知识；不得为塞进技术表杜撰 T####。
- 不得自编随机或改账：不用全局/共享随机流、旧哈希派生或额外乘性噪声；物件的成功由 10，实耗由 03；06 不写库存、不写 `received`、不写 `CollectiveDecision`/`Decree`。

## 12. 分级与验收（C0/C1/C2/C3）

| 级别 | 物件创新范围 | 对应验收/约束 |
|---|---|---|
| **C0** | 时基/随机键/真实 schema/字段与单位、纯函数 | `R`/白名单/tick 边界/静态只读单元；06 BM-KNOW-00 |
| **C1（Integrated MVP-0 必含）** | **一条**喂食槽**粗原型**路线（`r0=10`、DC15、`draft`、仅作者/同户本地试用，不得量产）；与 06 最小书/记录样例的传播、03/04/10/12 回读；不要求装载 567/139 全量，不要求 validated/stable | 06 BM-KNOW-12a（粗原型：`r0=10`、DC15、1–4 人日/1–5 自然日、仅同户、不得量产）、E2E-1 接口回归；C1 只强制 12 的 5 条可执行路线（含 `ACT-TRIAL-TROUGH-ROUGH`） |
| **C2（验证、采用与完整知识/物件闭环）** | 喂食槽验证配方→组织采用（720 tick）→stable 全链（BM-KNOW-12b/13a、E2E-2）：`min_skill=25`、3 有效工作日/次、≥2 次独立成功且≥1 他者按记录复现、改善≥10%、四项全过→validated→采用周期→stable；全 567 技术候选、139 首著/书、所有变体/全部工具与工艺路线、全部传播/保密/禁令/失传再发现、全组织类型采用与全指标；全量跨流 E2E | 06 的 C2 行（BM-KNOW-02/03/04/05b/06b/07b/09/10/11/12b/13a/13b、E2E-2 等）由对应工作流验；07 大传播属其 C2；06 不把完整闭环当 C1 |
| **C3** | 大人口/长时程/高频月槽性能 profiling，不是合格线 | BM-KNOW-14（10k 轻量×100 游戏年，报告 p50/p95/内存；非毫秒承诺） |

**验收要点**（详见 06 §8，不在此重复整套夹具）：**C1 只验粗原型段**——缺资格/缺工具/失败不得产 prototype；普通成功时不得 validated/stable/可量产（只 author/同户试用）。**验证段与采用属 C2**：验证不得用一次成功/无他人复现/low 改善/缺一项通过；采用须有 `AdoptionTrial`+连续 720 tick 回执+`Adoption`（`KNOW.record_adoption`）→ `stable`。E2E-2（C2）用固定 seed、真实 `O0069/R0069/P0069` 字段、固定 1 tick=1 小时；两次 replay 终态/事件日志一致；静态 objects 文件哈希不变。C1 只跑 8 游戏年夹具 `T=0..69120`（next_tick 69121），不要求“跑满全部历史年”。

## 13. 开放项（会给 lead 对齐清单）

1. **12 最终字段/类型名**：本稿按 12 已通报用 `ExecutableRecipe.compiled_recipe_id`、`NormalizedRecipe` 指向 12；若 12 改名（如 `executable_recipe_id`）由 lead 统一映射，06/本规则只需改指向列，不重定义字段。
2. **10 `CheckResolver` 的复现难度与技能加值**：本文只定喂食槽粗原型默认 DC15 与“普通成功一次”；其他难度、复现 DC（不高于原创）、加值/优势/劣势全由 10 的最终稿给。不另立 DC 档位表。
3. **04/05 字段与 ActionReceipt 形状**：06/本稿采用 04 的 `started_tick/settled_tick/terminal_status/check_result/...`；07 当前引用另一套 ActionReceipt 字段（`tick/target_ids/outcome/salience/evidence/witnesses/...`）待 lead 统一（06 §9 已列）。05 的 Decree/ActFact 字段以最终稿为准；06 的 `authority_ref` 只指其 `decision_id`/`decree_id`。
4. **07 接口已对**：`received` 用 07 §1.5 的字段（含 `received_id, request_id, hop`），写入口 `PROP.deliver(envelope_id)`；幂等 `(signal_id, receiver_person_id, envelope_id)`；06/05 通过 `PROP.enqueue_signal(signal, channel_ref, due_tick)` 发请求；07 读 `Adoption` 用 `recipe_version`（=`recipe_version_id`），status 仅 adopted/abandoned；试用中间态在 06 `AdoptionTrial`，不要求 07 认新状态。若 07 要读试用证据，读 `AdoptionTrial` 即可。
5. **数值标定**：`r0=10`、`min_skill=25`、`DC15`、1–4 人日/1–5 自然日、3 有效工作日/次、改善≥10%、720 tick 采用周期及相关默认权重在 13 注册表标定；阈值符号不可互换。
6. **静态目录资源桥**：`needs_resource_link` 150 条（候选）而不是已联结；11 技能零挂载（G04–G10, F09, I02, A02, A04）需对应工作流补。`O0069` 的木材/陶土等材料与资源 ID 的换算、单位表由 12/03 与资源文档定；未解析的路线不编译、不假称可用。书著首著唯一性按 06 §2.2（每 `prototype_id` 首个有效成书提交，`(tick,event_id)` 全序），与物件规则分开。
