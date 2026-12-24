# 00 集成契约（冻结版 v1.0.2）

- 日期：2026-12-23
- 性质：lead 对 `docs/reviews/independent-review.md` 的逐项裁决。01–07 的修订必须服从本文件；有疑义时以本文件 + 被引用文档的接口条款为准。实现代码尚未开始。
- 记号：`T` 是规范整数 tick；`q` 是定点整数；`R(...)` 指唯一随机服务。本文中的数值都是首版默认，标定可改参数但不能绕开接口与不变量。

## A. 时基（关闭评审 #1、#15）

1. **唯一时基是 01 的整数小时**：`1 tick = 1 游戏小时`，24 tick/日，30 日/月 = 720 tick，90 日/季 = 2,160 tick，360 日/年 = 8,640 tick。`1 年=12 月`。日历仍全图统一。
2. 一切持久化时间、到期、冷却、租约、怀孕/病程、税期、评估间隔都是 `int64 tick`。文档可用“日/月/季”解释，但公式里的时间变量必须先写成 `×24 / ×720 / ×2160 / ×8640` 的整数 tick；所有除以 365 的“年率”统一改为除以 **360 游戏日**（年率→日率 `/360`，再按 24 tick 积分时必须显式声明积分步长）。
3. 04 的 `t` 仅为派生浮点日 `t = T / 24`，不得回写为时间字段；04 的 `tick` 就是规范整数 `T`。04 的半衰期先按日记，计算前乘 24 转为 tick；衰减更新只在被调用时以 tick 差计算。
4. 05 的季税 = 2,160 tick，月结 = 720 tick，年结 = 8,640 tick；合法性只做**月结（每 720 tick 一次）**或事件驱动，禁止 `t+1` 含糊写法。06 的每日增量在日界（`T%24==0`）结算，月槽每 720 tick，按 `(tick, org_id)` 稳定分槽；不得按真实年份开关。
5. 02 增加 `TimeUnit` 契约：字段全称 `*_tick`；持久层无浮点日/秒；读入时转换函数 `days_to_ticks(d)=ceil(d*24)`（时长为正时），概率/年率换算保持整数分子分母并记录舍入规则。BM 中的 30 日 = 720 tick。

## B. 唯一随机服务（关闭评审 #2）

1. 01 §4 的 `K = SHA-256(domain || seed || tick || actor_id || action_id || step_no || attempt_no || draw_tag)` 是**唯一**派生式（`domain` 16 字节 ASCII 域、整数固定小端、ID 规范编码、长度无歧义）。统一语义接口：
   `R(domain, tick, actor_id, action_id, step_no, attempt_no, draw_tag) -> u64`。
   种子隐式来自 `world.seed`；无第三个公式、无共享可变 RNG、无 `rng.random()`、无调用顺序流。
2. 文档里的 `H(seed,...)` 若保留只能写作上述元组的别名，并给出字段映射；不得新增参数或换拼接。每个模块列出 domain 与 draw_tag 白名单、每个字段的来源。至少：
   - 04：`decision`（actor_id=行动者，action_id=decision_key，step_no=0，attempt_no=0，draw_tag=`explore` 或 `gumbel|<template_id>|<instance_key>`）；`resolve`（action_id=action_instance_id，draw_tag=`outcome`）。
   - 05：domain `law` 或 `law.<purpose>`；actor_id=行为者；action_id=case/issue/action id；step_no=0；attempt_no；原 salt 放 draw_tag。禁止另立 salt 参数。
   - 06：domain `knowledge`；actor_id=行为者；action_id=tech_id/recipe_id/lesson_id 等；step_no=0；attempt_no=尝试号；draw_tag=`invent|trial|learn|copy|...`。
   - 07：domain `event`；actor_id=主体的稳定数值 ID（有序对的规范主体按 07 规则）；action_id=card_id；step_no=instance_seq；attempt_no=1；draw_tag=`<purpose>|<draw_no>`。原 `purpose/subject_key/card_id/instance_id/draw_no` 按此映射。排序哈希只能用 `domain="event-order"` 的只读调用。
   - 08：domain `worldgen`（程序化生成世界时使用；键见 08 §1）与 `weather`（逐日距平，键见 08）；C1 夹具可用正常值而不调用这两个域。
   - 09：domain `health`；`H_CONCEPTION/H_BIRTH/H_AGING` 作为内部 action_id，完整键与 draw_tag 见 09 §4.5；出生性别默认用固定 H64 规则（不占 health R）。
