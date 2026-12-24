# 13. 校准与参数登记

> 集成修订 v1.0.1（2026-12-23）

> 阶段修订（Lead 2026-12-23 方案 B，[00 §I](00-integration-contract.md)）：C1 物件创新只到喂食槽粗原型（BM-KNOW-12a）；`min_skill` 验证配方、组织采用与相关阈值随 C2 启用。参数值与规则定义不变。

**职责。** 本文定义参数登记的机器可读格式、变更和审计流程、试跑指标、敏感性分析、参数优先级与校准轮次。它不规定新的情绪、司法、学习或生态机制，不替代 01–07/10 的公式，也不修改 `world-sim` 的 raw world。

**当前状态。** 本版只交付设计与待执行清单。没有运行过 C0/C1/C2/C3 校准，没有实测 p95/p99，没有产生任何“已标定”参数；表中的默认值都是来源文档的先验、演示值或试运行起点，试验范围是待 owner 审核的建议，不是观测结果或史实。

## 1. 共同口径

### 1.1 时钟、单位与证据

- 唯一日历采用 00 A/01：1 tick = 1 游戏小时，1 日 = 24 tick，1 年 = 360 日 = 8,640 tick，tick 是整数。日/年率进入模拟前必须换成 tick 口径。
- 概率类年率用 `p_tick = 1 - (1 - p_year)^(1/360)`；连续流或 hazard 的年速率用 `r_tick = r_year/360`。二者不是同一种“年率”，登记时 `unit` 与 `process` 必须区分，禁止统一除以 360。
- 小数默认值只是可读写法。机器记录的数值用整数或最简有理数字符串（如 `"7/10"`、`"1/24000"`）；派生浮点只能用于报告，不写回 Canonical State。概率 `p∈[0,1]`，有界量先证明约束再扫描。
- `evidence_level`：`normative`＝契约/恒等约定；`prior`＝理论或设计先验；`example`＝文档算例、只供说明；`pending`＝没有可用数值；`trial`＝在规定的试跑范围内得到证据；`validated`＝按 §4.4 的留出复现通过，仍只在本轮声明的模型/人群范围内有效。`prior` 不等于历史事实，`trial` 不等于普适定律；本版没有 `trial` 或 `validated` 记录。
- `is_historical_fact` 只在该数值有独立史料依据且记录引文和适用范围时为 `true`。03 的农业区间、04–07 的默认值和 10 的四档都是建模约定或起点，不能标成史实。

### 1.2 角色 owner、优先级与轮次

`owner` 写下列稳定角色码；这是责任岗位，不是声称已有真人签字。lead 在开工前把岗位映射到人。每条参数只有一个 accountable owner，可另列协办。

| owner 码 | 责任 | 首版范围 |
|---|---|---|
| `cal.registry` | schema、版本、审计、报告完整性；不替 owner 决定科学取值 | 全程 |
| `w02.state` | 状态容器、权威字段与 LOD 等价；不拥有 04 情绪公式或 09 健康阈值 | 状态快照与 02 BM |
| `w03.ecology` / `w04.emotion` | 03 生态消费 / 04 情绪决策参数 | 各自表 |
| `w05.law` / `w06.knowledge` | 05 法律组织 / 06 知识技能 | 各自表 |
| `w07.events` / `w10.check` | 07 事件关系声誉 / 10 判定与行动 | 各自表 |
| `w01.core` | tick、键控 R、重放、性能运行架 | 内核与 C3 |
| `w08.worldgen` / `w09.health-demography` | 08 地图/气候/资源初值与 09 健康/人口阈值；两稿均已交付 | 已按 00-H 收口；尚未标定项留在 C2/C3 队列，不能拿 0 代填 |
| `lead.integration` | 拍板碰号、MVP 范围、未归属模块和跨文件接口 | 全局 |

优先级：**P0** 进入 C1 前必须固化的单位、固定约定或最小试跑种子；**P1** 影响 F.8 首要读数，C1 给屏幕、C2 标定；**P2** 次要机制/交互，C2；**P3** 罕见或后续能力，C3 前不阻塞原型。`provisional` 可有先验默认值供试跑，`pending` 的 `value` 必须为 `null`，需要试验取值时用带 run_id 的临时 override，不得让实现静默挑默认。

轮次是计划：**C0 契约/数据夹具**不做行为拟合；**C1 最小闭环试跑**做基线、instrumentation、可识别性和敏感性；**C2 机制校准**处理法律、传播、学习等完整机制；**C3 profiling/压力标定**另报性能。每个运行写 `calibration_round`；未运行写 `null`，只把计划写在 `planned_round`。

## 2. 参数登记：机器格式与变更协议

### 2.1 一条记录

建议的机器可读形式为 `data/calibration/params.json`（**本文只定义格式，不创建该数据文件**）。顶层是带版本的 registry；`records` 是按 `(param_id, version)` 可重放的追加式记录。当前视图取每个 `param_id` 的最高 `version`，不另存一份可被单独修改的 active 值。

每条必须含：`param_id`、`value`、`range`、`owner`、`status`、`affects`、`calibration_round`；v1 还要求 `unit`、`dimension`、`default`、`evidence_level`、`version`、`last_updated_tick`。`affects` 非空，写稳定符号/输出路径（模块.对象.字段或 BM 编号），不能只写“全局”。矩阵必须一格一个 ID，族名只用于本文排版。

| 字段 | 类型/约束 | 含义 |
|---|---|---|
| `param_id` | 字符串，`^[a-z][a-z0-9_.-]*$`，全局唯一 | 用模块和对象命名，避免跨文档同名撞车 |
| `value` / `default` | JSON 数或最简有理数字符串；枚举用字符串；矩阵按格拆开 | `value` 是当前采用值；`default` 是回到先验的值。`pending` 时两者均 `null` |
| `range` | `{kind:"closed",min,max[,step]}` 或 `{kind:"enum",values:[...]}` | 允许的取值界；每次改值仍须在 range 内。试验扫描界是 hard range 的子集 |
| `owner` | §1.2 的非空角色码 | 唯一责任人 |
| `status` | `pending` / `provisional` / `active` / `retired` | `pending` 无值；`provisional` 仅用于声明的试跑；`active` 已按 §2.3 审核并被指定轮次采用；`retired` 保留历史且不参与新运行 |
| `affects` | 非空字符串数组 | 直接字段、公式或 BM。用于选回归、影响报告和影响追踪 |
| `calibration_round` | `"C0"`…`"C3"` 加可选子号，或 `null` | 产生当前证据/变更的实际轮次；从未运行不得写 C1/C2 |
| `unit` / `dimension` | 非空且一致 | 例：`1/tick`/`time^-1`、`kg/(ha·season)`/`mass·area^-1·time^-1`、无量纲 `1`/`dimensionless`。显示单位由 canonical 精确换算 |
| `evidence_level` | §1.1 六值 | 证据性质，与 `status` 独立；`provisional` 通常为 `prior` |
| `is_historical_fact` | boolean | 必须能追到外部引文；设计默认通常 `false` |
| `source` | 非空数组 `{doc,anchor,basis}` | 例 `{doc:"03",anchor:"§5.2",basis:"design-start"}`；变更后需有提案/报告引用 |
| `constraints` | 字符串数组，可为空 | 如和为一、`a<b`、只允许随行同变；validation 和变更审查据此拒绝越界 |
| `related` / `sensitivity` | 字符串数组，可为空 | 相关 ID/组；待分析的读数 ID 或相关性假设，不存虚构敏感系数 |
| `version` | 正整数，从 1 起 | 同 ID 的不可变修订号 |
| `last_updated_tick` | 非负 int64 或 `null` | 该值首次作用于某个世界运行的模拟 tick；仅提案/登记且未运行写 `null`。它不是文件修改时间 |
| `changed_at_utc` | ISO-8601 时间 | 元数据审计时间；不参与世界规则哈希 |

**示例（格式演示，不是已批准数据）。** 这里只展开一个标量；04 的其它矩阵格同样各有一条。

```json
{
  "schema": "world-sim.calibration.params/1",
  "registry_version": 1,
  "generated_at_utc": "2026-12-23T12:00:00Z",
  "records": [{
    "param_id": "emo.fear.kappa",
    "value": "7/10",
    "range": {"kind": "closed", "min": "1/5", "max": "4/5"},
    "owner": "w04.emotion",
    "status": "provisional",
    "affects": ["04.emotion.r_fear", "04.emotion.noisy_or", "cal.metric.emotion.distribution"],
    "calibration_round": null,
    "planned_round": "C1",
    "unit": "1",
    "dimension": "dimensionless",
    "default": "7/10",
    "evidence_level": "prior",
    "is_historical_fact": false,
    "source": [{"doc": "04", "anchor": "§2.3", "basis": "design-start"}],
    "version": 1,
    "constraints": ["value must remain in range", "do not vary one cell in a way that breaks the row/column rules of 04"],
    "related": ["emo.fear.half_life_ticks"],
    "sensitivity": ["m.emotion.fear.mean_q", "m.conflict.rate"],
    "last_updated_tick": null,
    "changed_at_utc": "2026-12-23T12:00:00Z"
  }]
}
```

同一 registry 还要有 `audit[]`（提案/审查事件）和 `changes[]`（每个已接受修订）；示例不伪造这些事件。`registry_version` 每次接受修订加一；`snapshot_sha256` 对规范化排序后的 registry 记录计算，写入运行 manifest。矩阵的 `constraints` 必须声明组内约束（例如概率单纯形），敏感性一次改一行/一个可行组，不能破坏约束后再解释结果。

