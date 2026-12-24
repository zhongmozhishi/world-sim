# 09 健康、伤病与人口

**集成修订 v1.0（2026-12-23）**

> 状态：正式规格（设计阶段，尚无实现/实测数据）。本文件是 **Health** 的唯一设计权威；所有阈值为可调的**设计默认**，不是医学剂量或史实期望。
> 对齐：[00 集成契约](00-integration-contract.md) 的 A（`1 tick=1游戏小时`，24 tick/日、30日/月、360日/年=8,640 tick/年）、B（`R(domain,tick,actor_id,action_id,step_no,attempt_no,draw_tag)`）、C（q/量纲/全员状态）、E（C0–C3）；数据落表与状态字段服从 [02 状态数据模型](02-state-data-model.md)；食物/水/库存/生产系数读 [03 生态、生产与消费](03-ecology-production-consumption.md)；事件曝光与关系/传播服从 [07 事件、网络与声誉](07-events-network-reputation.md)；规范检定只调 10 `CheckResolver`（实现前由 10 的正式稿冻结签名/四档名）。本文件不重定义这些模块的机制。

## 0. 职责与边界

- **Health 拥有**：生命周期的阶段与阈值；受孕/妊娠/分娩/哺乳；营养/水合/疲劳/体力连续量；`status_def` 与其日结/恢复；健康动作（进食、饮水、睡眠、休息、照护、基础草药、清创/止血、接生）的领域效果；健康事件（出生、死亡、老化、患病、康复、营养不足）；`R("health",...)` 的全部健康抽签；健康守恒不变量。
- **Health 不拥有**：食物/水的库存与摄取数值（03 产生 `NutritionReceipt`/`NutritionShortfall`）；疾病暴露概率与传染 hazard、关系 evidence、声誉（07）；任何检定公式/属性调整/四档结果（10）；动作排队、租约、tick 顺序（01）；属性/技能/记忆/情绪的存储（02/04/06）；科技、配方、资源标签（12）。
- 生命周期阶段只影响本文件的年龄规则、初始人口表与健康需求；**不直接改写 04 的情绪、05 的权利或 06 的技能**。死亡后的清理由 01/02 的 `on_death` 钩子和 05/07 的订阅处理；09 发出 `health.death` 并保历史。
- “活着的人”= 02 `Person.lifecycle.state=="alive"` 且 `PersonHealth.alive==true`；`alive` 是派生镜像，**权威状态是 02 的 lifecycle.state**。所有健康动作只接受活人作为行为人/目标（死亡后拒绝并返回显式错误，不能静默无事）。

## 1. 生命周期、年龄与健康档案

### 1.1 固定年龄算法（tick；不用 /365）

```text
day_index(T)     = floor_div(T, 24)                      // T>=0；bootstrap 的历史生日不改变 T
age_years(T,p)   = max(0, floor_div(T - p.birth_tick, 8640))
next_birthday_tick(p,T) = p.birth_tick + (age_years(T,p)+1)*8640
```

- `birth_tick` 是 int64；**只在 bootstrap 初始人口**允许为负（08 的 5,000 人用 `birth_tick=-(age*8640+birthday_doy*24)` 设置初始年龄，birthday_doy∈0..359），运行中出生的新生儿 `birth_tick=T_birth>=T`。负 birth_tick 不产生“T<0 的事件日志”：初始化只登记未来生日，不补记历史生日。
- 生日 tick 是绝对 tick `birth_tick+n*8640`（n≥1）；**不得**用“每个日历年 Jan 1 统一增龄”或公历生日。
- `health.on_aging_due(T,person_id)` 在 01 的 `fire_due_events(T)` 中、该 person 的 `HEALTH_AGING` 到期时调用；到期事件按 01 的 `(tick,type_priority,subject_id,event_id)` 排序，本文件的 `type_priority`: `HEALTH_BIRTH=10, HEALTH_AGING=20, HEALTH_DAILY_REVIEW=30`。生日当天若恰好分娩/死亡：先处理出生（新生命），再处理该 tick 的其他到期事件；已死者的 aging 事件由 `cancel_future_events(person_id)` 取消。
- `age_years` 在生日 tick 到达那一刻立刻用新值；`phase` 变更与 `health.aging` 事件同 tick 提交（事件里 `before.age/after.age`）。

### 1.2 生命周期阶段（4 个存活阶段 + 2 个一次性状态转移）

| 阶段 | 定义（按 completed age_years） | 起始 tick 示例（birth_tick=0） | 说明 |
|---|---|---:|---|
| `infant` 婴儿 | 0≤age<3 | T=0 出生；T=0..25,919 | 含 28 日（672 tick）新生儿脆弱窗 `neonatal_until_tick=birth_tick+672`（不新增阶段，只做风险/照护标记） |
| `child` 儿童 | 3≤age<15 | T=25,920（3岁生日） | 成长与营养不良易感；不可生育 |
| `adult` 成年 | 15≤age<60 | T=129,600（15岁生日） | 可生育/可作照护者；可劳动 |
| `elder` 老年 | age≥60 | T=518,400（60岁生日） | 老死风险自60岁生日开始按年计算；仍可生活/劳动到动作能力受限 |
| `birth` 出生 | 一次性转移，不是可停留阶段 | 出生 tick | `health.birth` 事件 + `BirthRecord`；新 Person/PersonHealth 同 tick |
| `death` 死亡 | 一次性转移，不是可停留阶段 | 任意 tick | `health.death` 事件；02 lifecycle.state=`deceased`；`phase` 保留死亡前最后阶段，`alive=false` |

- 初始 5,000 人的 age 分布为 `infant 0..2（300）→ child 3..14（1200）→ adult 15..59（2900）→ elder 60..84（600）`，与 [08 世界生成](08-world-generation.md) §7.3 同一表。**阈值改一个必须两份同改**。
- **初始值**（每个活人自 T=0 起就有）：`nutrition_q=9000, hydration_q=10000, fatigue_q=0, vitality_q=10000, nutrition_band="ok", hydration_band="ok", fatigue_band="rested", growth_stall_days=0, growth_ok_days=0, stunted=false, lactation_active=false, lactation_until_tick=0, postpartum_until_tick=0, care_credit=0`。初始 `statuses=[]`（无病伤），`birth_tick`/`phase`/`sex` 由 08 population slot 写入。

### 1.3 持久档案（已登记入 02 §4.19–§4.23；命名与 02 的 `statuses` 协调）

```text
PersonHealth {
  person_id: string,                        // PK；02 person 的外键
  phase: "infant"|"child"|"adult"|"elder",   // 死亡后保留最后阶段
  sex: "female"|"male",                     // 出生固定；受孕仅 female
  alive: boolean,                           // 镜像，权威=Person.lifecycle.state
  birth_tick: int64,
  nutrition_q: int,                         // 0..10000，连续量
  nutrition_band: "ok"|"mild"|"moderate"|"severe",
  hydration_q: int,                         // 0..10000
  hydration_band: "ok"|"mild"|"moderate"|"severe",
  fatigue_q: int,                           // 0..10000；0=充分休息，10000=力竭
  fatigue_band: "rested"|"tired"|"exhausted",
  vitality_q: int,                          // 0..10000，死亡阈=0
  growth_stall_days: int,                   // 0..; <15岁按日累计
  growth_ok_days: int,                      // 仅供成长统计
  stunted: boolean,                         // <15岁累计 stall>=30 后永久 true
  lactation_active: boolean,
  lactation_until_tick: int64,
  postpartum_until_tick: int64,
  care_credit: int,                         // 0..3，成功 care 获 1；日结消耗至多1
  last_day_closed: int,                     // 最近已成功结算的 day_index；重放保护
  death_tick: int64|null,
  death_event_id: string|null,
  cause_code: string|null,
  rule_version: "HEALTH-RG-1"
}

Pregnancy {
  pregnancy_id: string, mother_id: string, father_id: string,
  conceive_tick: int64, due_tick: int64,             // due_tick = conceive_tick + 6480
  state: "active"|"birthed"|"maternal_death"|"ended",
  attended_by: string|null, attended_tier: string|null, attended_tick: int64|null,
  birth_event_id: string|null, child_id: string|null, rule_version: "HEALTH-RG-1"
}

BirthRecord {                                         // 09 的出生登记；不是 07 的关系边
  birth_event_id: string, child_id: string, mother_id: string, father_id: string,
  pregnancy_id: string, tick: int64, live_born: boolean,
  maternal_death: boolean, neonatal_death: boolean,
  cause_event_id: string|null, rule_version: "HEALTH-RG-1"
}
```

- `NutritionRequirement`（09→03，每日）、`NutritionReceipt`（03→09，每日，权威输入）、`NutritionShortfall`（03 给的通知/核对，不重复扣）、`HealthEvent`（01/02/07 订阅）见 §2.2、§4。
- 02 的 `statuses` 每行字段见 02 §4.19（含 `resolution`）：`status_id, subject_ref, status_def_id, category, severity_q, started_tick, expected_end_tick, resolved_tick, source_event_id, effect_profile_ref`。本文件定义 canonical `status_def_id` 与 `severity` 子档，并给 `effect_profile_ref = "SDEF/<status_def_id>/v1"`。`severity_q` 映射：`mild=2500, moderate=5000, severe=8000, critical=9500, shock=9500, protective=0`。`subject_ref` 用 02 的 typed ref（`kind="person", id=person_id`）。`resolved_tick=null` 表示活跃；死亡时所有活跃行填 `resolved_tick=T`、`resolution="death"`（02 §4.19 正式字段）。死亡后不得再新增活跃 status。

### 1.4 受孕（仅成年、已有伴侣/同意意图、非孕女性）

- 资格：`alive=true`、`sex=="female"`、`15<=age_years(T)<50`、有 05/07 给出的 `partner_id`（有效活人）且 `reproduction_intent.active==true` 且双方成年；`active_pregnancy` 不存在；`lactation_active==false` 不是硬资格而是概率乘数（见下）。**没有自动配对/强迫怀孕**：09 只消费已存在的关系/意图；若 05/07 没有意图字段，lead 需给出等价的 `intent_ref`，不得由 09 默认人人想生育。
- 检查时点：**每个全局 30 日边界**（`T % 720 == 0` 且 T>0），`Health.on_cycle_check(T)`；对合格女性用确定性枚举 person_id 升序使用一次随机。`cycle_no = T//720`。`R("health",T,mother_id,"H_CONCEPTION",cycle_no,1,"conceive")`，`u = R返回值 % 1_000_000`（无符号 u64）；`u < effective_ppm` 即受孕。
- 年龄基准 `cycle_ppm(age)`（设计默认，非医学）：15–19:120000；20–24:180000；25–29:200000；30–34:160000；35–39:100000；40–44:50000；45–49:20000（每 30 日周期 ppm）。
- 乘数（q16）以 `effective_ppm = floor(cycle_ppm * all_q16 / 65536^n)` 连乘取整：`nutrition_band` ok 1.0(65536)/mild 0.8(52429)/moderate 0.5(32768)/severe 0.1(6554)；`lactation_active` true ×0.25(16384)；`hydration_band` ok或mild 1.0/moderate 0.5(32768)/severe 0.25(16384)；`fatigue_band=exhausted` ×0.75(49152)，其余 ×1.0。乘数顺序固定为 营养→哺乳→水合→疲劳。
- 命中：新建 `Pregnancy{pregnancy_id, mother_id, father_id, conceive_tick=T, due_tick=T+6480, state="active", attended_by=null}`，`postpartum_until_tick=T+2160`（90日产后恢复窗），发出 `health.conception`（related）=mother/father；之后到 due 前不能再受孕（`active_pregnancy` 唯一）。未命中无记录，不写“未孕事件”。同日先后：先受孕检查，再日结结算（`on_cycle_check` 在 `on_day_close` 之前，同一 T 不重复）。
- 6480 tick = 270 日；不是“9个月自然月”。 `due_tick` 到期由 01 `fire_due_events` 的 `HEALTH_BIRTH` 事件处理。