3. 期望值仍只能做离线校验/展示；**任何概率的规范结算都是逐行动者/逐单位的随机抽样**。共同 rand：从 `claim-order` 等 01 已有域调用，不是共享流。

## C. 全员状态与量纲（关闭评审 #5、#6）

1. **全员**（含所有活着轻量人）在 02 的 `persons` 里权威保存：`attributes_u8[24]`（3–18，顺序沿用 02）、`emotion_pack_u16[12]`（0–10000，顺序沿用 02/04）、`emotion_last_tick`、稀疏 `skills`。不得写“轻量只有最小字段、情绪/属性在账本外”。01 §3.1 的 LOD 描述必须改写为“细算缓存只多来源/文本/全关系展开与预取，不决定能不能算 24 属性/12 情绪”；`origin_key` 只可派生先天的隐因子/基线，不能派生动态情绪。
2. 情绪的**唯一规范刻度**是整数 `q∈[0,10000]`（02 容器）。04 内部计算用 `e=q/10000∈[0,1]`；UI/设计档的 0–100 仅为 `q/100` 显示。写入时 `q'=round_half_up(clip(e,0,1)*10000)`；同一 tick 同事务同步 `emotion_pack_u16` 与细算 `emotions` 行，二者不一致拒绝提交。`emotion_last_tick` 在 `T` 上衰减。能量化误差：±0.00005 强度。
3. **关系权威是 07 的 `Tie`**：`source,target,types[], weights{intimacy:0..100, affect:-100..100, trust:0..100, tension:0..100, favor:-100..100}, formal_refs, last_contact_tick, last_update_tick, revision, last_evidence_ids[]`。02 的 `relationships` 改成/投影成这个形状（可保留表名 `ties` 并删旧表，或明确 `relationships` 是只读投影；两者只留一种权威写入）。对称人际名义如婚姻/亲缘由来源模块在事务中写两条有向 `Tie` 并在 `formal_refs` 引用正式记录，不靠自动推导数值。非人际（所有权/角色）不用 `Tie`。07 对每人的 casual tie 可设 16–24 热边缓存，但 `formal_refs` 及正式义务永不因上限丢弃。
4. **声誉权威是 07**：四个维度固定命名 `recognition`（受众覆盖，`0..1` 语义）、`esteem`（0–100）、`trust`（0–100）、`infamy`（0–100）。`fame/prestige/notoriety` 是旧别名，不再当独立字段。02 的 `reputation_q` 改名为 `reputation_proj_q`（或保留名但明确只是投影），值为 `recognition_q=round(coverage*10000)`、`esteem_q=round(esteem*100)`、`trust_q=round(trust*100)`、`infamy_q=round(infamy*100)`，另带 `as_of_tick, scope_key, audience_key`；可由 07 的私人印象/报告重算，非第二真相。无印象是 `unknown`，不能填 0 后当均值。05 的“四维初值 50/100”改成“任何初值均为 07 的某默认 scope 的中性投影：trust/esteem=50（q=5000），infamy=0，recognition=0；具体由创立时的受众印象给”，不得写全局直接 +N。

## D. 物件创新的两阶段（关闭评审 #4）