### 2.2 校验与拒绝

基础校验在任何运行/导入前执行：JSON 严格解析、无重复键、无 NaN/Infinity；必需字段齐全；ID 形状和版本唯一；`owner` 在角色表；`affects` 非空且可解析；`range` 有序且与 value 同型；unit/dimension 非空且数值量纲相容；概率、非负率、整数 tick 不越自然边界；约束解析通过。**缺 owner、缺 range、缺 status、空 owner/空范围、`pending` 却带数、`provisional` 越界、用不带证据的 `active` 都必须拒绝并返回字段级错误，不能跳过或补默认。** `source` 的路径/锚点失效是拒绝或显式待审，不静默接受。验证器应可独立运行，退出码与机器可读错误列表由实现提供；本文不声称已经实现。

### 2.3 修改流程

1. **提议。** 提案人写 `proposal_id`、旧 `value/version`、拟议值、范围、依据、`affected`、相关参数、预计影响、需要的 BM 与建议轮次。提案不入运行快照。
2. **审查。** owner 核物理/公式/量纲与范围；相关 owner 核接口；`cal.registry` 核 schema、不可变性、round 和回归集。`active` 或任何对外采用需至少一名非提案人复核；改证据等级必须检查报告。缺少映射的 `affects` 不得用“无影响”糊过去。
3. **版本 + 轮次。** 接受后追加同一 `param_id` 的新 `version`，写实际 `calibration_round`、`changed_at_utc`、`reviewed_by`、理由和关联报告；**旧记录一字不改**。拒绝/撤回也写审计事件，不改旧值。rollback 是再追加一个指向旧值的**新版本**，不是删除或回滚文件。
4. **重跑 BM。** 先跑 `BM-CAL-01…04` 的 schema/不可变性/快照测试，再跑 `affects` 中字段的建模 BM 和相关端到端夹具；跨参数用 §4.3 的成组回归。结果记通过/失败/未覆盖，未知不得算通过。只有所声明范围的 BM 通过才把新版本设为该轮 `active`；否则旧 active 继续用，新版本留在提案/停用状态。
5. **记录变更。** `audit[]` 至少含 `audit_id,proposal_id,param_id,old_version,new_version,old_value,new_value,registry_version,calibration_round,proposed_by,reviewed_by,decision,reason,bm_runs[],report_refs[]`。`changes[]`/报告能由它追溯到不可变记录。未修改任何世界事件、库存、人物或历史报告。

已运行的快照固定其 registry 版本与 hash；变更只影响之后新开启的运行或明确新建的试验分支，不 hot-patch 已存在的世界。`last_updated_tick` 在首次应用时写运行中的 tick；全局文件级修改不伪造模拟 tick。

## 3. 已有参数登记清单与待标定队列

以下“默认”是来源值，“建议扫描”是本文为校准提出的范围；lead 在 00-H.10 接受其为 C2 前的扫描候选，不表示已实测或已得真值。没有源范围的用统一规则：先验默认 `d` 的非负小系数以 `[0.5d, 1.5d]` 为初筛，概率/非负量截到 `[0,1]`；这只是局部敏感性范围，不是置信区间，更不表示真实世界不确定性。无默认的高维表由 owner 在 C1 前逐格展开，不得以一个族名导入。

### 3.1 02 状态：容器值是硬约束，健康阈值尚未给数

| param_id / 原子族 | 默认/取值 | 范围、单位 | owner / 优先级 |
|---|---|---|---|
| `state.attr_value` | 每项整数 3..18 | `[3,18]`×24，integer | w02/w10；C0 固定，不调参 |
| `state.emotion_q` | 每人 12 项，0..10000 | `[0,10000]` integer；`p=q/10000` | w02/w04；C0；q 舍入规则属于规则不是可拟合系数 |
| `state.skill_grade`, `state.skill_xp` | grade 0..100，xp uint32≥0 | grade `[0,100]` integer；xp 非负 | w02/w06；C0 |
| `state.severity_q` | 状态严重度容器 0..10000 | `[0,10000]`；`null` 表示未评估 | w02；C0 仅容器 |
| `health.band_cutpoints` | 09 §2.2：营养 ok≥7000 / mild 5000–6999 / moderate 3000–4999 / severe<3000；水合 ok≥8000 / mild 5000–7999 / moderate 2500–4999 / severe<2500；疲劳 rested<4000 / tired 4000–6999 / exhausted≥7000 | 09 v1.0 设计默认；q 为 0..10000 整数，band 由阈值导出 | `w09.health-demography`；C0/C1 验边界，不在 C1 拟合 |
| `health.death_threshold` | `vitality_q==0` 于日结 → `die`；病情/营养/水合造成的 loss 逐日落入 vitality，不能由 severity 上界直接推死亡率 | 0..10000 整数；死亡阈为 0 | `w09.health-demography`；C0/C1 验路径 |
| `demography.birth_death_rates` | **待定**；仅 F.8 读数的观测结果，不是 03 家畜死亡率或固定目标 | 先报每 1,000 人年，不预设目标值 | w09；P1/C1 观测、C2 建模 |

02 只锁定表示范围，不能把 `grade=0` 的缺失技能当作已学会，也不能把 `severity_q=10000` 自动解释成死亡。09 已交付 §2.2 的阈值与日结死亡规则；此处是设计默认，不是经验拟合值。发病率、人口出生/死亡率仍是 C1 的观测读数，不是预设目标。

### 3.2 03 生态、营养与消费（owner `w03.ecology`，除注明外 evidence=`prior`）

| 登记族（每个元素是一条） | 默认起点 | 建议范围或界，单位 | 优先级 |
|---|---|---|---|
| `eco.need.energy_kcal_per_day` | 2100 | 2000–2500 kcal/(成人·游戏日)，日=24 tick | P0 试跑界 / P1 调 |
| `eco.need.protein_g_per_day` | 55 | 45–65 g/(成人·日) | P1 |
| `eco.need.water_l_per_day` | 2.5 | 2–4 L/(成人·日)；热天等由 09 修正 | P1 |
| `eco.labor.adult_effective_hours` | 8 | 6–10 tick 劳动当量/日；病弱折减归 09 | P1 |
| `eco.ration.adult_kg_per_year` | 250 | 220–300 kg 原粮/(成人·年，8640 tick)，只作离线量级检查 | P1 |
| `eco.reserve.energy_ticks` | 336 | 168–720 tick；09 持有，非粮仓 | P1 |
| `eco.need.preg_lact_extra_kcal_per_day` | 300/500 | 文档示例值；范围/各期 tick 待 09，不能当已定范围 | P2 |
| `eco.labor.b_nutrition/b_health/b_fatigue` | 无默认 | 由 09 `status_def.effect_profile` 给；03 不内置 1/0.75/0.5 | P1，依赖 09 |
| `eco.crop.yield.<crop>_kg_per_ha`，每季每 ha | 小麦 800、水稻 1500、玉米 1200、粟黍 700、马铃薯鲜块茎 6000、豆类 700 | 各为 500–1500 / 1000–3000 / 800–2500 / 400–1200 / 3000–10000 / 400–1200；鲜薯须折干，不得与干粮 kg 直接相加 | P0 夹具/P1 |
| `eco.crop.wheat_seed_kg_per_ha` | 120 | 80–160 kg/ha；由 12 的 `qty_min/qty_max` 发布，实际 `qty_actual_q`；留种安全系数 1.1–1.3 | P1，依赖 12 |
| `eco.crop.straw_to_grain_ratio` | 0.8 | 0.6–1.2，kg/kg；R0045/R0037，受 12 loss/byproduct 约束 | P2 |
| `eco.pasture.edible_dm_kg_per_ha_year` | 1000 | 500–3000 kg DM/(ha·年)；利用比例默认 0.45，范围 0.3–0.6 | P1 |
| `eco.herd.standard_weight_kg` | 250 | 约 250 kg 活重；日粮干物质 2.5%，范围 2–3%/日 | P2 |
| `eco.herd.base_death_rate_year` | 0.05 | 0.02–0.10 每年；先换算 `p_day=1-(1-p_year)^(1/360)` 再逐头抽样（L580），不可线性除成日死亡概率 | P1 |
| `eco.herd.milk_l_per_day` / `lactation_days_per_year` | 3 / 240 | 2–8 L/日；200–300 日/年，仅哺乳成年母牛 | P2 |
| `eco.herd.wool_kg_per_sheep_year` / `eggs_per_hen_year` | 2 / 90 | 1–4 kg；60–150 枚，剪毛按周期、产蛋按日检查 | P2 |
| `eco.renewal.intrinsic_growth_r_year.<kind>` | 无统一默认，按夹具/物种给；C1 夹具显式 | 鱼 .2–1.0，野味 .2–.8，牧草 .2–.8，野生植物 .1–.6，林木生物量 .01–.08 /年 | P1 夹具/P2 多物种 |
| `eco.initial.biomass_ratio_B0_K` | 0.5 | 0.2–0.8，无量纲；08 给初值，C1 夹具显式设 | P0 夹具/P2 |
| `eco.stock.floor_ratio` | 0.10 | 0.05–0.15×K；写 `ResourceStock.stock_floor_q=round_half_away(f*K_q)` | P2 |
| `eco.soil.initial_fertility` / `eco.soil.fallow_recovery_year` / `eco.soil.continuous_loss_year` | 0.6 / 0.05 / 0.03 | F0 .3–.8；r_F .02–.12/年；损失 .01–.06 F/年；年率按模型日步长 `/360`，别混作概率 | P1 |
| `eco.water.S_max_mm` | 100 | 50–200 mm；土壤水、ET/产流参数由 08/13 继续给，当前无 ET 系数 | P2 |
| `eco.spoilage.half_life_ticks.<mode.item>` | 干粮密封 17520；开放 4320；面粉 4320；鲜鱼/肉 36；鲜乳 12；鲜果蔬 168 | 范围分别为 4320–43800；720–8760；1440–8760；12–96；8–48；72–720 tick。`days_to_ticks(h)=ceil(24h)`；乳 `.3` 日→8 tick | P1/P2 |
| `eco.storage.tech_multiplier.<method>` | 1× | 陶器密封 1.2–2×；干燥/盐腌/烟熏 3–12×；冷藏 5–20×；只乘已采用且可执行的一种，不无限叠乘 | P2 |
| `eco.production.skill_fS.s_min` / `.gamma` | 0.35 / 0.7 | s_min .25–.5，γ .5–1.0；`f_S(s)` 是产出乘数不是 10 的技能骰加值 | P1，与 10 命名隔离 |
| `eco.tool.quality_multiplier` | 1.0 | .75–1.25，硬上限 1.25，工时节省另算 | P2 |
| `eco.tool.work_hours_multiplier.<tool>` | **待定**，按工具 | .25–1.0 相对徒手；极端机械/畜力可低于 .25 仅作为待验问题，不预设 | P2 |
| `eco.tool.durability_uses.<tool>` | **待定**，按工具 | 100–10000 次，integer；不是 tick | P2 |
| `eco.processing.nominal_yield.<route>` | **待定**，按工艺 | .5–.95；质量闭合类 ≤1 | P2 |
| `eco.hazard.q.<kind,eco>` | **待定**，夹具显式给 | 每生长季或年 .01–.1；年→季/日用幂换算，不得线性 `/360` | P2，依赖 08 |
| `eco.hazard.loss_delta.<轻/重>` | **待定**，按灾种 | 轻 .05–.2；重 .2–.8；逐对象同域独立 `loss:<kind>`，不把期望当实测损失 | P2，依赖 08 |

