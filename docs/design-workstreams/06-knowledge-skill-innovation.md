# 06 知识、技能与创新闭环

> 集成修订 v1.0（2026-12-23）。本稿已按冻结的 `docs/design-workstreams/00-integration-contract.md` v1.0 对齐：唯一整数时钟 1 tick = 1 游戏小时（24 tick/日、720 tick/月、8640 tick/年）；随机只用 `R(domain, tick, actor_id, action_id, step_no, attempt_no, draw_tag)`；物件创新采用契约 D 的 10/25 两阶段；139 名著首著采用 `unique-first-authorship`；RecipeCompiler 归 12，CheckResolver 归 10。原文的阈值、随机与字段冲突已在下文消除。
>
> 设计工作流交付物（设计阶段，不含引擎代码）。输入：`docs/design-workstreams/00-integration-contract.md`、`docs/design-workstreams/` 中 01/02/03/04/05/07/10/12 各稿、`docs/knowledge-graph.md`、`docs/resources-baseline.md`、`docs/domestication-rules.md`、`data/knowledge/*`、`data/resources/tech_resource_inputs.jsonl`、`data/objects/*.jsonl`。本文所有数值都是可调草案默认；世界时间换算只按上面的固定时基，**不得用真实历史年份当开关**。
>
> Closed review issues: #1（tick 口径）、#2（06 旧全局可变 RNG/共享随机流，全部改走键控 R）、#3（06 MVP 全知识闭环按 E 降为 C2，C1 只留一条粗原型→验证路径；后经 Lead 方案 B 改为 C1 只到粗原型、验证/采用归 C2）、#4（`min_skill=25` 与 `r_s(T)` 两套门槛混淆）、#9（06 `RecipeVersion`/`NormalizedRecipe` 与 12 RecipeCompiler 对接）、#11（本流试制检定只引用 10 CheckResolver，不再自算技能加值）、#13（补跨流时序表与显式字段）、#16（清除目录缺口的旧说法与旧 `f/n/m/r/pr/par` 别名）、评审未决项（首著唯一性，已裁定 `unique-first-authorship`）。

> **阶段归属（Lead 2026-12-23 方案 B，[00 §I](00-integration-contract.md)）**：C1 物件创新只到喂食槽**粗原型**（BM-KNOW-12a，`ObjPrototype.status=prototype` + `RecipeVersion.status=draft`，仅作者/同户本地试用）；验证配方（BM-KNOW-12b）、组织采用/stable（BM-KNOW-13a）与 E2E-2 整条归 C2。下文 §4–§6 的两阶段/采用机制与阈值仍是规则定义，不变；只是验收阶段按此分配。

## 0. 边界与不变量

1. **载体两类**：个人（技能水平、技术理解、经验记忆）与组织（藏书、档案、技术记录、准入规则）。家户/家族、工坊/商号、行会、书院、寺院、官府都可做知识载体；聚落本身只是容器，除非设有组织或公库。
2. **组织会 ≠ 成员会**。组织拥有副本、档案、规则，不会自动把理解写进成员脑子；必须有人读、学、试做。个人脑子里的东西也不会因为入档就变成组织知识。
3. **静态数据是原型不是剧本**。567 技术、139 书是可能性与素材。年份只作先验因子，永远不触发事件。书上的史实作者不能预先绑定给任何世界人物。139 部名著要由世界里某个真实个体（可合著）真正写出来。
4. **硬前置是必要条件**：`requires` 中的每一条都必须被满足；前置只是「可能性的边界」，不是「到点必然出现」。软边 `knowledge_link` 是素材关联或研究议程，不设硬门槛。
5. **个体一致**：轻量人物不是另一套规则。轻量档只是底账的热缓存/投影；对同一决策使用同一公式。权威技能与 Knowledge 不因降格被截断，只有确实从未学过的技能才按 0，不为匿名人自动补技能。
6. **不做的事**：不重写 object-catalog；不重建已有技能/技术/书/资源表；情绪只改变选择倾向（是否练习、是否冒险），不直接乘进能力或熟练度增益。本文只写知识/技能/创新领域语义，不另建平行主账。
7. **时基**：`tick` 是 int64 游戏小时。一日 24 tick，日界 `T % 24 == 0`；一月 720 tick，月界 `T % 720 == 0`；一年 8640 tick（360 日）。后文的“日/月/年”都是换算后的自然语言单位，字段、区间、计时一律用 tick 或明确的 `日当量 = tick/24`。**06 的日增量只在日界结算；发明月槽只在 `T % 720 == 0` 的 (tick, org_id) 稳定分槽里结算；没有任何“到某历史年份解锁/触发”的代码路径。**
8. **随机唯一入口**：只用 `R("knowledge", tick, actor_id, action_id, step_no, attempt_no, draw_tag)`（契约 B）。06 不使用任何全局/共享可变 RNG 或时间种子，所有随机结果仅来自上面的键控 R；白名单与字段映射见 §3.5/§6。期望值只离线校验，不进规范结算。
9. **检定与编译的唯一来源**：技能检定只调用 10 的 `CheckResolver`；配方数值只在 12 的 `ExecutableRecipe`。06 不自定技能加值、不另定义 min_skill 公式、不重定义 `NormalizedRecipe` 字段。

用到的量：`T` 为技术，`B` 为书原型，`L` 为技能等级（0–100，数值上等于 `persons.skills[s].grade` 的连续读数），`u` 为懂一项技术的掌握度（0–100，落盘为 `Knowledge.mastery_q`），`Q` 为文档质量（0–100，落盘为 `Blueprint.quality_q`），`depth(T)` 为技术硬前置 DAG 的最长向上层数。`r_s(T) = min(75, 25 + 5×depth(T))` 仅用于**技术候选与个人掌握**；`r0 = 10` 是物件**粗原型**主技能门槛；`min_skill = 25` 只属于**验证配方**阶段。三者不可互相替代。

**与 02 状态底账的对应（不另建平行主账）**

- **技能**：权威仍是 02 的稀疏映射 `persons.skills[skill_id] = {grade:0–100, xp:int≥0}`。`grade` 是等级，`xp` 是朝下一级的练习点余数（到 `need(grade)` 升级并扣除门槛）。本文 `PersonSkillState` 指这条记录；建议为它追加两个扩展字段 `peak`（历史最高）与 `last_used_tick`（tick）。若未存扩展，缺省 `peak=grade`、`last_used_tick=acquired_tick`（再缺则取最早使用事件），不能凭空补经验。`teacher_id/source` 只作可选审计/叙事。
- **个人技术知识**：权威行是 02 的 `Knowledge`（`KNW…`，`subject_kind="tech"`, `subject_ref=T####`）：`mastery_q` 是公式的 `u`，`accuracy_q` 是正确程度，`confidence_q` 是本人确信程度，另有 `acquired_tick`、`last_used_tick`、`source_event_id`、`source_blueprint_ids`、`status`。`practical_ok` 与成功试制证据另存本文的 `TechPractice`；`can_do` 是联查 Knowledge + TechPractice + skills 算出的布尔值，不写第三份。
- **文档**：运行时任何可抄录作品（名著、技术手册/经验记录、新物件蓝图）统一是 02 的 `Blueprint`（`BP…`），用 `kind` 区分；物理的书/手稿/抄本/印本统一是 `ObjectInstance` 子类 `BookCopy`（`OBJ…`），owner/holder/location 继承物件行，不在知识表重复。`BlueprintDraft` 是蓝图完工前的流程状态；**技术文档**指 `kind ∈ {technical_record, recipe_manual}` 的 `Blueprint`。
- **上游接口**：01 负责把试验/写作/教学排进时间预算与月槽（月界 720 tick，按 `(tick, org_id)` 稳定分槽），06 只在被回调时结算；03 只消费技能与配方，不代发技能增长；04 的情绪只影响是否选择练习、试制、保密等，不进能力公式；07 提供传播信道与接收凭据，不允许“全球即时知道”。发明/写书是真实个体或团队的行为，不是组织槽自动点亮的科技。

---

## 1. 技能

### 1.1 技能的分类与现有数据

88 技能 = 10 项基础素养（G01–G10）+ 78 项行业技艺。G 类与部分通用技能无技术挂载（G04–G10、F09、I02、A02、A04 共 11 个），等级来自教学、练习与生活使用，不依赖技术。行业技能等级来自实际工种、师承、观察与文本。

每个 `PersonSkillState`（即 02 的 `persons.skills` 一行；`grade/xp` 是已有权威字段，`peak/last_used_tick` 是建议扩展）：

| 字段 | 类型 | 含义 |
|---|---|---|
| person_id / skill_id | string | 人物、88 技能之一 |
| grade | 0–100 | 熟练度等级，即公式里的 L；显示用整数 |
| xp | int，0 ≤ xp < need(grade) | 朝下一级推进的余数练习点；满 `need(grade)` 升级并扣除门槛 |
| peak | 0–100 | 历史最高（返训加速基准）；缺省为 grade，升格不补造 |
| last_used_tick | int64 tick | 最近一次「生用」（生产、试制、比赛、教学、认真练习）的时刻；宽限期与退化从它算起 |
| teacher_id / source | 可选 | 最近/当前主要教学来源（用于叙事，不是永久加成） |

**等级曲线**：达到下一级所需练习点 `need(L) = 10 + L`，从 0 到 100 共 5950 点。把一次累计的有效练习点 `P` 转成等级时按 `ΔL = P / (10+L)` 折算（离散实现用「累加到当前级门槛即升级、余数进位」的等价写法）。等级越高越难升，是天然减速，不再额外乘指数惩罚。

### 1.2 学习通道与日增量

一条通道的**日增量**（只在 `T % 24 == 0` 的日界用过去 24 tick 汇总结算；`h_eff` 为该日有效练习 tick 数，0–24；`days = h_eff/24`）：

```
P = days × participation × rate_channel × intensity × Apt × Health × (1 − L / U_eff)
ΔL = P / (10 + L)        当 L < U_eff；否则 0
```

实现时把有效练习点 `P` 直接累进 `xp`：`xp += P; while xp ≥ need(grade) { xp −= need(grade); grade += 1 }`，到 `U_eff` 封顶。连续写法就是上面的 `ΔL`。

- `days = h_eff / 24`：有效练习 tick 折成的日当量（不是 tick 本身）。`participation`：真正参加的比例（0–1，按日程/健康换算）。
- `intensity`：0.2–1.2，默认 0.8；糊弄式旁听取 0.3。
- `Apt`：`0.80 + 0.40 × q`，`q ∈ [0,1]` 取既有禀赋/因子中与该技能最相关项；先天特质标签再乘 0.85–1.15。不得用情绪替代。
- `Health`：健康 × 年龄因子，见表 1.3。重病时既学得少，也会掉得更快。
- `U_eff`：**有效学习上限**（见 1.4）；`L/U_eff` 是接近上限时的边际递减。
- **同一天同一技能只取当天实际使用的最强通道，不把多条通道叠加。** 一天多时段练习仍按总的有效次数计，但受 `intensity` 上限和日增益封顶约束。

| 通道 | `rate_channel` | 条件 | 该通道能带到的上限 |
|---|---:|---|---|
| 自练（刻意练习 / 本职工作反复做） | 1.0 | 有活可干或有可重复练习；占用时间、体力，某些需材料 | `U_practice = 60` |
| 观察模仿 | 0.4（只看不摸 0.15） | 可观察一位 `L_model ≥ 25` 的人或动物/物件的过程；能看到关键动作 | `min(40, L_model − 15)`，且只补到这一档 |
| 师承（学徒、带徒） | 1.5 | 师父 `L_t ≥ L + 5` 且愿意教；有工位和材料；师父带徒上限默认 5 人，超过 8 人时学习增益按 `8/n` 衰减 | `L_t − 3` |
| 识字 / 文本学习 | 1.2 | 自己 G01 达标（见下），有可读文本或老师；读的是相关技术记录/书 | 等于该文本 `U_book` |
| 学堂 / 书院课程 | 1.25 | 组织提供教师、教材、同学与学期；按课程计划出勤 | `max(教师 L) − 3` 与可用教材上限取大，另加 10% 同学切磋（不叠到师承上） |

**识字（G01）自身**：G01 < 20 时不能「看书涨别的技能」，只能由别人教认字或做抄写练习。G01 从 0 起用 `识字学习` 通道，rate 1.0；达到 20 才算能读粗浅文本，40 能读通顺手册，60 能读专业书并抄写，80+ 可校勘。G02 算术等基础素养同理：由生活记账、学堂或师承练习。G01 的遗忘宽限期比手艺长（见 1.5）。

**读文本如何涨技能与涨理解**（两者分开）：

- 阅读把 `u`（懂）提上来：每有效阅读日（24 有效阅读 tick）`Δu = 1.5 × (Q_eff/100) × (1 − u / U_book)` 点，`U_book = clamp(15, 95, 15 + 0.8×Q)`。`Q_eff` 用该副本校正后的质量（见 2.4–2.5）。
- 阅读也按 `rate=1.2` 给相关技能涨等级，但受 `U_book` 封顶，且**读书本身不置 `practical_ok`**。
- 师承/示范/做中学也涨 `u`：学徒每 720 tick（30 日）+2–4 点（教师 u 高则取上端）；公开示范后观察者 +5–15 点；自己成功发明/完成技术试制后，主发明者 `u ≥ 70`、参与成员 `u ≥ 55`，并置 `practical_ok=true`。
- `can_do(T)` 需同时：`u_T ≥ 60`、每个要求技能 `L ≥ r_s(T)`、至少一次成功的亲手试制/生产记录（`practical_ok`）。三者任一不再成立，`can_do` 即变 false；已学到的 L 与 u 并不因此清零，只是不够格被当作掌握者。
- `u` 自身也会钝化：4320 tick（180 日）不碰、不用、不教之后，每 720 tick（30 日）约掉 `0.05 + 0.30×u/100` 点；教学与应用算「用」。

### 1.3 天赋、健康、年龄、情绪

| 因素 | 对速度 | 对上限 | 说明 |
|---|---|---|---|
| 天赋/资质 q | `Apt = 0.8 + 0.4q`（×0.6–1.4） | `Δ_talent ∈ {−5, 0, +5}`（由先天特质决定） | 天赋高者学得快、摸得高；不替代练习 |
| 健康（疾病、伤、营养、疲劳） | `Health` 0.2–1.0；轻伤 ~0.8，重病 0.3–0.5，饿病 0.2 | 0（长期重病可令当前等级降低，上限不变） | 健康恢复后按 `peak` 返训 |
| 年龄 | ≤10：0.5；11–17：0.9；18–45：1.0；46–60：0.85；>60：0.65 | 不单独改 U | 50+ 且健康时可继续精进，只是慢；70+ 可选再降 |
| 情绪 | **不进任何公式** | 不进 | 只通过是否选这门事、是否坚持、是否冒险来间接影响 |
| 先天特质标签 | 可乘 0.85–1.15 | 可使 `Δ_talent` 变 ±5 | 稀有、固定，不随情绪漂移 |

### 1.4 上限 `U_eff`

```
U_eff = clamp(0, 100, max(U_practice, U_tool, U_book, U_teacher, U_obs) + Δ_talent)
```

- `U_practice = 60`：无师、无专用工具、无书，靠自练一般止步于 60。
- `U_tool`（能稳定用上的最好工具/装备）：无专用工具 55；通用工具 70；专用工具 85；精密装备/大型设施 95。工具必须「实际可得」而不只是会造。
- `U_book = 15 + 0.8×Q`（对 Q 校正后的副本；封顶 95），且读的人 G01 达到该书要求、语言相通。
- `U_teacher = L_teacher − 3`（师父必须高于当前 L 至少 5 才带得动；上限不因换师父而回退）。
- `U_obs = max(0, min(40, L_model − 15))`（只看只能学到能模仿的部分）。
- 高于当前 `U_eff` 的旧等级**保留可用**，只是不再上涨；等失去的教师/书/工具恢复，可继续向新上限走；若长期不用则按 1.5 退化。
- U 是上限不是硬截断：一次结算的增益不能越过它（写到 `L = min(U_eff, L + ΔL)`）。天赋 ±5 不能使 U_eff 超过 100。

### 1.5 遗忘与退化

- 宽限期（tick）：普适手艺/技艺 `grace = 90×24 = 2160 tick`；G01 识字与书写、G02 算术与统计 `grace = 720×24 = 17280 tick`。参加过生产、试制、教学、公开示范、认真练习，均把 `last_used_tick` 重置为当前 tick。
- 宽限期满且没有使用时，每 720 tick（30 日）：

```
ΔL = −(0.10 + 0.80 × L/100) × m_health × m_age × m_disuse
m_health = 1.0（健康）；2.0（重病、重伤恢复期、长期饥饿）
m_age    = 1.0（<60 岁）；1.25（≥60 岁）
m_disuse = 1.0（完全停用）；0.6（偶尔用但不计正式使用）
```

  下限 0，不出现负技能。L ≥ 80 的专家每月约掉 0.7–0.8 级；靠它吃饭的人通常一直在用，退化慢。
- 退化后 `peak` 不清零。重学直到回 `peak` 之前，`rate_channel` 乘 1.5；超过 peak 不再加速。`peak` 只在 L 创新高时更新。
- **暂时性状态**（醉、怒、恐惧、短期伤病）只体现在当日任务成功率/产能的既有修正，不写进 L；不要因为一场情绪就把永久技能打折。慢性病按 Health 影响增益与退化。
- 轻量人物退化用同一公式在 720 tick 的月结算里积分即可；升级/降级不补算、不重置 `last_used_tick`。

### 1.6 轻量人物如何存技能