1. **粗原型（rough prototype）**：相关技能（拟改工艺的主技能，如木槽看 L06 或 C01，陶槽看 H01）`grade ≥ 10`；`CheckResolver` d20+技能加值（`floor(grade/10)`）+属性+状态/情境，`DC=15`；普通成功即可得到 `RoughPrototype{proto_id, 粗糙实物, 缺陷清单, trial_record, author_ids[]}`（`ObjPrototype.status=prototype`，`RecipeVersion.status=draft` 可标 `rough=true`）。每次 1–4 实际人日（每个完整日 24 tick，日工时预算另由 10 定义），自然日 1–5。**粗原型只可供作者/同户在本地试用，不得进入可复制量产、市场教学或“稳定配方”**；可用性有缺陷，可能伤人并须记失败。
2. **验证配方（validated recipe）**：`min_skill=25`；每次试制 3 有效工作日/参与者；**≥2 次独立成功**、其中至少 1 次由另一名合格者按记录复现；相对基型/粗原型关键改善 `≥10%`（默认 `improvement_min=10`，可调），安全/功能/经济/可复制四项全过。通过后才生成 `RecipeVersion.status=validated`（可经组织采用后再 `stable`），允许抄录/教学/市场传播。失败扣料/工时但不返产物，不生成已验证配方。
3. 06 与 `docs/object-innovation-rules.md` 的阈值表、算例、BM-KNOW-12 按此两阶段拆开；所有“一次成功就 stable / 可复制”的表述删除。`improvement_min` 与 `DC` 分属不同阶段，不再互斥。

## E. 冻结 Integrated MVP-0 与阶段（关闭评审 #3、部分 #12）

1. **C0 内核**：整数时钟、日历钩子、未来事件桶、`step_world`、`R(...)`、一个测试动作、checkpoint/replay；不做完整生态。
2. **Integrated MVP-0 = C1**（唯一可称 MVP 的出口）：**1 个手编小河谷夹具（08 定义）、3 个近邻聚落、5,000 名轻量活人、≤64 细算缓存（可只预取 24）、8 个完整游戏年（T=0..69120，next_tick=69121）**；无 UI、无 LLM 必须能运行。内容只取闭合所需：10–20 个 ActionDef，采食/狩猎或捕捞其一、种植/收获其一、简单加工、进食/休息、基础伤病/营养/出生/死亡；家户法 + 一条简单成文规范和一次纠纷流程；一项物件创新路径（喂食槽粗原型→draft 试制记录，仅作者/同户本地试用；验证配方→采用→stable 属 C2，见 §I）与一项书/记录传播的最小样例。**不要求装载全部 567 技术/139 本书/六类组织/税役/公共工程。**
3. 05 的官府+行会三法域、税/徭役/公共工程/救济、六类组织和跨法域规则在 C1 只保留 data schema 及**一条**最小法例/纠纷；其余全列 **C2**（03 的完整市场/货币/贸易、06 的全知识闭环、07 的大规模传播/瘟疫也是 C2）。05 的 BM-LAW-1…15 标明 C1 或 C2。
4. 03 的 `ECO-MVP-0` 10–30 户、1–3 地块、7 日市场是**C1 的小夹具/子系统验收**，不是另一个 MVP 定义；数字可保留，但标题与文字改为“C1 生态子系统夹具”，并声明 Integrated MVP-0 的总体规模由本节冻结。03 的 `10k 户 ×100 年`、01 的 100k、07 的 N≥10,000 都是 **C3 压力目标**，不得作为 C1 验收门槛。
5. **BM 分级**：各工作流在每条 BM 的标题加 `（C0/C1/C2/C3）` 或给逐条表。C1 必须含 E2E-1（配水纠纷，见评审 §6.3 与 07/04/05 接口）；E2E-2（喂食槽→可复制工艺）整条归 C2（见 §I）；性能（01 BM-CORE-8、07 BM-EN-12、03 压测）改标 C3 profiling，数值为待测目标不是 C1 合格线。BM-EN-4 用 720 tick；BM-KNOW-12 按 D 拆为粗原型与验证两段。
6. **首著唯一性**（评审 A 未决，lead 默认裁定）：139 本名著原型采用 **`unique-first-authorship`**：每个 `prototype_id` 首个完成有效成书并提交的 `Blueprint` 取得 `first_authorship`；之后只能抄录、作注、修订/衍生作品（新 Blueprint 但 `origin_role != first`），不同地点可独立试写草稿但只有一个成为 canonical first。记录以 `(tick,event_id)` 全序打破同 tick 竞争。若将来要允许独立同名名著，改规则版本另测；本版不开放。
7. **LLM 与观察者**：C1 不依赖 LLM，不需要 UI。`WorldCommand{command_id,effective_tick,origin,payload}` 与视图只读边界保留为必须接口；LLM 输出只是 `derived/` 文本，不得写规范状态/改变骰子。C2 才交付完整事件卡 UI 与 LLM 文本；但新规格 11 必须给出 schema、校验回退、缓存与 BM。