03 的口粮 250 kg×3300 kcal/kg×0.93÷360≈2131 kcal/日，是文档自述的**离线量级**，与 2100 的默认需求相差不多但不能据此把每公顷产量或消费改写成实数；日结算仍按成分和实数库存。此表的长尾（ET、品种抗逆、市场等）在来源出现数值前不补造。

### 3.3 04 情绪、记忆与决策（owner `w04.emotion`；原表自述“尚无试跑”）

以下矩阵和向量在机器文件里必须拆成标量 ID（例 `emo.affect.kappa.fear`、`emo.appraisal.gamma.<emotion>.<outcome>`），整组只能同时按约束敏感性扫描。

| 登记族 | 默认起点 | 范围/单位 | 优先级/轮次 |
|---|---|---|---|
| `emo.affect.kappa.<emotion>` | 喜 .60、怒 .60、哀 .65、惧 .70、爱 .40、恶 .50、惊 .50、羞 .50、愧 .50、傲 .40、妒 .45、焦虑 .50 | 原始增量强度系数，逐格 hard range `[.2,.8]`，无量纲；有噪声/量化时仍先截规则输出 `[0,.85]`，按 04 §2.3 的 noisy-OR，不把 κ 当噪声标准差。个体修正系数默认 .20，范围 .10–.35 | P1/C1–C2 |
| `emo.affect.half_life_ticks.<emotion>` | 喜 1.5d、怒 2d、哀 21d、惧 1d、爱 60d、恶 7d、羞 .25d、愧 5d、傲 3d、妒 4d、惊 4tick、焦虑 7d；即 36,48,504,24,1440,168,6,120,72,96,4,168 tick | 存储 int tick；`τ=ceil(24h)`，多事件按 noisy-OR，衰减 `exp(−ln2·ΔT/τ)`；原文范围“数小时到数月”，本表建议先验各格默认±50%截到 ≥1 tick，仍需 owner 正式界 | P1/C1–C2 |
| `emo.affect.individual_mod.ner_coef` | .20 | hard range `.10–.35`；`κ_i=clip(κ^0(1−coef·z_NER),.5κ^0,1.5κ^0)`；半衰期 NER 修正另项 .25/.10，先验 hard [0.6,1.4]×h0，C1 可令全员用 κ0、τ0 | P2/C2 |
| `emo.impact.gamma.<emotion>.<consequence>`（12×7） | 04 L151–164 全表逐格值，本版不重抄；导入时从表生成并记录单元格哈希 | 每格 hard range `[-.4,.4]`、无量纲；`w'=clip(w(1+eΓ),.25w,2.5w)` 后归一；零格不能无证据解冻，矩阵须按可行组扫 | P1/C2 |
| `emo.impulse.I.<emotion>.<action_class>`（12×9） | 04 L205–220 全表逐格值；`A=κ_A Σ eI`，与 Γ 的后果权重分开 | 每格 hard range `[-2,2]`、无量纲，再乘 `κ_A`；按行动类别整组扫，不能把 Γ/I/σ 混为一项 | P1/C2 |
| `emo.decision.action.kappa_A` / `emo.decision.habit.eta` | `.08` / `.20` | κ_A hard `.03–.15`；η hard `0–.6`；无量纲，情绪冲动与习惯分开可审计 | P1/C2 |
| `emo.salience.beta_emo` | 0.8 | 0–1.5，`sal=1+β_emo max r` | P2/C2 |
| `emo.expression.thresholds` | .20 /.45 /.70 **待定分档** | 三个有界递增阈值；建议初扫 [.15,.25]、[.40,.50]、[.65,.75]，须保持 `t1<t2<t3`，只用于表达不写第二份权威 | P2/C2 |
| `emo.decision.loss_aversion` | 1.5 | `[1,2.5]` 无量纲，风险选择先验 | P1/C2 |
| `emo.decision.risk_aversion.<i>` | .5 | `[0,2.5]` 每个决策者/主体默认，别把主体同质当结论 | P1/C2 |
| `emo.decision.discount_delta_per_day` | .995 | hard `[.98,.9999]` 日折现；派生 `δ_tick=δ_day^(1/24)`，未来第 τ tick 用 `δ_tick^τ`，不能把 .995 当 tick 率或年率 | P1/C2 |
| `emo.decision.lens_horizon_ticks` | 24 / 2160 / 8640 | 三档固定为短/中/长期，先作机制约定 C1 固定；是否有数值标定另列敏感性 | P1 固定 / P2 扫描 |
| `emo.decision.horizon.omega_d/s/y` | (.55,.30,.15) | 各在 `[0,1]` 且和为 1，待定；建议先以默认±.10 的可行单纯形点成组扫 | P1/C2 |
| `emo.decision.base_weight.<need>` 七类 | (.26,.20,.10,.10,.14,.10,.10) 按 04 §1.4 类目顺序 | hard range 逐项 SUR 0–.6、FOOD 0–.6、WEA 0–.5、STA 0–.5、BEL 0–.6、VAL 0–.5、CUR 0–.5；和为 1，扫描须保持归一化，不将其当互不相关独立权重 | P1/C2 |
| `emo.decision.need_amplifier.kappa.<need>` | SUR .8、FOOD 1.0、WEA .15、STA .15、BEL .4、VAL .1、CUR .15 | 各类允许 0–1.5 `m=1+κ_k d_k`；随类目一起登记，不能与 `emo.affect.kappa` 混名 | P1/C2 |
| `emo.decision.stress_sensitivity` | 权重 `.60,.50,.15,−.15,−.10,−.10`（惧、焦虑、恶、喜、傲、怒） | 每项 hard range `[-.2,.8]`；`σ=clip(加权和,−.5,1.5)` 是主观风险感知偏移，不是改客观成功率 | P2/C2 |
| `emo.decision.switch_cost_nonurgent` / `theta_sel` / `epsilon` | .05 / .15 / .04 | hard `.02–.15` / `.05–.5` / `0–.15`；无单位的效用/温度/探索概率不同；C1 可退化为 θ→0、ε=0 的确定性 argmax，但须记录退化配置不得冒充完整校准 | P1/C2 |
| `emo.habit.tau_B_ticks` / `alpha_B` / `rho_B` | 504 / .08 / .25 | hard `days_to_ticks(3)–days_to_ticks(60)`=72–1440 tick / .02–.2 / .1–.5；成功满意才增加，失败才折损 | P2/C2 |
| `emo.belief.F_forget_ticks` / `max_effective_observations` | 8760 / 100 | hard `days_to_ticks(30)–days_to_ticks(1000)`=720–24000 tick / 有效观测上限 100（原文机制值）；ρ=exp(−ln2·ΔT/F_forget)，避免无限自信 | P2/C2 |
| `emo.bias.confirmation_kappa_conf` / `w_obs` | .20 / 一致1，反证 `1−κ`，权重默认 .6–1.0 范围 | κ hard `0–.4`；w_obs 范围 `.6–1.0`；是有限更新权重不是删记忆 | P2/C2 |
| `emo.recall.m_recall` / `beta_R/E/C` | 8 / 1.0,.8,1.2 | m_recall hard 整数 `2–16`；三个 beta hard `0–2`；`weight ∝ exp(βR最近性+βE情感显著性+βC线索相似度)` | P2/C2 |
| `emo.rumor.kappa_rumor` / `max_independent_weight` | .4 / .6 | κ hard `.1–.8`；累计上限 0.6 为规则界；`cred=clip(.6trust+.4来源可靠性,0,1)`，同源复读不重复计 | P2/C2 |

