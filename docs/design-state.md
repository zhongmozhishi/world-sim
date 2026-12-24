# 世界模拟项目 · 设计现状（v1.0.2 · 集成修订）

- 更新：2026-12-23；对应集成契约 v1.0.2（2026-12-23，含 §I 方案 B）。**仍是设计，不是实现或实测。**
- 状态：知识基线、物件/资源基线、01–13 设计工作流和两轮独立评审已齐；首次评审 P0/P1 冲突已按 `00-integration-contract.md` 的 A–H 逐项收口；复评 v2 发现的两组健康接口缺口（09/10 状态词表、02 健康表）已补齐（见 v1.0.1 补记）。v1.0.2 方案 B（§I）：C1 物件创新只到喂食槽粗原型，验证→采用→stable 与 E2E-2 整条归 C2。C0 内核尚未编码。
- 权威顺序：本文件是摘要；具体接口以 [00 集成契约](design-workstreams/00-integration-contract.md) + 对应工作流为准。若摘要与它们冲突，以集成契约为准。
- 存档：[讨论索引](discussions/README.md)。评审原件 [independent-review.md](reviews/independent-review.md) 不改；复评 v2 见 [independent-review-v2.md](reviews/independent-review-v2.md)。

## 0. 目标与定位

- 可观察、可读史的文明沙盒：广阔、地貌丰富的地域中分布着禀赋各异的模拟人；禀赋影响行动与随机事件，事件又改变人的状态与命运，由此涌现历史。
- 基于个体的生成模型（ABM + 生成式界面），不是真实历史的预测模型。核心原则：个体异质、局部互动、随机性、可复现、可观察；不用单一「文明度」标量。
- 所有「固定数值」都是可标定的首版默认；可改参数，不能绕开接口、不变量与验收。

## 1. 集成契约（评审修复后的唯一口径）

### 1.1 时基、随机、状态

- **唯一时基**：整数小时 `1 tick = 1 游戏小时`；24 tick/日、720/月、2,160/季、8,640/年（360 日）；持久化时间一律 `*_tick`，无浮点日。
- **唯一随机**：七参 `R(domain,tick,actor_id,action_id,step_no,attempt_no,draw_tag)->u64`，由 SHA-256 加规范编码派生；**没有共享 RNG 或按调用顺序的流**。期望值只做离线校验/展示；规范结算必须是逐行动者/逐单位的随机抽样。最小核查见 01 §4、00 §B。
- **全员权威状态**：所有活着轻量人的 `persons` 就保存 `attributes_u8[24]`、`emotion_pack_u16[12]`（0–10000）、`emotion_last_tick` 与稀疏 `skills`。LOD 只决定高成本缓存、文本与展开，不决定 24 属性/12 情绪是否存在。情绪内部 `e=q/10000`，UI 的 0–100 只是显示。
- **关系**权威是 07 的 `Tie` 有向表（intimacy/affect/trust/tension/favor 五权重 + formal_refs）；**声誉**权威是 07 的四维 `recognition/esteem/trust/infamy`，02 的 `reputation_proj_q` 是带 `as_of_tick/scope/audience` 的投影；无印象为 `unknown`，不是 0。产权三表（`right_holdings/rights_transitions/claim_records`）在 02；ObjectInstance/ResourceStock/plot_tenures 仍是单槽 owner。

### 1.2 判定与创新门槛

- **唯一检定入口 CheckResolver（10）**：`total = d20 + floor((attr−10)/2) + floor(skill_grade/10) + status_mod + context_mod`；DC 阶梯 10/15/20/25；天然 20/1 大成功/大失败。04/06/07/03 只调用，不重复定义技能加值。
- **物件创新两阶段**：粗原型（技能 grade≥10、DC 15、1–4 人日、draft/仅供作者/同户试用、不得量产）→ 验证配方（grade≥25、3 有效工作日/次、≥2 次独立成功且≥1 他人复现、关键改善≥10%、安全/功能/经济/可复制四项通过）才 validated，可传播。C1 只验粗原型段，验证与采用归 C2（见 00 §I）。
- 06 的发明/试制/学习/抄写/采用统一用 `R("knowledge",...)`；`script_equiv` 默认启用（纯书写系统硬前置解释为「能读写任一成熟书写系统」）。06 的 `r_s`/`min_skill`/技能增长等是标定参数，不是未决接口冲突。

### 1.3 冻结范围：Integrated MVP-0 = C1