## 2. 营养、水合、疲劳、体力与成长

### 2.1 每日需求（09 发布给 03；设计默认，非营养学处方）

`NutritionRequirement { req_id, person_id, day_index, kcal_req, protein_g_req, water_ml_req, modifiers: ["pregnant"|"lactating"|"growth"|...], issued_tick }`，在 `on_day_close(T)` 结算上一日后发布下一日（或 01 的日开边界读取）。每人每日恰好一份；03 用其数值扣食物/水并回传 `NutritionReceipt`。

| 人群（按 phase/sex） | kcal_req | protein_g_req | water_ml_req |
|---|---:|---:|---:|
| infant | 700 | 15 | 800 |
| child | 1,400 | 40 | 1,500 |
| adult male | 2,400 | 60 | 2,500 |
| adult female | 1,900 | 50 | 2,200 |
| elder male | 1,900 | 55 | 2,000 |
| elder female | 1,700 | 50 | 2,000 |

- 额外（可叠加）：`pregnant`（active pregnancy）+300 kcal、+10 g 蛋白、+300 ml；`lactating`（`T<lactation_until_tick`）+500 kcal、+15 g 蛋白、+700 ml。`growth` 是 infant/child 的说明性标签，不另加数值。消耗性疾病不扣需求，只在摄入/产出乘数体现。
- `NutritionReceipt` 的最小格式（03 可在自表加字段，但必须能无损投影到这组）：

```text
NutritionReceipt {
  receipt_id, person_id, day_index, close_tick,      // close_tick=(day_index+1)*24
  kcal_in, protein_g_in, water_ml_in,
  kcal_req, protein_g_req, water_ml_req,             // 必须等于09为该日发布的req（或按人数汇总的逐人份）
  source_refs: string[],                             // 扣账/进食动作的 receipt/ledger 引用
  rule_version: "HEALTH-RG-1"
}
NutritionShortfall {                                  // 03 可发通知：字段是同一 receipt + 差额
  receipt_id, person_id, day_index, close_tick,
  kcal_in, kcal_req, protein_g_in, protein_g_req, water_ml_in, water_ml_req,
  kcal_deficit= max(0,kcal_req-kcal_in),
  protein_deficit_g, water_deficit_ml, source_refs[]
}
```

- **唯一权威**：`NutritionReceipt`。`NutritionShortfall` 是 03 的 shortfall 事件/通知；若同 `receipt_id` 已处理过则忽略重复，不再次扣 q。只有 shortfall 没有 receipt 时，用 shortfall 的同名字段构造**同一** `NutritionReceipt` 并处理一次；两者数值冲突则失败（返回冲突，不更新状态）。缺 receipt 不是“默认吃0”：记 `HEALTH_MISSING_RECEIPT` 错误，该日不结算该人；C1 测试必须提供每个活人的 receipt（或显式声明只测某子集并隔离）。03 的 BM-ECO-8 若发 NutritionShortfall，必须被这里接收并产生同样的 malnutrition 结果。

### 2.2 日结更新（在 `Health.on_day_close(T)`，T%24==0，T>0，关闭 day `d=T/24-1`）

对每个活人按 person_id 升序、各步骤全量后再下一步；全程整数：

1. **读取/校验** day d 的 `NutritionReceipt`（或等价 `NutritionShortfall` 构造）；检查 `kcal_req/protein_g_req/water_ml_req` 等于 09 为该日发布的需求，`person_id/day_index`匹配；不满足→错误，不半更新此人。
2. **营养/水合**：`kr = clamp(floor_div((kcal_in-kcal_req)*10000, max(kcal_req,1)), -10000, 10000)`；`pr` 同理；`dn = floor_div(clamp(kr,-10000,10000),20) + floor_div(clamp(pr,-10000,10000),40)`；`nutrition_q' = clamp(nutrition_q + dn, 0, 10000)`。`hydration_q' = clamp(floor_div(water_ml_in*10000, max(water_ml_req,1)),0,10000)`。例：成人女性一整天零进食（req=1900kcal/50g）：`kr=pr=-10000`，不变则 `dn=-500-250=-750`；从9000→8250/日；不喝水→`hydration_q=0, hydration_band="severe"`。
3. **band**：营养 `ok>=7000; mild 5000..6999; moderate 3000..4999; severe <3000`；水合 `ok>=8000; mild 5000..7999; moderate 2500..4999; severe <2500`；疲劳 `rested<4000; tired 4000..6999; exhausted>=7000`。band 变化发出 `health.nutrition_band_changed`/`health.hydration_band_changed`（`health.nutrition_shortfall` 是 band 离开 ok 的那一次；恢复 ok 发 `health.nutrition_recovered`）。
4. **malnutrition / dehydration 状态同步**：按 band 找 `status_def_id="malnutrition"`：band==ok 则移除（如活跃）；band∈mild/moderate/severe 则添加/升级到对应 severity，并按 §3.2 延长到至少 `T+window`。**严重程度只由 band 决定，不能靠 shortfall 事件另加一份**。同日水合：若 `hydration_band=="severe"` 且无活跃 `dehydration`（或其中 severity 低于 shock）→ 加/升级为 `dehydration` shock 168；若 `hydration_band=="moderate"` 且无活跃 → 加 `dehydration` mild 120；`band` 回到 ok 后的提前解除只按 §3.2 的 `R` 规则（连续2日）执行，不在本步直接移除。
5. **每日自然恢复/疲劳**：`fatigue_q' = max(0, fatigue_q - 400)`；若没有任何 care_required 活跃状态且 `nutrition_band∈{ok,mild}` 且 `hydration_band∈{ok,mild}`，记 `natural_recover_q = 300`，否则 0（**先记待加，不在本步直接改 vitality**）。睡眠/休息动作的恢复在动作完成时另算（§4）。`growth`：若 phase∈{infant,child}，`nutrition_band=="ok"` → `growth_ok_days+=1`；`nutrition_band∈{moderate,severe}` → `growth_stall_days+=1`；`mild` 不增。若此前 `stunted==false` 且 `growth_stall_days>=30` 且年龄<15 → `stunted=true`（永久；不追改02 attributes/skills；由 09 的 `Health.work_cap_q` 返回 58982 反映成年代偿，见 §5.3）。满15岁生日后该计数器不再增。
6. **活跃 status 到期/治疗/日损耗**：先处理 `expected_end_tick<=T` 且 `recovery.natural_end==true` 的状态（移除，发 `health.illness_end`）；`natural_end==false` 的（如 internal_bleeding）在到期日若未治好：`expected_end_tick += 168`、发 `health.illness_reassessed`，不自动愈。然后对仍活跃状态累加 `daily_vitality_loss_q`：若该状态 `care_required==true` 且 `care_credit==0` 则当日 loss ×2；若 `care_credit>0` 则本日**消耗 1 点**（至多一次/日），令 `care_bonus_q=200`（其余照护 credit 保留）。不同状态的 loss 相加。
7. **体力**：`vitality_q' = clamp(vitality_q - Σloss + natural_recover_q + care_bonus_q, 0, 10000)`；`care_bonus_q` 仅当当日消耗了 credit 为 200，否则 0。若 `vitality_q'==0` → `die(person_id,T, cause_code)`（死亡原因按 §3.4 选优先原因），本次日结的其余人物继续，但死者的后续步骤跳过；已死者不写第二次 death。
8. **记录**：`last_day_closed=d`；返回本日全部 `HealthEvent[]`；`nutrition_q/vitality_q/...` 全为整数、写入 02 同事务。缺任何一人的 receipt 时不把其他人回滚（逐人原子），但列出 error 列表；不得默认补零。

### 2.3 疲劳与工作乘数

- `fatigue_q` 0=充分休息，10000=力竭；自然−400/日；`ACT-SLEEP` 完成−5000；`ACT-REST` −300；03/01 可通过 `Health.note_exertion(person_id, q, source_action_id)` 在动作完成后增加疲劳（不直接调用 `R`）；上限 10000。具体的“重劳动 per action 的疲劳增量”由 01/03 的动作定义给，不在本文件偷偷加。
- 09 给 03 的只读快照 `HealthFactorBundle { person_id, tick, b_nutrition_q, b_health_q, b_fatigue_q, b_heavy_work_q, b_light_work_q, check_modifiers[], work_cap_q }`：`b_nutrition_q` 来自活跃 statuses 的乘积（无则 65536；malnutrition 由本文件给），`b_health_q` 取各状态 `b_health_q` 与 `stunted` 的 `work_cap_q` 乘积；`b_fatigue_q` 为状态累乘后再乘疲劳带乘数（rested 65536/tired 58982/exhausted 32768）；03 可直接读同一 `status_def.effect_profile`（规范数值在 §3.3 表，不能内置“正常1.0/轻0.75”常量）。无活跃状态且 `stunted=false` 时全部 65536（=1.0），这是“正常”基线，并非营养状态的重复加成。**同一系数不能既在 `b_nutrition` 又在 `b_health` 对同一效果重复惩罚**：malnutrition 只进 `b_nutrition`，其 `b_health` 设 65536；其它伤病/疾病只进 `b_health`，其 `b_nutrition` 只做食欲/吸收的真实减退（非重复权重）。

## 3. `status_def` 与活跃状态

### 3.1 `status_def` 字段

```text
StatusDef {
  status_def_id, name, aliases: string[], category: "injury"|"illness"|"deficiency"|"maternal"|"protective",
  source: [{event_card_id?, tier?, rule:"health.daily", condition?}],
  severity: "mild"|"moderate"|"severe"|"critical"|"shock"|"protective",
  duration_tick: {severity: int},               // 见 §3.2；是自然/观察窗上限，不是保证痊愈
  effect_profile: {                              // 下列数值 q16；缺省均为65536/0/false
    b_nutrition_q, b_health_q, b_fatigue_q, b_heavy_work_q, b_light_work_q,
    daily_vitality_loss_q:int, care_required:boolean, incapacitated:boolean,
    check_mods:[{check_tag:string, mode?:string, value?:int}],
    hazard_factors?: {event_card_id: {num:int,den:int}}
  },
  recovery: {natural_end:boolean, treat_actions:[string], notes:string},
  contagious: boolean,
  contagion?: {route:string, event_card_id?:string},   // 见 §3.2；传播 hazard 属 07
  rule_version:"HEALTH-RG-1"
}
```