- **权威底账不缩水**（对齐 02 §4.1）：`persons.skills`（稀疏 `{grade, xp}`）与 `Knowledge` / `TechPractice` 对所有人物都是权威字段，降格不丢、不改写、不重掷。轻量档只是底账的热缓存/投影，不为省内存改写历史。
- 轻量档可只把最常用的 **4 槽**放热缓存，固定宽度：`skill_id`、`grade`、`xp`、`last_used_tick`（可带 `peak`）。其余条目留在冷稀疏表。**被挤出热缓存不等于 0**；真正没学过的技能才按 0。可另存 `primary_skill_id`，保证主技能与 G01 识字（若已学）留在热缓存。
- 槽位规则：热缓存按 `grade` 从高到低（同分则近期使用优先）取 4 个。任何 `can_do`、试制、教学或传播判定若需要查看的技能不在热槽，必须查询冷稀疏表，不能用聚落汇总均值替代个人资格。均值只用于统计展示，不参与个人判定。
- **升格/降格**：同一 `person_id` 按底账恢复，不重掷、不重置 `last_used_tick`，不丢 `grade/xp/peak` 或 Knowledge/TechPractice。从未详算的人缺的扩展字段取缺省（`peak=grade`，`last_used_tick=acquired_tick` 或最早使用 tick；再缺则「未知来源」），不补造过去事件。缺成功试制证据就不能 `can_do`，更不能借升格免费试制。
- 轻量人物仍逐次键控抽样：每次学习/练习/发明/试制用 `R("knowledge", tick, actor_id, action_id, step_no, attempt_no, draw_tag)`；轻量层可把同一自然日内同技能的多个有效时段合并成一个日界结算，或把同一 720-tick 月内的候选尝试合并成一个等效试验批次，但必须使用相同公式与资格门槛，不得变成「必成」。月成功率 `p_month` 只能由公式离线积分/包络校验，不写回权威，不在月层重掷。

### 1.7 技能日结算伪代码

```
# 01 在每天日界调用一次：T % 24 == 0；本函数只读过去 24 tick 的 schedule，不自己抽随机
for person in active_people:
    used = set()                              # 今日已计入的技能
    for task in person.schedule.day_ending(T):   # 过去 24 tick 内有效任务
        for s, ch, h_eff, intensity in task.skill_gains:
            if s in used: continue
            used.add(s)
            st = person.skills[s]             # 02: {grade, xp, peak?, last_used_tick?}
            L = st.grade
            U = U_eff(person, s)              # 见 1.4；没有来源时为 60
            if L >= U: continue
            days = h_eff / 24                 # 日当量，不是 tick
            P = days * task.participation * CH_RATE[ch] * intensity
                * Apt(person, s) * Health(person) * (1 - L / U)
            P = min(P, 1.5 * days)            # 日封顶
            st.xp += P
            while st.grade < U and st.xp >= 10 + st.grade:
                st.xp -= 10 + st.grade
                st.grade += 1
            if st.grade >= U:
                st.grade = U
                st.xp = min(st.xp, need(U) - 1)
            st.peak = max(st.peak, st.grade)
            st.last_used_tick = T
    for s in person.skills.keys() - used:
        st = person.skills[s]
        if T - st.last_used_tick > grace_ticks[s]:   # 2160 / 17280 tick
            # 每个日界积一小段；满 720 tick 等价于原“每 30 天”一档
            dL = (0.10 + 0.80*st.grade/100) * m_health * m_age * m_disuse
            st.grade = max(0, st.grade - dL / 30)   # 30 个日积分 = 一个 720-tick 档
            if st.grade < st.peak: relearn = True   # 下轮增益 ×1.5 直至 peak
```

日封顶与 `1−L/U` 已足以防止一天从 0 变大师；同一天同一技能不叠通道。跨级时示例：L=20、U=60、师承 1.5、强度 0.8、A=1、H=1，30 天（720 tick）且全勤：`P=30×1.5×0.8×(1−20/60)=24`，`ΔL≈24/30=0.8` 级。

---

## 2. 知识：个人会、组织有、书与抄本

### 2.1 个人知道 vs 组织藏书 / 档案

| 载体 | 内容 | 如何产生 | 如何丢失 |
|---|---|---|---|
| 个人 `Knowledge`（02 权威行） | `mastery_q≈u`（懂多少）、`accuracy_q`、`confidence_q`、`last_used_tick`、`source_blueprint_ids`；个人 L/u | 师承、观察、读书、自己试制成功 | 遗忘、死亡；书被毁不影响其脑中 u |
| 个人 `TechPractice`（本文扩展） | `practical_ok`、`evidence_trial_ids[]`、`last_success_tick` | 亲手成功试制/生产 | 证据可审计；健康/记忆变差不会抹掉，但 `can_do` 会降 |
| 个人 `PersonSkillState`（02 skills 一行） | `grade`、`xp`、`peak`、`last_used_tick` | §1 | 退化、死亡 |
| 组织 `OrgKnowledge`（由物权/授权派生的视图与扩展） | 拥有的 `BookCopy`/`Blueprint` 权利、授权谁能借、采用清单、行会秘方等 | 购买、抄录、受赠、成员立档、原文成稿在组织 | 火灾水灾、禁令、失窃、组织解散；**不自动损失个人** |
| 组织 `AdoptionState` | 已采用/试用的技术、配套配方版本、使用者名单 | 成员带着新技术或文档在组织内落地（§3/§5） | 停产、成员流失、成本上升、制度废止 |
| 公共习俗/口传（可选） | 聚落内无需组织档案的公开技艺传习 | 公开示范、长辈带幼、节庆 | 人口流散、没人再做 |

`Personal` 与 `Organization` 之间只有三种动作：**入藏/入档**（作品、技术记录、口述被记下）、**借阅/查阅**、**学习/实践**。入藏不等于任何成员已掌握；领会上限 `U_book`，且仍要亲手成功试制才算 `can_do`。反过来，个人可以把脑子里的东西写成文稿、口述给抄手，或当场示范，这些才会变成组织条目。

组织知识受三类规则约束：`access_policy ∈ {open, members_only, secret, banned}`；`loan_policy`（可外借/只许馆内读/须担保）；`copy_policy`（任意抄、申请后可抄、严禁抄）。这些规则由组织内的掌权者/行会会议按既有制度修改；没有执行力的规则只是宣告，不自动生效。禁令的管辖范围同样只及于该组织/官府实际能执法的人。

### 2.2 139 部名著：作品、原型与副本

以 `Blueprint`（作品）为知识单元，`BookCopy`（副本）为物质单元：

- `Blueprint` 是内容身份：外名、作者、首著 tick、版本、质量、原型关系。139 部名著在静态表中只是 `BookPrototype`；世界里写出来之后才生成 `Blueprint`。副本不产生新 `Blueprint`（抄写带来的文本错误只降该副本质量）。
- 原型只是「可能性与题材」，**不预绑人物**：不能用 baseline 的 `author` 字段生成史实作者（如「李时珍」），也不能把 `year` 当写作开关。`prototype` 的 `title/field/summary/requires/linked_tech_ids` 可辅助生成写作动机与内容质量基准，但最终作者是当时的 `person_id`。
- 一位作者可合著：02 `Blueprint.author_person_ids[]` 非空；第一执笔可取 `author_person_ids[0]`。写书与首著归属都以实际完成的活人作者为准。可匿名的作品（如史诗）记 `anonymous_publish=true`（本文 content_meta），但内部仍有真实 `author_person_ids`，展示为「佚名」。
- 一个 `Blueprint` 初始只有 1 份原稿 `BookCopy`。抄写、印刷、赠送、售卖只增加 `BookCopy`；毁书只减少副本，不等于改写作者史或立即抹掉人的记忆。

#### 唯一首著裁定：`unique-first-authorship`（集成修订 v1.0，不再开放 `multi_origin`）

按契约 E.6 固定采用 **`unique-first-authorship`**。规则版本记入 `BlueprintMeta.canon_model = "unique-first-authorship"`；这是本版唯一合法值。

- **canonical first**：对每个 139 书原型 `prototype_id`（如 `B0001`），在所有真实完成的候选 `Blueprint` 中，按 `(tick, event_id)` 升序取第一个有效成书**提交事件**；其 `Blueprint` 得 `origin_role = "first"`，并写唯一一条
  `FirstAuthorship{prototype_id, blueprint_id, author_person_ids[], first_tick, first_event_id}`。
- **全序**：同一 tick 可能有多个成书提交；用 `(tick, event_id)` 全序，比较对象是成书提交事件（不是作者年龄、不是人名、不是作者 id 的 hash）。`event_id` 是 06 成书提交时由 01 事件账本分配的稳定事件号。胜负不重掷、不随机。
- **其余只能抄/注/修订**：第一个 canonical first 出现后，其他任何独立试写也不能成为 `origin`/`first`。它们可以是：新的 `BookCopy`（抄本，不产生新 Blueprint）、`commentary`（注疏）、`revision`（修订/再著本）、`adaptation`（改编）、`derived`（衍生作品），均是 `origin_role != "first"`；不得取得首著荣誉、不得更新 `FirstAuthorship`。
- **草稿可以多处并行**：不同地点可独立写 `BlueprintDraft`、都可推进工时；只有第一个有效成书提交（`(tick,event_id)` 最小）成为 canonical first。其余草稿完工时照常生成 `Blueprint`，按提交的 `origin_role` 记为非首著（若其与原型同题材则 `revision`/`commentary`/`derived`，不设置首著字段）。
- **失传后再写**：若原著及可读副本组织上断绝，后来者重写只能是 `origin_role = "reauthored"`（或 `revision`）的**非首著** `Blueprint`，`source_book_proto_id = B…`、`revision_of` 指向能解析的原稿；`FirstAuthorship` 保留原首著历史，不换人、不清空。重写质量按 §2.6 折减。`extinct` 是当前可用性投影，不是改写作者史。
- **指标**：`prototype` 的首著计 1；后续非首著不计 `new_first_author`，但可计 `new_work`/`copies`。数据里的史实作者字段仅用于 UI 显示「史实原型：某某」，不进入世界人物属性，不参与抽取。
- 旧稿的 `canon_model=unique_first`、`multi_origin`、`origin_role=origin`、`parallel first` 等表述全部作废；迁移时 `origin → first`、`reauthored → reauthored`（非首著）。与 07 的荣誉接口：首著可产生 `ReputationSignal{dimension:"esteem", cause_ref:event_id}`，但 `FirstAuthorship` 的唯一性由 06 判定，07 只传播已发生的事实，不能改写首著归属。

### 2.3 名著怎样由真实个体写出来

写书是一个多项分配、可中断的工程，不是判定「够年份就出版」。

**资格 / 门槛**（全部为默认草案）：

- 活着的成年人；`G01 识字与书写 ≥ 40`（名著默认；最低一般作品 20），并掌握该文本所用的文字/书写系统（`known_scripts` 包含之；见下「书写系统槽位」）。
- `A04 文学与写作 ≥ 55`（文学类）/ `≥ 30`（非文学类，若口述由他人整理，则记录者另需达标）。理论、农书、医书还要有相关技艺：既有的技能至少达到 `r_s(B)`（默认对书要求取所链技术技能门槛的中位或显式指定）。**这只约束写书资格，不约束 §4 的粗原型试制。**
- **硬前置内容可得**：`requires` 里的每本书，作者必须要么读过可读副本、要么能从另一位掌握者听讲获得内容；每个被硬要求的 T，须有 `u_T ≥ 60` 的作者或合著者/口述者。不能凭「我猜」越过硬前置。
- 软链接 `linked_tech_ids` **不要求作者已会每一项**：已会的可如实记录，未会的可作为「设想/议程」写进书里，给那些技术的 `agenda_credit` 加成（§3.3）。这样未发生的技术也可被书「提出」。
- 素材与经验：至少 1 项一手经验/长期观察/实地材料。`source_refs[]` 存来源：读过的副本、口述者、自己的实践记录。无来源的写作过不了质量校验。
- **时间**：写作占用日程。有效写作日按 `effort_units × 30 / pace` 计：`effort_units` 默认按原型分类：诗/短篇 1、史书/大成之作 18、论著/科技书 6–12、类书/大典 30–40；每 30 个有效写作日（= 720 有效写作 tick，写作工时预算由 01 的日程给出）写 1 单位。`pace` 默认 0.25–1.0（受健康、战乱、旅行、家务等影响），可中断；停工 > 4320 tick（180 日）且无妥善保存时草稿退化或散失。写作进度只在日界 `T%24==0` 汇总。
- **书写材料/工具**：一个写作批次（`WRI`）= 一份写材单元 + 书写工具；纸质书写系统用 `R0123 纸` 与 `R0124 墨/印刷油墨`（量先以 1 写材单元/稿单位占位，具体单位由 12 的 `unit_code` 裁定）；未明确对应时使用抽象的「写材」槽位，按该世界实际已发明书写载体绑定，不强制本世界必须用纸。无写材、无书写工具、无光/无地点，写作不成。
- **机遇**：合格只是必要条件，不是自动开写。需要有动机与机会：声望/信念/受委托/有赞助人/有原稿可抄/有学生请求/要传授后人等。由 04 既定个体决策模型选项目；默认不再设任何「每季 p_start」独立骰，只有真正排上写作工时、备齐材料才开始推进。
- 「不预绑但也别硬等」：生成新世界时可在人物生成里用「原型作者画像」给出该领域能力/兴趣偏置，而不是直接指定某同名人物必须存在。

**书写系统槽位（Lead v1.0.1 已裁定：启用 `script_equiv`）**：硬边里有 22 本书要求 `T0405 楔形文字`、7 本要求几何学、3 本算术等。按 00-H 的裁定，`script_equiv` 启用：`T0405` 及其他纯书写系统类前置，在运行时解释为「世上存在一种足够成熟、作者能读写的书写系统」，由 `era/region` 的已发明文字系统候补。其他如几何、算术、蒸汽机等知识前置仍按硬前置。

**成书结算**（在一个 `BlueprintDraft` 上逐日/逐月推进）：

1. 完成最后一单位时检查：作者或合著者仍活着；资格与材料满足；来源齐；中断损失已承受。通过则生成 `Blueprint`，`created_tick = T`（成书完成 tick），作者为 `author_ids`，首稿 `BookCopy` 归作者或其赞助组织，质量 Q 按 2.4 的维度由作者在该书上的理解/经验/文笔/修订给出（名著可另给 `insight` 项；`Q` 对 `U_book` 的换算不变）。
2. **首著登记**：`KN.complete_book(draft_id)` 在同一个事务里写 `Blueprint` 与成书提交事件 `event_id`；查 `FirstAuthorship[prototype_id]`：无则插入并把该 BP 的 `origin_role` 写 `first`；已有则本 BP 只能写非首著角色（`commentary|revision|adaptation|derived|reauthored`）。同 tick 以 `(tick,event_id)` 全序串行化；重放同一 event_id 幂等。**其他任何入口不得写 `FirstAuthorship`。**
3. 结算荣誉：作者因首著获得声望（`esteem`/`recognition` 由 07 按实际传播接受），其所在组织/赞助人获声誉；同主题后来者若为抄/注/改编，不得首著荣誉。06 只产生待投递的 `ReputationSignal`（§6.1 时序），不直接写 07 的声誉数值。
4. 后续修订生成新版本 `edition+1`，新版本是一个新副本且有修订质量（见 2.4）；旧版旧副本仍在，不自动消失。修订/再著若产生新 `Blueprint`，其 `revision_of` 指向旧版，`origin_role != first`。
5. 写完并不等于传播：需抄写、印刷、售卖、借阅、讲读或示范（§2.5、§5）。未抄的孤稿只算 1 本。

**没有自动创作**：年份更改、季节推进、地区 id 生成，都不改变 `Blueprint`/`BlueprintDraft` 数量。`B.year` 只进入写作难度的先验：`era_book = 0.2 + 0.8×exp((current_year−B.year)/300)`（早写困难但不为 0），晚写上限 1.2；`current_year` 只由世界 tick 派生（`current_year = floor(T/8640)`，若世界未设纪元起点则 Δ 取 0）。它不改变硬资格，也不是开关。与 §3.3 的 `era` 同一类函数。


### 2.4 通用技术手册 / 经验记录：质量与内容

通用技术手册/经验记录 = 02 的 `Blueprint(kind=technical_record|recipe_manual)`，是世界里的经验文档，不限于 139 部名著。作者资格：对该技术有 `u ≥ 70`、相关技能 `L ≥ 60`、G01 ≥ 20、有至少一次亲手成功记录；可写 1–3 门技术（越多越泛，质量下降），写自己实际做过的才能进 `u` 项。蓝图与文档共用 02 的 `author_person_ids[]`、`covers_tech_ids[]`、`quality_q/accuracy_q/completeness_q`，细项放 `content_meta`。

**内容清单（缺项扣完备性）**：

| 区块 | 权重 | 具体记录 |
|---|---:|---|
| 工序步骤 | 0.25 | 顺序、等待、可并行的分支 |
| 材料与工具 | 0.15 | 材料类别、工具、工位 |
| 关键参数 | 0.20 | 配比、温/时、尺寸、力度、次数、「看火候/听声」的判据 |
| 故障判别与返工 | 0.20 | 失败征状、原因、补救/报废 |
| 替代资源与安全 | 0.10 | 可用替代、禁用物、危险与防护 |
| 验证方法 | 0.10 | 怎样检验成品合格、抽查标准 |

**质量维度**（各 0–100）：

- `c` 正确性：作者 `u_avg`、一手成功试验的支撑、他人校订共同决定（默认 `c = 0.6×u_avg + 0.25×成功验证分 + 0.15×校订分`；成功验证分：无=30，一次=55，多次可复现=80–95；校订分：未校=0，一人校=100）。
- `k` 完备性：`100 × Σ(区块权重 × 该区块覆盖度)`（覆盖度 0–1）。
- `l` 清晰度：`0.5×A04 相关写作 + 0.3×G01 + 0.2×结构分`（步骤序号、别名、可查目录）。
- `d` 参数/细节可信：来自「实际做过并记录参数」的分数；无一手经验则 ≤40。

`Q = 0.35 c + 0.30 k + 0.15 l + 0.20 d`（0–100，四舍五入）。落盘：02 `accuracy_q=c`、`completeness_q=k`、`quality_q=Q`；`l,d,c,k` 与权重留在 `Blueprint.content_meta.quality_breakdown`。**Q ≥ 45 才可计入组织的「技术文档化」**；Q < 30 视为不可靠，读书可能误导（`u` 上限低、`U_book` 低）。`U_book = 15 + 0.8 min(Q,95)`；手工抄本用副本校正后的 `Q_eff`。一次核实修订使 `c/k` 按校订结果提高，上限 95；修订新建 `Blueprint`（`revision_of` 指旧版）或按 02 的版本策略处理，不能原地覆盖旧 BP。