- **C0 内核**：整数时钟、日历钩子、未来事件桶、`step_world`、唯一随机、一个测试动作、checkpoint/replay；不含完整生态。
- **C1（唯一可称 MVP 的出口）**：1 个手编小河谷夹具（08）、3 个近邻聚落、5,000 名轻量活人、≤64 细算缓存、8 个完整游戏年（T=0..69120，next_tick=69121）。10–20 个 ActionDef；采食/狩猎或捕捞其一、种植/收获其一、简单加工、进食/休息、基础伤病/营养/出生/死亡；家户法 + 一条简单成文规范和一次纠纷；一条物件创新路径（喂食槽粗原型→draft 试制，仅作者/同户本地试用；验证配方→采用→stable 归 C2）+一项书/记录传播的最小样例。**无 UI、无 LLM 也必须能跑；不要求全量 567 技术/139 本书/六类组织/税役/公共工程。**
- **C2**：物件验证配方→组织采用（720 tick）→stable 与 E2E-2、完整市场/货币/贸易、全知识闭环、大规模传播/瘟疫、六类组织与官府行会税役公共工程、完整事件卡 UI 与 LLM 文本、抽签/混合两阶段等。**C3**：10k 户×100 年、100k 等压力与性能目标，不是 C1 合格线。
- **首著唯一性**：每个 `prototype_id` 采用 `unique-first-authorship`（首份有效 Blueprint 得 first_authorship；同 tick 以 `(tick,event_id)` 全序；之后只能抄录/作注/衍生）。C1 不依赖 LLM；LLM 只是 derived 文本，不能写规范状态/改骰子。
- **验收基准**：01–13 的 BM 已按 C0/C1/C2/C3 标级；C1 必含 E2E-1（配水纠纷→明天），物件创新只验 BM-KNOW-12a 粗原型段。E2E-2（喂食槽→可复制工艺）按方案 B 整条归 C2。它们仍是未来验收目标，尚未运行。

## 2. 个体模型（第 5–8 轮已定，仍有效；数据形状按 02 v1.0）

- **24 属性**（3–18，3d6，均值 10.5，调整值 `floor((值−10)/2)`）：身体 8（STR、CON、DEX、END、IMM、FER、APP、SEN）；心智 6（INT、MEM、WIS、FOC、CRE、LRN）；社会 10（CHA、ORAT、EMP、AGG、RISK、IND、SEL、REC、NER、OPN）。每个属性至少在一个判定/公式被消费。另加 1–3 个先天词条（天赋/缺陷，可后天增减）。
- **17 个隐因子**：体质与外观 build、stamina、immunity、fecundity、attractiveness；感官与认知 sensory、g、memory、creativity；气质 stability、extraversion、agreeableness、conscientiousness、approach；手眼 coordination、verbal、social cognition。属性由因子加载 + 发育噪声 + 环境/年龄修正生成；遗传的是因子倾向，不是 24 个表现值。加载矩阵与 h² 是待标定参数（13）。
- **遗传与祖源**：多祖源混合比例；不按肤色/人种给心智或人格属性设均值差。多基因加性性状、孟德尔抽样、突变（1e-5/位点/代量级）、显/隐性与多基因阈值病、自然选择/漂变/基因流。近亲婚配：家系记录 4–5 代或祖先 ID 集，`F_child=φ(父母)`（Wright 路径），近交提高隐性纯合风险、可致轻度近交衰退；社会禁婚/内婚规则属于文化，不等于遗传事实。参考表见 [遗传病与母婴传播](references/genetics-and-vertical-transmission.md)。
- **技能 88 项** = 基础素养 10（G01–G10）+ 行业技艺 78；技术—技能挂载、定义见 [skills.json](../data/knowledge/skills.json)。567 技术全部至少挂 1 技能；77 项有直接技术挂载，11 项（G04–G10、F09、I02、A02、A04）暂无直接节点，不硬凑。技能可练/可教/可观察产出，依赖工具、技术、知识；成长曲线与迁移为待标定参数。
- **人格/情绪/决策**：12 维情绪（喜怒哀惧爱恶惊羞愧傲妒焦虑），`q∈[0,10000]`，半衰期按 tick 衰减；情绪依评价维度产生，按情绪种类改变行动权重，不是只改一个总分；情绪不改客观能力。04 的主观期望效用、习惯、探索、有限理性与 `collective_decide` 是唯一政策/聚合实现。
- **后天状态**：年龄/生命阶段/怀孕哺乳；健康、伤病、营养、疲劳（状态词条+效果+时长，见 09/10）；技能等级/经验；知识文化；资产；关系；归属职位；声誉；情绪/意图；经历/作品。具体表名与字段只认 02/04/07/09/10。

## 3. 世界、生产与知识（01/03/05/06/07/08/09/10/11/12）