- `b_*_q` 为 q16（65536=1.0，0=完全不能）。`b_health_q = min(b_heavy_work_q, b_light_work_q)`（保守工作系数；03 最低要求读 `b_nutrition/b_health/b_fatigue`；若支持强度细分则读 heavy/light 更精确）。`incapacitated=true` 时 04/01 不允许该人提交需要身体行动的动作（仅可休息/被照护/治疗/睡眠/饮水等生存动作）。`check_mods` 是给 10 的输入标签：`{"check_tag":"CON","value":-2}` 表示该类检定−2；`{"check_tag":"strength","mode":"disadvantage"}` 表示劣势（10 决定实现）。本文件不实现检定公式。
- `contagious` 仅是标记；真正的接触/环境 hazard 与传染概率归 07 事件卡。`enteric_fever` 的 `contagion` 为 `{"route":"fecal_oral_water","event_card_id":"EV-ENV-001"}`，其它均为 false/无。`post_enteric_immunity` 的 `hazard_factors` = `{"EV-ENV-001":{"num":1,"den":5}}`（=0.2，同 07 卡）；`malnutrition` 的为 `{"EV-ENV-001":{"num":8,"den":5}}`（=1.6，旧版说明保留；07 若只读 `situational_modifiers=[{source:"malnutrition",value:-2}]`，以 07 正式卡为准，不重复叠乘）。07 仍是 hazard 概率的唯一执行者。

### 3.2 十个 `status_def`（含 07 旧名别名；severity→duration_tick 单位 tick）

| status_def_id | 名称 / category | 来源 | severity → duration_tick | recovery | contagious |
|---|---|---|---|---|---:|
| `wrist_sprain` | 轻度腕扭伤 / injury | `EV-WORK-001` success；别名 `wrist_sprain_mild` | mild→72 | natural_end；无需治疗，72 tick 自愈；可自愿休息，不改变时长 | false |
| `shoulder_contusion` | 中度肩部挫伤 / injury | `EV-WORK-001` failure；别名 `shoulder_contusion_moderate` | moderate→720 | natural_end；第72 tick 有污染伤口且未清洁→按规则加 `wound_infection`; H−72/−144 | false |
| `crush_injury` | 严重挤压伤 / injury | `EV-WORK-001` critical_failure；别名 `crush_injury_severe` | severe→2160 | natural_end；W−240/−480；critical_failure 同时加 `internal_bleeding`（由 07 卡/`apply_event_outcome` 同一原子步骤） | false |
| `internal_bleeding` | 内出血 / injury | `EV-WORK-001` critical_failure 或 crush 并发症；无别名 | critical→168（未控制复评窗） | natural_end=false：必须 `ACT-TREAT-WOUND` success/critical_success 才移除；到期未愈→`expected_end_tick+=168` 并 `health.illness_reassessed`，不自动痊愈 | false |
| `enteric_fever` | 雨季肠道热（虚构总称）/ illness | `EV-ENV-001` success/moderate/critical；别名 `enteric_fever_mild`/`enteric_fever_moderate`/`enteric_fever_severe` | mild→120, moderate→240, severe→336 | natural_end；H−48/−96；起病同时加 `post_enteric_immunity` 1,440 | true（water/fecal-oral，07 执行） |
| `dehydration` | 脱水 / deficiency-illness | `EV-ENV-001` failure/critical，或 receipt 的 hydration_band 变 severe；别名 `dehydration_mild`、`dehydration_shock` | mild→120, shock→168（复评窗） | R：水合恢复 ok 连续2日即移除；mild 到期且 band∈{ok,mild} 自愈；shock 到期仍 moderate/severe→`+168` 复评 | false |
| `post_enteric_immunity` | 肠道热病后部分免疫 / protective | `EV-ENV-001` 任何 tier 起病时；无别名 | protective→1440 | natural_end 到期自动移除；期间同卡 hazard×0.2；不是护身符 | false |
| `malnutrition` | 营养不足 / deficiency | 03 NutritionShortfall / 09 日结 band；无别名（旧称 malnutrition_mild/moderate/severe 只作别名） | mild→120, moderate→240, severe→480（每次复评窗） | R：band==ok 连续2日移除；否则随 band 升级/续窗；不靠一次进食立刻痊愈 | false |
| `wound_infection` | 伤口感染（化脓/发热）/ illness | `EV-WORK-001` failure 第72 tick 复评（污染伤口未清洁）或严重外伤后继发；无别名 | moderate→240, severe→720 | natural_end；H−72/−144；W−240/−480；未治疗可维持；severity 由 09 日结在 T>=72? 见 §3.3 说明 | false |
| `childbirth_complication` | 分娩并发症 / maternal | `HEALTH_BIRTH` 风险窗口（`R("health",...)`）或产程记录；无别名 | moderate→240, severe→480 | natural_end；H−72/−144；仅由接生/治疗/照护处理；可导致 vitality 归零（不直接“掷死”） | false |

- `H−a/−b` = `ACT-TREAT-HERB` success 时 `expected_end_tick = max(T+24, expected_end_tick−a)`；critical_success 再按 b 缩短（`expected_end_tick = max(T+24, expected_end_tick−b)`）；**不会把 `natural_end=false` 的 internal_bleeding 自动移除**。`W−a/−b` = `ACT-TREAT-WOUND` success/critical_success 的同类缩短；对 internal_bleeding，`treat_wound` success/critical_success **直接移除**（`resolved_tick=T, resolution="treated"`）。`H`/`W` 只在 `recovery.treat_actions` 含该动作时生效（上表行内已给）；不属治疗动作的 status 用对应动作时返回 `not_treatable`，不耗材料。`R` 规则见 §2.2/§2.3。
- 治疗判断以 10 的 `tier` 为准：`success` 记成功；`critical_success` 记成功且触发 critical 列；`failure`/`critical_failure` 只消耗已发生的一次性材料（03 账），不产生治疗缩短/移除、不额外造成伤害（除了卡本身原本的 exposure/wound 病程）；具体四档名由 10 正式稿冻结，映射表须在实现中显式适配。

### 3.3 `effect_profile` 数值表（所有未列为 65536/0/false；q16）

| status_def_id | severity | b_nutrition_q | b_health_q | b_fatigue_q | b_heavy_q | b_light_q | daily_vitality_loss_q | care_required | incapacitated | check_mods |
|---|---|---:|---:|---:|---:|---:|---:|---|---|---|
| wrist_sprain | mild | 65536 | 52429 | 65536 | 52429 | 65536 | 0 | false | false | [] |
| shoulder_contusion | moderate | 65536 | 32768 | 65536 | 32768 | 65536 | 0 | false | false | `[{check_tag:"strength",mode:"disadvantage"}]` |
| crush_injury | severe | 58982 | 0 | 32768 | 0 | 0 | 800 | true | true | [] |
| internal_bleeding | critical | 65536 | 0 | 32768 | 0 | 0 | 2500 | true | true | [] |
| enteric_fever | mild | 58982 | 52429 | 65536 | 52429 | 65536 | 0 | false | false | [] |
| enteric_fever | moderate | 52429 | 32768 | 52429 | 32768 | 58982 | 100 | true | false | [] |
| enteric_fever | severe | 45875 | 0 | 32768 | 0 | 0 | 600 | true | true | [] |
| dehydration | mild | 65536 | 52429 | 52429 | 52429 | 58982 | 50 | false | false | `[{check_tag:"CON",value:-1}]` |
| dehydration | shock | 65536 | 0 | 32768 | 0 | 0 | 2000 | true | true | [] |
| post_enteric_immunity | protective | 65536 | 65536 | 65536 | 65536 | 65536 | 0 | false | false | []（hazard=1/5 EV-ENV-001） |
| malnutrition | mild | 58982 | 65536 | 65536 | 58982 | 58982 | 0 | false | false | `[{check_tag:"CON",value:-1}]` |
| malnutrition | moderate | 49152 | 65536 | 58982 | 49152 | 49152 | 50 | false | false | `[{check_tag:"CON",value:-2}]` |
| malnutrition | severe | 32768 | 65536 | 32768 | 32768 | 32768 | 400 | true | false | `[{check_tag:"CON",value:-3}]` |
| wound_infection | moderate | 58982 | 32768 | 52429 | 32768 | 58982 | 200 | true | false | `[{check_tag:"CON",value:-1}]` |
| wound_infection | severe | 52429 | 0 | 32768 | 0 | 0 | 800 | true | true | `[{check_tag:"CON",value:-2}]` |
| childbirth_complication | moderate | 58982 | 0 | 52429 | 0 | 58982 | 400 | true | false | [] |
| childbirth_complication | severe | 52429 | 0 | 32768 | 0 | 0 | 1500 | true | true | [] |

- `wound_infection` 的升级：`shoulder_contusion`/`crush_injury` 在 `T>=started_tick+72` 的首次日结若 `wound_contaminated==true` 且未接受有效 `treat_wound`（success/critical_success）→ 加 moderate 240；若 moderate 病程中再次受创（同一来源卡新 critical invalid）→ severe 720；没有 `wound_contaminated` 字段时不自动升级，07 可用卡结果明确提供此布尔量。
- `daily_vitality_loss_q` 对 `malnutrition` 只按 band 对应 severity 活跃日计一次；严重营养不良同时影响 `vitality` 和 `b_nutrition`（工作产出），不是重复死亡判定。`malnutrition` 的 duration 是复评窗，不是“到点自动痊愈”；band 不回到 ok 就续期。
- `enteric_fever` 严重度由 07 的 tier 直接选择；09 不在后续再自行掷骰升严重度（拒给死亡不是即掷，走 vitality 阈值）。`dehydration` 由 07 卡连同起病或在日结水合不足时触发；若已活跃则应保持最高 severity（mild→shock 升级）。`post_enteric_immunity` 与 illness 同 tick 加，duration 1440（60日）。
- check_mods 由 10 合并；多个状态不同 check_tag 可叠加或按 10 规则取值；09 只给数据，不自行改结果。`incapacitated` 的最终放行由 01/04 读它，09 只写字段。

### 3.4 状态合并、死亡原因与不可逆性