04 的 `K=8` 候选范围 3–20、最多 3 个参数档是候选生成/预算约定，不拿来拟合；“某情绪强度到 55/100”等呈现规则属于表达阈值，不是死亡线或史实。04 全矩阵的单元格清单和审计哈希由 C1 前转换器从原表生成，未导入的格为 `pending`，不能用上面的族默认替代。

### 3.4 05 发现、报告、裁决与组织合法性（owner `w05.law`；全部先验，待试跑）

| 登记族 | 默认起点 | 建议最小扫描（不是结论） | 优先级/轮次 |
|---|---|---|---|
| `law.detect.alpha_w` / `.alpha_o` / `.p_self` | .25 / .60 / .02 | `[.125,.375]` / `[.30,.90]` / `[.01,.03]`；无量纲，分别乘 `O_v N_eff`、`C_enforce A_v`，自首独立 | P2/C2；律师模块不进 C1 时可待 C2 |
| `law.report.beta0` | −.4 | 默认±50% `[-.6,-.2]`；σ(z)，logit 系数无量纲 | P2/C2 |
| `law.report.beta_{trust,recover,fear,tie,duty,cost}` | 1.2,.6,1.0,.8,.6,.5，方程中符号按 05 L453–455 | 各自先验 `[.6,1.8]`, `[.3,.9]`, `[.5,1.5]`, `[.4,1.2]`, `[.3,.9]`, `[.25,.75]`；变量先归一 `[0,1]` | P2/C2 |
| `law.suppress.eta0` | −2.0 | 默认±50% `[-3,-1]` | P2/C2 |
| `law.suppress.eta_{bribe,favor,oversight,risk}` | 2.0,1.2,1.0,.8 | 先扫 `[1,3]`, `[.6,1.8]`, `[.5,1.5]`, `[.4,1.2]`，符号按原式 | P2/C2 |
| `law.evidence.e0` | .15 | 先验 `[.075,.225]`，无量纲先验权重 | P2/C2 |
| `law.evidence.weight.<type>` | 证言 .9、书证 1.1、物证 .9、登记 1.4、专家 .8、自白 .6 | 顺序同此；先验各 ±50%；与门槛存在尺度耦合，应做联合可行组或固定一项尺度，不能只比较绝对值排名 | P2/C2 |
| `law.threshold.s_g.<type>` | 惩罚性 .9、民事赔偿 .5 | 先验 `.9∈[.7,.98]`，`.5∈[.3,.7]`，且惩罚性 > 民事先验；裁决记录所用法版本 | P2/C2 |
| `law.bias.gamma.<channel>` | kin .6、status .4、bribe 1.5、press .7、rights .8、review .5 | 各先验 ±50%，如 bribe `[.75,2.25]`、rights `[.4,1.2]`；偏置输入量按原式 | P2/C2 |
| `law.execute.p_execute` | .8（无额外阻力时） | 先验 `[.5,.95]`；须明确是每个生效裁决一次键控抽签，额外阻力乘子另登记，不能与 10 的检定混用 | P2/C2 |
| `law.screening_rate` | **待定**，原式只有 ∈[0,1] | `[0,1]`，各受理机构可异质；先登记 pending，不把 1 当默认 | P1/C2 |
| `law.legality.alpha_proc/voice/deliver/tradition/corr/fail/abuse/broken` | .15,.10,.12,.08,.15,.12,.15,.10，依次 | 各先验默认±50%：`[.075,.225]`, `[.05,.15]`, `[.06,.18]`, `[.04,.12]`, `[.075,.225]`, `[.06,.18]`, `[.075,.225]`, `[.05,.15]`；无量纲；`L` 截 [0,1]，月度 720 tick/年度 8640 tick 是节拍不是系数 | P1/C2 |
| `law.rights.share_denominator_ppm` / `share_ppm_cap` | 1,000,000 ppm / ≤1,000,000 | 整数硬约束 C0，不拟合 | P0/C0 |
| `law.tax.harvest_rate` / `law.corvee.adult_days_per_household_season` | .10 / 2 **仅 C2 政策默认** | 税率先验试 `[.05,.20]`；徭役先试 `[1,4]` 成人日/户/季；**成人日如何折成 tick、是 1 人 2 日还是 2 人 1 日来源未写清，见 §6，须 lead/03 澄清后才可机器化**；C1 不启征 | P3/C2，未澄清前 pending |

05 的报告/压制公式只是离线估计；实际按逐违规、逐观察者、逐渠道键控抽样。不能把 `dark_rate`、期望案件数或 `p_report` 写成每个人/每个机构的硬事实。合法性初值没有全局常数：中性印象为 esteem/trust=50、infamy=0、recognition=0；无投影或 `unknown` 不评估 `L_aud`。这些是 07 投影约定，列入 `reputation.neutral.*`，不能被 05 再建一份权威。

### 3.5 06 学习、遗忘、发明与采用（owner `w06.knowledge`；默认均只具形式/先验）

| 登记族 | 默认起点 | 建议范围/单位 | 优先级/轮次 |
|---|---|---|---|
| `know.skill.rate_channel.<channel>` | 自练 1.0；观察模仿 .4（只看不摸 .15）；师承 1.5；识字/文本 1.2；学堂 1.25 | 无量纲相对速率，按有效练习日折算；本表拟先做默认±25%局部扫描（仅提案），不把这些当实测学习率；同一技能同日只取最强实际通道 | P1/C1–C2 |
| `know.skill.intensity` / `participation` | intensity .8（糊弄旁听 .3）；participation 为实际参加比例 | intensity hard `.2–1.2`；participation ∈[0,1]；与天数、通道、Apt、Health、接近上限因子相乘 `P` 后 `ΔL=P/(10+L)`；这些是日增益系数，不是概率 | P1/C2 |
| `know.skill.need_base` / `need_slope` / `xp_unit` | `need=10+L`；1 grade 的阈值即该式，xp+=P | 公式值 10/1；本文仅提 calibration `[8,12]`/`[.8,1.2]` 的局部范围；xp/P 无量纲“练习点”，grade 与整数进位遵循 06 的 while 规则，不用连续实值改权威 | P1/C2 |
| `know.skill.apt_base/slope`、`health_age_factor`、`U_eff.*` | `Apt=.8+.4q`，q∈[0,1]；先天标签乘 .85–1.15；U_eff 由自练 60、书 `15+.8min(Q,95)`、师 `Lt−3`、观察上限 40、学堂/工具等取 max 再作修正 | Apt 系数及范围依原式先验；U_eff 是等级（0–100），不是收益概率；逐通道上限必须保留，不能把 60 的默认自练上限当校准后必能超越的恒定真理 | P1/C2 |
| `know.skill.grace_hours` / `.grace_ticks` | 普适手艺 90 日=2160 tick；G01/G02 720 日=17280 tick | 日→tick 用 `24×`；本表拟局部扫普适 `[1440,2880]`、基础素养 `[14400,20160]`，皆待 owner 签；过期每 720 tick（30 日）结算退化 | P1/C2 |
| `know.skill.decay.base` / `decay.slope` / `recovery_boost` | 30 日退化 `−(0.10+0.80×L/100)×m_health×m_age×m_disuse`；重学回 peak 前通道 ×1.5 | base 可先扫 `[.05,.15]`，slope `[.4,1.0]`，recovery `[1.2,1.8]` 为提案；`m_health=1/2`、`m_age=1/1.25`、`m_disuse=1/.6` 按原式，退化下限 0；这是等级/30日的量，不是每 tick 线性率 | P1/C2 |
| `know.invention.lambda0` / `p_max` | **技术发明**：λ0=.035（每满投入 30 日周期的基准率），`p_max=.25`（每候选每周期） | λ0 先验 `[.0175,.07]` per 30-day cycle；pmax `[.125,.375]` 是待验局部范围但恒 ≤1；`p=min(p_max,1−exp(−λ0×(τ_days/30)×S×Apt×N×P×E×C×F×era/D))`。**不是技能学习 λ0，也不是观测到的月频率** | P1/C2 |
| `know.invention.era.base/lag_scale/lead_gain/lead_scale` | 早于原型 τ<0：`.15+.85exp(Δ/250)`；Δ≥0：`1+.15min(1,Δ/500)` | 单位是模拟年（Δ=year_index−T.year，1 年=8640 tick），250/500 是时间尺度而非 tick 数量；0.15 是下限/早熟衰减，不能把年代当解锁、成功率或史实回放；各先验±25%仅作随原始公式的敏感性提案 | P2/C2 |
| `know.invention.S/Apt/N/P/E/C/F/D` 系数与范围 | S clip(L/r_s,.2,1.3)；Apt=.85+.30q；N=.6+.8n；P clip(u/80,.75,1.25)；E .3–1.4；C 1–1.25；F=1+min(.5,.03k)；D=1+.35depth | 原公式给默认/范围的先验，不作为观测事实；候选因子各按原范围或默认±25%局部检验；`r_s=min(75,25+5depth)` 只是技能门槛不是 p 的线性乘数；F 是失败累积、不是惩罚 | P2/C2 |
| `know.invention.validated_criteria` | 仍为门槛：≥2 次独立成功、≥1 他人复现、≥10% 改善、安全/功能/经济/可复制四项全过；验证每次 3 有效工作日（72 tick） | 有效工作日与改善门槛是审核条件不是概率；`improvement_min=.10` 试验界 `[.05,.20]` 是调机制前假设；未经 06 修改不得用校准把失败做成通过 | P1/C2 |
| `know.recipe.r0` / `min_skill` / `improvement_min` / `validation_workdays` | 10 / 25 / .10 / 3 有效工作日=72 tick | 量纲分别是相关技能等级、等级、相对改善、有效工作日（不是自然日）；本表拟局部扫 8–15、15–40、.05–.20、2–4 日；r0/min_skill 仅分别适用粗原型/验证阶段，不与技术 r_s、10 的 skill_bonus 或 03 技能产量乘数互换 | P1：r0 规则在 C1 固定；min_skill/验证先验边界归 C2 |
| `know.adopt.beta0/need/advantage/prestige/cost/compat/risk` | `z=−.9+1.2 need+1.6 advantage+.5 prestige−1.0 cost_relative+.8 compatibility−.9 risk`；`p_adopt=clip(.02,.60,sigmoid(z))×exposure` | 变量各归一到 [0,1]；这是 06 自己列的草案先验，不是 06 写的【待定】占位；本表拟先按默认±25%做局部敏感性（数值待 owner 签），负系数保存方程内符号；clip 下限 .02、上限 .60，exposure∈[0,1]；只决定是否启动 720-tick 的 AdoptionTrial，不是已采用概率 | P1/C2 |
| `know.adopt.cycle_ticks` / `trial_after_ticks` / `stable_after_ticks` | 720 tick 月界 `T%720==0`；试用成功后连续 720 tick 常规使用才 adopted/stable | 720=30 日，同为日历界而非自然月；exposure 0/缺人缺料可令 p 或注册为 0；adoption/试用/正式采用三种结果不可合并 | P1/C2 |
| `know.skill.transfer_matrix.<from,to>` | **待定**，按技能对；06 的速率通道并非通用迁移矩阵 | 迁移若另加须 owner 指定 1→1 映射、有向权重 ∈[0,1]，不能从观察/师承通道擅自外推或填满 88×88；当前不进入可运行默认 | P2/C2，待 owner 定义 |