> 目的：手册不必像名著一样完整好懂。一个木匠对徒弟口述、写下自己步骤的小册子，Q 可能在 45–60；文豪无实操写得再美也过不了 `practical_ok`。这就是「实践是根，文档能放大」。

### 2.5 抄写、印刷、流通、阅读

**抄写（产生副本，不产生新作品）**

- 前置：有可用的母本 `copied_from_object_id`（对应物理 `BookCopy`，condition ≥ 30，字迹能认）；抄手有该文字的 `G01 ≥ 20`（专业副本建议 ≥ 40）；有写材与工具；抄写时间默认 `720 × 文本 units / 抄手 pace` tick（即 `30 × units / pace` 个有效写作日，每日 24 tick），抄手同时段不能另干满活。抄写进度在日界 `T%24==0` 汇总。单位 `units` 对齐 02/12 的文本单位定义（`unit_code` 以 12 v1.0 的 `UnitRegistry` 为准）。
- 每完成一次手工抄写，新增 1 条 `BookCopy`（`object_id=OBJ…`）记录 `blueprint_id`、`copied_from_object_id`、`copied_by_person_id`、`copy_kind=manuscript`、`fidelity_q`、`completeness_q`；`copied_tick` 可写入对象历史。副本集合由 `BookCopy.blueprint_id` 查询，`copies += 1` 只是计数。**`Blueprint` 数不变。** 母本不会因抄一次而消失，但每次借出抄写都会增加 condition 磨损（默认 −1–2/次；破损超过阈值会令后续抄本错误率上升）。
- 保真度：`fidelity = clamp(0.55, 1.0, 1.0 − 0.05 − 0.25×(1−G01_s/100) − 0.10×haste − 0.15×parent_low_condition)`（默认正常速度、G01=60、好母本 ≈ 0.9–0.97）。质量复核抽样使用 `R("knowledge", tick, 抄手 person_id, blueprint_id, 0, n, "copy")` 映射为有界噪声 `noise = (u−0.5)×0.06`（u∈[0,1)），只微调 `fidelity`，不改变保真度主干，不重掷是否完成。新副本正确性 `c' = c × clamp(0.55,1,fidelity+noise)`，其他维度继承母本，再算 `Q_eff`。逐代抄写可使 `Q_eff` 累降；有能力的校勘比对多个抄本可恢复部分 c（花时间，需对照本）。抄写完成本身是确定事件，不靠骰子。
- 抄本可再次抄写。丢失母本后，副本仍是独立存在的；所有权可转移。

**印刷（可选的规模放大）**

- 需有活字印刷 T0008 或雕版 T0428 等相应技术与工坊、技工、油墨纸料、模具/版材；每版制作一次（`edition_batch`），可印 `run_size` 份。印版保存则可再印；版毁则需重制。默认印本每份成本显著低于手抄、保真度更高（同版无累积笔误）；不改公式结构：每份是 `BookCopy`，不增加 `Blueprint`。只有具备技术、组织和市场时才发生，不是必然。印刷换算：一个 `edition_batch` 占用 01 的时段以 tick 计（1 有效工作日 = 24 tick），成本经 03 的 `InventoryPosting` 记账。
- 印刷不自动带来识字或阅读；读印本仍按 §1.2 增加 `u/L`，仍需实操才 `practical_ok`。

**流通与阅读**

- 副本状态：`stored`（在某处）、`on_loan`（借出）、`hidden`（藏起来避免禁令）、`lost`（下落不明）、`destroyed`（毁）。转移渠道：借阅、买卖、赠送、掠夺、抄书入馆、迁徙携带。
- 访问规则由 `holder`（人/组织）决定。私下借读、书市购买、书院借阅、官员征用、战利品。`holder` 或 `access_policy` 可限制谁读；书不是全球公共物品。
- 阅读要：认字的 G01 达标、懂所用文字、副本可读（condition>0）、时间与光线。读时并非消耗内容；书可被多人先后读。读者获得 `u` 与受 `U_book` 限制的 L，**不自动掌握**。禁书状态下读者可能被治罪/没收（按执法强度）。
- 读书时间可折算成有效阅读日（24 有效阅读 tick = 1 日当量），按 §1.2 的 `Δu` 与 `rate_read`。读者可把读到的内容记住；即使后来副本被烧，只要人活着，仍能口述、重写（见 2.6）。
- **读者接触抽签**：每份可读副本的潜在读者名单由接触渠道（借阅、书市、书院等）生成；对名单中每人按 §5.1 的 `read` 抽签决定是否实际阅读，同一人同一副本第 n 次接触用 `attempt_no=n`。抽中才结算上面的 `Δu/ΔL`。没有可用副本、没时间或读不懂，就没有这次机会。

### 2.6 禁令、焚毁、失散与重写

- **禁令**：有管辖权的组织（官府/行会/寺院/书院）对 `blueprint_id`、作者、或某类知识宣布 `banned`，写明 `jurisdiction`（聚落/区域/组织领地）、`enforcement ∈ [0,1]`、`start_tick`、罚则。效果：辖内持有者被搜/被迫交出/隐藏；抄写与阅读有被查风险；在辖区外的副本与该组织之外的人**不受影响**。禁令不自动消灭知识：持有者仍记得 `u`，可能把它带出辖区。执行由既有执法/搜查系统按强度触发事件，不是宣布即全灭。
- **非故意损毁**：火灾、水浸、霉蛀、虫鼠、战争抢掠、搬家散失。副本有 `condition` 0–100：每 8640 tick（12 个月 = 360 日）自然降 1–3 点（环境差则更高）；水/火/战乱事件按范围扣 condition 或直接 destroyed；剩 0 即毁。组织档案遇灾也按副本逐条算，不做「一个组织灰飞烟灭知识全没」的全域清空（除非事件声明全毁）。母本被毁不溯及既往抄本。
- **失散**：副本下落不明 → `lost`。可能后来在旧仓库、远乡、私人手中重新出现；失散本身不算毁掉，只算不可及。
- **重写（recompose）**：原稿/所有副本都丢失，但某个活人过去读过且仍记得。阅读记忆另存 `ReadMemory{reader_person_id, blueprint_id, comprehension, encoded_tick, decay,...}`（可并入 `TechPractice` 的阅读证据，并不写回 `Knowledge` 的技术行）；知道内容与本人 `u` 都要达标。该人可以重写：要有写作时间、写材与工具；在没有原书对照时，新写本质量 `Q_new = Q_original × (0.7–0.9)`（依记忆人物 u 与遗忘程度），且 `content_meta.recomposed_from_memory=true`。这生成一个**新副本或再著本**（再著本用 `Blueprint` + `origin_role`，只是誊写则新 `BookCopy`），不恢复原版权威；原首著记录保留。
- 若没有副本、也没有任何读过的人 → `Blueprint` 进入 `extinct`（可查历史）；该原型的知识断绝。以后再写是再著本（`linked_prototype`）或新作品，不是复活原稿，也不改 `FirstAuthorship`。
- 组织解散：副本由继承者/成员/战利品分配，按所有权去处落；没人认领则按失散或毁损概率。不是全部凭空消失。
- 焚书/禁书是政治与知识传播的事件，不是「重置科技树」；只会移除物质副本与部分读者接触机会。

### 2.7 写作/抄写/阅读小结

```
start_draft:  资格(作者,G01,A04,前置可得,来源) ∧ 有动机 ∧ 排上写作时间 ∧ 有写材 → BlueprintDraft
advance:  progress += 有效写作日 / 30 × pace        # 每单位需 30 有效写作日（720 有效写作 tick），仅日界结算
complete: 全部条件仍成立 → Blueprint + BookCopy(original) + 首著/非首著裁定 + 作者荣誉信号
copy:     母本可用 ∧ 抄手识字 ∧ 写材工具时间（720×units/pace tick）→ BookCopy(+1)，fidelity 见 2.5
print:    印刷技术/工坊/版材/油墨 ∧ 市场 → 每版 N 份 BookCopy；Blueprint 数不变
read:     识字(G01) ∧ 语言/文字相符 ∧ 有可读副本 ∧ 时间 ∧ read 抽中 → 读者 u ↑ (≤U_book)，L ↑ (≤U_book)
ban:      authority 发布 + 辖区 + 执法强度 → 辖内副本/读者承担风险；辖区外不变
destroy:  condition→0 或事件 → destroyed；有人读过可重写；无人可读且无副本 → extinct
```

---

## 3. 技术状态机

### 3.1 两种记录：里程碑与当前条件

技术不是单一线性状态：一个技术可以曾经被采用、后来失传。为避免语义混淆，用**历史最高里程碑 `ever_stage`**（0–5，只升不降）加**当前条件**：

- `ever_stage`：S0 潜在 / S1 已发明 / S2 个人掌握 / S3 组织文档化 / S4 示范 / S5 被采用（历史最高，只升不降）。
- `live`：当前至少有一名 `can_do` 的活人，或至少一个组织持有可用的技术记录；两者都无且曾发明 → `lost=true`，看板当前状态记 **S6 失传**。`adopted_orgs` 只计当前仍采用的组织。
- 状态展示规则：`lost` → S6；否则显示 `ever_stage` 加当前 `holders/can_do/documented/adopted` 的数量。看板可显示「曾到 S5，现已失传」。
- S 里程碑全部由事实判定并写入 02 事件账本（`event_id`）；没有任何按 tick 的“自动升阶”。

里程碑的定义与进入条件（`current` 表示要求当前成立；S1–S5 只做历史判定一次）：

| 里程碑 | 名称 | 进入条件 | 退出/回退 |
|---|---|---|---|
| S0 | 潜在 | 世界内从未成功发明过 T（`ever_invented=false`） | 不会自动退出；首次发明 → S1 |
| S1 | 有人发明 | 至少 1 条 `Invention` 记录 `success=true`；有可复现的样机/首次成功实操；`first_invention_id` 首次写入 | 不撤销；失传也不删发明史 |
| S2 | 个人掌握 | 存在活人满足 `can_do(T)`：`u_T≥60`、所有要求技能 `L≥r_s(T)`、`practical_ok=true` | 该人可失去 can_do（遗忘/死亡）；里程碑不回退，但 `live` 可能转 false |
| S3 | 组织文档化 | 至少 1 个组织持有一份**可用** `技术文档`：覆盖 T、算得 `Q_eff≥45`、副本 condition≥30、组织内有识字成员能查阅；入藏成立（入藏是 `InventoryPosting`/资产转移回执，不是知识自动扩散） | 文档毁损/组织散失可令当前无可用文档，但高水位留痕 |
| S4 | 示范 | 有 `Demonstration` 记录：至少 1 名当前 can_do 的人在非学徒者面前公开做出示范（持续上工、允许观察），≥2 名观察者实际获得 `Δu>0` 或 `ΔL>0` | 历史事件，不撤销；其记忆可能后来忘却 |
| S5 | 被采用 | 有组织 `Adoption`（06 写，05/07 只读）：该组织在完成一次成功的试用后，连续至少 1 个完整生产周期常规使用 T（并在场）；连续成功、非一次性展示 | 可停产放弃；里程碑不回退，`adopted_orgs` 移除 |
| S6 | 失传（当前条件） | 曾发明，但当前无 `can_do` 活人，且无任何可用的组织技术记录（读者/保存者也没了） | 再发现 → 新 S1 记录（不删首次）；S6 解除 |

**不要求严格顺序**：S2 可直接到 S5（无书的师徒示范后直接采用）；S3→S4 也可（有手册但没人做过；后来才示范）。S4 不是 S3 的必经条件，S3 也非 S4 必经。任何存活阶段可进入 S6。`ever_stage = max(已达成里程碑)`。

### 3.2 采用、传播、失传与再发现

- **采用**是你情我愿的**组织级**动作，不是知识自动扩散。条件：组织已通过任何途径暴露（有成员会做、有可读文档、见过邻村使用、访客/商人演示），有 ≥1 次组织内成功试用 `trial`，然后连续一个完整生产周期（默认 30 日 = 720 tick；有季节性的按一个生产季）常规使用且没有严重失败，由 06 调 `KNOW.record_adoption(adoption)` 写统一的 `Adoption{status="adopted"}` 记录（§6.2）并计 `adopted_orgs`。试用期登记在 `AdoptionTrial`（`status="trial"`；通过写 `passed`，未过/失败写 `failed`，不记采纳，只记 `FailedTrial` 与失败积累）；**Adoption 只有 adopted/abandoned，不含 trial 态**。**写入主体**：06 写 `AdoptionTrial` 与 `Adoption`；05 只消费 `Adoption`、`adopted_org_ids` 及可能附带的 `authority_ref`（法令/集体决议），不另建 Adoption 表；07 只读 `Adoption`（07 §1.5 字段 `recipe_version`/`users`/`cycles_ok`/`status: adopted|abandoned`）作为声誉证据。
- **传播**可以跑在采用之前：一个组织的人看见外乡做法、读书、迁徙者带技、购买含技物件后模仿，都可先学会/试用。渠道与默认接触率见 §5。
- **失传**：需要两把锁同时落下——最后一名可独立复现的活人不再 `can_do`（死亡、遗忘、伤病、u/L 跌破门槛），且最后一份可用技术记录已被毁/不可读/无保存者。只有人没书、或只有书没人，都不算完全失传：无人的书算文档在手但无人会做；有人的无书记忆仍可口头带徒。
- **再发现（rediscovery）**：某技术 `ever_invented=true` 且当前 `lost=true` 后，有人用新的试验成功做出它，写一条新的 `Invention` 记录，`rediscovery=true`；保留原 `first_invention_id` 和原发明史（不得改写首位）。新成功者成为新一名掌握者，`lost=false`，里程碑继续升级；`first_invention_tick` 不变，另记 `rediscovery_tick`。若从来没有失传、但另一隔绝地区独立做出同一技术，记 `parallel_invention=true`，不是再发现。再发现同样走 §3.3 的 `R(...,"invent",...)`。
- **技术不会「被解锁」**。世界时间到、书里提到、邻国有了，都不改 `ever_stage`。只有上述具体事件/状态成立才改。

### 3.3 技术发明候选概率（`r_s` 模型）

**先分清三个门槛**：技术 T 的候选与个人掌握用 `r_s(T)`；物件粗原型用 `r0=10`（§4）；物件验证段用 `min_skill=25`（§4）。三者不互换。技术发明没有 DC 概念，走下面的概率模型。

一个技术 T 的候选可以是一个人，也可以是组织里的 2–5 人小组（团队技能互补可覆盖不同前置）。以 **720-tick 自然月为一个结算期**（在 `T % 720 == 0` 的月界结算；按 `(tick, org_id)` 稳定分槽，见 §3.4），候选 j 先过硬闸门 `G_j(T) ∈ {0,1}`：

1. **硬前置全满足**：对 `T.requires` 每项 R，团队里至少一人 `can_do(R)`（或满足 R 的 can_do 等价条件）。只有文档、无人会做，不算满足；前置被失传则需先再发现。团队不同成员分别覆盖不同前置算满足。
2. **技能达标**：`T.skill_ids` 每项都有人达到 `L ≥ r_s(T)`（默认 `r_s(T) = min(75, 25 + 5×depth(T))`；无技能要求的技术跳过此条；数据/单独覆盖表可覆盖默认）。
3. **资源与试验条件**：核心投入可得（`core` 项须齐；`common` 能凑出一条可用路线；`optional` 非必需），有工具、工位、时间投入；缺核心或凑不出 common 路线则本候选本周期 `p=0`（不能拿「想象」替代试制）。`uncertain` 的投入不得当已知必须品强制；`core/common` 不是固定 BOM，按 `resources-baseline.md` 的并列表格语义：同列是可用路线之一，不是都要同时凑齐。
4. **不是纯随机点名**：候选必须有动机/需求、实际分配到试验时间与材料、且结果掷骰。无候选尝试则无事件；空转绝不自动发明。每候选每日受日程与时间预算限制，试验占用 01 的时段与 03 的物料，不可无成本狂刷。

软因子（全部默认草案，乘在指数里；均为 `720 tick / 30 日` 结算期内的量）：

```
τ_days = τ_ticks / 24          # 本周期有效试验小时折成日当量，0–45；通常 ≤30
p = G × (1 − exp( − λ0 × (τ_days/30) × S × Apt × N × P × E × C × F × era(T) / D(T) ))
若 p > p_max：p = p_max
```

| 符号 | 含义 | 默认/取值 |
|---|---|---|
| λ0 | 满投入 30 日、所有因子 1 时的基准率 | 0.035 |
| τ_days | 本周期有效试验日数（含失败复现） | 0–45，通常 ≤30；`τ_ticks = 有效试验小时`，须 24 的倍数折算；多人轮班按有效批次计 |
| S | 技能充裕度：对每项所需技能取 `clip(L/r_s, 0.2, 1.3)` 的几何均值 | 1.0=刚好达标；`r_s` 是上面第 2 条的门槛 |
| Apt | 相关资质/天赋 | `0.85 + 0.30×q`，q∈[0,1] → 0.85–1.15 |
| N | 需求/痛点拉动力 | `0.6 + 0.8×n`，n∈[0,1] 来自短缺、生计、健康、制度需求；默认 n=0.5 → 1.0 |
| P | 前置掌握深度：对每项已硬满足的前置取 `clip(u_used/80, 0.75, 1.25)` 的几何均值 | 掌握 80 → 1.0 |
| E | 试验条件：工具/工位/记录/测量/材料质量 | 0.3–1.4；默认 1.0；缺 measurement 也仍可盲试（低 E） |
| C | 团队协作：单人 1.0；互补的 2–5 人团队最高 1.25；同质堆人不叠 | 1.0–1.25 |
| F | 失败积累：该技术世界范围已有失败批次数 k，`1 + min(0.5, 0.03×k)` | 封顶 1.5；失败不是白费 |
| era(T) | 年代先验（不是开关） | 见下；**不设额外运气因子**，随机只由 `R(...,"invent",...)` 的成败抽签承担 |
| D | 技术复杂度除数 | `1 + 0.35×depth(T)`（depth 0→1，10→4.5） |
| p_max | 每候选每周期上限 | 0.25 |