- 同一 `subject_ref` + 同一 `status_def_id`：只保留一条活跃 `statuses` 行；新增时 severity 取 `max(旧,新)`（severity 顺序 mild<moderate<severe<critical/shock；protective 不参与比较）；`expected_end_tick = max(旧expected, T+新duration)`（不让更轻的新来源缩短严重状态）；把 `source_event_id` 更新为升级/最新来源；发 `health.illness_start`（首次）或 `health.illness_changed`（升级/延长）。不同 status_def 共存（例如 crush+internal_bleeding、enteric+dehydration）；`post_enteric_immunity` 单独共存。
- severity 降级/自动移除只按 recovery 规则；`malnutrition` 随 band 降级时可降 severity，但 `expected_end_tick` 不缩到短于 `T+24`。
- **死亡 `die(person_id,T,cause_code,cause_event_id,cause_root_id)`**：若已 deceased → 返回 no-op（不重复事件/不重复计数）；否则一次事务：① `Person.lifecycle.state="deceased", ended_tick=T, end_reason=cause_code`（02 字段名以 02 冻结为准）；② 所有活跃 status `resolved_tick=T, resolution="death"`；③ 若该人是 active pregnancy 的 mother：`state="maternal_death"`, 取消其 `HEALTH_BIRTH` 到期事件，发 `health.pregnancy_end(cause="maternal_death")`（若本 tick 正由 `on_birth_due` 触发，则 Pregnancy 已在出生步骤置为 `maternal_death`，不再重复 `pregnancy_end`）；④ `lactation_active=false`；⑤ 取消该人未来 `HEALTH_AGING`/`HEALTH_BIRTH` 事件；⑥ 写唯一 `health.death` 事件，带 `cause_code,cause_event_id,cause_root_id,before,after`；⑦ `death_tick=T,death_event_id=...,cause_code=...`。死亡不可由任何后续营养/治疗/事件复活；重放同 tick 的重复 `die` 幂等。
- `cause_code` 枚举（至少）：`old_age`, `maternal.childbirth`, `neonatal`, `trauma.crush_injury`, `trauma.internal_bleeding`, `illness.enteric_fever`, `illness.wound_infection`, `malnutrition.severe`, `dehydration.shock`, `vitality_exhaustion`。由 vitality<=0 触发时优先取当前活跃状态中权重最高者：`internal_bleeding > childbirth_complication(severe) > dehydration(shock) > enteric_fever(severe) > crush_injury > wound_infection(severe) > malnutrition(severe)`，都没有则 `vitality_exhaustion`。`cause_event_id` = 该 status 的 `source_event_id`（没有则 `null`）；`cause_root_id` 向下继承（见 §4.4）。
- 被照护者死亡后，照护 credit/治疗动作失效；不得对 deceased 调用 `ACT-TREAT-HERB`/`ACT-TREAT-WOUND`/`ACT-CARE` 生效。

## 4. 动作、钩子与跨模块接口

### 4.1 Health 动作（ActionDef 名称与 10 CheckResolver 调用）

下表字段对应 10 的 `ActionDef`（10 负责通用模板/合法提交/租约；09 只拥有这些领域的领域效果）。`tier` 四档按 10 的正式名字；`success_set={success,critical_success}`。消耗一律通过 03 库存/水账户实际扣减并记 `stock_ledger`，09 不凭空改库存；失败仍扣已在开始时实际消耗的材料（除非 03 规定未开始即失败可退）。`duration_tick` 是 01 排程的动作占用。

> **Lead 裁定（v1.0.1）**：10 v1.0.1 已把本节 8 个动作全部收编为正式模板（通用 4 个见 10 §3.2–3.3，新增 4 个见 10 §3.4）。本表 `CheckResolver.resolve(actor=…, attribute=…, skill=…, dc=…, …)` 只是**人类可读的语义伪码，不是可调用 API 或可写入 receipt 的字段**；所有实现与测试一律调用 10 §1.2 的 `CheckResolver.resolveDc({actor_view, actor_id, spec, key})`，`spec` 使用 `{attribute, skill_id, dc, check_tag, modifiers, …}`，四档名以 10 为准。09 不复制检定公式、不自行计算 tier。

| ActionDef 名称 | 类别/时长 | 前置与目标 | CheckResolver 调用（若需要） | 产出/消耗 | 领域效果（按 tier） |
|---|---|---|---|---|---|
| `ACT-EAT-MEAL` | 1 tick | 活人、有可食用食物；03 给出份量与成分 | 无（确定性） | 03 扣食物/水；写一条 `Intake`/`NutritionReceipt.source_refs` | 无立即健康改变；当日 receipt 汇总。缺食物→invalid |
| `ACT-DRINK-WATER` | 1 tick | 活人、03 的 `WaterNode.accessible_m3` 可分配 | 无 | 03 扣水（L 换算 m³，记 ledger）；记录 `water_ml_in` | 无立即；当日水合由 receipt 算 |
| `ACT-SLEEP` | 8 tick | 活人、无 incapacitated 也可睡眠；01 不打断/中断即不结算 | 无 | 仅占时间，无物品 | 完成时 `fatigue_q=max(0,fatigue_q−5000)`；提前中断不改（可重新提交） |
| `ACT-REST` | 8 tick | 活人 | 无 | 占时间 | 收编 10 §3.3 的 `ACT-REST`：完成时 `fatigue_q=max(0,fatigue_q−300)`（§2.3 的统一疲劳量，不是状态层）；不替代 `ACT-SLEEP` 的 `fatigue_q` 恢复（−5000），不改营养、水分或任何 status |
| `ACT-CARE` | 4 tick | 照护者活；目标为活着的 infant/child/elder 或有 care_required 活跃状态者；不可自我照护 | `CheckResolver.resolve(actor=caregiver, attribute="WIS", skill="D03", dc=10, situational_modifiers=[{source:"target_severity",...}], context=...)` | 不耗材料；目标 `care_credit=min(3,+1)` 仅 success_set；`health.care_applied`（caregiver,target,tier） | 成功→目标 care_credit+1；失败→无 credit；已有 credit 在日结用；07 可据此写 `care_received` evidence，09 不改关系 |
| `ACT-TREAT-HERB` | 4 tick | 治疗者活；目标活且有可 H 治疗状态（见 §3.2） | `CheckResolver.resolve(actor=treator, attribute="INT", skill="D04", dc=15, situational_modifiers=[...status.check_mods...], context=...)` | 每次开始扣 `R0032` 5g + `R0019` 0.25kg + 水 0.5L（03 ledger）；失败不返 | success：H 列−72（`expected_end_tick=max(T+24,old−72)`）；critical_success：再−144（不短于T+24）；不解除 natural_end=false 的 internal_bleeding；不治 dehydration shock 的血流动力学，除非其 recovery 指定（它未指定 H） |
| `ACT-TREAT-WOUND` | 4 tick | 治疗者活；目标有 `internal_bleeding`/`wound_infection`/`crush_injury` 或 07 明确标记的开放污染伤口 | `CheckResolver.resolve(actor=treator, attribute="DEX", skill="D02", dc=15, situational_modifiers=[...], context=...)` | 每次开始扣 `R0032` 2g + 水 1L（03 ledger）；失败不返 | success：移除 `internal_bleeding`（resolved treated）；`wound_infection`/`crush_injury` expected_end−240；critical_success：移除 internal_bleeding 与 wound_infection，crush expected_end−480（不得低于T+24）；不影响其它状态；记录 `health.treatment_applied` |
| `ACT-BIRTH-ATTEND` | 8 tick | 施术者活；目标为活着的 pregnant woman，`pregnancy.state=="active"` 且 due_tick 在完成时 `[T+1,T+48]` 内（须在到期前完成）；同一个 active pregnancy 只允许最后一次成功接生覆盖 attended_by | `CheckResolver.resolve(actor=attendant, attribute="DEX", skill="D03", dc=15, situational_modifiers=[...], context=...)` | 每次开始扣 水 2L + `R0032` 2g（03 ledger）；失败不返 | success/critical_success：`pregnancy.attended_by=attendant_id, attended_tier=tier, attended_tick=completion_tick`；failure/critical_failure：不设 attended_by（如之前无）不退回材料；不改胎儿/母体数值；产时降低风险见 §4.3 |

- **非 09 动作**（工作、采集、种植、建造、交易、迁居等）由 01/03 的动作表拥有；它们只可通过 `Health.note_exertion` 增疲劳，或调用 09 的只读 `HealthFactorBundle`/`statuses`；不得直接写 `nutrition_q/vitality_q`、不得直接新增 status（除 07 用 `apply_event_outcome`/`apply_status_delta` 正式接口）。
- 正式模板 id 已冻结为 `ACT-EAT-MEAL, ACT-DRINK-WATER, ACT-SLEEP, ACT-REST, ACT-CARE, ACT-TREAT-HERB, ACT-TREAT-WOUND, ACT-BIRTH-ATTEND`（连字符，禁止再写 `ACT:xxx`）。`check_receipt_id` 以 10 的 `CheckReceipt` 回调引用；09 不复制/改 check 公式，不自行计算 `tier`。10 另保留的 10-local 模板 `ACT-CLEAN-BANDAGE` / `ACT-NURSE-PATIENT` 不是 09 的 canonical `action_def_id`：它们只做照护路由，域结算必须以 `action_def_id="ACT-CARE"` 调 `Health.apply_action_result`，不得把这两个名字直接传给 09，也不自行增减 status 或改 duration。
- 属性 `WIS/INT/DEX` 与技能 `D03/D04/D02` 名按 02/06 的 24 属性/技能 id；以 10 的冻结枚举大小写为准，禁止在状态里混用。

### 4.2 01 生命周期钩子与调用次序

01 仍然是唯一 tick 循环/事件队列/租约权威；09 不另起调度线程/不自行 `sleep`。必须提供并被 01 按下列语义调用：

| 时点（01） | 09 回调 | 09 做什么/返回 |
|---|---|---|
| 初始化 bootstrap | `Health.bootstrap_worldgen(output.population_slots)` | 建 5,000 个 `PersonHealth` 初值（§1.2）、初始需求、生日审计行；不补历史事件；`statuses=[]`；可重入须幂等 |
| `run_boundary_hooks(T)`（T%24==0 且 T>0，**先于**当天 `fire_due_events`） | `Health.on_day_close(T)`（关闭 day `d=T/24−1`） | §2.2 的全步骤；返回 `HealthEvent[]`；同 d 重入直接返回空（`last_day_closed>=d`）；随后 09 发布下一份 `NutritionRequirement`，并发 `health.nutrition_shortfall`/`recovered` 等。调用次序要求 `on_cycle_check(T)` 在同日 `on_day_close(T)` **之前**（T%720==0 时检查，结果在同 tick 的 due events/动作前生效）。 |
| `fire_due_events(T)`（按 01 的 `(tick,type_priority,subject_id,event_id)`） | `Health.on_birth_due(T,pregnancy_id)` / `Health.on_aging_due(T,person_id)` | 分娩/生日转移、登记、风险；返回事件；`HEALTH_DAILY_REVIEW` 等内部到期可归 `on_day_close` 的状态复评，不新增独立循环。 |
| 动作完成（10 给 tier 后） | `Health.apply_action_result(action_def_id, actor_id, target_ids[], tier, tick, receipt_id)` | 只执行 §4.1 的领域效果；资源扣减由 03 做；不改 10 的 tier；无效动作返回错误 |
| 07 事件卡判定返回 tier | `Health.apply_event_outcome(event_card_id, tier, patient_id, source_event_id, cause_root_id, tick, contaminated=false)` | 按下表映射 status + 发出 `health.illness_start` 等；不重抽 07 的 tier/hazard；重复调用同 `(event_card, source_event_id, patient_id,status_def,severity)` 幂等 |
| 07 既有 `status_add/status_remove` 效果 | `Health.apply_status_delta(subject_ref, status_def_or_alias, severity?, duration_override?, source_event_id, cause_root_id, tick)` | 解析 alias→canonical status_def；valid severity；添加/升级/移除；返回活跃 status 行；未知 alias/非法 severity 返回显式错误，不创建无名状态 |
| 01/03 动作结束/主动调用 | `Health.note_exertion(person_id, q, source_action_id)` | 只增 `fatigue_q=clamp(q,+...)`；不抽取 R；对 dead 报错 |
| 死亡/退休等后续清理 | 01 的 `on_death` 读 `health.death` 事件 | 09 已在 `die` 中清 statuses/妊娠/未来事件；关系/财产/继承由 05/07 另行订阅，不在本文件 |