## F. 接口归属与修补清单

1. **04 `collective_decide` 唯一聚合实现**，返回/写入完整的 05 `CollectiveDecision`（或 05 显式 adapter，但最终结构必须含 `decision_id, principal_ref, procedure_ref, request_id, opened_tick, closed_tick, outcome, eligible_options, execution_ref, decision_key, α_snapshot, quorum_met, evidence_ids`）。04 把 `outcome` 设为 `passed|rejected|invalid|tabled|no_op` 并返回；05 只校验和落表。05 的 `decree|sortition|mixed` 分别明示映射到 04 的授权代表/授权代表（或 keyed sortition 扩为 C2）/两阶段原语，并给最小算法；C1 只实现 `authorized_leader`/`weighted_majority`/`threshold`/`fallback`，其余 C2。集体域严格用 B 的 7 个实参：平票 `R("collective", closed_tick, org_id, issue_id, 0, 1, "tie-break|" + decision_key)`，抽签 `R("collective", closed_tick, org_id, issue_id, 0, 1, "sortition|" + str(phase_no) + "|" + str(seat_no) + "|" + decision_key)`；`decision_key` 放在有长度界限的 `draw_tag` 中，不增删 B 的形参。平票仍先走制度优先级。
2. **产权**：02 增 `right_holdings`、`rights_transitions`、`claim_records`（字段按 05 §2.5 的 `RightHolding`, `RightsTransition`, `ClaimRecord` 原样；`right_holdings` 为主 `legal_order_ref, holder_ref, object_kind, object_ref, right_kind∈{use,income,management,security,reversion}, scope_layer?, share_ppm?, valid_from_tick, valid_to_tick?, source_event_id, status`）。完整 owner 仍只在 `ObjectInstance.owner_ref`/`ResourceStock.owner_ref`/`plot_tenures(owner)` 的单槽，不另造第二 owner。`plot_tenures.role_kind='use_right'` 改走 `right_holdings(right_kind='use')`；`tenant/steward/claim/tax_jurisdiction` 保留为地块专用关系。02 的 `resource_stocks` 补上 05 要求的 `standing_stock_q/flow_state/ecological_state/regen_rate/depletion_state` 等扩展字段（或声明 05 子账同事务，但必须能被 05 的 BM-LAW-4/5/12 读取/校验）。05 所有“待 02 合并”表述删除，按此执行。
3. **05 的期望案件数（L408）**：改成“期望只用于离线校验/展示；规范事件按每人/每单位逐次键控抽样。若用计数近似须升级规则版本并重做等价性验收”。05 不得再出现 `LOD 聚合层用期望案件数` 的权威写法。05 的合法性公式、季税、`t+1` 等全改 tick（见 A）。
4. **CheckResolver（新 10）**：唯一技能检定入口：`total = d20 + floor((attr−10)/2) + floor(skill_grade/10) + status_mod + context_mod`（技能可指定，范围、默认均在其中；`attr_mod` 和 `skill_bonus` 统一定义，其他文档只调用不重复）；DC 阶梯 10/15/20/25；结果四档 `critical_success|success|failure|critical_failure` 的判定：天然 20 大成功、天然 1 大失败；其余按 `total−DC`（建议 ≥+5 大成功、0..4 成功、−1..−5 失败、≤−6 大失败，写死在 10 并供引用）；优势/劣势=2d20取高/低（键控两次抽）；对抗=双方 total 比高低，平手按稳定 ID 或规则。04/06/07/03 不得再自定技能加值。新 10 同时给 10–20 个 MVP ActionDef 模板（名称/主类别/技能/前置/材料/时长 tick/DC/产出/产出/失败），并读取 09 §3 的 canonical status registry/effect_profile（09 唯一拥有词条定义，含 severity 子档、duration 与 effect_profile；10 只做 `check_mods` 归一化，见 10 §1.6/§2），不另立状态词条。
5. **08 世界生成/地貌/气候**与 **09 健康/人口/生育/成长/死亡**：新 08 至少给确定性 seed 生成器、网格/地图元数据、海拔/坡度/地貌类型（河谷、冲积平原、阶地、丘陵、山地、高原、盆地、湿地、水域等）、气候带/降水/温度/季节、流域/汇水/河流、资源斑块（耕地、水、林、鱼、石、矿、盐等）与可通行距离；给 MVP 小河谷手编夹具（与 01/03 的 plot/resource 字段对接）以及生成 BM；生成与季节必须是 tick-based。新 09 至少给生命阶段/年龄阈值、birth_tick、受孕/妊娠、出生、儿童到成年、营养不足/伤病/恢复/死亡阈值、基础照料/治疗动作接口；canonical status registry（10 个 status_def，含 severity 子档与 effect_profile；10 只消费）；与 03 的 `NutritionShortfall`、07 的伤病卡/死亡原因、01 的出生/疾病/死亡钩子、02 的 `statuses` 对接。两者写 `docs/design-workstreams/08-world-generation.md`、`09-health-population.md`。
6. **RecipeCompiler / 单位**：新 12 文档 `12-recipe-compiler-and-units.md` 必须给 `unit_code` 登记（kg、g、m³、L、枚、人日、tick 等）、`material_label -> resource_id` 的候选裁定与 unresolved 处理、`CompileRecipe(tech_resource_inputs + object recipes + UnitRegistry) -> ExecutableRecipe{recipe_id, version, inputs[{resource_id|stock_kind, qty_min, qty_max, unit_code, role, substitute_group}], outputs/byproducts/loss, required_skills, tools/stations, duration_ticks, process_ref, valid_tech_ids}`；声明 03 `NormalizedRecipe` = 12 的编译输出，06 `RecipeVersion` 包裹同一数值（`recipe_version_id` 指向 `compiled_recipe_id`）；只对显式可选路线（默认 5–10 条 MVP 路线）做定量编译，其余标 `non_executable`，未译的 150 个 `needs_resource_link` 逐条登记 status（resolved/candidate/unresolved）；不许把候选说成已链接。`12` 还要规定库存扣减用 `qty_min/qty_max` 的哪个（建议实际 qty 落在区间，固定种子取定值；缺省=min）和损耗/产能守恒。
7. **11 LLM 表达与观察者介入**：新 `11-llm-and-observer.md` 给 `TextRequest{event_id,档案快照,提示版本,语言}`→JSON 白名单 schema（只允许 `text|labels|choices` 等派生字段，禁止预算/属性写回）、校验失败或超时回退静态模板、内容寻址缓存 key、模型/提示版本不参与规则状态哈希、LLM 关掉可跑；`ViewerSession` 与 `WorldCommand` 语义（允许的 command 种类、`effective_tick`、幂等、权限/代价/频率、观察只读与回放一致性；UI 状态机最小）。至少 2 条 BM：非法/超时 LLM 不改 world；观察者命令重放一致/观察不改史。
8. **13 校准与参数登记**（新 `13-calibration-and-registry.md`）：每人可登记 `{param_id, value, range, owner, status, affects, calibration_round}`；给出敏感性分析与试跑指标（情绪分布、生育/死亡率、技能增长、发现率、Gini、冲突率等）及未知参数优先级；把 design-state §4 待定 1–8 指派 owner/entry。性能标定放 C3，不承诺未测毫秒。
9. **06 跨流时序**：在 06 增加一张“03 产出/库存 → 04 选择 → 06 学习/发明/采用 → 07 传播 ReputationSignal → 05 组织采纳/法令 → 03 再产出”的时序表，列出 `ReputationSignal.received`, `action receipt`, `inventory posting`, `Adoption` 的**明确字段名**及写入口。06 的两套发明门槛（`r_s(T)` 与 `min_skill`）改为阶段阈值表：候选触发率用 `r_s/r0` 的发明概率；试制资格用 10/25 两阶段；消除歧义。06 的 `#invention` 伪代码改 `R("knowledge", ...)`，禁止 `rng.random()`。
10. **07 的 EV-SOC-001**：关系表“trust+2, tension−3…”改为 `evidence{type,sign,strength}`（或明确这些是 `Δw` 预设的算例），统一过 §3.3 的 `Δw=clip(κ_w s e_w habituation, ±Δmax)`；不得直接写权重。07 的 `BM-EN-4` 30 日=720 tick。07 的传播延迟/半衰期全部 tick 单位，月/年换算按 A。07 的声誉/关系与 02/05 用 C.4 命名口径；07 的 `fame/prestige/notoriety` 统一改名到 `recognition/esteem/trust/infamy`（旧名只作别名）。
11. **02/06 stale sweep**：删除“物件目录尚未产出/为空”的所有过时表述；用真实 `data/objects/*.jsonl` schema（`objects` 字段 `id,name,aliases,category,section,scope,kind,description,functions,materials,recipe_ids,process_ids,parameters,era,confidence,...` 以实际 JSON 为准）替换 `f/n/m/r/pr/par` 别名表，映射 `ObjectDef` 到 02；更新 BM-DATA-8 用真实 object id 重跑。02 同时更新 `relationships`→`Tie`、`reputation_q`→`reputation_proj_q`、`RightHolding` 等表。
12. **数据校验器**：`scripts/validate_objects_catalog.py` 改真只读默认（无写盘）；新增 `--report PATH`（可选写）和 `--no-report`，确保默认调用不改 `data/objects/validation_report.md`。新增独立只读 `scripts/validate_knowledge.py`（从 builder 抽验证逻辑，不写数据）覆盖 tech/book/skill 计数、ID 唯一、前置/链接 dingling、DAG、覆盖状态、零挂载技能列表、作者重名；加 `--report` 可选。`validate_resources.py` 保持只读默认。
13. **文档新鲜度**：每篇修订在文首加“集成修订 v1.0（2026-12-23）”，末尾列 `Closed review issues: #...`；改动后不新增未经证实的数字。