**年代先验 `era(T)`**：只由世界 tick 推出年份 `year_index = floor(T / 8640)`（世界若要设纪元原点，用 `year_offset = floor((T − epoch_tick)/8640)` 并另有 floor 年界；不得读取外部现实年份）。`Δ = year_index − T.year`；若世界没有纪年/该技术无原型年份，取 `Δ=0, era=1`。`Δ<0: era = 0.15 + 0.85×exp(Δ/250)`；`Δ≥0: era = 1.0 + 0.15×min(1, Δ/500)`。早两百年 era≈0.45，早千年≈0.18，下限 0.15。**era 只乘概率，从不进入硬闸门、不写事件、不改变资源或技能。** 基线 567 技术全部是原型，不是历史时间表。若某 T 的书 `linked_tech_ids` 在它之前出现，不会因此硬造出 T；只是书可给 `agenda_credit`，仍需实际试验。

**示例**：depth=4 → D=2.4；一个刚好达标的候选，满 30 个有效试验日，其余因子 1，Δ=0：`p = 1 − exp(−0.035×1×1×…×1/2.4) ≈ 1.45%/月（720 tick）`。若 20 个同类候选在不同地区各试 3 个月（3×720 tick），`1−(1−0.0145)^60 ≈ 58%`，扩散得起来但不会一季刷满世界。这组数可作校准起点；重标定只改配置。

**议题/书给研究议程**：读过的书如果 `linked_tech_ids` 含一个未发明的 T，可给该 T 的 `agenda_credit`；默认每个读者 +1，每个文化圈每 720 tick（30 日）cap 3（不再用“每季”）。`agenda_credit` 只把 n 提升（最多到 0.8），让需求驱动型候选更愿意试，不直接加成功事件。读的是一本空想著作不等于发明；要实际做。该累计由 06 的读者-书本接触记录派生，不另掷骰。

**防爆炸（防无限连锁）**：

- 硬前置全满足是必要条件；前置必须有人 `can_do`，不能靠文档空转。
- 新发明在同一个 tick 未结算前不可作为其他技术的已满足前置；下一代最早下一 tick 才生效。
- 每候选每周期 p 封顶 0.25；单技术只认一次世界首发明；同 tick 同技术多个成功只取按 `(tick, event_id)` 最前的一个 `first`，其他记 `parallel_invention`。
- D 随 depth 增大；发明后还需学习、试制、示范、采用，不会因一次成功就全聚落会做。
- 技能 L 需实练，知识有上限 U_eff；阅读/抄写有材料成本。
- 每候选每天受时间预算限制，试验要占日程和资源，不可无成本狂刷。

**防停滞（防永远不出）**：

- 正概率底线：任何满足硬闸门的候选都有 p>0；era 有 0.15 下限；失败后 F 随 k 增（到 1.5 倍）；可换人、换团队、换路线。
- N 由真实短缺/痛点给出（hunger、死亡、战乱、天气、工期），n 越高越有人试；学者、工匠、好奇者均可能成为候选。
- 书、见闻、迁徙、贸易输入会带来 `agenda_credit` 与更多候选；这些只增倾向不破硬闸门。
- 失败记录不删；有新人力/新材料后能用同样技术再试，并累积 F。
- 可选「前沿抽样」：每期从所有满足前置且有人能做的技术中抽少量候选（仅作为选择谁来试的机制，不是自动发明），避免注意力只盯热门。抽选只能使用白名单 `R("knowledge", tick, actor_id, action_id, 0, attempt, "learn"|"invent")` 语义内的机制，不得自建新 RNG。
- 「做中学」溢出：在产技能实践可给相邻域的候选少量 N 提升（默认 +0.05，不能突破硬闸门）；不是无来源灵感。

### 3.4 随机白名单与发明结算伪代码

**唯一随机调用**（契约 B）：

```
R(domain, tick, actor_id, action_id, step_no, attempt_no, draw_tag) -> u64
u = R(...) / 2^64           # 映射到 [0,1)；同参数重复调用返回同值，不消耗流
```

- `domain` 恒为 `"knowledge"`；`tick` 是本次结算的整型 tick（学习日界 `T%24==0`、技术发明月界 `T%720==0`、试制结算 tick、传播结算 tick）；`actor_id` 是实际行为者 id（个人用 `person_id`，组织级决策用 `org_id`）；`action_id` 是被作用对象 id（技能/技术/原型/配方版本/蓝图/物品实例）；`step_no` 本稿统一 `0`（预留子步骤，非 0 需此表登记）；`attempt_no` 从 1 起的单调尝试序号，由 06 在发起尝试时分配并落盘，重放不重新分配；`draw_tag` 必须取自下表，其他值一律拒绝。
- 06 不使用全局/共享可变 RNG、系统时间种子或旧哈希派生。离线校准不算规范结算。成功判定的“掷骰”就是 `u < p`；不另乘额外噪声。

| draw_tag | 用途（谁在何时抽） | actor_id | action_id | attempt_no / 语义 |
|---|---|---|---|---|
| `learn` | 个人学习机会：遇到/读成一本书、拜到师、学徒名额、观察机会等“是否发生”的抽签；或日程给出的有效练习机会抽样 | 学习者 `person_id` | `skill_id` 或 `T####`/`B####` | 该人对该对象第 n 次学习机会；`u < p_机会` 才发生并结算 §1.2 的确定性增量（增量不另掷骰） |
| `invent` | §3.3 技术候选月度批次的成败 | 候选领衔者 `person_id` | `tech_id`（`T####`） | 该候选对 T 的第 n 个结算批次；`u < p` → 成功，写 `Invention`；否则失败批次 +1 |
| `trial` | §4 物件试制：一次粗原型或验证试制的实测质量落在哪个分档（成败/四项校验仍按 10 CheckResolver 与实测指标） | 实际操作者 `person_id`（复现者亦本人） | 粗原型阶段 `proto_id`；验证段 `recipe_version_id`（同对象以主键为准，不混用） | 该行为者对该对象第 n 次试制；用于质量分档/学习增益中需要概率的部分，不替代检定、不重掷 success |
| `copy` | §2.5 抄写完成后的质量复核抽样（有界噪声，不改变是否完成） | 抄手 `person_id` | `blueprint_id` | 该抄手对 BP 第 n 次抄写；`noise=(u−0.5)×0.06` |
| `read` | §2.5/§5.1 一份可读副本对某个潜在读者的接触是否转化为实际阅读 | 被接触的 `person_id` | `blueprint_id` | 该读者对该 BP 的第 n 次接触机会；`u < p_read` 才读并涨 u/L |
| `adopt` | §5.2 组织在 720-tick 周期是否开始一次试用/是否继续采用；以及保密接触外泄与否可用 `leak` | `org_id`（组织采纳）| `tech_id` 或 `recipe_version_id` | 该组织对该对象第 n 个 720-tick 采纳周期 |
| `leak` | §5.3 一次外部接触是否泄密 | 保密方 `org_id`（或所属者 id） | `tech_id`/`blueprint_id` | 该来源对该对象第 n 次接触；`u < leak` 才外泄 |

（`draw_tag` 白名单闭集：`learn, invent, trial, copy, read, adopt, leak`。若其他流需要 06 的某次抽签，由 06 的结算函数以其名义调用并在本表加行，不允许调用方自造 RNG 或改 `attempt_no`。）

**日增量不需要掷骰**：§1.2 的 `P` 是有效投入的函数；只有“是否得到这次学习机会/是否被选中”才用 `learn`/`read`。不要把每日增量改成随机成败。

**月度结算（替代旧的月扫描名与月初重置思路）**

```
def knowledge_month_tick(T):              # 只在 T % 720 == 0 调用；T 为月界 tick
    assert T % 720 == 0
    # 01 已按 (T, org_id) 升序把各组织放进稳定槽；同槽内按 candidate_id 升序，状态只在槽内写
    for org_id in stable_slots_at_month_boundary(T):        # 排序键 (T, org_id)
        for cand in candidates_resolved_by(org_id, until=T):  # 01/04 选择的候选，含动机与已排时段
            tech = techs[cand.tech_id]
            recompute_live(tech)            # 当前条件；不写「年份解锁」
            if not hard_gate(tech, cand): continue   # 四道硬闸门，见 §3.3
            # 月内真实试验时段与耗材已经由 01/03 执行；此处只汇总结算
            tau_ticks = cand.effective_trial_ticks_between(T-720, T)
            tau_days  = tau_ticks / 24
            p = min(p_max, 1 - exp(-lambda0 * (tau_days/30) * S * Apt * N * P * E * C * F
                                   * era(tech, T) / (1 + 0.35 * depth(tech))))
            k = cand.attempt_no                           # 该候选对 tech 的单调尝试号，≥1
            u = R("knowledge", T, cand.lead_person_id, cand.tech_id, 0, k, "invent") / 2**64
            record random_ref = {domain:"knowledge", tick:T, actor_id:cand.lead, action_id:tech_id,
                                 step_no:0, attempt_no:k, draw_tag:"invent"}
            record draw_value = u
            if u < p:
                inv = create_invention(tech, cand, T, k)
                if tech.first_invention_id is None: tech.first_invention_id = inv.invention_id
                elif tech.lost: inv.rediscovery = True
                else: inv.parallel_invention = True
                tech.lost = False; record_history(tech, inv)
            else:
                add_failed_batch(tech, cand)              # k_global += 1；记录失败；经验仍涨
        # 里程碑由事实判定，不由年份推进
        update_ever_stage_by_facts(org_id_or_global(T))
    # 非随机事实判定可在此后统一重算：
    # living_can_do → ever_stage=max(,2)；org_valid_record→3；demonstration_valid→4；adopted_orgs_any→5
```

```
def create_invention(tech, cand, T, attempt_no):
    inv = {invention_id, tech_id, tick: T, person_ids: cand.person_ids, lead_person_id: cand.lead,
           success: true, rediscovery: tech.lost_before, parallel_invention: tech.ever_invented and not tech.lost,
           candidate_skill_snapshot, resources_consumed, random_ref, attempt_no, event_id}
    lead.knowledge(tech).mastery_q = max(lead.u[tech], 70); lead.practice(tech).practical_ok = true
    for other in cand.person_ids:
        other.knowledge(tech).mastery_q = max(other.u[tech], 55); other.practice(tech).practical_ok = true
    return inv
```

结算顺序与并发：同一 tick 只处理 `(T, org_id)` 槽内候选；写 `Invention` 时 `event_id` 由 01 事件账本在该槽提交时分配。科技首发明取 `(tick, event_id)` 最小；先前的 `Invention` 不被覆盖。重放按 `invention_id/event_id` 幂等。`candidates()` 是 04 的意图与 01 的日程选择，不是 06 自动点名。

---

## 4. 创新与物件：与 object-catalog、RecipeCompiler 的接口

### 4.1 静态目录只读，真实 schema 与命名

`data/objects/objects.jsonl`（260 行）真实字段：`id, name, aliases, category, scope[], kind, description, functions[{type,effect,note}], portability, portability_detail, typical_owner, materials[], parameters{名:文本}, era, confidence, confidence_note, recipe_ids[], process_ids[]`。配套 `object_recipes.jsonl`：`recipe_id, output_object, output_name, quantity, unit, inputs[{type,name,min,max,unit}], alternatives[{label,inputs[],note}], yield, byproducts[], waste, note, confidence`；`craft_processes.jsonl`：`process_id, recipe_id, object_id, object_name, process_name, steps[], skill_ids[], skill_names[], tools[], workstation, labor_days{min,max}, duration_days{min,max}, site_conditions, quality_factors[], tech_refs[], tech_ref_names[], unlinked_tech_labels[], alternative_processes[], confidence, tool_object_refs[{name,object_id,object_name}]`；`object_tech_links.jsonl`：`object_id, object_name, recipe_id, process_id, tech_refs[{id,name,match_basis}], loose_tech_labels[], namesake_matches[], material_links[{material, status, candidates[{resource_id, resource_name, relation, basis, note}]}], gaps[{type,term,detail}]`。`catalog_meta.json`：schema 0.2；对象/配方/工艺/连线各 260，技术节点 567，材料 65，`candidate_hint` 54，`needs_resource_link` 11，含替代路线配方 100。

**不再使用旧草案键名 `f/n/m/r/pr/par` 等**；它们只是早期缺字段时的临时别名，现全部作废。若旧文本或脚本出现，按下表只读映射到真实字段（映射不是第二套 schema）：

| 旧别名 | 真实字段（唯一权威） |
|---|---|
| `n` / `a` / `c` / `k` / `d` / `sc` / `s` | `name` / `aliases` / `category` / `kind` / `description` / `scope` / 无独立 `section` 字段（分类以 `category`+`scope`） |
| `f` | `functions[{type,effect,note}]` |
| `pt` / `ow` / `er` / `cf` | `portability`+`portability_detail` / `typical_owner` / `era` / `confidence`+`confidence_note` |
| `m` | `materials[]`（另：配方输入在 `inputs[{type,name,min,max,unit}]`） |
| `par` | `parameters{名:文本}`（描述性文本，无结构数值） |
| `r` | `recipe_ids[]` → `object_recipes.jsonl.recipe_id` |
| `pr` | `process_ids[]` → `craft_processes.jsonl.process_id` |
| 配方输入 `M/O/A` | `inputs[{type,name,min,max,unit}]` / `alternatives[{label,inputs[],note}]`；对象引用过 `output_object`/`tool_object_refs` |
| 工艺 `P` | `steps, skill_ids, tools, workstation, labor_days, duration_days, site_conditions, quality_factors, tech_refs, alternative_processes` |

- 静态数据是**原型/通用做法**，不是剧本。目录里已有 260 个对象（含喂食槽 O0069、其配方 R0069、工艺 P0069），**以该真实目录为权威输入**；这一节只读不写静态目录，运行时新增仍另存。
- 世界运行时的**可执行配方只来自 12 的 `RecipeCompiler`**：输入是 03 的 `NormalizedRecipe`（等于 12 的编译输出）与静态目录/资源/工艺；输出是 `ExecutableRecipe`。06 的 `RecipeVersion` 只是给编译结果套版本外壳：`compiled_recipe_id` 指向 12 的 `ExecutableRecipe.compiled_recipe_id`（12 定稿字段）；`NormalizedRecipe` 指向 12 的编译输出；06 **不重新定义** `inputs/outputs/required_skills/tools/duration_ticks` 或 `min_skill`。
- 12 的最小形态（对接用，最终以 12 文件为准）：`ExecutableRecipe{compiled_recipe_id, normalized_recipe_id, process_ref, inputs[{resource_id|stock_kind, qty_min, qty_max, unit_code, role, substitute_group}], outputs/byproducts/loss, required_skills, tools/stations, duration_ticks, valid_tech_ids}`；`NormalizedRecipe` 是 03 对 12 输出的别名。实际用量 `qty_actual ∈ [qty_min, qty_max]`，缺省取下界；只有 `needs_resource_link` 已解析为 `resolved` 的路线才可编译执行。MVP 只强制编译 5–10 条明确路线（默认含喂食槽木/陶/石槽），其余 `non_executable` 的静态配方不得假称可执行。
- 质检/材料数量语义：静态 `labor_days/duration_days` 是现实日历的天数，在本文换算 `×24` 为 tick（例如 P0069 labor_days 0.5–1.5 → 12–36 tick；duration_days 1–3 → 24–72 tick）。这只是阅读目录时的换算与标定输入；最终执行的 `duration_ticks` 以 12 编译结果为准。

### 4.2 两阶段：粗原型（`r0`）→ 验证配方（`min_skill=25`）

**共同前提**：不凭空生成新对象。由 `InnovationNeed{need_id, problem_key, context, magnitude, affected_ids, detected_by, tick, status}` 触发（瓶颈、损失、相对价格、外部见闻、工具改善）。需求可停在 `idea`。修改算子来自已有对象：`resize`、`add_part`、`remove_part`、`change_material`、`change_process`、`parameter_tune`、`combine`、`substitute_input`、`new_use`；每个算子必须落到可解释的基型字段（`parameters/材料/functions`）和可试制的配方增量；不得“无中生有”。每个新尝试消耗 01 的时段与 03 的库存（真实 `qty_min/qty_max`，消耗后必须有 `InventoryPosting`；失败也耗材）。

#### 阶段 A：粗原型（`prototype`/`RoughPrototype`）——`r0 = 10`

| 项 | 规则 |
|---|---|
| 资格 | 作者/试制者至少一项**相关技能 ≥ `r0 = 10`**（例：木槽看 `C01 木结构与木作` 或 `L06 日用木作与编织`，陶槽看 `H01 陶艺与玻璃`；以 12 的 `required_skills` 与 object_tech_links 为准）；有基型配方所需的工具、工位与一条可得材料路线 |
| 检定 | 只调用 10 的 `CheckResolver`：一次常规 `d20 + 技能加值 + 属性加值 + 工具/环境修正` 对 `DC 15`；加值怎么算由 10 的唯一实现决定，06 不自定义。普通成功 = `success` 即可；不要求暴击/大成功，也不要再加私房门槛 |
| 投入 | 一次粗原型试制 **1–4 个实际人日**（每个实际人日 = 24 tick 的有效工作，落在 01 日程上；按 12 的 `duration_ticks` 换算）、**1–5 个自然日**内完成（`duration_ticks ≤ 5×24 = 120 tick`，可含等待/干燥）；窗口按小时 tick 计，日界只看 `T%24==0`，不改变小时基 |
| 产出 | 一个实物样品 `ObjectInstance`（或明确标记的试制品）+ `TrialRecord(stage="rough")` + `RecipeVersion(status="draft", rough=true)` + `ObjPrototype(status="prototype")`；`RecipeVersion` 绑定的 `compiled_recipe_id` 此时可为草稿编译或 `null`（未编译的本地试制配方，**不可执行生产**） |
| 允许做的事 | **仅 author 本人或同户（同 household）成员在本户本地试用**，记录安全/功能/改善的粗略观察；可在户内教同户者看 |
| 明确禁止 | 不得进入稳定传播；不得被组织大规模采用（最多 `trial`）；不得记 `stable`；不得被买卖/复制为量产配方；不得公开写成“已验证手册”；不得发 `ReputationSignal` 的首著式荣誉（可记私下经验） |
| 失败 | 失败也耗材、给经验和失败计数 `k`；不得“再掷一次同一批次”；新一次尝试必须新 `attempt_no`、新的材料与时间 |