- **地理/气候（08）**：确定性 seed 生成网格/地图元数据、海拔/坡度/地貌（河谷、冲积平原、阶地、丘陵、山地、高原、盆地、湿地、水域）、气候带/降水/温度/季节、流域/汇水/河流/渡口、资源斑块与可通行距离；给出 C1 手编小河谷夹具。生成表是 generation-stage 输入；持久态只用 02 的 `PlotState/resource_stocks/persons` 等。
- **生态与生产（03）**：存量—流量、资源再生、退化、地块/水域条件、季节；`ecological_state ∈ {healthy,stressed,degraded,collapsed}`，`depletion_state ∈ {none,watch,overexploited,exhausted}`；`regen_rate` 是**万分比/游戏年**（300=0.03/年）；R0018/R0019 共享同一林池主 stock（R0018）。生产骨架为显式行动 + 计时 + 检定 + 配方；库存申领/提交/退回、损耗、产出与投入守恒。C1 只做最小生产闭环。
- **知识、技术、书籍、教育（06）**：知识载体 C = 个人 + 组织知识库（藏书/档案，记副本、真伪、保存、借阅/保密）；不是聚落自动共享。技术出现按能力与需求驱动：有前置、技能、工具、资源、需求/尝试才有概率；**历史年份只作难度先验，不是硬开关**。139 本真实历史书作「名著」原型，由世界中满足条件的个人（依托组织）持笔写成，不预绑史实作者；另有一般技术记录类书籍。书可抄写、印刷、买卖、赠送、被抢、被禁。首著唯一性见 §1.3。
- **历史基线（第 9 轮）**：567 技术—工具、139 书、88 技能；硬前置 868（技→技 770、技→书 36、书→书 62）+ 94 条书→技软知识链接。硬前置 DAG 无环（最长链 11），book_link 的年代警告 76、含软边环 253 不计错。详见 [knowledge-graph.md](knowledge-graph.md)；数据在 [data/knowledge](../data/knowledge)。**这是按规则的静态校验 PASS，不等于逐条史实核验。**
- **物件与资源**：156 条资源（567 条技术输入行 / 2860 条材料引用，覆盖 145/156 项资源），260 个基础物件（7 类：家居日用、服饰随身、农牧手工业、公共设施、交通军事、测量知识、艺术娱乐）、260 配方、260 工艺。567 个技术节点中，同名/别名物件覆盖 51、代表物部分覆盖 17、材料侧 8，其余为 238 个实体缺口与 253 个非实体（粗筛备忘，不等于已接通）。物件既定型制作，也允许满足技能/材料/需求者发明改进。资源—配方—库存通过 12 编译：`CompileRecipe(...) -> ExecutableRecipe`，单位表、`material_label→resource_id` 裁定、`qty_min/max`、损耗/守恒、版本 gate；未解析 150 条 `needs_resource_link` 逐条留 unresolved，不伪造。**当前 C1 显式可执行仅 5 条**：ACT-FORAGE、ACT-SOW-GRAIN、ACT-HARVEST-GRAIN、ACT-MILL-GRAIN（`valid_tech_ids=["T0065"]`）、ACT-TRIAL-TROUGH-ROUGH；其余对象/动作 non_executable。详见 [objects-catalog.md](objects-catalog.md)、[resources-baseline.md](resources-baseline.md)、[object-innovation-rules.md](object-innovation-rules.md)、12。
- **组织、产权、法律（05）**：六类组织（家户/家族、工坊/商号、行会、书院、寺院、官府）均有结构；组织有成员/角色/资源/知识库；产权权利束、所有权与占有、登记/主张/争议、法域/习俗/判例/成文法、执法闭环。C1 只用家户 + 一条成文规范 + 一次纠纷流程，其余 C2。集体决策 `collective_decide` 13 字段唯一实现；平票/抽签用 7 参 R（decision_key 置 draw_tag）。
- **事件、网络、声誉（07）**：事件卡不是每个日常行动都发；常规动作走速率/进度模型。事件卡含触发、曝光、检定、后果与后效（伤病/关系/财产/记忆），后效可链入未来事件；轻量/细算同一规则、逐人抽样，观察不改变历史。关系 `Tie`、声誉四维、传播与遗忘按 tick 半衰期；EV-SOC-001 等先例用证据 `Δw=clip(κ_w·s·e_w·habituation, ±Δmax)`，不直接写权重常量。
- **健康、人口与照料（09）**：生命阶段/年龄阈值、受孕/妊娠/出生/成长、营养/伤病/恢复/死亡阈值；**09 §3.2 的 10 个 canonical `status_def` 是唯一词表**，10 §2 只消费 09 的 `effect_profile/check_mods`（属性型 `check_tag` 与唯一 `strength`→STR 适配）；具体实例字段见 02 §4.19，`person_health/pregnancies/birth_records/health_events` 见 02 §4.20–4.23；按日界/周期用 `R("health",...)`。C1 只覆盖最小出生/伤病/营养/死亡。
- **LLM 与观察者（11）**：LLM = 演员 + 史官，仅 `derived/` 文本，JSON schema 白名单、失败/超时回退模板、内容寻址缓存；关掉 LLM 也能跑。观察者接口 `WorldCommand{command_id,effective_tick,origin,payload}`、只读视图、幂等和重放一致。C1 不要求 UI/LLM；C2 才交付完整事件卡 UI。
- **驯化（第 11 轮）**：首批 14 条驯化里程碑（小麦、绵羊、家猪、家牛、水稻、粟黍、玉米、家鸡、马铃薯、甘蔗、蚕、马、棉花、大豆）；只对被管理的种群建记录。五轴统一性状每项记 `{均值,变异,选择压力}`：yield、manageability、fecundity、growth_speed、hardiness。四阶段：野生 S0→受管理 S1→人工繁殖 S2→家养 S3；阶段门槛与 `Δμ=20·s·v` 等为演示/待标定参数。完整见 [domestication-rules.md](domestication-rules.md)。