06 的 88 技能、567 技术—工具节点、139 书是数据基线计数，不是可调参数。所有 88/567 的逐技能曲线、工具系数和过时/迁移规则按 owner 在 C2 前补全至登记表；只有“前 10 项技能”列在 design-state 时先导 P1 子集，其余标 `pending/unscheduled`，不能用计数当覆盖完成的证据。这里把技能增益、技术发明 hazard 与组织采用 trial 分开三本账；**原文本版未给“学习率”一个额外 λ 或单点遗忘率**，应以 §1.1 日增量、§1.5 月退化、§3.3 发明和 §5.2 采用各自公式登记，不造统一同名常数。

### 3.6 07 事件、网络、声誉（owner `w07.events`；此组原文绝大多数写【待定】）

| 登记族 | 默认/形式起点 | 范围、单位 | 优先级/轮次 |
|---|---|---|---|
| `event.hazard.lambda0_tick.<event_kind>` | `λ0` **按每个卡自己的默认，不是全局一个数**：职业伤害=.0001/人·tick（文档还写 .0008/人·8tick班）；饮水相关感染=.0005/24 每相关主体·tick；取水冲突=.002/24 每无序对·tick；其他卡待导入 | `1/tick`，非负；分主体/无序对单位；初扫默认±50%。`p=1-(1-λ_tick)^n`；tiny rate 的 `.0008/8tick` 是等量 hazard 不是 8 次线性概率 | P1/P2 依卡；C2 |
| `event.hazard.multiplier_max` | 20×λ0_tick，待定 | 非负无量纲；先扫 `[10,30]`，上限仍累计原因计数 | P2/C2 |
| `event.hazard.factor.<event_kind>.<factor>` | 07 各卡给草稿起点，例职业伤：正职 1.0、无训练临时 1.8、坡地密林 1.5、年龄<20 1.4、≥55 1.2、疲劳≥60 1.6、防护 .75；其它卡同表逐项 | 向量非负/概率型可 >1；各因子先验±50%截到合理非负上界，禁止把 <20 岁/病弱代理硬做史实定律；暴露不足/工具不可得不享乘子 | P2/C2 |
| `event.state_threshold.*` | 例 fatigue≥60、anger≥40、tension≥50、水缺口≥50% 的卡内门槛 | 按原卡声明口径与 02/04 对齐后再机器化（不得把 0–100 与 q 0–10000 混）；先验±20%局部扫描；阈值与连续因子不同时当两套权威 | P2/C2 |
| `event.cooldown_ticks.<card>` | 07 表卡各默认；例 同人同卡 336 tick、其它见各卡/版本 | int tick；先验±50%，同 actor+card 键控；未给默认的卡 pending | P2/C2 |
| `event.social.p0` / `.alpha` / `.gamma` | **全部待定初拟** p0≈.25、α≈1、γ≈.8 | p0 概率 `[.125,.375]`；α 指数 `[.5,1.5]`；γ `[.4,.95]` 先在 (0,1)；传播近似 `p0×(intimacy/100)^α×(0.3+0.7 salience)×channel`；credibility `trust(listener→speaker)×γ^(hop-1)×domain_competence` | P2/C2 |
| `event.social.latency_min_ticks` / `max_hops` / `r` / `active_hop_stop` | latency_min 24 tick；主动转述每24 tick至多 r=2 人；超4–5跳大体停止（不是硬切） | r 先试整数 1–3；hop stop 先试 3–5；latency 864 tick/day 转 tick 并保持整数；这些全部 pending，其量纲是 tick/人/跳数不是概率 | P2/C2 |
| `event.social.distortion_probability` | **待定**，未给数 | 概率 `[0,1]`；按 07 每个传播/转述用途各自的 domain、draw_tag 白名单登记，不合并成一个抽签；不给“假新闻率”预设 | P2/C2 |
| `event.memory.half_life_ticks` | 示例中普通事件 720 tick（示例），高显著/不同类另有值；仅示例、不冒充实测 | 先验 360–1440 tick；按类别/显著度函数登记；与 04 情绪半衰期是不同对象 | P2/C2 |
| `event.reputation.facts_estimate_m` | `m=64`（Lead v1.0.1 已定默认）；只在预声明的真实样本量条件下扩大 | 正整数；候选试 32/64/128/256 做敏感性，不是越大越真实；m 和分层必须固定进 cache key `(target,as_of_tick,audience,scope,m)` | P1/C2 |
| `event.reputation.kappa_d` | **原文无正式默认；§8 仅约 8 建议** | 小伪计数，非负，按 dim 可异质；先试 4–16；不把约数当已采纳默认 | P2/C2 |
| `event.reputation.r_i.<components>` | 权重明确由 `抽样包含概率×证据衰减×来源可信度` 组合；具体衰减系数未给 | 每个乘子 ∈[0,1] 的假设；分母 0/无印象返回 unknown；别用一个 `m=64` 代表总体真值 | P1/C2 |
| `event.reputation.dimension_scale` | trust/esteem 0..100，infamy 0..100，recognition 0..1；中性 esteem/trust=50、infamy=0、recognition=0 | 容器硬约束 C0；投影 q 存 `reputation_proj_q` 5000/5000/0/0 的来源一致；不新造热度总分 | P1 固定 |

07 的 `collision conflict` 等卡默认数值变化大，机器表必须按卡/主体类型展开；把工作伤害每人每 tick 的 λ 复制给成对冲突是量纲错误。对缺参数的卡不得凭空从先验造“月发生率”，C1 里标记 `not_observed`/`model_not_runnable`；若仅用简化冲突读数，报告它来自哪张已注册卡和覆盖限制。

### 3.7 10 骰、DC 与四档：规则不标定为行为曲线

| 登记族 | 值 | 范围/单位 | 状态/owner |
|---|---|---|---|
| `check.die_sides`, `check.critical_nat` | d20；天然 1/20 | 固定整数；天然极值先于算术 | C0 normative，w10 |
| `check.dc_ladder` | 仅 {10,15,20,25} | 四档枚举，不接受 11 等中间 DC | C0 normative |
| `check.margin_tiers` | `margin≥+5` 大成功；`0..+4` 成功；`−5..−1` 失败；`≤−6` 大失败 | 整数、total−dc；不得用自然 1/20 以外重掷或改阈值 | C0 normative |
| `check.attr_mod`, `check.skill_bonus` | `floor((attr−10)/2)`；`floor(grade/10)`，各为 +0 | 属性 3..18、grade 0..100、缺省/null 合法；不是可调权重 | C0 normative |
| `check.status_mod_cap`, `check.context_mod_cap` | ±10 各一项 | 固定上下限，原始和仍保存；不是标定后可随意放宽的 buff 上限 | C0 normative |
| `check.skill_bonus_candidates`（仅敏感性假设） | 当前规则 `floor(grade/10)`；不作默认替代；Lead v1.0.1 已裁定 10 的单一公式 | 若有人主张改线性系数/分档，须另立版本和 10 规则修订，不改本表、不改 BM 阈值 | 已收口：不采用，不是可调参数 |
| `check.event_card.dc.*` | 事件卡各自 DC（如 15）；以 07 卡版本为准 | 仅合法 DC 阶梯；不在校准脚本手改卡内 DC | 由 w07 登记，w10 只执行 |
| `event.cooldown` 等 | 不归 10；见 07 | 10 只消费收据，不重复计冷却或死亡 | 接口 |