**粗原型检定记录**：`CheckReceipt{check_receipt_id, check_domain:"object_innovation", actor_id, action_id: proto_id, tick, attempt_no, check_result: success|failure|critical_success|critical_failure, roll总/target/加值明细, resolver_version, event_id}`。只有 `CheckResolver` 的返回；`R(...,"trial",...)` 用于随后质量分档（如“边缘成功”的样机质量），不得拿它替代成功判定。

#### 阶段 B：验证配方（`validated`）——`min_skill=25`

验证由**另一个或同一合格者按记录的独立批次**推进，但不再是“一次普通成功就算数”。作者可参与试制，但复现验证要有他者。

| 项 | 规则 |
|---|---|
| 资格 | 每次验证试制的主操作者相关技能 **≥ `min_skill = 25`**（这是验证段专属名称，不再用于粗原型）；且掌握该工艺（12 `required_skills` 全部满足）。若作者技能 <25，可制作粗原型，但验证必须由达到 25 的人实施；否则停在 prototype |
| 投入 | **每次验证试制 3 个有效工作日/参与者**（= 每参与者 72 tick 有效工作，落在 01 日程上），可跨自然日，不另设 1–5 日硬顶；使用记录化的配方版本与同规格材料，产出实测数据 |
| 有效成功的条件 | **≥2 次独立成功**：不同批次（独立的领料、开工、结算）或不同人；其中**至少 1 次由他人按书面记录复现**（`reproducer_person_id ≠ author_person_id`，且按当时已记录的参数/步骤做，不是作者手把手代做）。每次检定走 10 `CheckResolver`，记录 `check_receipt_id`；复现者也要满足资格 |
| 改善门槛 | 关键指标相对基型有可重复的改善，**默认 `improvement_min = 10%`**（如饲料浪费从 20% 降到 12%＝改善 40%；或省工/省料≥10%）。改善用同条件 A/B 或前后对照、两个独立批次支持；低于门槛 → 验证不通过/继续改 |
| 四项全过 | **安全**（无伤人/畜死亡、无锐边倾倒等，一票否决）、**功能**（达成目标用途）、**经济**（省料省工抵成本，以 12 编译的投入产出与 03 实际挂牌价核算）、**可复制**（另一位合格者按记录做出达标成品）——四项缺一不可 |
| 产出 | 写 `ValidationRecord`（含 baseline、两次 success 的 trial ids、改善、四项检查、reproducer）；`RecipeVersion.status = "validated"`（`rough=false`）；`ObjPrototype.status = "validated"`；生成正式 `compiled_recipe_id`（若此前为 null），可写 `Blueprint(kind=recipe_manual)`记录；此阶段后**才可**进入组织采用、传播与市场 |
| `stable` | `validated` 只是“可 stable 采用”的资格。**组织采用（§5.2）并通过完整常规使用周期后才 `status="stable"`**；个人自用验证不等组织采用。稳定后才能被其他组织量产传播 |
| 失败 | 安全一票否决须重新设计另测；验证不通过保留为 prototype/改新版本；失败耗材、记 `k`，不记 Adoption |

**门槛消歧（写成表，开发只看这张）**：

| 阶段 | 门槛符号 | 数值 | 谁用 | 检定/判据 |
|---|---|---:|---|---|
| 技术候选/个人掌握 | `r_s(T)` | `min(75, 25+5×depth)` | §3.3 概率硬闸门、`can_do` | 无 DC；`invent` 概率抽签 |
| 粗原型试制 | `r0` | 10 | §4 阶段 A | 10 CheckResolver DC 15，一次普通成功 |
| 验证段试制/复现 | `min_skill` | 25 | §4 阶段 B | 3 有效工作日/次，≥2 独立成功且≥1 他人复现，改善≥10%，四项全过 |
| 稳定采用 | 沿用 `validated` 配方 | — | §5.2 Adoption | 试用后连续 720 tick 常规使用无严重失败 |

**“技术发明”与“物件创新”是两条不同的门槛路径**：前者用 §3.3 的 `r_s`+概率模型；后者用 §4 的 `r0`→`min_skill` 两阶段。名词中的“发明”只指技术 T 的首次成功；物件创新的产物是 `ObjPrototype/RecipeVersion`，不要写成 `Invention`（除非它附带产生了某项新技术）。

### 4.3 示例：O0069 喂食槽的粗原型→验证

> 阶段归属（Lead 2026-12-23 方案 B）：本示例的验证→采用→stable 段属 C2；C1 验收只到粗原型（BM-KNOW-12a）。

真实条目（只读）：`O0069` 喂食槽，别名食槽/猪槽/饲槽，类别 农牧与手工业，`functions` 含饲喂、减少损耗、易清洁，`materials` 木材/建筑石料/陶土等，`parameters` 长约 0.8–3 米、深约 15–35 厘米；`P0069` 的 `labor_days` 0.5–1.5、`duration_days` 1–3；`R0069` 木槽需木材 0.02–0.06 m³（`alternatives` 另有石槽 20–50 kg、陶槽普通黏土 10–20 kg 等）。因此 06 的真实输入就是这些条目，不另立可及性等级替代读取。

- **需求**：某户 `F05 畜牧与驯化` 30，现有破陶盆喂食，浪费/争抢；`InnovationNeed{problem_key:"feed_waste"}`。这是对**已有原型 O0069 的改良/变体**，不是从零造的新品类。
- **粗原型（作者＝户主或木匠）**：户主 `L06` 或木匠 `C01/L06 ≥ r0=10`，按 `R0069` 的木槽路线准备 0.02–0.06 m³ 木材、锯/刨/凿（12 编译后的工具表），以 10 `CheckResolver` 对 DC15 试制 1–4 人日（24–96 tick）；普通成功得到 1 个粗原型样品：可加长 + 食位隔板（`resize`+`add_part`），有毛刺或隔板高度凭经验。产出 `ObjPrototype{base_object_id:"O0069", base_recipe_id:"R0069", ... status:"prototype"}` + `RecipeVersion{rough:true, status:"draft", compiled_recipe_id:草稿/null, ...}`。**仅 author/同户可在家试用**；不得量产/stable，不给首著荣誉。
- **验证（≥25）**：由户主（若 L06/F05 达到 ≥25）或请合格木匠/陶工（相关技能 ≥ `min_skill=25`）按记录的试制版本做：每次 3 有效工作日（72 tick）；至少两次独立成功（批次 1 作者做、批次 2 由邻居木匠按文字记录复现；`reproducer ≠ author`）；测得浪费由 20% 降至 12%（改善 40% ≥10%），安全/功能/经济/可复制四项全过，写 `ValidationRecord`，才置 `RecipeVersion.status="validated"`。其后由所属组织（家户/工坊）采用并连续 720 tick 常规使用无严重失败，才 `stable`。
- **传播**：行会示范、邻居观察（看成品只能学形，隔板高度等参数要读手册或自己试）、抄本/手册（Q≥45 才有文档化价值）；木匠若保密只传本家就是知识垄断。若以后出现更便宜的石板槽，由 `substitute_input` 形成 v2 试制验证，不否定 v1。
- **不会发生**：不因 `T.year` 到点自动出现喂食槽；目录含 O0069 不等于人人都拥有 or 会做。

### 4.4 资源替代、失败与改良

- **资源替代**：以 12 `ExecutableRecipe.inputs[{resource_id|stock_kind, qty_min, qty_max, unit_code, role, substitute_group}]` 为准。同一 `substitute_group` 或静态 `alternatives` 的路线是**可选其一**，不是全要；每条路线逐项算可得性，不齐的路线不用（不齐不扣别的路线）；`core`/必要项缺或所有 common 路线都不成 → 该试制不可做。实际用量 `qty_actual∈[qty_min,qty_max]` 缺省取下界；**所有实耗必须由 03 的 `InventoryPosting` 记账**，不得只写“消耗了材料”。`needs_resource_link` 未解析的输入不得编译成可执行路线，不得假称“精确数量后续再定”；MVP 只编译已能落到 `resource_id` 的 5–10 条。
- **新替代**：未在静态目录里的替代（如用石板替代木板）必须经本地两阶段试制：`substitute_input` 算子生成候选配方，粗原型 r0=10 成功后由 ≥25 者验证功能不劣、成本/工时/可得性有优势，才升 validated→stable；失败保留旧配方并记失败。
- **失败**：四类：①设计不满足需求（回 need/改算子）；②技能不够（涨技能或换人）；③工艺/工具不成（换路线）；④安全事故（记伤害/损失，可能被官府/行会禁该 design 或该人试制）。失败消耗材料/时间，留 `FailedTrial`，给原型/技术失败计数 `k` 与参与者经验，不产出 stable、不记 adoption。
- **改良**：任何参数/材料/工艺改良只产生新的 `RecipeVersion`（`parent_recipe_version_id` 指旧版）或 `ObjPrototype` 版本；旧版仍在。改良同样须走 `r0` 粗原型→`min_skill` 验证，不可跳过验证直接 stable。采用层可比较省工、省料、合格率、安全性；不能自动替换全世界的版本。
- **等级/版本/原型关系**：`RecipeVersion` 是版本外壳（`recipe_version_id → compiled_recipe_id` 多对一）；`ObjPrototype` 是品类/设计谱系（`base_object_id` 可指向 O0069 等静态基型）；同一版本可有多个试制 `TrialRecord`。静态目录的 `recipe_ids/process_ids` 永远只读，不原地改。

### 4.5 创新相关 `R` 抽取小结

| 步骤 | 是否掷骰 | draw_tag 用法 |
|---|---|---|
| 需求/候选产生 | 否（04 的动机与 01 日程选择；不自动发明） | — |
| 粗原型检定 | 10 `CheckResolver`（其随机源不在 06） | — |
| 粗原型质量分档 | 是，一次 | `R("knowledge", T, 试制者 person_id, proto_id, 0, n, "trial")`，只影响质量档/学习增益的微小分档 |
| 验证段试制的成功 | 10 `CheckResolver` | —；复现结果若需质量分档用 `trial`，`action_id=recipe_version_id`，`attempt_no` 独立递增 |
| 抄写 | 否（完成确定；质量复核可抽样） | `copy`（§2.5） |
| 采用周期 | 是 | `adopt`（§5.2） |
| 外泄 | 是 | `leak`（§5.3） |

（旧稿的额外乘性因子与月重置已删：技术发明的偶然性完全由 `invent` 的 `u<p` 承担；物件试制用 `trial` 仅做质量分档，不替代 10 的检定。）


---

## 5. 网络、扩散、保密与指标

### 5.1 传播渠道（个人/组织层，非全服广播）

知识沿着**实际接触**传播。默认每个「联系」是一个事件/机会，不保证成功；成功率取决于对方愿不愿教、有没有时间/材料、有没有记录。下表的频率都已换算成 tick（8640 tick=年=360 日；720 tick=月=30 日；24 tick=日）。

| 渠道 | 传什么 | 频率/默认接触 | 约束 |
|---|---|---|---|
| 师徒 | 技能 L、技术 u、经验 | 每名在训学徒每 24 tick 按 §1.2 师承通道；技术示范每 720 tick `Δu 2–4` | 师父技能高于徒 ≥5；教材/工位；师父愿收；带徒数量上限 |
| 行会 / 工坊 | 规程、诀窍、师傅带徒、行会档案 | 年度会议或入会培训：每 8640 tick（一年）每成员 1–2 次分享；公开技术每成员每 8640 tick 做 `0.2×member` 传播检查 | 入会门槛、会费、保密规矩；不是会员不共享 |
| 书院 / 学堂 | G 类素养、读写、理论、抄本 | 学期教学（rate 1.25，学期按 01 的日程/课程 tick 排）；书院藏书的借阅 | 需组织、教师、教材、识字门槛；多为城市/精英 |
| 书籍 / 手册 | u（上限 U_book）、部分 L；传播到远方读者 | 每份可读副本每 720 tick（30 日）默认接触 1–3 名潜在读者；对每人用 `R(..., "read", ...)` 判是否读；抄写/售卖/借阅扩散 | 需识字+时间；限量副本；质量与保真度；书非全知 |
| 迁徙 | 人带走技能、记忆、副本及其行头 | 搬家/逃难/移民时随人转移：技能水平与 u 不因迁徙打折；副本带入新聚落 | 会走失、被抢、受禁令；入地是否接纳 |
| 市场 / 贸易 | 成品（可被观察/逆向）、专家、原料、专利品 | 每件上市成品提供若干「看到/买到」暴露；买/看后默认一次模仿机会 `~0.1–0.25`，用 `learn` 抽签 | 复杂技术看不见的做法不能靠看成品学全（需要关键工艺/师承）；市场可达性、价格 |
| 战争 / 掠夺 / 献俘 | 工匠、典籍被带走 | 事件驱动（无周期钟） | 破坏与传播一体两面 |

**暴露（exposure）** 是一个显式事件/记录 `{exposure_id, host_kind(person|org), host_id, target_kind(tech|blueprint), target_id, channel, strength 0–1, tick, source_actor, event_id?}`，由 01/07 的事件账本持有（07 是传播路由与接收的权威，06 只读）。`exposure(o,T)` 只是这些记录的聚合强度。学会某技术 `can_do` 仍要走 §1–§3（`Knowledge.mastery_q`、相关技能 grade、`TechPractice.practical_ok`）；读到不等于会。组织要采用，先有暴露与试用（§3.2、§5.2）。

**传播随机**：`read`（谁真的读）、`learn`（一次模仿/拜师/观察机会是否转化为学习）、`leak`（是否外泄）、`adopt`（是否试采用）均为 §3.4 白名单中的调用。渠道表里的「接触 1–3 名」只是候选池生成，不是成功保证；抽签结果与 `attempt_no` 要随事件落盘以便重放。

### 5.2 采用决定（组织级，720-tick 周期）

对于已暴露的组织 o 与技术 T 或已验证的 `recipe_version_id`，每个 **720 tick（30 日）周期**在 `T % 720 == 0` 的该组织槽里计算一个默认草案的倾向分数（各变量归一到 0–1）：

```
z(o,obj) = −0.9 + 1.2×need + 1.6×advantage + 0.5×prestige
           − 1.0×cost_relative + 0.8×compatibility − 0.9×risk
p_adopt = clip(0.02, 0.60, sigmoid(z)) × exposure(o,obj)
u = R("knowledge", T, o.org_id, obj.action_id, 0, cycle_no, "adopt") / 2^64
若 u < p_adopt → 本周期开始一次试用（写 AdoptionTrial.status="trial"；Adoption 尚未产生）
```

- `need`：组织痛感/需求，`advantage`：相对现做法省工省料/增量收益，`cost_relative`：相对成本（越高越难），`compatibility`：现工位/技能/组织分工兼容度，`risk ∈[0,1]` 含安全、未知、禁忌风险，`exposure` 0–1（0 不采用）。`obj.action_id` 为 `tech_id`（技术采用）或 `recipe_version_id`（已验证配方采用），两者不同口径不得混用。`cycle_no` 是该组织对该对象的第 n 个 720-tick 采纳周期（从 1 起单调，落盘 `attempt_no`）。
- 此 p 只是「愿不愿意在本周期开始一次试用」。还须实际有本组织内至少一名会做/能学的人或可读文档，以及投入（材料、工时、场地由 01/03 落实）。试用登记在 `AdoptionTrial`（`status="trial"`、`started_tick`、`cycle_no`；`attempt_no=cycle_no`）；试用未通过写 `AdoptionTrial.status="failed"`。试用成功后连续一个生产周期（默认 720 tick，季节性生产按生产季）常规使用且无严重失败，06 才调用 `KNOW.record_adoption(adoption)` 写 `Adoption{status="adopted"}`（即 07 认的 Adoption 稳定采用，`started_tick` 取首次试用开始 tick）并计 `adopted_orgs`；已采用后停用写 `Adoption.status="abandoned"` + `abandoned_tick`，不回退 `ever_stage`。**Adoption 只有 adopted/abandoned 两态（与 07 读模型一致），试用态不进 Adoption。** 不因为宣传就弃旧法；不因为反对就永远不用。
- `prestige` 只从 07 的**已接收**名声信号来：06 不直接改声誉数值。07 的 `ReputationSignal.received`（`dimension=esteem|recognition`，`receiver_person_id` 为组织内决策成员）由决策层聚合成 0–1 的 `prestige` 输入；06 不写 `received` 行也不写全局声望。若尚未有 07 的接收数据，`prestige=0` 或缺省，不得凭空造。
- 变量从何来：需求从日志/短缺；advantage/cost 从 12 编译后的实际投入产出与 03 的实际挂牌价；risk 从上次失败与制度；compatibility 从 `required_skills`、`tools/stations` 与组织现有能力（读权威底账，不是热缓存截断值）。默认值可随事件更新，若无经济模型则用稳定默认（兼容度 1.0、其余 0.5 等）只做排序驱动，不当真实金额。
- **组织级采用与 05 的关系**：05 不建 `Adoption` 表；05 产生 `CollectiveDecision` / `ActFact` / `Decree`（如行会决定采纳、官府强制推广）。06 的 `Adoption` 可带 `authority_ref` 指向这些 `decision_id`/法令；有法令不等于采用：仍要有试用/周期使用，或法令明确强制且 `authority_ref` 可解析、组织落实了执行。06 的 `Adoption` 与 `adopted_org_ids` 是 07 传播与 03 生产的只读输入。
- **“采用”与“stable”**：事件 `ObjPrototype.status="validated"` / `RecipeVersion.status="validated"` 之后才可被试用；某个组织首个完整周期通过后该 `RecipeVersion` 可置 `stable`（`stable_tick`，记录该组织 Adoption）；其他组织仍需各自暴露/试用/Adoption，不能因为一家 stable 全体自动采用。

### 5.3 知识垄断与保密