## G. 本轮分工（文件所有权）

| 修订者 | 唯一可写文件 |
|---|---|
| fix-core | `01-core-loop-and-scheduling.md` |
| fix-state | `02-state-data-model.md` |
| fix-eco | `03-ecology-production-consumption.md` |
| fix-decision | `04-decision-and-emotion.md` |
| fix-org | `05-organization-property-law.md` |
| fix-know | `06-knowledge-skill-innovation.md`, `../object-innovation-rules.md` |
| fix-events | `07-events-network-reputation.md` |
| fix-world | `08-world-generation.md`, `09-health-population.md` |
| fix-check | `10-check-resolver-and-actions.md` |
| fix-llm | `11-llm-and-observer.md` |
| fix-recipe | `12-recipe-compiler-and-units.md` |
| fix-calibration | `13-calibration-and-registry.md` |

各修订者不得改其他人的文件；跨文件冲突在回报里列出，由 lead 合并。不得修改 `docs/reviews/independent-review.md` 原报告（复评另写新文件）。

## H. Lead v1.0.1 收口裁定（2026-12-23）

01–13 已按 v1.0 集成修订；下列是最后一轮跨文件裁定的权威口径。A–G 仍然有效；凡各文档与本节冲突，以本节为准。

1. **时基/随机/全员状态/两阶段创新/MVP 不变**：唯一时基为 01 的整数小时（1 tick=1 游戏小时，360 日/年），唯一随机服务为 B 的七参 `R(...)`，唯一技能检定入口为 10，C1 仍只到 Integrated MVP-0。12、13 的独立口径均已并入，不再另设“待统一”。
2. **生态池枚举与 `regen_rate`**：`regen_rate INTEGER` 语义＝万分比/游戏年（300 表示 0.03/年；可负；0＝不可再生）；03 的 `g_year,p(T)` 由 `regen_rate/10000 × 13 季节/生态因子` 得到后再代入 logistic。`ecological_state ∈ {healthy, stressed, degraded, collapsed}`；`depletion_state ∈ {none, watch, overexploited, exhausted}`（02 枚举为准；08 初值 `healthy` / `none`，不得用 `intact`/`healthy` 充当 depletion 值）。`regen_rate` 是增长率参数，不是“整数单位/年”。
3. **R0018/R0019 共享林池**：只建一个 `stock_class='ecological_pool'` 主行，`resource_id='R0018'` 存 `B_wood`；`resource_patches.resource_ids=['R0018','R0019']` 说明同池两用途，不建第二份 stock 行。03 的“同一池只扣一次”不变。
4. **08 世界生成表的归属**：`world_maps/map_tiles/climate_zones/watersheds/river_reaches/water_nodes/resource_patches/plot_seeds/population_slots` 是 08 的 generation-stage 输入/中间结构（08 内为准），加载器消费后不要求 02 再存一套；持久态只用 02 的 `PlotState`/`resource_stocks`/`persons` 等权威表。`plots.geometry_ref` 采用 08 的 `grid:<world_id>:<W>x<H>:<tile_side_m>m:v1` 字符串。08 的“待 lead 合入 02”作废。
5. **细算情绪表名**：统一 `emotions`（02 原 `emotion_details` 全部改此名）；它只是细算附加层，`persons.emotion_pack_u16[12]` 仍是权威容器，同一 tick 同事务必须一致。
6. **检定/门槛**：10 v1.0.1 为唯一实现；所有模块只调 10 的 `CheckResolver.resolveDc`/语义入口，不自算加值。`ACT-MILL-GRAIN` 保留 `valid_tech_ids=["T0065"]`，10 的执行前置还须通过 12 的 valid_tech_ids gate（03 提供可用 T0065 时 C1 才可磨）；10 的 19 个模板不等于可执行，12 当前显式 executable 仍仅 5 条。06 验证段的“复现”使用 10 的同一检定：DC=15（不高于原创 DC15）、技能加值只算一次 `floor(grade/10)`；验证资格仍按 D.2（grade≥25、3 有效工作日、≥2 独立成功含≥1 他人复现、改善≥10%、四项全过）。
7. **06 的待定默认收口**：`script_equiv` 取推荐默认**启用**——`T0405` 等“纯书写系统”硬前置在运行时解释为“作者能读写任何一种成熟书写系统”；其他算术/几何/技术前置仍为硬前置。λ0、r_s、门槛、试验时长等是首版默认/试跑起点，由 13 登记和标定，不是冲突。著作署名/匿名、再著荣誉、多作者、禁书刑罚、跨技能迁移、批量等保持 06 文中所列默认（C1 不做迁移；匿名仅隐去公开展示；允许合著且 lead/第一执笔非空；禁书只留接口；批量只做 12 白名单），不再阻挡实现。
8. **05 的徭役口径**：每户每 2160 tick 的默认义务总计 **2 个成年成员日**；1 个成年成员日＝8 个有效劳动小时＝8 个有效工作 tick（03 默认日工时），可由 1 人干 2 日或 2 人各干 1 日履行；义务账记“有效劳动 tick 当量”，不是日历 tick 的等号。05 的共有股份留 C2；默认财产/继承/契约登记等保持 05 的默认建议。`CollectiveDecision` 13 字段、`R("collective", ...)` 映射按 F.1。
9. **11 观察者接口**：`Origin` 采用 11 的 `{kind:"observer"|"scenario", principal_id, grant_id}`；`command_log.payload_digest` 只对规范化 `payload` 取摘要（同 id 异摘要须比较 payload 摘要并保留首条 effective_tick/规范化 origin）；同 tick 命令按 `(effective_tick, command_id)` 全序。`ObserverPolicy` 属网关配置/授权层，不入 `WorldState`/规则哈希，manifest 只记其 digest。被拒/pending 的 tombstone 放 `ObserverIngress` 外置账本，不进规范状态；C1 不要求 UI/LLM，事件卡 `RESPOND_EVENT_CARD` handler 归 C2，未接时返回 `HANDLER_UNAVAILABLE`。
10. **13 收口**：`w08.worldgen` owner 归 08 工作流；`event.reputation.facts_estimate_m` 默认 m=64，扩大须预先声明且进同一 cache key（不得按查询/结果临时扩大）；`check.skill_bonus_candidates` 不采用，技能加值一律 `floor(grade/10)`；05 徭役按第 8 条。健康带阈值/死亡率等 09 未给的数值参数仍是 13 的待标定队列（不是接口冲突）；C1 用文档默认值并记 parameter_version，不宣称已标定。
11. **02 §10 收口**：05 三处冲突已由 fix-org 修订并复核（`net_flow_q` 可负、`scope_place_ref` 是 Ref|null、生效用 `effective_tick ≤ T`）；03 年率/单位按本节第 2 条；02 的细算情绪表名按第 5 条；12 的 unit_code/ExecutableRecipe 以 12 v1.0 为准；10 已定稿、09 已交付 10 条 status_defs 与健康动作；物件目录 260/配方 260/工艺 260 是实际数据，C1 不要求活体猪 ObjectDef（03 畜群子账）；C2+ 才做按份共有。§10 其余“待定”均为标定队列，不改 schema。
12. **验收边界**：以上是设计/契约收口，不是实现或实测；所有数值默认、BM（C0–C3）及性能阈值仍按 00 E/F 与 13 执行，C1 不等同于全量知识/组织/UI。