- **日内顺序（按 01 的 `step_world`，不另定义）**：`begin_tick → ingest_commands → expire_leases → run_boundary_hooks（含本文件 on_cycle_check→on_day_close）→ fire_due_events（birth/aging）→ collect_action_requests（含 health 动作）→ 动作结算（10/01 返回 tier 后 apply_action_result）→ end tick 提交 HealthEvent`。若 01 的既有序列在动作顺序上不同，以 01 正式稿为准，但必须保证：营养/水合/损耗以**完整关闭的上一日** receipts 结算，birth/aging 在其 due tick 执行，任何事件不能回写已关闭 day。
- `HealthEvent` 统一结构（01 收进事件日志并派发给 02/07 UI 等；09 也在 `health_events` 保存）：

```text
HealthEvent {
  event_id: string, kind: string, tick: int64, person_id: string,
  related_person_ids: string[], pregnancy_id?: string, child_id?: string,
  caregiver_id?: string, status_id?: string, status_def_id?: string,
  severity?: string, receipt_refs: string[], source_event_id?: string|null,
  cause_code?: string, cause_event_id?: string|null, cause_root_id?: string|null,
  before: {phase?:string, nutrition_band?:string, ...}, after: {...},
  rule_version: "HEALTH-RG-1"
}
```

事件种类与 01 生命周期钩子的映射（**精确字段名**）：

| `HealthEvent.kind` | 触发 | 01 消费的 hook 名 | 必带字段（除公共字段） |
|---|---|---|---|
| `health.birth` | 正常分娩且新生儿建档（即使随后 neonatal death 也先发） | `on_birth` | `child_id, mother_id, father_id, pregnancy_id, after.phase="infant"` |
| `health.death` | `die()` 唯一一次 | `on_death` | `cause_code, cause_event_id, cause_root_id, before.alive=true, after.alive=false` |
| `health.aging` | 生日 tick phase/age 更新 | `on_aging` | `before.age,before.phase,after.age,after.phase`；`birthday_tick` |
| `health.illness_start` / `health.illness_end` | status 添加/移除 | `on_illness` | `status_id,status_def_id,severity,source_event_id`；end 另 `resolution` |
| `health.nutrition_shortfall` / `health.nutrition_recovered` | band 离开/回到 ok | `on_hunger`（01 营养/生命钩子；不是“立刻掉血”） | `before.nutrition_band,after.nutrition_band,receipt_id` |
| `health.nutrition_band_changed` / `hydration_band_changed` | band 变化 | 可忽略或统计，不另开必需钩子 | before/after band |
| `health.conception` / `health.pregnancy_end` | 受孕 / 妊娠结束（含 maternal_death） | 无生命周期硬钩子，事件可被 07/UI 订阅 | `pregnancy_id,mother_id,father_id` |
| `health.care_applied` / `health.treatment_applied` | care/treat 成功后 | 无生命周期硬钩子；07 可订阅 care evidence | caregiver_id,target_id,tier,action_def_id |

- 09 不偷偷调用 01 的外部动作/不直接改 01 队列；到期事件/未来生日由 01 的日历/事件调度器持有，09 返回事件描述。若 01 的 `on_aging` 需要按人注册，使用其正式事件注册接口（lead 要对齐名称）。
- **与月份/年度边界**：除了 `on_day_close` 的 24 tick 日界、与 `T%720==0` 的周期检查，09 不依赖月/年的其他钩子；24 tick/日、8640 tick/年只在年龄公式和 due_tick 中使用。无“每年1日强制增龄/随机死一批”的脚本。

### 4.3 妊娠、分娩、哺乳与成长接口（精确时序）

1. **受孕**：见 §1.4。`health.conception` 事件后 `Pregnancy.state="active"`；母体需求修正从下一份 `NutritionRequirement` 起生效（若 conceive 当日已发布则从下一日）。
2. **妊娠期**：营养需求按 §2.1 加；不接受新的受孕检查；不做“孕后随机流产”额外掷骰（本版不做流产）。`postpartum_until_tick=conceive_tick+2160` 在分娩时重设 `birth_tick+2160`（产后恢复窗），仅作标记（不单独阻止受孕，受孕只受 lactation/cycle 乘数影响）。
3. **`HEALTH_BIRTH` 到期（`due_tick=conceive_tick+6480`，由 01 `fire_due_events`）**：
   - 先检查活跃 pregnancy；若 `state!="active"`（母已死/已结束）返回。取 `attended = (attended_tier∈{success,critical_success} 且 attended_tick<=due_tick)`；否则按 unattended。清空 attended_* 供审计后保留在 Pregnancy 行。
   - `maternal_death_ppm = 2000`（unattended）/ `800`（attended success）；`neonatal_death_ppm = 15000`（unattended）/ `7500`（attended success）。
   - 抽签（不依赖顺序，R 无状态）：
     `u_m = R("health",due_tick,mother_id,"H_BIRTH",0,1,"maternal_death|"+pregnancy_id) % 1_000_000`；
     `u_n = R("health",due_tick,mother_id,"H_BIRTH",0,2,"neonatal_outcome|"+pregnancy_id) % 1_000_000`。`maternal_death = u_m < maternal_death_ppm`；`neonatal_death = u_n < neonatal_death_ppm`。
   - **建档**：新 `person_id`（02 分配器，非08的slot key）；`sex` 若 02 已有出生性别规则用其，无则 `sex = "female" if H64("birthsex",pregnancy_id)%2==0 else "male"`（不占 `R("health")`；若 lead 要求全部生殖随机走 R 见 §8.1）；建 `Person{lifecycle.state="alive", birth_tick=due_tick, sex}` 与 `PersonHealth{phase="infant", nutrition_q=9000, hydration_q=10000, fatigue_q=0, vitality_q=10000, ...}`；`BirthRecord{live_born=true, maternal_death, neonatal_death}`；记 `Pregnancy.state="birthed", birth_event_id, child_id=child`；先发 `health.birth`。注意“出生登记”总是先有 `health.birth`；如果 neonatal_death 为真，下一事件同 tick 发 `health.death`（孩子），`BirthRecord.neonatal_death=true`。新生儿若存活：母体 `lactation_active = true; lactation_until_tick=due_tick+4320; postpartum_until_tick=due_tick+2160`。
   - 并发症：`maternal_death` 为真 → 先把 `Pregnancy.state="maternal_death"`，再 `die(mother,cause="maternal.childbirth",cause_root_id=health.birth.event_id)`；**如果 maternal_death 为假且 u_m < maternal_death_ppm + complication_ppm**（设计默认 `complication_ppm=10000` unattended、`5000` attended）→ 加 `childbirth_complication` moderate（`u_m` 落在该区间；不能另抽）；`neonatal_death` 为真 → `die(child,cause="neonatal",cause_root_id=health.birth.event_id)`。母亲死亡先记 child birth 再 die；顺序与事件 `tick` 相同，按 §4.2 事件排序。若 `u_m` 落在 `[maternal_death_ppm, maternal_death_ppm+complication_ppm)` 得并发症；`>=` 上限无母体并发症。
   - `health.pregnancy_end` 同 tick 返回；最终 state：母死的 `"maternal_death"`，其余 `"birthed"`；father 不在场不自动参与；07 负责关系/继承。
4. **哺乳**：母 `lactation_active=true` 到 `lactation_until_tick`（出生+4320=180日）；日结时若 `T>=lactation_until_tick` 置 false。哺乳期：营养需求 `+500 kcal/+15g/+700ml`（§2.1）；受孕乘数 ×0.25（§1.4）；`ACT-CARE` 不额外产奶，哺乳是母体状态，奶量不足由 03 的 food/milk 账决定（本版不造奶量字段）。母死亡：`lactation_active=false` 并发 `lactation` 结束到事件（可选）。
5. **成长**：按 §2.2 step5；`stunted=true` 每名儿童最多一次，发 `health.illness_start`? **不发**（不是急性病，用 `health.growth_stunted` 专用事件，不占 10 个 status_def）。成年 work cap：`Health.work_cap_q(person_id)=58982 if stunted else 65536`；不改 02 的原始 `attributes_u8`/`skills`。`growth_ok_days`/`growth_stall_days` 只做统计与 30 日阈值；`phase` 满15后停止计数。

### 4.4 07 事件卡到 status 的精确映射与 cause 链

- `apply_event_outcome(event_card_id,tier,patient_id,source_event_id,cause_root_id,tick,contaminated=false)` 的映射（duration 使用 §3.2；`cause_root_id` 若传入为 null，则本次 `source_event_id` 为根）：

| 卡 | tier | 09 添加/变化（同 tick、原子） | 备注 |
|---|---|---|---|
| `EV-WORK-001` | success | `wrist_sprain` mild 72 | 别名 `wrist_sprain_mild` 同映射；F09/关系由 07 另做 |
| `EV-WORK-001` | failure | `shoulder_contusion` moderate 720；`wound_review_tick=started_tick+72` | 不直接升级；72 tick 后仅有 `wound_contaminated==true` 才加 `wound_infection` moderate 240 |
| `EV-WORK-001` | critical_failure | `crush_injury` severe 2160 + `internal_bleeding` critical 168 | 两条均 `source_event_id=source_event_id`, root=`cause_root_id`；不得直接写 death |
| `EV-ENV-001` | success | `enteric_fever` mild 120 + `post_enteric_immunity` 1440 | 同时发 illness_start（只对 fever；免疫不是 illness） |
| `EV-ENV-001` | failure | `enteric_fever` moderate 240 + `dehydration` mild 120 + `post_enteric_immunity` 1440 | 原有慢性营养不良不自动清除；只加不覆盖 |
| `EV-ENV-001` | critical_failure | `enteric_fever` severe 336 + `dehydration` shock 168 + `post_enteric_immunity` 1440 | 重病“可能死亡”只由 §2.2 vitality<=0；07 卡不直接写 death |
| 其它卡 | 带 `status_add`/`status_remove` | 走 `apply_status_delta`；alias 解析失败=错误，不造占位状态 | 07 的新卡必须引用本文件的 canonical id |