- 组织/个人 `secrecy ∈ [0,1]`（默认家族秘方 0.6、行会秘传 0.4、公开 0）。传播给非授权者的 `exposure` 乘 `(1−secrecy)`；泄密事件：学徒出走带艺、被收买、偷抄、参观被允许看、战乱、联姻、分家。默认每条外部接触 `leak = 0.05×(1−secrecy) + 事件`；单次接触由 `R("knowledge", T, 保密方 org_id, 对象 action_id, 0, n, "leak")` 判是否外泄（`u < leak`），`attempt_no` 为该来源对对象第 n 次接触，结果写事件。行会会费/忠诚可降但不会零。
- **垄断收益来自稀缺**：只教本家/本行会、关键参数不上纸（手册 Q 低或不写关键参数）、限制抄写。代价：没人接班、技术停滞、人才外流、需求外溢让旁人对成品模仿；封得过死，自己失传的概率也上升（人死书毁）。
- `access_policy`/`copy_policy` 是在组织内部真实执行才有效：会员制、只准馆内看、抵押、行会考试。对外人可以展示「成品」而不教「工艺」；知识与成品是两个渠道。
- 非正规的并行知识：不写字的人也可能靠实践/口头传；组织可能故意不录某些内容。不要强制把所有知识都入库。
- 禁令与保密不同：保密是「不让你知道」，禁令是「我宣布你不该有/该罚」。同一套 `exposure` 与执法计算。禁令的“宣布”来自 05 的 `CollectiveDecision`/`Decree`（`authority_ref` 指回），06 只存 `KnowledgeAccessRule` 并供读模型查询，不自行宣布。

### 5.4 指标（`KnowledgeMetrics` 只读账本）

建一个只读的 `KnowledgeMetrics` 账本，任何事件不改它，只按回放/快照重算。时间参数一律 tick。

1. **技术采用率**：`adoption_rate(T,t) = |{org : Adoption 当前有效}| / max(1, |{org : 组织内有≥1名 can_do 成员，或已暴露且可得技术}|)`。分母写清；同时给分子分母原始数。另可报人口口径 `person_can_do_rate(T,t) = 能独立做 T 的活人数 / 活人总数`、采用组织在全部组织中的占比。
2. **知识寿命**：
   - 文档寿命 `doc_lifetime(W) = last_copy_destroy_tick − created_tick`（若模拟结束时仍有副本，为右删失）；`tech_lifetime(T) = first_lost_tick − first_invention_tick`（未失传者右删失）。
   - 队列生存曲线：`S(t) = 寿命≥t 的队列成员数 / 队列人数`；报告中位寿命 = `S(t)≤0.5` 的最早 t。同时报删失数，不能把未失传的当「无限寿命」。
   - 也可报「首著到已无任何副本/读者」的实际文化寿命；和「技术存活且可用」的能力寿命分开。
3. **采用速度**：`time_to_adoption = 首个 Adoption.started_tick − first_invention_tick`；`time_to_document = 首个可用 Blueprint(kind=technical_record|recipe_manual) 入藏 tick − first_invention_tick`。两者以 tick 计，展示可除 24 为日当量。
4. **文档化率**：曾发明技术中 `ever_stage≥S3` 的占比；`copy_count`、`copies_per_blueprint`、`readers_per_copy`、孤儿副本数。
5. **失传与再发现**：`lost_count`、`lost_rate`、`rediscovery_count`、失传技术平均失传时长（tick）、再发明成功率。
6. **保密度**：未公开知识比例、外传事件数、垄断者市场份额（若经济模型有）、禁令/焚毁致副本损失量。
7. **分布**：按聚落/组织类型/技术深度分层；采用率与寿命都要分层报，不能只给世界平均掩盖地区差距。

---

## 6. 知识相关 schema 字段与跨流时序

### 6.1 跨流时序总表（03→04→06→07→05→03）

主链：**03 产出入库 → 04 选择/提交行动 → 06 学习·发明·采用 → 07 传播 `ReputationSignal` → 05 组织采纳/法令 → 03 再产出**。所有引用 id 都是真实外键，06 不复制他人权威字段。

| 步 | tick/时机（06 视角） | 谁写、写入口 | 产物/关键字段 | 06 的消费或写出 |
|---:|---|---|---|---|
| 1. 03 产出与入库 | 每个生产/试制批次结算 tick | 03 的结算/生产函数调用 02 库存账 API（同一 tick 事务协调器原子提交） | `ProductionReceipt{receipt_id, event_id, tick, actor_id, action_instance_id, attempt_no, recipe_version_id, compiled_recipe_id, status: completed|partial|failed, input_posting_ids[], output_posting_ids[], loss_posting_ids[], tx_id}`；`Transaction{txn_id, tick, reason, event_ref, postings[]}`；每条 `InventoryPosting{ledger_id, tx_id, tick, stock_id, resource_id, unit_code, delta:int, reason, event_id, counterparty_stock_id?}` 与 `stock_ledger` 一行一一对应 | 06 的 `TrialRecord` 只读引用 `production_receipt_id, inventory_txn_id, posting_ids[], event_id` 作为“真的做了、真的耗了材”的证据；`ValidationRecord` 的改善/经济性由这些回执与实测指标计算。06 不写库存、不伪造 receipt（旧字段 account/item_id/unit/subtype 是视图，不是权威） |
| 2. 04 选择与行动回执 | 04 在日/月槽决定“学/试/写/采用”时；回执在行动实例结算时写 | 04 选择层只提交 `ActionInstance`，由执行/结算层写 `ActionReceipt`（04 不伪造结果；最终字段以 04 修订稿 §1.8/§1.9 为准） | `ActionReceipt{receipt_id, action_instance_id, actor_id, template_id, decision_key, step_no, attempt_no, started_tick, settled_tick, terminal_status: completed|failed|cancelled, check_result?: critical_success|success|failure|critical_failure(来自10), inventory_posting_refs[], evidence_ids[]}` | 06 读 receipt 的 `terminal_status/settled_tick/check_result` 决定是否进入 `TrialRecord/Invention` 结算（completed 且有成功证据才可）；`attempt_no` 对齐 R 的 attempt（06 对自身动作分配并落盘，重放不改）。04 的 `CollectiveDecision`（契约 F.1 完整 13 字段，`outcome ∈ passed|rejected|invalid|tabled|no_op`，`closed_tick` 必填）可用于组织内“是否试/采用/禁”的上游授权 |
| 3. 06 学习/发明/采用 | 日界 `T%24==0`、月界 `T%720==0`、试制结算 tick | 06 的结算函数（§1.7、§3.4、§4、§5.2）；写 02 的 `persons.skills / Knowledge` 扩展、03/07 读的 06 领域记录 | `Invention`, `TechState`, `RecipeVersion`, `ObjPrototype`, `TrialRecord`, `ValidationRecord`, `AdoptionTrial`, `Adoption`, `FirstAuthorship`, `CheckReceipt?`（10 签发的检定回执引用） | 06 写技能/知识/掌握；写 `Invention` + `event_id`（新成功才可能升 S1/S2）；写 `RecipeVersion/ObjPrototype` 的 `validated/stable`、`AdoptionTrial` 与 `Adoption`（唯一写入口 `KNOW.record_adoption(adoption)`，§6.2）；发 `ReputationSignal` 请求（§6.1 下一步）。**没有任何步骤 06 直接写 `ReputationSignal.received` 或 07 声誉数值** |
| 4. 07 传播名声 | 传播/接收发生的 tick（不晚于产生后下一传播周期，不保证到达） | 06/05 的请求通过 `PROP.enqueue_signal(signal, channel_ref, due_tick)` 入队；07 的 `PROP.deliver(envelope_id)` 同事务追加 `ReputationSignal.received`；`REP.apply_received(received_id)` 只写接收者私人印象 | `ReputationSignal{signal_id, subject_ref, source_tick, cause_ref, request_id, dimension: recognition|esteem|trust|infamy, audience_scope, evidence_refs[], visibility: private_report|public_announcement}`（07 §1.5 定稿字段，名称不改）；`ReputationSignal.received{received_id, signal_id, request_id, receiver_person_id, received_tick, evidence_id, envelope_id, hop}`；幂等键 `(signal_id, receiver_person_id, envelope_id)`；`PROP.deliver` 后 `REP.apply_received(received_id)` 只写接收者私人印象，不直写 Tie/投影 | 06 只提供 `signal` 请求（`subject_ref`、`cause_ref` 如 `FirstAuthorship.first_event_id`、`Invention.invention_id`、`ValidationRecord.validation_id`、`Adoption.adoption_id`，`evidence_refs` 指向真实事件），经 `PROP.enqueue_signal` 交 07；`audience_scope` 限定可见范围。06 读 `received` 仅用于 §5.2 的 `prestige` 聚合或指标；不写它、不写全局分 |
| 5. 05 组织采纳/法令 | 05 的会议/决策 tick（collective_decide 返回即写） | 05 写 `CollectiveDecision`（13 字段）、`ActFact`、`Decree` | `CollectiveDecision{…完整 F.1 的 13 字段…}`、`Decree{decree_id, issuer_org_id, ...}`（05 定稿字段）、`Adoption.authority_ref → decision_id/decree_id` | 06 的 `Adoption` 可引用 `authority_ref`；06 在 §5.2 读 05 的采纳/禁止决议作为 `prestige/risk/compatibility` 或合规输入；05 读 06 的 `Adoption`/`adopted_org_ids` 计算组织状态。05 **不建 Adoption 表**；06 **不写** `CollectiveDecision`（它由 04 的 `collective_decide` 同事务返回写） |
| 6. 03 再产出 | 采用后下一生产 tick（日/季节日程） | 03 按 12 编译出的 `ExecutableRecipe` 与 06 的 `recipe_version_id` 生产；结算写 `ProductionReceipt` 与 `InventoryPosting`（同步骤 1 写入口） | 复用步骤 1 的 `ProductionReceipt/InventoryPosting`；引用 `recipe_version_id` + `compiled_recipe_id` | 06 只读 `ProductionReceipt`：常规使用周期满 720 tick 无严重失败、且产出回执连续 → §5.2 调 `KNOW.record_adoption(adoption)` 写 `Adoption{status="adopted"}`，可置 `RecipeVersion.status="stable"`。03 不读被截断热缓存，不代发技能；只有 `validated` 配方可进入正式生产，`draft/rough` 只允许作者/同户的试制消耗 |

**典型一次喂食槽创新的端到端顺序**（所有箭头都是只读/引用，不是自动升级）：

1. 03 已有 O0069/R0069/P0069 静态条目；12 编译木/陶/石路线 → `compiled_recipe_id`。06 的 `RecipeVersion` 外壳记录 `recipe_version_id → compiled_recipe_id`。
2. 04 选择“户主/木匠试制改良槽”；01 排 1–4 实际人日；结算层给 `ActionReceipt`；10 给 `CheckReceipt`（DC15，普通成功）。
3. 03 扣木材 0.02–0.06 m³，写 `ProductionReceipt` 与 `InventoryPosting`；06 写 `TrialRecord(stage=rough)`、`ObjPrototype(status=prototype)`、`RecipeVersion(rough=true, draft)`。
4. 合格者（≥25）做两次独立验证、≥1 次他人按记录复现；每次 3 有效工作日 → 回执与 10 检定；06 写 `ValidationRecord` → `validated`。
5. 06 构造 `ReputationSignal` 请求（subject=作者，cause=validation/trial event，dimension=esteem/recognition，visibility=private_report|public_announcement）→ `PROP.enqueue_signal(signal, channel_ref, due_tick)` → 07 `PROP.deliver(envelope_id)` 写 `received`（幂等键 `(signal_id, receiver_person_id, envelope_id)`）→ `REP.apply_received(received_id)` 写接收者私人印象（可能影响 §5.2 `prestige`）。
6. 05 的行会/家户决议（`CollectiveDecision`/`Decree`）可给 `AdoptionTrial.authority_ref` / `Adoption.authority_ref`（→ `decision_id`/`decree_id`）；06 的试用 `AdoptionTrial{status=trial→passed}` 与通过后 `Adoption{status=adopted}`（`KNOW.record_adoption` 写）、`adopted_org_ids` 回给 05/07。
7. 03 按 `stable` `RecipeVersion` 与 12 `ExecutableRecipe` 量产 → 新的 `ProductionReceipt/InventoryPosting`；07 可再传播采用事实的声誉。**闭环里没有任何一步因年份改变状态。**

### 6.2 知识相关 schema 字段一览

（对齐 `02-state-data-model.md` §4.8；**不另建平行主账**。`[02]` 为 02 已有权威字段，`[扩展]` 为本文新增/建议；全部 snake_case，全部时间为 int64 tick。）

```
# ---------- 个人侧 ----------
persons.skills[skill_id] := { grade:0..100, xp:int>=0 }                 # [02] 技能权威
SkillStateExt { person_id, skill_id, peak:0..100, last_used_tick }      # [扩展] 缺省 peak=grade

Knowledge {                                                              # [02] 个人内化之知；无组织行
  knowledge_id: KNW…, person_id, subject_kind="tech", subject_ref: T####,
  mastery_q:0..100, accuracy_q:0..100, confidence_q:0..100,              # 懂 / 对 / 信，三者分开
  acquired_tick, last_used_tick, source_event_id?, source_blueprint_ids[],
  status: active|forgotten
}
TechPractice {                                                           # [扩展]
  person_id, tech_id: T####, practical_ok:bool,
  evidence_trial_ids[], last_success_tick?
}
ReadMemory { reader_person_id, blueprint_id: BP…, comprehension:0..100,  # [扩展] 只记读过与记住多少
  encoded_tick, last_recall_tick?, decay_state }

# ---------- 内容作品：02 Blueprint 统一承载；不是 139 原型才叫蓝图 ----------
Blueprint { blueprint_id: BP…, source_book_proto_id? -> B####,            # [02]
  kind: masterpiece|technical_record|recipe_manual|archive|other,
  title, language, author_person_ids[], created_tick,
  covers_tech_ids[], quality_q, accuracy_q, completeness_q,
  content_ref, content_digest, revision_of? -> BP…, status }
BlueprintMeta {                                                           # [扩展] content_meta，按 kind 取用
  blueprint_id, units, script_id, canon_model:"unique-first-authorship",
  origin_role: first|commentary|revision|adaptation|derived|reauthored,
  anonymous_publish, edition?, lead_author_id?, linked_proto_tech_ids[],
  quality_breakdown{c,k,l,d}, source_refs[], requires_snapshot[],
  recomposed_from_memory?, covers_object_refs[], new_def_ref?,
  verification{validator_person_ids[], trial_ids[], validation_ids[]}
}
# 首著唯一性见 §2.2；只有 main 的 FirstAuthorship 是权威；Blueprint.origin_role 只是该 BP 的角色。
# 是否灭绝(extinct)由“无可用副本且无读者”派生，不写死在 Blueprint；copies 从 BookCopy 反查。

FirstAuthorship {                                                        # [扩展] 唯一首著索引，06 独占写
  prototype_id: B####, blueprint_id: BP…, author_person_ids[],
  first_tick, first_event_id, canon_model:"unique-first-authorship"
}
BlueprintDraft { draft_id, source_book_proto_id?, blueprint_kind?, proposed_new_def_ref?,
  author_person_ids[], org_id?, started_tick, progress_units, total_units, pace,
  status: active|paused|abandoned|completed, material_used, last_progress_tick }

# ---------- 物理书：02 的 ObjectInstance 子类型 ----------
BookCopy { object_id: OBJ… (PK & FK), blueprint_id: BP…, copy_kind: manuscript|print,   # [02]
  fidelity_q, completeness_q, legibility, copied_from_object_id?, copied_by_person_id?,
  copy_tick?, access_policy_ref? }
# condition_q/lifecycle/owner_ref/holder_ref/location_ref 继承 ObjectInstance 行。

# ---------- 组织/知识领域：视图或扩展 ----------
OrgKnowledge { org_id, holdings[{blueprint_id, copy_object_ids[], condition_agg, access_policy}],
  access_policy: open|members_only|secret|banned, loan_policy, copy_policy,
  secrecy:0..1, reader_member_ids[] }                                    # [扩展/视图]
KnowledgeAccessRule { rule_id, issuer_org_id, target_kind: blueprint|tech|topic, target_id?,
  topic_key?, kind: banned|restricted, jurisdiction[], enforcement:0..1,
  penalty, start_tick, end_tick?, authority_ref? }                       # [扩展] 禁令来源可指 05 决议

# ---------- 技术、经验、传播 ----------
ReputationSignal { signal_id, subject_ref, source_tick:int64, cause_ref, request_id,
  dimension: recognition|esteem|trust|infamy, audience_scope, evidence_refs[],
  visibility: private_report|public_announcement }                       # 07 定稿 §1.5；06 只发请求/读
ReputationSignal.received { received_id, signal_id, request_id, receiver_person_id,
  received_tick:int64, evidence_id, envelope_id, hop }                   # 07 PROP.deliver 独占写；06 不写
Invention { invention_id, tech_id, tick:int64, person_ids[], lead_person_id, team_org_id?,
  success:true, rediscovery:bool, parallel_invention:bool, candidate_skill_snapshot[],
  resources_consumed[], p_used, attempt_no, random_ref{domain,tick,actor_id,action_id,step_no,attempt_no,draw_tag},
  draw_value, event_id, evidence_refs[] }                                # [扩展] 事件记录
TechState { tech_id, ever_invented:bool, ever_stage:0..5, first_invention_id?,
  first_invention_tick?, lost:bool, rediscovery_tick?, agenda_credit:0..0.8,
  failed_batches_total:int, adopted_org_ids[], history[] }               # [扩展] 当前投影/缓存
FailedBatch { tech_id, tick:int64, person_ids[], tried_routes[], k_delta:1, evidence_refs[], event_id? }  # [扩展]
Demonstration { demo_id, tech_id, actor_person_id, tick:int64, place,
  observer_ids[], gains[{person_id,du,dL}], blueprint_id?, event_id? }   # [扩展]
Adoption {                                                               # [06 写] 唯一写入口 KNOW.record_adoption(adoption)；05/07 只读
  adoption_id, org_id, tech_id?, recipe_version? (= recipe_version_id，07 读模型名),
  started_tick:int64, users[], cycles_ok:int, status: adopted|abandoned, abandoned_tick?,
  # 以下为可选扩展（07 可忽略）
  recipe_version_id?, trial_ids[], validation_ids[]?, last_cycle_tick?:int64,
  authority_ref? -> decision_id/decree_id
}
AdoptionTrial {                                                          # [06 写] 试用登记；不进 Adoption，故 07 读模型无需识别新状态
  adoption_trial_id, org_id, tech_id?, recipe_version_id?,
  cycle_no:int>=1, attempt_no:int>=1 (=cycle_no), started_tick:int64,
  status: trial|passed|failed|abandoned, trial_ids[], authority_ref?
}
# Adoption 与 07 §1.5 的读模型字段一致（含 recipe_version 名；status 仅 adopted/abandoned）；recipe_version_id 是同一值的 06 内名。
# 旧稿 Adoption 无 recipe_version/authority_ref；本版补。05 不建 Adoption；05 的 CollectiveDecision/Decree 供 authority_ref。
# 06 写 AdoptionTrial(trial→passed|failed) 与 Adoption(adopted→abandoned)；S5 的 adopted_orgs 由 Adoption.status=adopted 派生。
# 只有 AdoptionTrial.status=passed 且随后连续 720 tick 常规使用无严重失败，才写 Adoption.status=adopted 并使该 RecipeVersion 可置 stable。

# ---------- 物件/配方创新：运行时扩展；静态 object-catalog 只读 ----------
InnovationNeed { need_id, problem_key, context, magnitude, affected_ids[],
  detected_by: person_id|org_id, tick:int64, status: open|addressed|abandoned }
TrialRecord { trial_id, stage: rough|validated, proto_id?, recipe_version_id, actor_ids[], tick:int64,
  result, metrics{}, failures[], injury?, materials_used[], evidence_refs[],
  check_receipt_id?, production_receipt_id?, inventory_txn_id?, posting_ids[], event_id? }
ProductionReceipt { receipt_id, event_id, tick:int64, actor_id, action_instance_id, attempt_no,
  recipe_version_id, compiled_recipe_id, status: completed|partial|failed,
  input_posting_ids[], output_posting_ids[], loss_posting_ids[], tx_id } # 03 已有；06 只读
InventoryPosting { ledger_id, tx_id, tick:int64, stock_id, resource_id, unit_code,
  delta:int, reason, event_id, counterparty_stock_id? }                  # 03/02 已有；06 只读
RecipeVersion {                                                          # 06 的版本外壳；不重定义 12 编译字段
  recipe_version_id, compiled_recipe_id -> 12 ExecutableRecipe.compiled_recipe_id,   # 已编译/validated 后必填；12 定稿字段
  base_object_id? -> O####, base_recipe_id? -> R####, proto_id?,
  version, parent_recipe_version_id?, rough:bool,
  status: draft|validated|stable|deprecated,
  author_ids[], created_tick:int64, validated_tick?:int64, stable_tick?:int64,
  trial_ids[], validation_ids[], evidence_refs[]
}
# 12 唯一提供：inputs/outputs/byproducts/loss、required_skills、tools/stations、duration_ticks、process_ref、
#   valid_tech_ids、compiled_recipe_id；03 的 NormalizedRecipe 指向 12 的编译输出（最终字段以 12/03 定稿为准）。
# 06 不再定义 min_skill、inputs、alternatives、required_skills 或任何编译数量字段；本表只包裹指向 12 的 compiled_recipe_id。
ValidationRecord { validation_id, proto_id, recipe_version_id, baseline_ref, trial_ids[],
  check_receipt_ids[], metrics{}, improvement_q:0..1, improvement_min:0.10,   # 默认 10%
  safety:bool, function:bool, economy:bool, reproducibility:bool,
  validator_person_ids[], reproducer_person_id?, reproducer_is_other:bool,
  outcome: validated|failed|inconclusive, tick:int64, event_id? }
ObjPrototype { proto_id, base_object_id? -> O####, base_recipe_id? -> R####, name,
  owner_kind, owner_id, new_def_ref?, recipe_version_id, trial_ids[], validation_ids[],
  status: idea|prototype|validated|stable|abandoned, author_ids[], created_tick:int64,
  origin_need_id? }
# 静态目录已有 O0069/R0069/P0069；运行时 base_object_id 可指它。草稿键 W-OBJ/W-RCP 仅为本地占位，不冒充 02 OBJ… 实例或静态 O####。
```