`BM-DEC-4` 的 ΔP≥.03：这是已有验收阈值，不能为了“敏感性显著”事后调它；它是否适合作为校准判据也须 lead 审核，不属于可调生理常数。

### 3.8 “【待定】/待标定”优先队列的试验设计

矩阵/长尾的 owner 在表中已定；下表把最影响试跑的族落到最小试验。每次只做可行的小批，未登记到机器表前不得运行。

| 优先项 | 最小范围（见上表） | 最小试验/对照 | owner、轮次 |
|---|---|---|---|
| 03 口粮/水/劳动/产量/腐烂 | 上述有界区间 | 单户手算夹具固定天气无贸易 8,640 tick：改变一个需求/产量/τ，查库存/摄入/劳动实数守恒；多作物不混鲜重干重 | w03，C1 |
| 04 κ/h、情绪分布与决策权重 | h 按格默认±50%；κ 保持 `<1`；权重保持单纯形 | 单事件注入→观察 q 峰值/半衰期/回落；同种行动集变一个权重或风险/折现；行为变化须由 receipt 归因，不能由均值直接改情绪 | w04，C1 仪器/C2 行为 |
| 05 发现/报告/裁决与合法性 α | 上表 ±50% 和阈值可行性 | 人工植入已知真违规夹具，逐渠道记录 detect/report/suppress；用真值与案卷双账测暗数；合法性按 720 tick 窗口聚合检查越界；小样本不做显著性硬门槛 | w05，C2（C1 可仅烟测） |
| 06 技能增长/遗忘/发明/采用 | 通道速率与退化系数按 §3.5 的局部提案；发明 λ0 默认±50%、p_max≤1；采用 β 默认±25%且保持 clip/exposure 可行 | 固定同一初始 grade/xp 的学习者与无学习对照，跨多 seed 测净 Δgrade（增益−遗忘）、上限截断、再次练习；技术候选按 30 日周期记录暴露和事件，不将 567 全扫；AdoptionTrial 与连续 720 tick 后正式采用分开计分母 | w06，C1 仪器/C2 |
| 07 λ0/乘子/冷却/τ/衰减/m | λ0 默认±50%；乘子上限试 10–30×；m 试 32–256 | 已知受众/卡、固定 RKey 参照：检查 hazard 积分与实发/暴露匹配；乘子逐项开关；τ 用记忆强度时序验形；m 变化复算同 as_of，看均值/coverage/置信带宽变化；存在样本不足返回 unknown | w07，C2 |
| 02/09 阈值 | 09 §2.2 给四类 band 的数值与 `vitality_q==0` 死亡线 | 用 C0/C1 边界夹具验证；不用 C1 观察值反推健康阈值；band/死亡阈本身是设计默认，不拟合 | w09，C0/C1 验边界；观测分布归 C2 |

## 4. 校准轮次与结果协议

### 4.1 C0：登记与复现夹具（不作行为拟合）

需要：schema 验证/拒绝表；单位换算表；registry 快照和重放键；03 的 BM-ECO-1/2/5 守恒、01 内核夹具、10 的 BM-CHECK 规则由各自 owner 先过。一个 C0 结果包至少证明：相同输入+同 seed+同规则/registry hash 重跑 world hash 与日志相同；改动任一相关 params 的试验分支有不同 manifest；无效记录不会进入运行。C0 通过不等于机制数值可信。

### 4.2 C1：最小闭环试跑

**目的与边界。** 在已可跑的最小 MVP 上观察机制是否数值可解释、数量级是否自洽与哪些参数值得进入 C2。基准背景以 00 E（已冻结的 Integrated MVP-0）为准；若当前实现尚未覆盖某子系统，报告 `not_observed`，不得填 0 或拿另一系统冒充。C1 不改 raw world，不公布“已校准事实”。

**运行协议。** 预注册 `run_manifest`：`run_id, code_revision, ruleset_hash, registry_version, snapshot_sha256, scope(goods/population/cards actually enabled), seeds{development[],held_out[]}, parameter_overrides, simulator_start_tick/end_tick, metrics_def_version`。建议先做固定小夹具的确定性烟测，再做至少 **5 个 development seeds**；**held-out seeds ≥3** 必须在任何调参阅读前封存并公开其派生法/摘要，只在报告冻结前打开一次。seed 数值/派生字符串由 lead 以公开随机表定并写 manifest；本文不编造 seed int。各 seed 用同一参数快照、相同日历窗与相同指标定义，单机尽量配对共同随机数（CRN）但不能强制不同世界正好同事件。

**指标（分子/分母、单位、缺失规则明确）。** 先定窗：每 24 tick 的日边界作情绪快照；年度 8640 tick 做人口/技能等汇总；事件率用实际风险期做分母。

| 指标 ID | 定义 | 报告 |
|---|---|---|
| `m.emotion.distribution` | 对每种情绪的 `q/10000`：有记录人口（每日边界，若只测已落细算的样本须标 coverage） | n、覆盖人数、均值、SD、中位数、p90/p99、max、`q=0` 比例、基线后改变量；不得只发均值。未实现情绪标缺失 |
| `m.demography.birth_rate`, `death_rate`, `infant_or_child_mortality_if_defined` | 出生/死亡事件数÷相应风险人年（人日累计/8640×1000）；年龄/风险组按 09，未定则先给总人年+原始计数与粗率，不硬设育龄定义 | 每 1,000 人年；另报死亡年龄/原因（若 09 未实现则 null）、extinction flag、年末总人口 |
| `m.skill.growth` | 对在册学习者：grade 净增、毛增、遗忘损失、升到上限/阈值比例；grade-point÷person-year；xp 浪费/截断另记 | 按技能/前10子集与合并，给均值、分布、覆盖；未习得缺项非 grade0 已学 |
| `m.invention.discovery_rate` | 新 validated/origin 技术首次出现数÷可暴露技术候选的 person-month，另给尝试数/成功数/采用数；不得用月内事件/月总人口却写“发明概率” | `/1000 person-month` 或明确 hazard；分母缺失即 null 并原因 |
| `m.distribution.gini` | C1 若无价格/收入，分别 `gini_land_access`、`gini_food_stock_kcal`（按户人均、非负声明、empty/negative处理按指标规范）；C2 有货币后才 `gini_income/consumption` | `[0,1]`，同时报 Lorenz curve 或分组份额、n、zero/negative处理；不造综合 Gini |
| `m.conflict.rate` | 从 07 已发冲突卡或 05 冲突案件按阶段漏斗计数；`冲突率=事件数/1000 成人月`，成人/事件分母未定义则给原始事件数与风险口径 | 报告 informal→formal→sanction 各阶段数量/转化率，按 config 读 receipt；不要用期望代替真实发生；战争不在 C1 |
| `m.consistency.core` | 食物/水/材料守恒误差、negative stock、拒绝事务数、无 inf 的 NaN、账实差 | 每个 run 原始差值和首个出错 tick；非零即停并标记 block，不以均值掩盖 |
| `m.law.detect.dark_rate`（仅若 05 启用） | `1−recorded 案件/真实违规`；真实 0 时 null | 附真实违规/recorded 两个分母与渠道抽样尝试数 |

报告须输出每种指标的分析样本量、失败/截断/外推 seed、事件率的长窗口/零事件处理（不要 a/0；用原始计数+适当区间）。可以给 bootstrap/时间分块区间，但模型随机性、seed 异质性和参数不确定性分开报告。**C1 没有足够数据时不给显著性/posterior 概率。** 试跑只把证据提议为 `trial`（样本内）或待验证；有留出结果才允许 `validated`，且仍声明 scope。

### 4.3 敏感性、相关参数与过拟合控制