- `cause_root_id`：事件卡命中时若 07 传来源根事件，则所有由此产生的 statuses/妊娠并发症/death 继承同根；无根的改用 `source_event_id`；没有 07 来源（如 old_age/neonatal）根为 `health.death` event_id 本身或 `health.birth` event_id（可查）。`die` 写入 `cause_event_id`（直接诱因 status 的来源事件）与 `cause_root_id`。禁止把 `cause_root_id` 覆写成别的模块的根。
- 07 的 `status_add[]/status_remove[]` 清单位于其事件卡接口；09 的 `apply_status_delta` 以 `source_event_id+status_def` 保证幂等；同一卡同一 tier 重复回流不会造成两份 status。07 的 `evidence care_received` 仅在 09 `health.care_applied` 后由 07 按自己公式产生，09 不写关系分数。

### 4.5 `R("health",...)` 全部调用（契约 B；无共享流、无全局 RNG）

`u = R(...) % 1_000_000`（u64 取模，0..999999）。调用参数均按契约 B 的六参数形式 `R(domain,tick,actor_id,action_id,step_no,attempt_no,draw_tag)`；本文件所有 `domain="health"`：

| 用途 | 精确调用 | 阈值/比较 | 触发 |
|---|---|---|---|
| 受孕 | `R("health", T, mother_id, "H_CONCEPTION", T//720, 1, "conceive")` | `u < effective_ppm`（§1.4） | `T%720==0` 的 eligible 女性，按 person_id 升序 |
| 分娩—母体死亡/并发症 | `R("health", due_tick, mother_id, "H_BIRTH", 0, 1, "maternal_death|"+pregnancy_id)` | `u < maternal_death_ppm` 死；否则 `u < maternal_death_ppm+complication_ppm` 得 `childbirth_complication` moderate（值见§4.3） | 每个 active pregnancy due tick 一次 |
| 分娩—新生儿结局 | `R("health", due_tick, mother_id, "H_BIRTH", 0, 2, "neonatal_outcome|"+pregnancy_id)` | `u < neonatal_death_ppm` 立即新生儿死亡 | 同上；`attempt_no=2` 区分同一母亲同一 tick 的第二 draw |
| 老死 | `R("health", birthday_tick, person_id, "H_AGING", age_years(birthday_tick), 1, "old_age_death")` | 对 `age>=60`：`u < old_age_death_ppm(age)=min(400000,5000+max(0,age-60)*3000)` | 每个 `HEALTH_AGING` 到期、且 aging 后 age>=60、仍活者；aging 事件后抽取 |

- 不在本表内的健康概率一律不抽（例如治疗 tier 由 10 的 `CheckResolver` 抽、曝光由 07 抽、关系由 07 抽）。本版不抽病情的日常随机恶化、不抽“恢复/不恢复”骰：只有 receipt/band、statuses/loss、care/treat 规则与上表。所有调用可直接由 `H64`/R 的测试向量重放；同 seed/同 state 同结果。**Lead 裁定（v1.0.1）：出生性别固定采用 §4.3 的 H64 规则，不占 health R；`birth_sex` 不列入 R 白名单。**
- 09 不消耗 `R("health")` 在动作检定/照护恢复上；照护/治疗只消费 10 的 tier 回执，不重复抽；防“展示/观测导致抽签变化”。

## 5. 守恒、不变量与快照

1. **人口账**：任意刻 `alive(T)=alive(T−1)+births(T)−deaths(T)`（仅本模块登记的人；不包迁移/合并）。`len(BirthRecord)=# live-born births`（本版所有出生均 live-born；neonatal death 仍先登记出生）；`#health.death=#dead`；死亡事件每个 person 至多一条且不可逆。
2. **范围**：所有 0–10000 连续量夹紧；`vitality_q<0` 不可能；`nutrition_band`/`hydration_band` 与 q 的阈值一致；`fatigue_band` 一致；活跃 status 的 `subject_ref` 必为活人且 `expected_end_tick>started_tick`；`resolved_tick==null` 仅活跃行。
3. **妊娠**：每个女性至多一个 `state="active"` Pregnancy；同一 pregnancy 的 `health.birth` 至多一次；`state` 由 active 单向到 birthed/maternal_death/ended；母死后不得再有 birth；due_tick=conceive_tick+6480；受孕仅在 15–49 岁且未孕且有 partner/intent。
4. **状态**：同一 subject+status_def 仅一条 active；severity 单调不降（除 band 驱动的 malnutrition 降级按规则）；`source_event_id` 可追溯；`effect_profile_ref` 指向本文件 canonical 定义；status 添加/移除收入 `health_events`（`health.illness_start/end`）。
5. **技能/属性不可偷写**：09 不改 `attributes_u8[24]`/`skills`/`emotion_pack`，不生成关系边；只写自己的 person_health/pregnancies/birth_records/health_events/statuses 与 `health.care_applied` 等通知。
6. **资源守恒**：`ACT-EAT-MEAL/drink/treat_* / birth_attend` 的扣减只经 03 的 ledger；成功、失败、critical_failure 均不得重复扣或无故返还；09 不创建物品/水。`NutritionReceipt` 的 in 值必须等于 03 的 intake 汇总（03 BM-ECO 对账），否则报错，不得写第二个食物账本。
7. **重放/幂等**：`on_day_close(T)` 同 d 二次调用为空；`on_birth_due` 同 pregnancy 二次为 no-op；`on_aging_due` 同 person+age 二次 no-op；`die` 二次 no-op；`apply_status_delta` 同 source_event 幂等；R 调用键不依赖读取顺序/展示。状态快照哈希只覆盖稳定排序后的 Health 表 + 相关 events；同一快照重放得到同一 hash。
8. **可观测/历史**：`health.death`、`health.birth`、`health.aging`、`health.illness_start/end`、`health.nutrition_shortfall/recovered` 事件必须留 before/after、来源 receipt 与 cause 链；`health_events` 只追加不改写旧事件。

## 6. 基准与验收（BM-HEALTH）

**层级定义**：C0=纯函数/单模块单测；C1=集成 MVP-0 必过最小集（每条 BM 都含 C1）；C2=长跑/多年/多 seed 稳定性（30–200 游戏年）；C3=规模/压力/统计标定，不代替 C1。数值均为设计默认；每项测试打印实际输出；以下“验收输出”指必须断言/打印的最小值。

### BM-HEALTH-1 生命周期阶段、生日 tick 与出生死亡登记（C0/C1/C2/C3）
- **C0**：`age_years`/`phase` 边界表：birth_tick=0 时 T=0,25919,25920 分别 age0 infant→age2 infant→age3 child；T=129599→age14 child/T=129600→age15 adult；T=518400→age60 elder。`next_birthday_tick` 边界正确，负数 birth_tick 初值不产生历史事件。
- **C1**：用夹具初始 5,000 人：phase 计数 `infant=300,child=1200,adult=2900,elder=600`；age0..2 各100、3..14各100、15..34各65、35..59各64、60..84各24；任意抽 50 人 `age_years(0)` 等于初始 age；推进 24 tick 不影响年龄；到 T=25920 一个 birth_tick=0 的测试 infant 变 child 且恰发 1 条 `health.aging`；到 T=8640 发 `health.aging` 不改阶段（1岁）；死亡后生日事件取消。验收输出：阶段/年龄汇总表、边界断言、aging 事件计数=人数。
- **C2**：5000 人（或 1000 人子集）跨 1,440 日=4 年（34,560 tick）的生日处理；无重复生日/丢事件；人口阶段随年龄单调推进；打印年度 aging/birth/death 数。**C3**：5000 人×200 年（1,728,000 tick）仅生日/死亡路径的性能与内存；事件量/耗时记录，不改规则。

### BM-HEALTH-2 受孕：周期、年龄/营养/哺乳乘数、唯一性（C0/C1/C2/C3）
- **C0**：`effective_ppm` 纯函数：25–29岁、ok、非哺乳、ok水合、非力竭→200000；换成 lactation→50000；换成 severe 营养→20000；边界 15/49 合格、14/50 不合格；`u` 取模单位正确。
- **C1**：在 T=720 取 25 岁女性、有 partner/intent、非孕、非哺乳、ok→ 期望 `effective_ppm=200000`；实际 `u=R(...)%1e6`；`u<200000` 则创建唯一 pregnancy（`due_tick=720+6480=7200`）并发 `health.conception`；否则无记录；同一 T/同一 state 重放结果相同。取一个合格女性命中 + 一个未命中样本（用 R 实际扫描 person_id≤5000 的候选取得；若无命中/未命中即测试数据选样失败，不放宽公式）。孕期同一女性再次进行 cycle check 不产生第二 pregnancy；哺乳期乘数实测=200000×16384/65536=50000。验收输出：u、effective_ppm、pregnancy 行/无行、due_tick。
- **C2**：1000 名窗口内女性×3 年，受孕数按年度计数；无“同母重叠孕”；due 全等于 conceive+6480；概率方向：哺乳/严重营养组受孕数≤对照（大样本只做 C3 统计，C2 只断言确定性守恒）。**C3**：至少 10^5 窗口抽样估计各组受孕率与理论 ppm 的误差在记录区间内；同一 seed 集可重放。

### BM-HEALTH-3 妊娠、分娩、母婴风险、哺乳与登记（C0/C1/C2/C3）
- **C0**：`due_tick=conceive+6480`；`maternal_death_ppm` 800/2000 与 `neonatal_death_ppm` 7500/15000 的阈值边界（`u==threshold` 算不命中，应按 `<`）；attended 必须 success/critical_success 且完成在 due 前；`birth` 对不存在/非 active pregnancy 为 no-op/error。
- **C1**：取 T=720 未哺乳25岁样本，设 `u<200000` 得 pregnancy→due=7200；给一个有 attended success（在 due−8 到 due−1 完成 `ACT-BIRTH-ATTEND`）、一个无接生，分别构造/扫描 R 命中 maternity/neonatal 的样本（可按 `u_m,u_n` 值分类）；到 due_tick 由 `fire_due_events` 处理：必定先 `health.birth`，新增 child Person+PersonHealth（phase infant, birth_tick=due_tick），`BirthRecord` 一条；若 u_n<阈值同 tick 再 `health.death(child,cause="neonatal")`；若 u_m<阈值 `health.death(mother,cause="maternal.childbirth")`；若接生 success 阈值用 800/7500，未接生用2000/15000；`Pregnancy.state="birthed"`/mother death 状态；母活则 `lactation_active=true,lactation_until_tick=due+4320`。输出：`birth_count+1`、`birth_events`=1、每条死死亡事件=1、母亲若死其未来 pending 生日已无。
- **C2**：在 5000 人 3 年长跑中，出生数=BirthRecord 数=health.birth 数；每个 child mother 都是已登记女性；每年母婴死亡数都由阈值记录；存活妇女 lactation 在 T>=until 后日结置 false；无“未到 due 的 birth”。**C3**：100k 次虚拟分娩阈值模拟（不写世界状态，仅 R 采样）核对比例近似 ppm（允许统计误差），仅标定，不在 C1 拿统计冒充确定性。