- 所有时间用 tick，伪代码中的当前时刻一律是整数 tick 参数。1 tick=1 游戏小时，不写进字段名。
- `u`、`practical_ok`、`L` 是公式记号：落盘分别读 `Knowledge.mastery_q`、`TechPractice.practical_ok`、`persons.skills[s].grade`。不存在第二个 `PersonKnowledge{u}` 主表。
- 缺失行读作 0/false；但「没有记录」与「记录为 0」在审计上要区分，首次写入必须有来源事件。`status=forgotten` 的 Knowledge 不删除，只退出当前判定。技能被挤出热缓存不等于 0。
- 质量 0–100 为整数读数；`accuracy_q/confidence_q` 的量程同上。`ReputationSignal` 与 `received` 归 07 权威，06 只读 `received`、只写信号请求/证据引用，不建第二个名声表；`CollectiveDecision`/`Decree`/`ActFact` 归 04/05，06 只引用 `authority_ref`。


---

## 7. Scope 与 MVP（C0/C1/C2/C3）

**分级原则**（契约 E）：C0 = 内核/纯约定与单元；C1 = Integrated MVP-0 唯一出口；C2 = 完整知识闭环；C3 = 压测标定（不是 C1 门槛）。完整知识闭环（全 567 技术概率、139 部名著首著竞争、全渠道传播、行会/书院/印刷/禁令/失传再发现、完整组织采用）是 **C2**，不是 C1。大传播属 07 的 C2；06 只提供信号与接收消费。

| 级别 | 06 的范围 | 必须通过 |
|---|---|---|
| **C0 内核/约定（C0）** | 整数 tick 常量（24/720/8640）、日界/月界纯函数、`R("knowledge",…)` 键格式与白名单、枚举/单位/schema、静态目录只读索引；不依赖真实时钟或外部年份 | BM-KNOW-00 |
| **C1 最小闭环（C1）** | 一条喂食槽**粗原型**路径（O0069/R0069/P0069 真实字段与 12 编译的粗试制路线；产出仅 draft、限作者/同户本地试用；不要求验证配方、`Adoption` 或 stable）；一项书/记录的最小学写读传样例；技能日结算+退化+4 槽轻量等价；与 07/04 的接口回读（E2E-1 在 06 只验 received 只读/不写全局分；E2E-2 归 C2） | BM-KNOW-01、05a、06a、07a、08、12a、E2E-1 接口回放 |
| **C2 完整知识闭环（C2）** | 喂食槽验证配方→组织采用（720 tick）→stable 全链（BM-KNOW-12b/13a、E2E-2）；567 技术全量候选/概率/era、个人掌握与失传再发现；139 部名著全原型首著竞争与非首著/重写；通用手册质量与校订；全部传播渠道、书市/印刷/藏书、禁令焚毁、保密外泄；多组织/全生命周期采用；全指标报表；08/12/13 的完整组织版 | BM-KNOW-02、03、04、05b、06b、07b、09、10、11、12b、13a、13b、E2E-2、全量 E2E-1（07 主责） |
| **C3 压测标定（C3）** | 大人口/长时程/高频月槽的性能、内存与稳定性 profiling（非 C1 验收）；例如 10k 轻量人物 × 100 游戏年、全量 567 候选的月槽吞吐。数值是待测目标，不是合格线 | BM-KNOW-14；报告 p50/p95/内存，不承诺毫秒 |

**C1 的最小数据装载**：只读校验静态对象/配方/工艺/资源中与喂食槽**粗原型**相关的真实条目（O0069/R0069/P0069 与 12 编译的粗试制路线 `rcp_act_trial_trough_rough_v1`），加上至少一条技术记录与一本/份可读书写材料的原型；**不要求装载全部 567 技术/139 本书**；真实目录已有 260 条，可直接作为只读输入。石槽/陶槽量产路线与验证/采用所需字段留 C2。C1 的人物是 5000 轻量活人 + ≤64 细算缓存（契约 E）；技能/知识权威底账不因轻量截断。

| 顺序 | 实现项（按阶段） | 级别 |
|---|---|---|
| M-1 | 技能：通道、`U_eff`、`need(L)`、退化、轻量 4 槽与底账等价；日界结算 | C1（BM-08） |
| M-2 | 最小 TechState/Invention 单条夹具与喂食槽粗原型（`r0=10`）所需的知识字段；验证段（`min_skill=25`）所需字段、全量概率模型与 567 候选留 C2 | C1 最小 / C2 全量 |
| M-3 | 写作最小样例：真实作者、资格、时间、材料、`unique-first-authorship` 的 `complete_book` 写入口；原稿 1 份；首著同 tick 全序（多候选竞争可先用两原型/两草稿夹具，C1 做“同一 moment 两个有效提交”也可） | C1（BM-05a、06a） |
| M-4 | 抄写/阅读/流通最小版（一份书/记录 → 1 个 `BookCopy` → 1 名 G01 达标读者用 `read` 抽中 → `u` 增、不自动 can_do） | C1（BM-06a、07a） |
| M-5a | 喂食槽粗原型：need → 粗原型（r0=10，DC15，一次普通成功，1–4 人日、1–5 自然日，仅 author/同户本地）→ `ObjPrototype(status=prototype)` + `RecipeVersion(status=draft, rough=true)` | C1（BM-12a） |
| M-5b | 喂食槽验证与采用：验证（≥25，3 有效工作日/次，≥2 独立成功含 ≥1 他人复现，改善≥10%，四项全过）→ validated → 家户/工坊采用 720 tick → stable，及 E2E-2 全链 | C2（BM-12b/13a、E2E-2） |
| M-6 | 全量：139 名著首著竞争、全技术概率、全渠道（行会/书院/书市/印刷/迁徙/市场/战争）、保密/禁令/焚毁、失传再发现、完整 Adoption 生命周期、指标 | C2 |
| M-7 | 压测 profiling | C3 |

**MVP 先不做/后做**（C2）：喂食槽验证配方→组织采用→stable 与 E2E-2；精确印版库存与排字经济；全自动名著情节生成（文本只存摘要/质量/关联，不生成全文）；复杂全球贸易价格；组织内部政治对知识政策的动态博弈；跨技能迁移（默认 0）；书文的全文语言学；印刷字体/识字率的年代硬曲线。C2 项不是删除，只是不在 C1 验收。数值都取本文默认；缺数据字段用 `?` 并打日志，不静默假设。

**性能约束**：`persons.skills` 与 `Knowledge` 的权威底账不截断；C1 可只把每名轻量人物的 4 个技能槽与少量活跃 Knowledge 行放内存，其余按需读底账；发明评估按 720-tick 月槽在候选池抽样，不做 567×N 每 tick 全量；日增量只在 `T%24==0` 结算，月槽只在 `T%720==0` 按 `(tick, org_id)` 稳定顺序结算；指标由事件账本重算。C1 只跑 8 游戏年 T=0..69120（next_tick=69121）的契约夹具，不要求“跑满所有历史年”。

---

## 8. 可执行验收（BM-KNOW，分级）

> 以下是对**引擎实现**的验收规格，不是本稿运行时结果。夹具用固定 seed、统一 1 tick=1 游戏小时；每个用例在单元/集成测试中可设初态并调用对应 tick。断言必须真的跑过；本稿未执行。每行标题即级别。