## 4. 目前仍开放的只是「标定与实现」，不再是接口冲突

- `13-calibration-and-registry.md` 是参数登记/敏感性/试跑指标的唯一入口：遗传加载矩阵与 h²、词条频率/外显率、技能成长曲线与迁移、情绪半衰期/权重、生态 regeneration、生产定额、驯化阈值、健康带、死亡率、发现率等都要经试跑校准。C1 用文档默认值并记 `parameter_version`，不宣称已标定。
- 编码尚未开始（用户未要求实现）。下一步若获准：先做 C0 内核（整数时钟、随机、checkpoint/replay、一个测试动作），再做 C1 的 E2E-1（C1 不含 E2E-2；验证配方、采用与 E2E-2 属 C2），最后才扩 C2/C3。
- 复评用新文件，不改原评审；设计文档修改不回改旧轮存档。

## 5. 变更记录

- 第 5–11 轮见旧版记录（24 属性、d20/速率、17 隐因子、遗传与近亲、88 技能、知识基线、驯化）。第 12–14 轮：随机性改为「全员滚动、期望仅校验」；加入事件卡与行为全景；确定 260 物件/156 资源基线并做独立评审（3.0/5，有条件不通过）。
- **v1.0（集成修订，2026-12-23）**：按 `00-integration-contract.md` A–H 修复评审冲突——唯一小时时基；唯一七参随机；全员状态与情绪定点；两阶段创新；Integrated MVP-0=C1 冻结；Tie/声誉投影；产权三表；CheckResolver 唯一入口；对象创新规则；世界生成/健康新规格；LLM/观察者接口；单位与 RecipeCompiler；参数登记与校准；校验器只读化。13 个工作流（01–13）已集成修订，设计-state 升 v1.0。
- **v1.0.1（2026-12-23，复评 v2 收口）**：09 §3.2 的 10 个 canonical `status_def_id` 为唯一状态词表；10 §2 改为只读 09 的 `effect_profile/check_mods` 并统一 `CheckReceipt.status_terms`；02 §4.19 增 `resolution` 并新增 §4.20–4.23 `person_health/pregnancies/birth_records/health_events`（`WorldState.tables` 同步登记）；07 的旧伤病名归 09 别名；08/09 的“待 lead 合入”与 10 的过期句清掉。资源输入口径改为 567 条技术输入行 / 2860 条材料引用（145/156 资源被引）；修正过头的“全部收口”表述。第二次独立复评（v2）初次 3.9/5，指出两组 P1 与两处文案 P2；P1 与文案已修，**reviewer-v2 最终只读小复核通过 / 无阻塞（P0、P1 均无）**。
- **v1.0.2（2026-12-23，Lead 裁定 B，00 §I）**：C1 物件创新只到喂食槽粗原型（BM-KNOW-12a，`ObjPrototype.status=prototype`、`RecipeVersion.status=draft`、仅作者/同户本地试用）；验证配方（BM-KNOW-12b）、组织采用/stable（BM-KNOW-13a）与 E2E-2 整条移入 C2。同步 00 §I、01 §6/§7 E2E-2、06 §4.3/§7–§10、07 §7、10 §4.3、13 §3.5、`object-innovation-rules.md` §12 与本文件；12 的“C1 只跑 5 条 route + rough trial、验证生命周期归 C2”原文不变。两阶段阈值与机制、12 的 5 条 executable 不变；同时修正本文件把粗试制动作误写为 `ACT-TRIAL-ROUGH-PROTOTYPE` 的笔误（应为 `ACT-TRIAL-TROUGH-ROUGH`）。记录见 [round-16](discussions/round-16-c1-scope-ruling-b.md)。