### BM-HEALTH-4 营养不足→健康→劳动，03 receipt/shortfall 对账（C0/C1/C2/C3）
- **C0**：`kr/pr/dn` 公式边界：in=req→dn=0；in=0,req=1900/50→dn=−750；in=2×req→夹到 +10000→dn≤+750（不溢出）；band 阈值 7000/5000/3000 精确；`NutritionShortfall`/receipt 同 receipt_id 不双扣。
- **C1**：25 岁成年女性 `nutrition_q=9000`, 每日零进食（req=1900kcal/50g，水足量）连续 12 个日结：q 依次 `8250,7500,6750,6000,5250,4500,3750,3000,2250,1500,750,0`；band 变 `ok→ok→mild→mild→mild→moderate...→severe`（具体见 §2.2 阈值：在 q=6750 的第3天转 mild，q=4500 的第6天转 moderate，q=2250 的第9天转 severe）；对应 `malnutrition` status 在日结被加/升级为 mild/moderate/severe 并带 `expected_end_tick`；`b_nutrition_q` 对应 `58982/49152/32768`；若同时给 03 `NutritionReceipt` 与 `NutritionShortfall` 同日，`last_day_closed` 只加一次。之后给足需求连续 2 日，band 回 ok、malnutrition 移除（重新发 recovered），q 按公式上升（不得一次补满）。验收输出：打印 12 日 q/band/status 表、断言与上式一致；缺 receipt 时返回 `HEALTH_MISSING_RECEIPT` 且 q 不变（测试只加该错，不影响其他合法人）。
- **C2**：按 03 的 30–200 年生态长跑接口（用 03 生成 receipts）：有连续灾年→shortfall 上升→`b_nutrition` 下降→03 产出下降的反馈可重放；正常年无 malnutrition；没有脚本强制“饥荒必死/必活”，全部由 q/vitality 阈值。**C3**：5000 人×365 日的 receipt 处理性能与整数溢出测试（kcal_in 0..32bit 范围内）；BMI/医学指标不做断言（本版无此数据）。

### BM-HEALTH-5 伤病 status、治疗/照护与恢复（C0/C1/C2/C3）
- **C0**：alias→canonical+severity 映射 13 个别名逐一命中；duration_tick 查表；`expected_end_tick = max(T+24, old−72/−144/−240/−480)` 边界；`ACT-TREAT-HERB`/`treat_wound` 材料扣减在开始执行；失败不返、无治疗缩短；`not_treatable` 不扣料；重放同 source_event 不双发 status。
- **C1**：`EV-WORK-001` success→`wrist_sprain` mild 72，72 tick 日结自动移除；failure→`shoulder_contusion` moderate 720、T+72 无污染则不加感染，有污染且未清洁→`wound_infection` moderate 240；critical_failure→`crush_injury` severe 2160 + `internal_bleeding` critical 168 共存；对 crush 做 `ACT-TREAT-WOUND` success→internal_bleeding 移除、crush expected_end−240；`ACT-TREAT-HERB` success→允许的 status expected_end−72；critical_success 再−144；`ACT-CARE` success→目标 `care_credit+1`，日结 care_required 未照护的 loss 比有照护高（2倍）；`ACT-TREAT-HERB` 失败 tier 时只消耗、无变化。验收输出：每步 active statuses（id,severity,q,start,end）、材料 ledger 数量、expected_end 变化表；断言 `b_health_q` 与表一致。
- **C2**：1000 例伤病于3年内的恢复/慢性化分布（按 R 与 exposures）可重放；无 `expected_end_tick` 越过 `T+2160` 无限延长（internal_bleeding 每次+168 复评仍记录）；自然到期无残留活跃 status；有 care 与无 care 的 vitality 中位数方向符合规则（仅 C3 统计）。**C3**：5000 人×1年、每人多 status 的日结性能；check/treat tier 由 10 的模拟回执驱动，09 不重抽。

### BM-HEALTH-6 重症/伤残、vitality 死亡阈值与不可逆（C0/C1/C2/C3）
- **C0**：`vitality_q=clamp(...)` 不越界；loss 合计 `<0` 处理；`die` 幂等返回；死者的 statuses 全 `resolved_tick=T`、活跃计数0；死亡后调用 treat/eat/aging 均 error/no-op，不新增事件。
- **C1**：一个 `crush_injury` severe + `internal_bleeding` critical 的成人（初始 vitality=10000，nutrition/hydration ok）无治疗/无 care_credit：两状态均 `care_required` 且无 credit → loss 翻倍，`(800+2500)×2=6600/日`；day1 日结后 vitality `10000→3400`，day2 `3400→0` 并发唯一 `health.death`（cause=`trauma.internal_bleeding`，`cause_root_id` 继承 EV-WORK-001；严重 trauma 下自然恢复条件不成立）。治 path：在第一个日结前 `ACT-TREAT-WOUND` success→移除 internal_bleeding，保留 crush，之后无 credit 时 loss `800×2=1600/日`，给 care 后不翻倍并 +200。断言：dead 后 no active status、future birthdays 不触发、再调用 `apply_event_outcome`/`ACT-CARE` 不复活；同一 tick 重复 `die` 仍只有1条 death。验收输出：vitality 序列、死亡记录1条、cause 链、死亡后所有拒绝。
- **C2**：5000 人轨迹中 `alive` 账本守恒（见 BM-HEALTH-10）、无“负 vitality”、无“死后新生/新受孕”；用 07 的受伤暴露频率做多年长跑（不重算暴露）；记录伤残调整寿命/死亡原因分布，只作为 C2 输出。**C3**：并发/大批量日结中的死亡竞争（同 tick 多人）按 person_id 排序幂等；性能记录。

### BM-HEALTH-7 老死：生日 tick 抽签、阈值、aging 顺序（C0/C1/C2/C3）
- **C0**：`old_age_death_ppm(age)=min(400000,5000+max(0,age−60)*3000)`；age 59不抽；age60=5000；age84=77000；`u<ppm` 边界（等号不算）。调用参数 step_no=aging后 age、attempt=1、tag=`old_age_death`。
- **C1**：在夹具老人池（600 人，60–84 岁不同生日）推进至下一个生日：对每个到60+生日且活的人计算 `u=R("health",birthday_tick,id,"H_AGING",age,1,"old_age_death")%1e6`，若 `u<ppm` → 必须发 `health.aging`（先）再 `health.death(cause="old_age")`；否则只发 aging；60岁以下老年人（在60岁前）不抽。为必过测试，扫描 person_id/生日（至多 5000 条）取至少一个 `u<ppm` 的样本验证死亡路径和至少一个 `u>=ppm` 的样本验证存活路径；`health.death` 计数=命中数，且 `<900`；死亡老人不能再 aging。验收输出：生日 tick/age/u/ppm/结果 表、事件顺序；若扫描完无命中/无未命中则测试输入失败（不改阈值）。
- **C2**：600 老人池连续 10 年（每位每年1抽，死亡则停）观察超额死亡率方向（年龄↑，风险↑，captured ppm）；记录每年 aging/death；不得有重复死亡。**C3**：10万虚拟老人的分年龄死亡数/理论值对拍（统计误差范围内），仅标定。

### BM-HEALTH-8 照料、哺乳、儿童成长与 stunted（C0/C1/C2/C3）
- **C0**：`ACT-CARE` 成功 target `care_credit` 1→2→3 cap；日结消耗至多1；有 care_required 状态时 credit=0 的 loss×2、credit>0 不×2；`ACT-CARE` 对 deceased/self 的非法调用拒绝；睡眠/休息 fatigue 计算；`stunted` 仅 growth_stall_days≥30 且 age<15 时置位，之后不增；哺乳期营养 req 增量与受孕乘数。
- **C1**：取带 care_required 的成人，给两日无 care→vitality 下降为有 care 组的2倍；执行 `ACT-CARE`（check success）→credit+1且下次系数不翻倍；`ACT-SLEEP` 8 tick 完成 fatigue 由 9000→4000，`ACT-REST`−300；一个 mother 在出生后：lactation_active true、`lactation_until_tick=due+4320`、下一 req 比基线 +500kcal/+15g/+700ml、受孕 effective_ppm ×16384/65536；给一个 child 连续30天每日 nutrition_band=moderate（不需要真的零进食，可用 receipt 0.5×req 得到）且存活→`growth_stall_days=30, stunted=true`；同 child 此后 ok 不会变回 false，满15岁不再增。验收输出：credit/vitality 对照、fatigue、req、乘数、stunted 表。
- **C2**：5000 人10年长跑：stunted 比例按暴露分布记录（不预先设“必然”）；无死人在 care 中被复活；caregiver 死亡后有 care 的缺失方向正确但无硬脚本死亡；哺乳期长度精确 4320tick。**C3**：act care 的 D03/WIS/DC10 由10模拟回执驱动，09不自己抽档；检查 5000×365 的 care credit 内存/耗时。

### BM-HEALTH-9 与 07 事件卡/关系 hook 联动（C0/C1/C2/C3）
- **C0**：四档→status 映射表逐项：EV-WORK-001 3档、EV-ENV-001 3档、alias 13 个；未知 card/tier/alias 返回错误不造状态；`cause_root_id` 传入就原样继承，传入 null 用 source_event_id；同 `source_event_id` 重复 outcome 不双加。
- **C1**：用 `apply_event_outcome` 对六个实际 tier 各来一次（同一患者或不同患者按测试设定隔离）：success→wrist_sprain 72；failure→shoulder_contusion 720（T+72 有 `wound_contaminated` → wound_infection 240）；critical_failure→crush 2160 + internal_bleeding 168；EV-ENV success→enteric mild120 + immunity1440；failure→moderate240+dehydration mild120+immunity1440；critical→severe336+dehydration shock168+immunity1440。检查 `health.illness_start` 数=新增 status 数；`post_enteric_immunity` 到期自动移除；`apply_status_delta` 别名 `enteric_fever_mild` 等解析到 canonical；`health.care_applied`（care success）被 07 收到可生成 care_received evidence（09 不改 tie）；未知卡拒绝。验收输出：每 tier 的 statuses（含 duration/alias/source），事件 before/after，cause 链；`status_def.effect_profile` 被03读到的因子与表一致。
- **C2**：接 07 的长期事件/网络模拟（用其 seed）：每年伤病/免疫/康复计数守恒；无上界 status 堆积（活跃 statuses per person 受有限定义限制，重复不增加行）；关系分数只由07更新。**C3**：跨模块 100k outcome 幂等/性能；未校准的 hazard 不在这里声称复发率，只做映射完整性。