| ID | 夹具 / 操作 | 通过断言 |
|---|---|---|
| **BM-KNOW-00 时基/随机契约（C0）** | 单元：对 `R` 同参数重复调用；列出 `draw_tag` 白名单；静态扫描 06 模块代码与事件日志。 | 同 `(domain="knowledge", tick, actor_id, action_id, step_no=0, attempt_no, draw_tag)` 恒返回同一 u64；`attempt_no` 单调落盘；白名单外 tags 抛错；代码/日志无全局/共享可变 RNG、旧哈希派生或时间种子；日界断言仅 `T%24==0` 调用日增量，月槽仅 `T%720==0` 且按 `(T, org_id)` 全序；`era` 只依赖 `floor(T/8640)` 与原型年差，不读系统时间/外部年份。 |
| **BM-KNOW-01 年份不触发（C1）** | 夹具：所有人物不排试验/写作、无资源变化；虚拟钟 T 从 0 空转到 69120（8 游戏年），跨过 567 技术原型的历史元年；另取同样初态只把“原型年先验”设为会让 Δ 变化的夹具再跑 30 个 720-tick 月（无行动）。 | 两种跑法 `Invention` 数=0、`Blueprint`/`BookCopy` 数不增、所有技术 `ever_stage=0`、`lost=false`；`era(T)` 恒在 [0.15,1.15] 且 >0；除 `era` 概率因子外没有由年份/月龄写状态或发事件的代码路径。C1 不做全 567 装载：只用至少 3 个原型（含一个会被 Δ 影响的）做边界夹具。 |
| **BM-KNOW-02 硬前置不能跳（C2）** | 夹具：T0327 瓷器候选满足技能（H01 满级）、资源足、条件理想；令必需前置 T0314 釉无任何人 `can_do`（即使有书也算）。做 1000 个 720-tick 月批次或等价枚举。 | 成功数=0，无 `Invention(tech_id=T0327)`，`ever_stage=0`；尝试记录显示被硬闸门拒且不计 p/不扣试验料。补 T0314 由另一成员 `can_do` 后成功 >0；再删 T0309 陶窑则为 0。 |
| **BM-KNOW-03 技能/核心资源闸门（C2）** | 夹具：T0327 全部前置有人 `can_do`；唯一候选 H01 低于 `r_s(T0327)=min(75,25+5×depth)`；跑批次。再提到门槛但 core「普通黏土」不可得；最后两者齐。 | 前两种 `p=0` 且成功 0；补齐后成功 >0。`optional` 缺不拒绝；`common` 至少一条路线可成即可（不是全齐）。核心材料名称/路线以 12/资源文档为准；不拿 `min_skill=25` 代替 `r_s`。 |
| **BM-KNOW-04 发明须真实作者并当场掌握（C2）** | 在月界用 `invent` 成功结算，检查 `Invention`/`TechState`/`Knowledge`。 | 每条成功 `person_ids` 非空、均为当时活着的真实 person id；`tick` 为该月界、`random_ref.tick==tick`、`draw_tag=="invent"`、`attempt_no` 与落盘一致；lead `mastery_q≥70`、`practical_ok=true`、各技能 ≥`r_s`，随后 `can_do(T)=true`、`ever_stage≥2`；`first_invention_id` 只首次写入；无“系统/历史人物/无作者”发明；同 tick 多成功仅 1 个 first（按 (tick,event_id)）。 |
| **BM-KNOW-05a 真实作者与唯一首著入口（C1）** | 最小样例：一个合格活人 A 写完一本 prototype 的作品 `BlueprintDraft` 并 `complete_book`；检查 `FirstAuthorship`、`BlueprintMeta`、`BookCopy`。另造无资格/无材料/无来源的尝试。 | `FirstAuthorship(prototype_id)` 恰 1 条且 `blueprint_id`=A 的作品，`author_person_ids` 为真实 person id，不取基线史实作者；无资格/无材料/无来源不生成 `Blueprint`；`Blueprint` 数+1、`BookCopy` 原稿+1；`origin_role="first"`、`canon_model="unique-first-authorship"`；无 `multi_origin` 分支可开。 |
| **BM-KNOW-05b 首著竞争全序与非首著（C2）** | 夹具：两位以上合格活人 A、B 对同一 `B0001` 各自独立 `BlueprintDraft` 且都有效完成；安排同一 tick 完成、交换提交事件顺序；另一夹具让 B 在 A 首著后写同题材稿/重写失传原著。 | 按 `(tick,event_id)` 最小的成书提交成为唯一 `FirstAuthorship`；落败者 `origin_role∈{commentary,revision,adaptation,derived}`，绝不改 `FirstAuthorship`；`FirstAuthorship` 全局每个原型至多一条；失传后再写是 `reauthored`/新 BP、不改 first；同名作者/不同地点/年份都不影响裁定；写入口只有 `KN.complete_book` 且重放同一 `event_id` 幂等。 |
| **BM-KNOW-06a 复制才增数（C1 最小）** | 1 个 `Blueprint`、1 个母本 `BookCopy`。依次做：抄手 G01<20、缺写材/工具→尝试；配齐后按 `720×units/pace` tick 完成 1 次手抄。 | 未配齐副本数不变。完成后新增 1 条 `BookCopy(object_id=OBJ…)`，同 `blueprint_id` 的 copies 1→2，`Blueprint` 数仍 1；新行有 `copied_from_object_id`、`copied_by_person_id`、`copy_tick`、`fidelity_q`；母本仍在（condition 可下降）；`copy` 抽样只影响有界噪声不改变完成与否。 |
| **BM-KNOW-06b 印刷与破损（C2）** | 以印刷技术/工坊/版材/油墨跑一次 `edition_batch`；再令副本 condition 自然/事件降低到 0。 | 印刷使 `BookCopy` 增「每版数量」但 `Blueprint` 数不变；同版 `fidelity_q` 一致；`condition_q` 归零/事件→`destroyed`，从可读副本数剔除；自然衰减为每 8640 tick 1–3 点而非按真实年。 |
| **BM-KNOW-07a 有书≠会（C1 最小）** | 一个 `Blueprint(kind=technical_record)` 由组织持有（Q=70，condition 80）；成员未读、无 `Knowledge` 或无 u、不排实践；先推进 30 日（720 tick）无行动；再让一名 G01 达标成员读满 60 个有效日（1440 tick 内的有效阅读 tick），read 抽中；再安排一次成功试制。 | 初期所有成员 `mastery_q`/相关 grade 不变、`can_do=false`、无 `Adoption`。读后 `mastery_q` 上升且相关 grade ≤`U_book`，但 `practical_ok=false`、`can_do=false`；成功试制写 `TechPractice` 后才 `can_do=true`。无人能读或副本 condition=0 时不计 S3。 |
| **BM-KNOW-07b 组织文档化与 S3（C2）** | 组织藏书后升格组织文档化；再毁文档。 | 仅当持有可用 Q_eff≥45、condition≥30 且组织内可查阅时 S3；毁后目前无可用文档但 ever_stage 保留高水位；`OrgKnowledge` 入藏不是成员 Knowledge。 |
| **BM-KNOW-08 速率/上限/遗忘/轻量一致（C1）** | 同一人物同一起始 L=20、U_eff≥60、A=H=1、强度同，分别走 720 tick 的师承/文本/自练/观察（条件满足）；L 近 U；宽限过后长期不用；重病；轻量→重点→轻量。 | 720 tick（30 日）增益排序：师承>学堂>文本（可读时）≥自练>观察；任意结果 L≤U_eff；宽限期按 tick（手艺 2160，识字/算术 17280）过后每 720 tick 有下降、重病更快；返训不越 U；轻量往返后 `grade/xp/peak/last_used_tick`、Knowledge、TechPractice 保住不重掷；被挤出 4 槽但底账非零不得当 0；主技能不被挤出；只有日界 `T%24==0` 结算。 |
| **BM-KNOW-09 失传与再发现（C2）** | 仅 1 名 can_do 大师 + 1 份 Q≥45 可读技术记录；大师死亡并毁末本副本；再让合格新候选长期试验直至 `invent` 成功。 | 先 `lost=true`、显示 S6、`live=false`、`first_invention_id` 不变。再成功后新 `Invention` 且 `rediscovery=true`、`first_invention_id/tick` 不变、`lost=false`、`ever_stage` 不回退；新作者经 `u≥70/55` 更新可成为 can_do；若前置也失传则此前成功 0。 |
| **BM-KNOW-10 手册质量真实影响（C2）** | 同 T：作者甲 u=40 无一手试制；乙 u=85 多次成功试制、G01=60、A04=50、有他人校订；再让 Q=30 与 Q=70 手册给同起点读者同天数。 | `Q乙>Q甲`；仅 Q≥45 且条件可用的记录计入 S3；Q<30 时 `U_book` 更低、读者 u 增速/上限更低，不能替代实操；复制保真度下降→Q_eff 下降、校勘可恢复；作者资格不满足时只算草稿不计 S3。 |
| **BM-KNOW-11 禁令/焚毁只作用于副本与人（C2）** | 某辖区对已有 BP 宣布 ban（`authority_ref` 指向 05 决议）、辖内外副本与读者各若干；enforcement=1；另只烧辖内全部副本；再让读过者重写。 | 宣布/焚毁不改活人 `mastery_q`、`grade`；辖区外副本不被删；辖内按执行扣留/隐藏/销毁；无副本书但读过者可生成 `recomposed_from_memory=true` 新副本，Q×0.7–0.9；无副本且无读者 → BP `extinct`，技术若无人且无可用文档则 `lost=true`；06 不自行写 CollectiveDecision。 |
| **BM-KNOW-12a 粗原型段（C1）** | 夹具：养猪户 F05=30 有需求；木匠 Q 的 C01 或 L06：先设 <10 → 只能 idea；设为 `=10`、工具/木料齐（真实 R0069 木材 0.02–0.06 m³ 等，经 12 编译）；用 10 CheckResolver 正常 d20 DC15，普通成功；安排 1–4 实际人日（24–96 有效 tick）在 1–5 自然日。再设普通失败/失败两次。 | `<10` 不产出有效原型。`=10` + 普通成功 + 投入足 → `ObjPrototype.status=prototype`、`RecipeVersion.rough=true,status=draft`、`TrialRecord(stage=rough)`、实物 1 件；不得 `validated/stable`、不得可复制量产/市场教学（仅 author/同户本地试用）、不得发首著级荣誉；失败也耗材（InventoryPosting 真扣）、记 FailedTrial、不返成品；`CheckReceipt.check_result` 来自 10，`trial` 抽样不替代成功；所有时间用 24 tick/日换算，不按历史年。 |
| **BM-KNOW-12b 验证段（C2）** | 在 12a 成功的原型上：验证操作者技能 <25 → 不得进入 validated；设为 ≥25，每次 3 有效工作日（72 tick），安排两次独立成功（批次或人不同）、其中至少 1 次由他人按记录复现；关键指标改善（如浪费 20%→12%=40%≥10%）；四项设全过→过，再逐项设一项失败/改善仅 5%→不过。 | <25 的验证尝试不能置 validated；达到 25 且 2 次独立成功 + 他人复现 + 改善≥10% + 安全/功能/经济/可复制全过 → 写 `ValidationRecord(outcome=validated)`、`RecipeVersion.status=validated`、`ObjPrototype.status=validated`；任一不满足不过且不 `stable`；验证试制实耗经 03 回执记账；`reproducer_person_id≠author_person_id` 且按记录复现；此时才可被组织试用；`RecipeVersion` 只包 `compiled_recipe_id`，不重定义 min_skill/inputs 等 12 字段。 |
| **BM-KNOW-13a 采用需试用与周期（C2，家户/工坊版）** | 组织 O 已暴露且成员能照读/学会，需要真但未试用；先 720 tick 只宣传不给材料/时间；再做一次成功试用后停产 720 tick；再连续一个完整 720 tick 周期常规使用且无严重失败（期间 03 `ProductionReceipt` 连续、`InventoryPosting` 守恒）。 | 只暴露/宣传：`AdoptionTrial` 无记录、`Adoption` 无记录、`adopted_orgs=0`、`ever_stage<5`。试用成功但未连续使用：只写 `AdoptionTrial{status=passed}`，不写 Adoption。连续 720 tick 后由 `KNOW.record_adoption(adoption)` 写 `Adoption{status=adopted,cycles_ok≥1,recipe_version,...}`（06 写），`adopted_orgs+1`、S5、`RecipeVersion.status="stable"`；撤销后写 `Adoption.status=abandoned,abandoned_tick`，`adopted_orgs` 移除但 `ever_stage` 保留 S5；`adopt` 调用 `attempt_no=cycle_no` 落 `AdoptionTrial`，`prestige` 只来自 07 received。Adoption 无 trial 状态。 |
| **BM-KNOW-13b 全组织采用与指标（C2）** | 多组织/多技术采用、拒绝、废止、跨组织传播；重算指标账本。 | `adoption_rate/person_can_do_rate` 分子分母可对账、0–1；`time_to_adoption/time_to_document` 以 tick 计且能回查事件；停产会移除 adopted_orgs 但不回退 ever_stage；05 不建 Adoption，07 不写 Adoption；`received` 只由 07 `PROP.deliver` 写。 |
| **E2E-2 喂食槽到可复制工艺（C2，主责 06/03/12）** | 按评审 §6.3 固定 seed：P（F05≥25/30）与 Q（C01/L06≥25/30）木料/工具/工位齐；P 提需求 → Q 按 D 的 r0=10/DC15 做粗原型（1–4 人日、1–5 自然日、仅同户）→ 修复后产出 prototype/RecipeVersion + 实物 → Q 记录步骤（有写材与技能）→ 邻居 R 借看样品、按记录做验证复现（CheckResolver 的 DC 按 10 给定、不高于原创；R 资格≥25）→ 新槽入 P 家畜圈按 03 饲喂/浪费/增长参数运行 30 日（720 tick）→ 满足 ≥2 独立成功、≥1 他人复现、≥10% 改善 → validated → 组织采用周期 → stable。 | 每步扣料/工时守恒（`InventoryPosting` 与 `ProductionReceipt` 可对账）、失败不返已成产物、无技能/无工具不得成功、年份不自动解锁；试制/技能/知识在细算与轻量等价；两次 replay 终态 hash 与事件日志一致；饲料浪费下降与日增重相对基型有实测且 ≥10% 改善；稳定版才可复制量产；静态 objects 文件哈希不变。 |
| **E2E-1 传播/声誉接口回放（C1 接口回归，主责 07/04/05）** | 06 侧只验接口：一次 `FirstAuthorship`（C1 书/记录最小样例）产生 `ReputationSignal` 请求 → 07 `PROP.deliver` 写 `received` → `REP.apply_received` 写接收者印象；C1 只验 received 只读、无全局分（`ValidationRecord` 段与组织采用里读 received 聚合成 `prestige` 属 C2）。全链事件→情绪→关系→声誉→法律→决策由 07/04/05 的 E2E-1 主测。 | 06 发出的 `signal` 的 `cause_ref/evidence_refs` 可回查真实事件；`received` 每 `(signal_id,receiver_person_id,envelope_id)` 至多一条、只由 07 写；06 不写 `ReputationSignal.received`/不写全局 fame；同一 seed 两次回放事件日志一致；查询/展示不改值。 |
| **BM-KNOW-14 压测 profiling（C3）** | 10k 轻量人物 × 100 游戏年（3,600,000 tick）的月槽与日结算；全量 567 技术候选的稳定分槽。 | 不崩、无跨槽污染、日界/月界计数正确、`(tick, org_id)` 槽可重放；记录 p50/p95/内存。数值为待测目标，不作为 C1 合格线。 |

（除 C3 外均可用固定 seed 复现；02/03/04 的“1000 个批次”在单元里可用组合枚举/蒙特卡洛等价实现，判定看成功计数与 p 值。C1 不要求装载 567/139 全量，但 C1 的 BM-01/05a/06a/07a/08/12a 等夹具必须真跑；BM-12b、13a 与 E2E-2 属 C2。）

---

## 9. Lead v1.0.1 收口结果（原待定清单）

依据 `00-integration-contract.md` §H，下列 13 项均已关闭，不再有阻塞的跨文档选择：

1. **`script_equiv`：启用**。`T0405` 及其他纯书写系统类硬前置解释为「世上存在一种足够成熟、作者能读写的书写系统」，由 era/region 已发明文字系统候补；几何、算术、蒸汽机等仍为硬前置。22 本以楔形文字为硬前置的原型不再被异世界锁死。
2. **数值默认**：λ0=0.035、p_max=0.25、`r_s(T)`、era 的 250/500/0.15 系数、技能速率、宽限与退化、Q 权重、`U_book` 公式、采用 sigmoid 权重、`r0=10`、`min_skill=25`、`improvement_min=10%`、1–4 人日/1–5 自然日、每次验证 3 有效工作日等，全部登记于 13（属标定队列而非冲突；C1 用到的默认值记 parameter_version，验证/采用相关阈值随 C2 启用）。
3. **`ExecutableRecipe` 主键字段**：以 12 v1.0 为准，统一 `compiled_recipe_id`；06 `RecipeVersion.compiled_recipe_id` 指向它。`unit_code`、`duration_ticks`、`required_skills` 同样以 12 为准。
4. **回执/集体决定**：`ActionReceipt` 采用 04 §1.9 / 07 §1.5 同一结构，由执行/结算层写回，07 只消费终局回执及 `evidence_ids[]`；`CollectiveDecision` 用契约 F.1 的 13 字段、由 04 写，05 只校验/读；06 的 `authority_ref` 指向 `decision_id/decree_id`；05 不建 Adoption。
5. **CheckResolver 与复现**：10 v1.0.1 是唯一实现；粗原型由 DC15 的一次普通成功产出 draft；验证复现也用 10 的同一检定，DC=15（不高于原创）、技能加值只算一次 `floor(grade/10)`。06 不自算加值；验证资格仍按 D.2（grade≥25、3 有效工作日、≥2 独立成功含≥1 他人复现、改善≥10%、安全/功能/经济/可复制四项）。
6. **跨技能迁移与返训**：MVP/C1 不启用迁移；返训 ×1.5 为默认参数（13 观察/标定）；轻量 4 槽只属性能缓存，权威账不丢，资格判断查冷表。
7. **匿名著作**：内部保留真实 `author_ids`，公开展示可写「佚名/口传整理」；v1 不允许据展示反推追责。
8. **再著/非首著荣誉**：默认不与首著同酬；可给少量文化贡献/修订声誉，权重由 07/13 标定；首著唯一性按 E.6（`unique-first-authorship`）。
9. **禁书与执法**：本稿只给 exposure/辖区/罚则接口与 `authority_ref`；不细化刑罚，交 05/政治治安流程（C2）。
10. **多作者/合著/团队**：允许；`author_person_ids` 非空、须有 lead/第一执笔；署名次序与荣誉分配由 07/05/04 的集体决议按默认处理。C1 只做书/记录的最小学写读传。
11. **批量/批次**：C1 仅 12 实际编译白名单里的 5 条（含 O0069 喂食槽粗原型）可执行；其余 270 条仍 `non_executable`，未解析的 `needs_resource_link` 不得编译。BOM/产量单位/质量等级由 12/资源基线给出。
12. **`ReputationSignal.received`**：字段与写入口按 07 §1.5（`PROP.deliver(envelope_id)` 后 `REP.apply_received(received_id)`）；06 只 `PROP.enqueue_signal`，不回写 received 或全局投影。
13. **Adoption 与 AdoptionTrial**：06 的 `Adoption` 字段兼容 07（`adoption_id, org_id, tech_id?, recipe_version?, started_tick, users[], cycles_ok, status: adopted|abandoned, abandoned_tick?`），唯一写入口 `KNOW.record_adoption(adoption)`；试用态另存 `AdoptionTrial{..., cycle_no, attempt_no, status: trial|passed|failed|abandoned}`，不写进 Adoption，07 读模型无需识别 trial。`

---

## 10. 一页记忆

- **时基**：1 tick=1 游戏小时，24 tick=日、720 tick=月=30 日、8640 tick=年=360 日。06 日增量只在 `T%24==0`，技术月槽/采纳周期只在 `T%720==0` 并按 `(tick, org_id)` 稳定分槽；**无任何真实历史年份硬开关**（`era` 只乘概率，`year_index=floor(T/8640)`）。
- **随机**：只 `R("knowledge", tick, actor_id, action_id, step_no=0, attempt_no, draw_tag)`；白名单 `learn/invent/trial/copy/read/adopt/leak`；无全局/共享可变 RNG、旧哈希派生、时间种子、额外乘性噪声。
- **技能**：落盘 `persons.skills[s]={grade,xp}`，L=grade；`need=10+L`；`ΔL=P/(10+L)`，P 以 `days=h_eff/24` 计；速率师承1.5>学堂1.25>文本1.2>自练1.0>观察0.4；`U_eff=max(自练60,工具,书15+0.8Q,师L−3,观察≤40)+天赋±5`；宽限 2160 tick（识字/算术 17280），每 720 tick 退化；轻量热缓存 4 槽、权威底账不丢、被挤出≠0。
- **知识**：个人 `Knowledge`（`mastery_q=u`，另 accuracy/confidence）、`TechPractice.practical_ok` 另证；组织藏书/档案分开；139 部名著是原型，成书须真实作者+资格+来源+写材+时间；**`unique-first-authorship`**：每 prototype 按 `(tick,event_id)` 全序的首个有效成书提交是唯一 canonical first，其余只能抄/注/改编/修订/再著；失传后不改写首著。抄一次新 `BookCopy(OBJ…)`，可传错；禁书焚书不删人脑；全失可凭记忆重写 Q×0.7–0.9。
- **技术**：`ever_stage` S0→S1 发明→S2 个人掌握→S3 组织文档化→S4 示范→S5 采用，可跳步；`lost`=S6 当且仅当无人 `can_do` 且无可用技术记录；再发现新 Invention 不覆第一次。技术概率 `p=G×(1−exp(−0.035×(τ_days/30)×S×Apt×N×P×E×C×F×era/D))`，`D=1+0.35×depth`，`r_s=min(75,25+5×depth)`，p≤0.25；不另加运气因子、无随机点名。
- **物件**：真实目录 260 对象/配方/工艺（O0069/R0069/P0069 喂食槽；真实字段 `functions,materials,parameters,recipe_ids,process_ids,inputs,alternatives,labor_days,duration_days…`），旧 f/n/m/r/pr/par 作废。两阶段：**粗原型**相关技能≥`r0=10`、10 CheckResolver DC15、一次普通成功、1–4 实际人日（24–96 tick）、1–5 自然日、仅 author/同户本地试用，不得可复制量产/stable；**验证**≥`min_skill=25`、每次 3 有效工作日、≥2 次独立成功且≥1 次他人按记录复现、关键改善≥10%、安全/功能/经济/可复制全过 → validated；**再**组织采用并连续 720 tick 常规使用无严重失败 → stable。`min_skill` 只属验证段；`r_s` 只属技术；`r0` 只属粗原型。（C1 只验粗原型段；验证→采用→stable 属 C2，见 00 §I。）
- **12/03**：06 `RecipeVersion` 仅版本外壳 `recipe_version_id → compiled_recipe_id`；不重定义 `inputs/required_skills/min_skill`；`NormalizedRecipe` 指向 12，真实 qty 来自 12 编译的 `[qty_min,qty_max]`（缺省 min），实耗经 03 的 `ProductionReceipt` + `InventoryPosting`（stock_ledger 一行一 posting）。
- **跨流**：03 回执→04 选择(读 ActionReceipt，执行层写)→06 学习/发明/采用（写技能、Knowledge、Invention、RecipeVersion、ValidationRecord、**AdoptionTrial**；通过后 `KNOW.record_adoption` 写 **Adoption**）→06/05 用 `PROP.enqueue_signal` 发 `ReputationSignal`，07 `PROP.deliver` 写 `received`、`REP.apply_received` 写私人印象 →05 `CollectiveDecision/Decree` 给 `AdoptionTrial/Adoption.authority_ref`（05 不建 Adoption）→03 按 stable 配方再产出新回执。06 不写 received/全局分/CollectiveDecision，07 不写 Adoption。
- **Scope**：C0 契约/纯函数；**C1** = 一条喂食槽粗原型（BM-KNOW-12a，draft、仅作者/同户本地试用；不要求验证配方/采用/stable）+ 一项书/记录最小学写读传 + 日结算/轻量等价 + E2E-1 接口回放；**C2** = 喂食槽验证配方→组织采用（720 tick）→stable（BM-KNOW-12b/13a、E2E-2）、完整 567 技术、139 首著竞争、全渠道/保密/禁令/失传再发现/全指标；**C3** = 压测 profiling。BM-KNOW-12 拆 12a（C1 粗原型）/12b（C2 验证）；验收摘要见 §8。