## I. Lead v1.0.2 裁定（2026-12-23，方案 B）：C1 的物件创新只到粗原型

本节修正 D/E 的**阶段归属**，不修改 D 的 10/25 两阶段规则本身；此前各工作流凡把验证配方、组织采用或 E2E-2 列入 C1 的，以本节为准。

1. **C1 保留**：O0069/R0069/P0069 喂食槽**粗原型**（`r0=10`、DC15、1–4 人日、`ObjPrototype.status=prototype`、`RecipeVersion.status=draft, rough=true`、仅作者/同户本地试用）；12 的 C1 可执行白名单仍是 5 条路线，其中粗试制用 `ACT-TRIAL-TROUGH-ROUGH`。C1 的物件创新验收只到 BM-KNOW-12a。
2. **整段移入 C2**：`min_skill=25` 的验证配方 → `ValidationRecord` / `RecipeVersion.status=validated` → 邻居或他人按记录复现与书面传播 → 组织 `AdoptionTrial` / `Adoption`（连续 720 tick 常规使用）→ `stable`，以及替代材料/变体和多组织扩散。BM-KNOW-12b、BM-KNOW-13a 归 C2；E2E-2（喂食槽到可复制工艺）整条归 C2。C1 **不要求**验证配方、采用周期、stable 或可复制量产，也不强制编译喂食槽的石槽/陶槽量产或验证路线；O0069 量产的 `needs_resource_link` unresolved 留 C2 逐条处理。
3. **不变**：D 的粗原型/验证阈值、10 的 CheckResolver 唯一入口、12 的 `ExecutableRecipe`/单位/白名单（仅 5 条 executable）、06 的 `R("knowledge",...)`、13 的参数与证据等级、首著唯一性及书/记录最小学写读传样例（BM-KNOW-05a/06a/07a 仍 C1）。验证/采用的结构与阈值仍在设计稿中定义，只是不进 C1 验收。
4. **同步位置**：01 §6.1/§6.2 与 E2E-2；06 §4.3 阶段注、§7、§8（BM 标题、C1/C2 表、数据装载、M-2/M-5、表注、一页记忆）；07 §7 总述与 §7.2；10 §4.3；`object-innovation-rules.md` §12；`design-state.md` §1.3/§4/§5。旧讨论与旧评审存档不回改；本次裁定记录于 `docs/discussions/round-16-c1-scope-ruling-b.md`。