1. **每个参数单独扫。** 数值参取 source range 内至少低/默认/高三个点；概率保持在可行域；对非单调/阈值卡点加中点，不靠单斜率外推。矩阵/成组参数按原约束生成低/基准/高可行组；报告是组效应，不能把每格独立符号归因。一次扫描超过预算按 P1→P3、主效应→交互分批，并报告未扫的。
2. **报告效应而非只报“显著/不显著”。** 对连续输出 `ΔY=Y_high−Y_low`，相对基准 `S=(Y_high−Y_low)/max(|Y_ref|,ε)`，同时给绝对单位、低/高点、每个 seed 的成对差、范围。概率/比率若接近 0 可另报 log ratio，但保留原数。排名不是因果证明；没有置信区间时说 none。需要阈值判断时提前由 lead/owner 签 `decision_rule`，否则只报“需 C2 复核”。
3. **成组和交互。** 发现相关参数（如 05 证据权重与证明门槛、04 权重与需求增益、03 年率与土壤/腐烂）先做成组可行扫描；若主效应排名靠前才做小 factorial/saltelli-style 设计，报告总运行数。不得用后期挑出的一个组合当先验预测。
4. **反过拟合规则。** development seeds 上查看结果、选模型/范围/初值；held-out 只用于最后验证，不参与挑参、不反复偷看改阈值。保留所有预注册 seed/运行、失败、异常和排除理由；排除只能由预注册运行失败规则触发。不选最好 seed、不按结果删指标。默认以多 seed 的分布/区间报告，点估计仅辅助。跨年度/跨生态/双人口规模的外部检验若可用，作为 C2 更高级别留出；被多次使用的 held-out 要降级为 development 并另留新集。证据从 prior/example→trial→validated，是带 scope 的迭代更新，不是把模型拟合值写成历史后验真值。
5. **效应写回。** 只产生 `reports/calibration/<round>/<run_id>/` 类的报告/manifest（确切路径由 lead 定，本文不创建目录）；不得写 raw world 的 `events`、`persons`、库存/权利、tick_log 或补写已结束世界。报告建议含 `manifest.json`、`metrics.jsonl`、`sensitivity.csv`、`report.md`、失败日志和 seed 清单；JSON/CSV 的 schema 由实现提供验证。失败或中止同样留审计，不改 raw world。

### 4.4 先验→证据→采用

1. 默认/区间与来源登记为 `prior`/`example`/`pending`，生成 registry snapshot。
2. C1 运行后报告给 `trial` 或仍 `pending`，值改走 §2.3 新版本，不得改原表覆盖。即便统计上更适配某 seed，`active` 也只表示在声明 scope 内被接受。
3. C2 先在未用于选参的 held-out 复现，再看是否改范围/机制；涉及所有相关 BM 通过且非提案人复核后才可写 `validated`。若留出失败，保留报告、标假设失败，不静默回滚或挑 seed。
4. 一个报告不足以证明跨文化/长期真实；不支持的宣称用“在 scope X、S seeds、T ticks 的模拟内”限定。

## 5. C3：性能标定，不是毫秒承诺

C3 与行为校准分开报告。已出现的负载必须分开，不可用 01 的轻量规模给 03 的 10k 户×100 年或 07 的 N≥10,000 网络背书：

| 工作负载 | 来源与身份 | 必报 |
|---|---|---|
| W1 01 MVP 内核 | 5,000 轻量、≤64 细算、3 聚落、8 年（69,120 tick）；实际实现/功能覆盖注明 | tick 或日结端到端墙钟、p50/p95/p99（若样本不足标 unreliable/null）、max RSS、日志/DB 字节、GC/IO、CPU/核、版本 |
| W2 03 生态压力 | 10k 户×100 年=8.64M tick 的年换算，人口/空间/LOD由运行声明；与 W1 不混 | 同上，另报每户/年、事件队列积压和内存曲线 |
| W3 07 网络 | 合成 N≥10,000 网络；若做 100k 窗口/传播链则单列为 W3b，不假称 W1 覆盖 | 每事件/查询/消息 tick 的分位，边数、m、展开深度和冷/热缓存 |
| W4 06 月度扫描 | 567 技术×N 的真实候选/抽样入口与候选池；无抽样规则则如实报全扫或 not_runnable | 候选数、denominator、每轮墙钟/内存；不能把“抽样”一词当性能证据 |

测量协议：固定 code SHA、编译/解释器与依赖、OS/CPU/RAM、并发/GC/DB 配置、seed、warm-up 次数、样本数、是否含 I/O；分冷启动/稳态、纯内核/端到端、查询/写事务。p50/p95/p99 用声明的经验分位定义并附样本数；样本不足或长尾不稳时记 `not_measured`/`unstable`，不用一个最快 run 宣称保证。机器记录 `run_id`、环境和原始时间序列，report 只报观测。01 的“p95 10ms”、03 的压测规模、07 BM-EN-12、06 月扫是待测目标/负载，不是已达标门槛；只有在 owner/lead 先签容量 SLO 且实测通过后才可另标 `active` 性能门槛。C3 不通过时优化/降载或延后范围是 lead 决策，校准文档不许诺未测数字。

## 6. design-state §4 旧待定 1–8 的接管与跨文件依赖

### 6.1 旧条目逐项映射

本文接手的是**参数/证据/owner/轮次这一面**，不把旧条目的机制设计工作冒称完成。

| 旧项（design-state L269–276） | 本文接手动作/登记入口 | accountable owner | 何时有结论 |
|---|---|---|---|
| 1 世界运行规则（知识、六类组织、发明采用、驯化接入） | 机制由 05/06/07/03 持有；本文接 §3.4–3.6 的全部参数、C1 读数与 BM-CAL；未登记参数不得冒充可运行配置 | lead.integration 总责，w03/w05/w06/w07 | C0 可运行夹具→C1 报告；原设计任务仍随集成完成 |
| 2 17 隐因子矩阵、均值方差、遗传率、属性分配 | 不是本文重定义；增设 `genetics.loadings/means_variances/heritabilities` 登记槽，schema 同 v1，当前无默认/无范围故 `pending`+`null`；不许把先验当测量值 | 遗传/家系数值模型仍无独立稿件，归 w09 与 lead（09 本轮只交健康/人口） | 模型稿参数先入 §2 registry，再 C2 留出检验 |
| 3 先天词条池 20–30、等位频率/外显率/遗传方式、近亲 β、婚配规则、家系深度 | 增设 `genetics.trait_pool/*,kinship.beta/**` 的 pending 槽，当前无来源数值，不编造范围；家系数据深度按 01/02 内存测试入 C3 | 同上，w09 协办 | 词表/模型先冻结；C2 才估，C3 才压测 |
| 4 技能成长曲线、每项技能任务/工具系数、迁移/过时 | §3.5 的 λ0/p_max/增长率/遗忘/宽限/迁移/采用和其 BM；先导前 10 技能，余项标 pending；不把 88 项清单当已标定 | w06.knowledge，w03/w10 对工具/判定接口 | C1 仅实现子集读数；C2 分层并留出 |
| 5 情绪 appraisal 规则表、半衰期、行动权重；人格/需求/意图进入判定 | §3.3 的 12×7 Γ、12×9 I、κ/h、权重、风险/折现、需求放大、表达阈值；冻结矩阵后先 C1 仪器，行为留 C2 | w04.emotion | C1 可测强度/衰减；C2 才谈稳定行为效应 |
| 6 地形/气候/资源清单与事件；LOD 对应 | 08 §8/§11 已给地形/气候/资源初值、冻结的 08 generation-stage 表与 LOD 映射；§3.2 的 B0/K、Smax、灾害 q/δ 与 §3.7 事件密度/冷却由 03/07 提接口；余下行为参数的敏感性扫描归 C2/C3 | w08.worldgen、w03.ecology、w07.events | C0/C1 使用 08 夹具；C2/C3 再扫，不能将 C1 单 fixture 当全局代表 |
| 7 依扩展个体/知识基线重估 MVP 范围与工期 | 本文提供 C3 负载/manifest/报告清单并记 tracking；没有实测不能重估承诺。C1 读数给是否能支撑扩展范围的证据，lead 在 C1/C3 报告后重估 | lead.integration + w01.core/cal.registry | C1 报告和 C3 profiling 之后 |
| 8 之后才进原型编码（用户尚未要求实现） | 本文不启动编码、不将旧条目标记已实现；只定义上述 BM/格式供未来实现 | lead.integration | 保持未触发，直至用户授权和前述门槛满足 |

### 6.2 引用与 need-lead

- **03：** 消费 `ResourceStock.stock_floor_q`、能量储备 `energy_reserve_ticks`、`T_half_ticks`、日历 tick、`f_S/f_T` 的产出乘数；登记以 03 §5.1–5.3 的 canonical 单位为准。03 的逐日营养接收和劳动折减依赖 09；目前 09 阈值不能由本表填数。
- **04：** 与 02 `emotions/severity_q(若适用)` 同 tick 一致；κ/h/Γ/T 与行动权重必须由 `w04.emotion` 从 §1.4/§2 全表生成逐格 ID；`emotions` 已按 00-H.5 定为 02 唯一字段名，本表不复写第二份权威。
- **05：** 法治参数写入 RuleMatch/Report/Case/合法性审查的独立命名空间，不覆盖 04 的决策权重。采纳 `trust_in_forum=trust/100`；口径依赖 07 `reputation_proj_q` 与 `trust`。`screening_rate` 初值和 `p_execute` 的额外阻力并入仍是待定校准项：登记为 pending，不在 C1 偷设数值或宣称已标定。
- **06：** 登记需用 06 的 skill grade/xp、Learning/Invention/Adoption 的正式字段与 domain/tag；粗/正式试制门槛采用 00 D 的修订；不能拿 10 的 demo 加值替代 06 的产出/验证门槛。06 已回填 rate 的时间单位与范围，13 只登记先验和扫描规则，不改写 06 的机制。
- **07：** 所有 `λ0/<card>` 按每卡主体类型、暴露 tick 和键控 R 注册；乘子是上限前乘性因子，不是额外概率相加。Lead v1.0.1 已裁定 `m=64` 默认；扩大只在预先声明的真实样本量条件下发生，并将 m 进 cache key，不得因查询次数/界面展开改变样本。中性投影 q 只由 07 生成，05 不重定义。
- **10：** 引用 `CheckSpec`/`CheckReceipt` 的 `dc,tier,margin,resolver_version,key`；DC 阶梯/加值/封顶/天然极值是 C0 `normative` 不拟合。卡内 DC、冷却仍归 07；BM-DEC-4 阈值保留，不因本表被事后调。
- **01/02：** 要求运行 manifest 可引用外部 registry snapshot（只在报告/运行头，不进 raw world 权威状态）；同 seed 重放需固定 snapshot hash 和规则版本。01 的 5,000 轻量/3 聚落/8 年、03 的 10k 户/100 年、07 的 N≥10,000 与 06 的月扫分开入 C3，无性能保证。