### BM-HEALTH-10 守恒/不变量、集成与 replay（C0/C1/C2/C3）
- **C0**：纯断言函数 `check_invariants(state)` 对合法小例返回 true；对每个违规（q越界、band错、dead active status、pregnancy overlap、重复 death、负数人口）返回列名+id；不修改状态。
- **C1**：加载 08 的 5,000 初始人口：5,000 条 PersonHealth，phase 计数同 08；`alive=5000,births=0,deaths=0`；初始 statuses 0，初始 `nutrition_q=9000,vitality_q=10000,fatigue_q=0`；任选 100 名活人跑 30 日（提供完整 receipt 与所需动作回执）：每日 `alive(t)=alive(t−1)+births−deaths`；`len(BirthRecord)=births`、`len(health.death)=deaths`；每条 active status 的 subject 活且 end>start，dead 人无 active；每次营养/水合/band/status引用完整；所有维生素/营养 q 在 [0,10000]；无重复 event id；`on_day_close`重入同一 d 为空；同 snapshot replay 重算 hash 相同。输出：`invariants_report` 全 true（列出检查数）、计数明细、snapshot hash。
- **C2**：5,000 轻量人 × 1 年（360日；第 1 年最少）daily 全路径 + 第2–10年稀疏子集；birth/death/aging/illness/nutrition 事件全守恒；每个已关闭日的 receipt 与 03 对账；无内存/数值漂移；打印年度指标表。**C3**：5,000×200 年或 50,000 规模压力（按 lead 预算）；性能、快照大小、重放一致性；统计显著性只标定不改 C1。

## 7. 与 03/07/01 的精确字段表（速查）

| 方向 | 数据/字段 | 说明 |
|---|---|---|
| 09→03 | `NutritionRequirement{person_id,day_index,kcal_req,protein_g_req,water_ml_req,modifiers}` | 发布每日需求（§2.1） |
| 03→09 | `NutritionReceipt{receipt_id,person_id,day_index,close_tick,kcal_in,protein_g_in,water_ml_in,kcal_req,protein_g_req,water_ml_req,source_refs}` | 权威输入；同日同 receipt 只处理一次 |
| 03→09 | `NutritionShortfall{...receipt字段 + deficits}` | 通知/核对；不可双扣；无 receipt 时按同名投影使用 |
| 09→03 | `HealthFactorBundle{person_id,tick,b_nutrition_q,b_health_q,b_fatigue_q,b_heavy_work_q,b_light_work_q,check_modifiers,work_cap_q}`；`status_def.effect_profile` | 03 读 `b_nutrition_q/b_health_q/b_fatigue_q`；不能内置“正常1.0/轻0.75” |
| 03→09（动作） | 库存/水 ledger 回执、动作 receipt | `ACT-EAT-MEAL`/`ACT-DRINK-WATER`/`ACT-TREAT-HERB`/`ACT-TREAT-WOUND`/`ACT-BIRTH-ATTEND` 的消耗扣账 |
| 09→01 | `HealthEvent{kind,tick,person_id,before,after,...}`；`Health.on_day_close/on_birth_due/on_aging_due/apply_action_result` | 01 拥有事件队列、调度、生命周期钩子；09 只返回事件 |
| 07→09 | `event_card_id,tier,patient_id,source_event_id,cause_root_id,contaminated`；`status_add/status_remove`别名 | 09 不重抽 tier；alias→canonical；事件卡不直接写 death |
| 09→07 | `health.death`/`health.illness_*` /`health.care_applied`/`health.treatment_applied` | 07 订阅后可生成 grief/关系 care_received；09 不写 ties/声誉 |
| 09→02 | `person_health,pregnancies,birth_records,health_events,statuses` 更新 | 已登记入 02 §4.19–§4.23（`statuses` + 四张健康表）；字段以 02 为准；`effect_profile_ref="SDEF/<id>/v1"` |
| 08→09 | `population_slots`（5000, age, sex, phase, birth_tick）、初始营养/体力值 | §1.2/§1.3；08 不初始化 statuses |
| 10→09 | `tier` for `ACT-CARE`/`ACT-TREAT-HERB`/`ACT-TREAT-WOUND`/`ACT-BIRTH-ATTEND`；`check_receipt_id` | 09 只应用结果；治疗/接生动作已按 10 §3.4 的正式 ActionDef 名登记 |
| 12→03/08 | `RecipeCompiler.resolve_label`→资源 ids | 09 不读 label/配方；健康动作只引用 R0032/R0019/R0006；具体资源单位按 data/resources |

## 8. Lead 裁定（v1.0.1 已收口）

1. **新表/字段归 02**：`person_health,pregnancies,birth_records,health_events` 与 `statuses.resolution` 已由 02 收编（见 02 §4.19–§4.23）；`Person` 死亡字段以 02 的 `lifecycle.ended_tick/end_reason` 为准。出生性别固定采用 §4.3 的 H64 规则，不占 health R（`birth_sex` 不进 R 白名单）。
2. **`health` 域已入白名单**：00 §B.2 已列入 `health` 域与 `H_CONCEPTION/H_BIRTH/H_AGING`（内部规则 action_id，不是玩家 ActionDef）。
3. **10 已定稿**：统一调用 `CheckResolver.resolveDc`，四档为 `critical_success|success|failure|critical_failure`；`WIS/INT/DEX` 与 `D03/D04/D02` 以 02/06/10 枚举为准。10 §3.4 已收编 §4.1 的 5 个健康动作（另 3 个通用动作见 §3.2–3.3），模板 id 用连字符全名；DC15/10 为设计默认，13 校准可调。
4. **status id 兼容**：09 的 canonical `status_def_id` 唯一权威，07 旧名只作 `status_def.aliases`（如 `wrist_sprain_mild`→`wrist_sprain`），不得两处各存一套；`malnutrition.duration_tick` 是复评窗，与 03 NutritionShortfall 解耦。
5. **`contagious`**：仅作与 07 `EV-ENV-001` hazard 的关联标记；传播/暴露结算全部归 07，09 不自算传染。
6. **`R("health")` 键**：按 §4.5 的 `step_no/draw_tag` 七参完整调用，字段映射固定；展示/重排不得改变调用键。
7. **sex 与新 person id**：08 提供初始 sex/配额；运行中出生 sex 固定用 H64；`new person_id` 由 02 分配器，09 不自行编号。
8. **常量校准**：营养需求、受孕 ppm、妊娠 6480 tick、分娩/老死风险、恢复时长均为 13 登记的默认参数；C1 只验规则/确定性/范围，C2/C3 才做长期统计校准，不得当实测或医学建议。
9. **数据来源**：09 不取在线数据；引用 `R0032/R0019/R0006` 与 `D02/D03/D04`，若数据权威更新则以 00 的发布为准并同步改引用。

## Closed review issues

- **独立评审 #12「缺失模块」**：09 健康/人口原缺失；本文件补上生命周期、受孕/妊娠/分娩、营养体能、10 个 `status_def`、8 个健康动作和 BM-HEALTH-1..10。
- **世界生成/健康人口/跨文档接口**：本文件给 08 `population_slots→PersonHealth` 初值、03 `NutritionReceipt/NutritionShortfall`、01 生命周期钩子、02 `statuses` 字段与 07 事件卡的精确映射；不修改别人的表/公式。
- **缺少可执行规则/阈值**：§1–§4 给 tick 年龄公式、阶段阈值、营养/水合/疲劳公式、状态 duration/effect/recovery、动作时长/消耗/检定调用与 R 调用键；全部整数，无外部依赖、无 `/365`、无全局 RNG。
- **07 事件卡/疾病状态未接健康**：§3.2/§3.3/§4.3/§4.4 逐卡逐 tier 列出 `EV-WORK-001`/`EV-ENV-001` 的别名、duration、effect_profile、recovery、contagious、cause_root_id 与不直接写 death 的边界。
- **状态数值不可读/无恢复**：§3.2–§3.3 给 10 个 canonical def 的 severity、duration、effect_profile（含 03 要的 `b_nutrition_q/b_health_q/b_fatigue_q`）、恢复动作与照护要求；§2.2/§4.1 给日结与治疗/照护规则。
- **动作没有 ActionDef/检定接口**：§4.1 给 8 个正式 `ACT-*` 模板（§4.1 表中已用连字符 id）的耗时、前置、四档领域效果、材料消耗与失败不返；规范检定统一调用 10 §1.2 的 `CheckResolver.resolveDc`，10 §3.4 已收编 5 个健康动作，表内 `CheckResolver.resolve(...)` 仅为语义伪码。
- **健康随机无法重放**：§4.5 列全部 `R("health",...)` 的 domain/action_id/step_no/attempt_no/draw_tag 与阈值；其他模块不串流，检查/暴露随机不重复抽。
- **验收层次/最小 C1**：§6 每条 BM 标 C0/C1/C2/C3；C1 覆盖出生/死亡登记、受孕、营养、伤病恢复、伤残/死亡阈值、老死、照料/成长、07 联动、守恒/重放；输出为可打印断言，不把长跑/统计冒充实测。
- **无外部依赖**：所有公式为整数/标准库伪代码，不使用外部库、在线数据或未声明常量。

## 来源

- `docs/design-workstreams/00-integration-contract.md`（A 时基、B `R`、C 全员/量纲、E C0–C3、F 集成接口、#12 缺失）
- `docs/reviews/independent-review.md`（#12 缺失模块；世界生成/健康人口/跨文档接口）
- `docs/design-workstreams/01-core-loop-and-scheduling.md`（24 tick/日、8640 tick/年、`step_world` 顺序、生命周期钩子/调度）
- `docs/design-workstreams/02-state-data-model.md`（`statuses`、Person/lifecycle、ID、q/量纲、全员轻量）
- `docs/design-workstreams/03-ecology-production-consumption.md`（`NutritionShortfall`、`b_nutrition/b_health/b_fatigue`、库存/水 ledger、R0032/R0019/R0006 消耗、BM-ECO-8）
- `docs/design-workstreams/04-decision-and-emotion.md`（动作选择/情绪边界；健康只输出因子/状态，不写情绪/关系）
- `docs/design-workstreams/06-knowledge-skill-innovation.md` 与 `data/knowledge/skills.json`（技能 id 例子 D01–D04 医药卫生；治疗/接生 skill 引用）
- `docs/design-workstreams/07-events-network-reputation.md`（`EV-WORK-001`、`EV-ENV-001` 的四档结果、`wrist_sprain_mild` 等别名、`care_received` evidence、hazard 归07）
- `docs/design-workstreams/08-world-generation.md`（同批；5,000 初始人口/年龄阈值/初始 `PersonHealth` 默认、`population_slots`）
- `docs/design-workstreams/10-CheckResolver` 正式稿（由 lead/10 提供；本文件引用 `CheckResolver.resolve`，签名/四档名以正式稿冻结为准）
- `data/resources/`（R0032/R0019/R0006 的单位/可用性；本文件不发明资源项）