### 6.3 交叉检查与 Lead v1.0.1 收口记录

1. **同名不同物用命名空间隔离。** 04 决策权重、05 合法性系数、03 产量乘数和 10 技能加值各有独立 `param_id` 前缀；07 的 `λ0` 逐卡按主体单位登记。各原文均已按同名前缀引用，不合并为全局常数。
2. **年率换算已统一。** 00-H.2 区分概率年率与连续流年率；03 的年生长用整数万分比/年（/10000 得 `g_year`），按季节因子分摊到季度后 /360，家畜死亡概率仍用幂换算；13 登记时保留 `unit` 与 `process` 两列。
3. **05 徭役量纲已裁。** 00-H.8：1 成年成员日 = 8 有效劳动小时 = 8 有效工作 tick；每户每 2160 tick 2 成年成员日的额度按成员日计。05 已按该口径写。
4. **05 未标定数值仍是 pending。** `screening_rate` 初值 ∈[0,1] 只是约束不是默认，`p_execute` 的额外阻力并入和随机键仍待 C2；C1 不宣称这两项已定，也不偷设 1。
5. **07 的 `m=64` 已定。** Lead v1.0.1 采默认 64；只有预先声明的真实样本量条件可以扩大，m 必须进 cache key，不得依赖查询次数/界面展开。07 已按此改。
6. **08/09 已交付。** 08 `worldgen` 与 09 `health-demography` 已提供初值、阈值与接口；此前“缺模块”列已失效。仍待标定的是行为参数，不是缺失设计。
7. **03 口粮换算是量级检查，不是实际摄入。** 250 kg×3300×.93/360≈2131 kcal/日与 2100 相差约 1.5%；03 已将其标为近似，不可当逐人消费恒等式。实际按成分、年龄、劳作和库存结算。

## 7. Closed review issues

| 评审条目 | 本版关闭内容 | 证据边界 |
|---|---|---|
| independent-review §5.3（L196）：“没有任何校准计划、参数登记表、敏感性分析或先验-后验流程” | 机器 schema、拒绝条件、不可变版本/round 审计（§2）；04–07/03/02/10 的已出现值与待定队列（§3）；C1 覆盖 F.8 全指标及敏感性/过拟合规则（§4）；先验→trial→validated 的 limited evidence 流程（§4.4）；C3 性能不冒充保证（§5） | **只关闭设计缺失**；不声称已有数值校准、实测性能、真史实或正式统计 posterior。 |
| independent-review §9.B L297：“参数登记 name/default/range/owner/status、敏感性/试跑指标” | `param_id/value/default/range/owner/status/evidence/source/version` 表与 JSON 示例、P0–P3/C0–C3、每个核心族的 owner 和扫描范围 | 范围为待批准先验；实现、运行后回填才是下一阶段 |
| independent-review §5.3 L196 兼指出 04/05/06/07 全默认，03 区间非史实 | 每个核心族明确标 prior/pending、历史事实 false；保留来源默认，不把它们升格为实证；未测项 `null` | 没有新增史实或假造统计 |
| design-state §4 旧 1–8（L269–276）未完成清单 | §6.1 逐项给接手入口/owner/结论条件；第 1、4、5、6 的参数面接进 §3–§4，2、3 留 pending registry 槽，7 接 C3，8 保持未触发 | 只接校准面，不冒称全部设计/编码已完成；09/08 owner 由 lead 指定 |
| review §5.4/§9.D 性能待测：p95/p99 与 10k/100年/N≥10,000 混用 | C3 分负载表、明确不承诺毫秒、不把目标当 C1/C3 合格线、样本不足标未测 | 未测 p95/p99，状态仍为待 profiling |

## 8. 验收基准 BM-CAL

以下均为待实现/待执行验收设计，本版**没有运行结果**。C0 可在最小 schema/内核出现后执行；C1/C2/C3 依赖对应运行能力。所有断言输出同时保留实际输入、registry hash、seed、run_id 与报告路径。

| BM | 轮次 | 构造与通过条件 |
|---|---|---|
| **BM-CAL-01 登记 schema 往返/拒绝** | C0 | 载入含数值、枚举、概率、矩阵单格与 pending 的 fixture：合法记录解析→规范化序列化→再解析语义相等、hash 稳定。删除任一必需字段、重复 JSON 键、NaN/Infinity、重复 ID+version、错类型/越界均给字段级错误且退出非零；有效矩阵不压成一个无版本字符串。 |
| **BM-CAL-02 owner/range/status 门禁** | C0 | 分别构造缺/空 `owner`、缺/空/上界<下界 `range`、缺/未知 `status`、非空 `affects` 违约、`pending` 带值、`provisional` 越界、`unit/dimension` 不一致、错误 `calibration_round`；每种必须拒绝、不创建 run、不静默填默认。合法 `null` pending 在 range 非空时可保存，证实不是简单“全字段非空”。 |
| **BM-CAL-03 不可变版本、round 与审计** | C0 | 初始 v1 哈希 H1；提案→接受变 v2 后 v1 字节/hash 仍 H1，registry_version 增一、audit 含旧新版本/轮次/复核/报告；覆盖旧记录、删除版本、无 round 写 active 均败。rollback 生成 v3 指向旧值而 v1/v2 不改；重复接受同一版本冲突。仅改备注而不升版也拒绝。 |
| **BM-CAL-04 同 seed 可复现且快照绑定** | C0 | 同一固定夹具、seed、代码/规则/registry snapshot：两次干净运行 world state hash、事件日志、指标 JSON 规范字节相等；只切 registry 版本/规则 hash 的对照 manifest 不同且不得加载旧缓存冒充。非法参数不调用 R、不产生半态；结果不写 raw world，报告读得到 manifest 能追溯。 |
| **BM-CAL-05 相关参数改动影响有账** | C1 | 在声明的可行范围内只改一条参数（试验 override 也记 manifest）；报告必须列旧/新值、affects、种子级指标差与命中路径/回执引用。若实际该参数不可达，明确报告 `no_observed_effect/unreachable` 和原因，不能造正值或当作已验证重要性；非法 diff（未登记/review 缺/旧状态被改）不得运行。 |
| **BM-CAL-06 敏感性运行可产出且不夸大** | C1 | 对一个有范围的基准参数至少跑低/默认/高三水平，每个 seed 有原始指标、N、失败/缺失；报告有绝对/相对效应与分母，m 的 32/64/128 对照可重现同 as_of。若为 pending/无法安全扫，状态是 blocked/pending 并写原因；禁止生成假的敏感系数、显著性或把 OAT 当交互证明。 |
| **BM-CAL-07 留出隔离与全部报告** | C1 | manifest 在调参前记下 development/held-out seed 列表/摘要；development 可读用，任何以 held-out 指标回写选参/范围/剔除 seed 的记录失败。结果报告包括全部已运行 seeds（成功与失败、预注册排除）、区间/样本数；最终 held-out 结果只能标 `trial→validated` 的声明一步，不能二次挑 seed。 |
| **BM-CAL-08 校准只写报告不改 raw world** | C1 | 取已存在已结算世界，hash world/事件/人/库存；跑/中止一个校准分支，新报告只落在报告根，raw world 各权威字节与 hash 不变；强行把观测值写回 world 须被拒绝。报告不可用查询/LLM 文本反向写 world（文本仅渲染证据）。 |
| **BM-CAL-09 C3 性能记录与门槛分开** | C3 | 至少两个不同负载/环境 record 复现实验：保存 units、样本数、warm/cold、硬件/version、p50/p95/p99 或显式 `not_measured/unstable`；01 的 10ms 或别的目标在无先签 SLO 时不得出现 `pass`。工作负载标错（把 W1 2000 人当 W2 10k户/100年或 W3 N≥10k）判失败；不得用单次最好值覆盖分布。 |
| **BM-CAL-10 证据等级与采用可审计** | C0/C2 | `prior/example` 不可直接变 `validated`；`trial` 必带实际 round+报告+非提案人审核；`validated` 必带未参与选参的 held-out 结果与 scope/失败记录。缺任一环拒绝 active/validated；仍可保存为 provisional/pending。报告与 registry 的 snapshot hash/round/versions 一致；`is_historical_fact=true` 无引用拒绝。 |

## 9. 本文未做的事（交付边界）

没有创建 `data/calibration/params.json`、没有运行或编写模拟器、没有新增数值数据、没有改 01–07/10 的原文或原始 review、没有跑 C1/C2/C3、没有实测耗时或校准结论。下一步依次是：lead 把人映射到 §1.2 owner 并裁定 §6.3；`cal.registry` 实现 §2 schema/BM-CAL-01–03；owner 把 §3 标量 ID/范围审核成机器表；内核提供 manifest 后跑 C0，再决定是否 C1。跨文档需改名的内容一律回报 lead，不在本文静默代替。
