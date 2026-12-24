# 03 生态、生产与消费闭环（集成修订 v1.0，2026-12-23）

- 日期：2026-12-23
- **集成修订 v1.0（2026-12-23）**：按[集成契约](00-integration-contract.md)统一整数 tick、唯一 `R(...)` 随机服务、C1/C2/C3 分级和跨流接口。本版在 03 范围内关闭评审 #1、#2、#3、#9、#11、#12，并为 #13 给出 03 的入账/凭据字段；其余工作流的收口归各自 owner。文末 `Closed review issues` 列出范围。
- 依据：[设计现状 v0.6](../design-state.md)、[资源基线 v0.1](../resources-baseline.md)、[驯化规则](../domestication-rules.md)、[知识图谱说明](../knowledge-graph.md)、[集成契约](00-integration-contract.md)；并抽查 `data/resources/resources.jsonl`、`data/resources/tech_resource_inputs.jsonl`、`data/knowledge/graph.json`、`data/knowledge/tech_tools.jsonl`。配方、单位与标签解析归[12 RecipeCompiler/Units](../design-workstreams/12-recipe-compiler-and-units.md)；世界生成归[08](08-world-generation.md)，健康/人口归[09](09-health-population.md)，公共判定归 10。
- 性质：**设计建议，不是已经实现的引擎规则，也不是测试结果**。本文不修改资源、技术或驯化数据；数字均为【建议校准值】或范围，进入引擎前必须试跑标定。上游文档与本文冲突时以集成契约为准；本文不另建规则字段。
- 记号：**A/B/C** 是标定起点而非史实定值；`→` 表示结算方向，不表示“文字标签等于资源 ID”。`T` 是整数 tick，`q` 是定点整数。原先未指派的接口已按契约改指 08/09/10/12 与 05/02；仍开放的只有参数标定和契约未冻结的玩法选择。

## 0. 先给结论：六条硬约束

1. **地块条件、环境流量、自然资源存量、家户库存、工具资产分开记账。** R0001 耕地、R0002 肥力不是库存；R0014–R0017 环境能量不是库存；R0018 林木、R0063 铁矿等才是可耗资源；工具不按批次全扣。
2. **`tech_resource_inputs` 是编辑线索，不是 BOM。** 运行时不直接读取 inputs 做扣库存；先编译成有明确路线、需求槽、数量和语义的 recipe。`uncertain` 一律隔离；未被选中的 `common`、`optional` 不得扣减。
3. **家户是消费与劳动分配的最小闭环单位。** 口粮、饮水、饲料、燃料、种子都在一个账本里分配；先占用/预约、再原子扣减，禁止负库存，禁止跳过结算直接给产出。
4. **自然再生存量按生态方程更新，不可再生存量只减不增。** 任何收获、捕捞、屠宰、消耗、腐败和交易都必须有账本分录。
5. **年份不是技术开关，季节不是技术开关。** 技术能否用取决于知识载体、前置、技能、工具、组织与实际需求；季节只通过水热、物候、劳力窗口、饲料和腐败影响生态与生产。
6. **全量轻量个体仍逐单位抽样。** 期望值只用于标定、离线对照与验收，不写库存、健康、关系或任何权威状态。随机只调用 `R(...)`，03 的 domain/draw_tag 白名单见 §0.1；观察、批量化和加速都不改变结果。

### 0.1 统一时基、离散化、舍入与随机接口

- **唯一时钟**：持久化时刻、到期、冷却、租约、病程/怀孕期、生长、腐坏时长一律 `int64 tick`；`1 tick=1 游戏小时`、`24 tick/日`、`720 tick/月`、`2,160 tick/季`、`360 日/年=8,640 tick/年`。字段用全名 `*_tick`（如 `acquired_tick`, `expires_tick`, `due_tick`）。`day_index=floor(T/24)`，`day_of_year=(T/24)%360`；`T/24` 的浮点只可作显示，不得回写或作随机键。
- **日数换算**：文档中的“D 日”是说明，读入为 `days_to_ticks(D)=ceil(D×24)`；正时长 `expires_tick=start_tick+days_to_ticks(D)`，有效区间 `[start_tick, expires_tick)`。一天等于 24 tick；表中 T½ 同时列 tick。带 `_day` 的流量是“每 24 tick 一日”的速率，不是时间戳。
- **年率**：线性增长/恢复/损耗流的年率除以 **360** 得日率（`g_day=g_year/360`）；年度概率不能直接当每日概率。年概率 `p_year` 的日概率为 `p_day=1-(1-p_year)^(1/360)`，`ΔT` tick 的累计概率为 `1-(1-p_day)^(ΔT/24)`；连续风险率用 `1-exp(-λ_year·ΔT/8640)`。所有分数保持整数分子/分母，写出所用舍入。表中“年”一律指 360 游戏日。
- **离散积分**：生态、肥力、水文、腐败、生长只在日界 `T%24==0` 结算，首次结算在 `T=24`（覆盖 `[0,24)`）；步长 `h=24 tick=1 day`，不做未声明的连续时间积分或更小步长。设 `B_q` 为 `Q` 刻度的定点量、`B_start_q` 为当日开始快照、`K_start_q` 为当日承载力、`H_q` 为当日内已即时过账的捕捞/采伐、`M_q` 为当日的自然死亡/灾害损失：

```text
G_q = (g_year / 360) · B_start_q · (1 - B_start_q / K_start_q)       # 有理数，中间不舍入
B_q(T+24) = clip(round_half_away(B_q(T) - H_q - M_q + G_q), 0, K_q(T+24))
```

  其中 `B_q(T)-H_q-M_q` 已是日内逐笔过账后的当前存量；`G_q` 只按 `B_start_q/K_start_q` 算一次，避免日内重复生长。`M_q` 由日界自然死亡/灾害结算一次。每步只对最终状态做一次四舍五入：`round_half_away(z)=sign(z)·floor(|z|+1/2)`，结果夹到 `[0,K_q]`。新动作的 `H_q` 在动作 tick 立即扣生态池并同时入货，绝不再在日界重复扣；`K_q` 的变化在日界生效。无生态更新的日子不做“追补”。
- **腐坏/衰减**：半衰期是正时长，先 `T_half_ticks=days_to_ticks(T_half_days)`（例如 730 日=17,520 tick、1.5 日=36 tick）。`q_after=round_half_away(q_before·exp(-ln2·ΔT_ticks/T_half_ticks))`，`loss=q_before-q_after`。默认只在日界以 `ΔT_ticks=24` 结算；若某货品需逐小时消费按实际 `ΔT_ticks` 调用同一函数并原子过账，不能两套口径并行。`exp` 仅作数学定义，权威结算用规则版本化的整数定点/查表近似，不依赖平台浮点尾差。
- **唯一随机服务**：只用 01 §4 的 `R(domain, tick, actor_id, action_id, step_no, attempt_no, draw_tag) -> u64`（种子由 `world.seed` 隐式带入）。不新增 salt、可变流或第二个哈希。03 把 `u64` 的 `u=(R(...) >> 11) × 2^-53 ∈ [0,1)` 用于 `u<p` 的伯努利判断或其他规则版本化分位映射；一次 `R` 只作一个 tag，多个独立事件用不同 `draw_tag`，不顺序消耗同一 u64。白名单：

| domain | 用途 | tick | actor_id | action_id | step_no | attempt_no | draw_tag |
|---|---|---|---|---|---|---|---|
| `eco.action` | 个人动作结果 | 尝试 tick | 执行该 ActionStep 的 person_id | `action_instance_id` | 0 | `ActionStep.attempt_no` | `outcome`, `yield`, `loss`, `selector:<clause_id>` |
| `eco.climate` | 日气候距平 | 日界 `day_index×24` | 气候格/地块稳定数值 ID | `day_index` | 0 | 0 | `temp`, `precip` |
| `eco.hazard` | 地块/池灾害及损失 | 判定 tick（默认日界） | 受灾地块/池/资产的稳定数值 ID | `hazard_period_id`（无则 `day_index`） | 0 | 0 | `occur:<kind>`, `loss:<kind>` |
| `eco.herd` | 逐头畜的繁殖、死亡、疫病 | 检查 tick/日界 | 动物稳定数值 unit_id（未逐头建档时须持久化 `unit_key` 并分配数字 ID） | `herd_id` | 0 | 本轮 `cycle_no` 或 1 | `conceive`, `born`, `death`, `epidemic` |

  `draw_tag` 只准用本表白名单；新增域或 tag 必须改规则版本并在校准登记。`Binomial(n,p)`、聚合“期望病例数”等只能离线校验或显示，不能写权威状态；需要一次随机结果的实际结算都要按上表逐人/逐畜/逐地块/逐池调用。气候/灾害分布的具体数字由 08/13 参数包给，03 不硬编码。家户偏好扰动由 04 的决策随机提供，03 不抽；03 的生产曲线 `f_S` 是确定的产量修正，不是技能检定加值。
- **判定内核**：03 不自定 d20、属性加值、技能加值、DC 或四档阈值；任何需要技能/属性检定、事故或成败档的生产/采集动作调用 10 `CheckResolver`（契约 F.4），并只消费其 `tier`/`receipt_id`。03 的健康/营养/疲劳因子只消费 09 提供的状态 `effect_profile` 或有效劳动系数，不再定义自己的健康和状态阈值。

---

## 1. 生态状态、土地/水域条件与存量—流量

### 1.1 对象与账本分层

03 只定义下列领域视图；持久化对象以 02 为唯一落点。`ResourceStock` 用 `stock_class` 区分同一表的两个视图；不另建库存账或自然池表。

| 03 视图 | 02/08 落点与最小字段 | 说明 |
|---|---|---|
| `PlotState` 地块 | 02 `plots.plot_state`（08 给初值）：`plot_id, area_ha, terrain, slope, soil_depth, climate_zone, fertility, salinity, erosion, soil_water_mm, forest_cover, pasture_cover, wetland_frac, pool_ids, asset_ids` | 地形/气候慢变量；肥力、覆盖、土壤水是动态状态。`fertility` 首版取 0–1，仅相对指数，不是氮磷钾真值。 |
| `WaterNode` 水域/河段 | 03 水文子账：`node_id, area, inflow_m3_day, storage_m3, accessible_m3, environmental_flow_m3_day, salinity, aquifer_storage_m3, recharge_m3_day` | 地表水、地下水、滨海/盐卤水共用；流速字段后缀 `_day` 表示每 24 tick 的流量，不是时刻。R0006 是可用流量口径，不能当一个大仓库。 |
| `StockPool` 自然资源池 | 02 `resource_stocks(stock_class='ecological_pool')`：`stock_id, resource_id, quantity{amount,unit_code}, owner_ref, location_ref, stock_class, standing_stock_q, carrying_capacity_q, stock_floor_q, flow_state{as_of_tick, inflow_q, outflow_q, harvest_q, natural_loss_q, net_flow_q}, regen_rate`（整数万分比/年；300=0.03/年，见 00-H.2）、`ecological_state, depletion_state, ecology_updated_tick, created_tick, updated_tick, revision` | `B_q/K_q` 读 `standing_stock_q/carrying_capacity_q`；双列恒等 `standing_stock_q==quantity.amount`。林分、渔场、野生动物群、矿脉等不能为负；不是任何人的私有库存。 |
| `InventoryLot` 所有可数库存 | 02 `resource_stocks(stock_class='inventory_lot')`：`stock_id, resource_id, quantity{amount,unit_code}, owner_ref, location_ref, quality_q?, state, provenance{event_id,parent_stock_ids}, stock_class, created_tick, updated_tick, revision`；03 库存子账扩展 `acquired_tick, expires_tick?, storage_mode, subtype?` | 仅指已入库/持有的实物；家户、工坊、组织、公共储备都用它。按 `(resource_id, 子型, quality_q, storage_mode)` 合并桶；子型/质量口径由 12 与 02 给，03 不再设 `item_id/base_unit` 的平行字段。 |
| `Asset` 工具/设施 | 02 `object_instances`（或既有资产子账）：`asset_id, owner_ref, tool_class, condition, durability, capacity_per_24tick, location_plot, acquired_tick` | 工具、磨盘、陶窑、仓库、渠道等资本品；可按配方制造，按持续时间与使用磨损。持久化时长/到期用 int64 tick。 |
| `Herd` 被管理种群 | 03 畜群子账：`herd_id, owner_ref, species_id, stage, generations_in_stage, traits, cohorts{幼/雌成/雄成}, plot_id, birth_tick?` | 仅对被管理种群建记录；野生种群先在 `StockPool` 中作为一个池。字段衔接 `domestication-rules.md`；动物稳定数值 `unit_id` 用于逐头抽样。 |

**权利读取**：土地/水面的使用、收益、管理、担保、复归权是 05 的限定权，落在 02 `right_holdings`，字段按 05 §2.5/契约 F.2：`right_id, legal_order_ref, holder_ref, object_kind∈{object,plot,stock}, object_ref, right_kind∈{use,income,management,security,reversion}, scope_layer?, scope_place_ref?, share_ppm?, valid_from_tick, valid_to_tick?, source_event_id, status, version`。03 在 `T` 时只查 `status='active'` 且 `valid_from_tick≤T` 且 `valid_to_tick is null or T<valid_to_tick` 的记录；公共草场、林地、水面凭组织 `holder_ref` 的 `use/income` 权使用。完整 owner 只读 02 `ResourceStock.owner_ref`/`plot_tenures(role_kind='owner')`；`plot_tenures.role_kind='use_right'` 已删，改用 `right_holdings(right_kind='use')`，不建第二 owner。C1 的承包/惯常使用夹具通过这些记录给；C2 的制度规则由 05 落表，03 不再写权利规则。

### 1.2 土地/水域条件：从 resources 字段落到世界变量

以下 13 条是资源目录里的 `land_water_condition`（含两条被归为 flow/stock 的水体）。它们是**状态或流量**，不是可交易库存。

| 资源 ID / 名称 | 世界层承接 | 运行规则 |
|---|---|---|
| R0001 耕地条件 | `plot.arable_suitability(0–1)`、`arable_area_ha = area_ha × suitability` | 由地形坡度、土层、排水、初始肥力和水可达性生成；灌溉、梯田、盐渍化、侵蚀可改。耕作占用面积与季节，不扣“耕地库存”。 |
| R0002 土壤肥力 | `plot.fertility(0–1)` | 与 R0001 分字段；作物收获、侵蚀、盐化下降，休耕、轮作、堆肥、粪肥恢复。首版是相对指数，不做元素守恒。 |
| R0003 草场/牧场 | `plot.pasture_suitability`、草地覆盖 `pasture_cover`、可食草生物量池 | 与 R0044 饲草库存分开；超载放牧降覆盖和承载力，季节改变产草量。 |
| R0004 林地条件 | `plot.forest_cover`、关联木质生物量池 `B_wood` 和 `K_wood` | 林木采伐/毁林改变覆盖与 `K_wood`；造林/封育缓慢恢复。R0018、R0019 从同一林木池出账。 |
| R0005 湿地 | `plot.wetland_frac`、湿地植被/鱼池状态 | 提供湿生纤维、鱼、洪水缓冲；排水改作耕地改变它。首版只给比例和生态乘数。 |
| R0006 淡水 | `WaterNode.accessible_m3` + 地块根区土壤水 `soil_water_mm` | **流量/可用水量**，按取水扣减并留环境流；饮用水从可用水中按 L 另行核算。灌溉用水与生活用水竞争同一水域账户。 |
| R0007 地下水 | `aquifer_storage_m3`、`recharge_m3_day` | 可再生存量但补给慢；开采只从含水层扣，开采量不得超过可采量。首版不区分浅/深层。 |
| R0008 天然渔场 | `fishery_productivity` + 鱼群池 `B_fish` 的承载力 `K_fish` | R0008 是场地生产力条件；真正被捕获的是 R0022。渔场退化表现为 `K_fish` 或恢复率下降。 |
| R0009 近海/海岸海域 | 海域/岸线对象、`coastal_length_km`、多用途水域 | 与 R0008 渔场共享同一水域，不复制成两份鱼群；盐田、航运、捕捞按用途占用水域。 |
| R0010 可建平整场地 | `plot.build_suitability`、已占用建设用地 | 建造占用地块和工期；与耕地/林地竞争。首版不含地质承载力细节。 |
| R0011 洞穴/岩荫 | 点/线地物，`shelter_capacity_person_days` | 早期营地/避难容量；是场地设施条件，不作为一般库存。 |
| R0012 可泊岸线与港湾 | 岸线节点 `harbor_quality`、可泊岸线长度 | 港口、帆船、渔业的场地准入；不等于海岸海域本身。 |
| R0013 含盐卤水/海水 | `WaterNode` 的盐度及可取卤水量 | 制盐、晒盐的原料/场地；取水计量，排放盐水会造成盐渍化的接口，首版可仅记回流量。 |

R0005、R0009、R0011、R0012 等未被 `inputs` 引用，不代表可删除；它们是地图生成和生态条件，见 `resources-baseline.md` 的“11 个未被 input 引用”。

**适宜性与覆盖的默认更新式**（全部夹在 `[0,1]`，只在日界以 24 tick 步长更新；`ΔT=24` 时下列 `dt` 为 1 日，系数经 13 标定）：

```text
arable_suitability(t+dt) = clip(a0(terrain, slope, soil_depth)
  + k_irr·irrigation_access - k_ero·erosion - k_sal·salinity
  - k_urb·built_frac, 0, 1)

forest_cover(t+dt) = clip(forest_cover + dt·(r_c·(1 - forest_cover)
  - clear_rate - fire_loss), 0, 1)
```

`a0` 来自 08 世界生成（地形、坡向、河谷、土层）的 `PlotState` 初值，不是从 R0001 的 0–1 参考值直接抄一个真值。初始肥力、坡度、土壤深度也由 08 给；C1 手编小河谷夹具给显式值。03 不假设一个未声明的全球常数。

### 1.3 环境能量流不是库存

`ambient_energy` 的 4 条只提供**可用功率/流量**，技术/工具/场地把它转成有用功；未用的阳光、风、落差下泄不会“存进仓库”。地热也按可采热流，首版不做地温分层。

| 资源 | 运行时字段 | 可用功与限制 |
|---|---|---|
| R0014 风能 | `wind_power_w_m2` 或场地等级、风速/容量因子 | 风机/帆船在动作持续时长内取 `E = η·P_available·Δt`；帆船另受风向/航速。不得把风能加进电力库存之外的库存。 |
| R0015 水能 | 河段落差 `H`、流量 `Q`、`head×flow` | `E = η·ρ·g·Q·H·Δt`；取水会影响下游流量，二者共享水文账户。可转成机械功或电力，按技术效率上限。 |
| R0016 太阳能 | 日均辐射 `I (MJ·m⁻²·day⁻¹)`、云量/季节 | 晒盐、晒砖、太阳能热利用用 `E = η·I·A·Δt`；首版不建光伏时只作产盐/干燥/农业气候输入。 |
| R0017 地热能 | 可采热流 `q_geo`、开发容量 | `E = η·q_geo·Δt`，只给地热发电/供暖等已编路线；不进入一般燃料库存。 |

默认：若技术不是流量利用型（如用火、陶窑），燃烧的 R0086 木炭/ R0019 薪柴是**库存能源载体**，要从库存扣；若用的是水车、风车，内部 `energy_source=flow`，只检查动作时长的可用功率，不扣“水能库存”。R0036 大气视为免费流量，但仍需空分/压缩/反应设施和知识，不能因为“空气免费”就让合成氨零成本。

粮田的初级生产不是把太阳辐射逐焦耳记账，而是用气候势 `f_rad/f_temp/f_water` 调 `Y_ref`。这样保留了“环境能量→生物量”的因果入口，又不会把整条食物链伪造成热量守恒。

### 1.4 再生资源、存量—流量与退化

**通用存量结算**：只在日界 `T%24==0` 对 `StockPool` 结算，`ΔT=24 tick`。记 `B_start_q=B_q(T)`、`H_q`/`M_q` 为 `[T,T+24)` 内已逐笔/日界计入的整数人类捕获与自然损失，按 §0.1：

```text
G_q = (g_year,p(T) / 360) · B_start_q · (1 - B_start_q / K_start_q)    # 有理数，中间不舍入
B_q(T+24) = clip(round_half_away(B_q(T) - H_q - M_q + G_q), 0, K_q(T+24))
K_q(T+24) = round_half_away(K0_q · h_habitat(PlotState) · h_climate(season, day))
```

- `B_q` 是 `standing_stock_q`（恒等于 `quantity.amount`），`K_q` 是 `carrying_capacity_q`；先按 `g_year,p(T) = (ResourceStock.regen_rate / 10000) × 13 的季节/生态因子` 得到年生长（`regen_rate` 为整数万分比/年，可为负、0=不可再生），再除以 360 得日率；`H_q` 是动作 tick 立即入账的人类捕获/采伐；`M_q` 是日界自然死亡/灾害损失。令 `T_after=T+24` 为日界结算 tick；同一事务写 `standing_stock_q/quantity.amount`、`flow_state{as_of_tick:T_after,inflow_q:max(G_q,0),outflow_q:...,harvest_q:H_q,natural_loss_q:M_q,net_flow_q:...}`、`ecology_updated_tick:T_after`、`ecological_state/depletion_state/regen_rate` 并追加同日 `stock_ledger` 流水。`K_q` 变化仅由 08 的地块/生境状态和季节决定；03 的日结算更新池量，不另造承载力表。旧年率分母写法已废除，统一按 §0.1 的 360。
- **不可再生矿藏**：`U(t+dt)=U(t)-E(t)`，其中 `E≥0` 为开采量；没有 `+g`，再生率为 0。矿脉按斑块存 `reserve0`，初始值由地图生成/测试夹具给；资源基线没有储量，不能拿 `unit` 当储量。
- **林木池**：R0018 木材和 R0019 薪柴共享 `B_wood`。采伐时按用途把同一池扣一次，产出对应的 `item`（可按密度/含水率换算）；不得同时给两份 R0018 和 R0019。造林/毁林改变 `K_wood` 与 `forest_cover`。
- **鱼/野味/野生植物**：R0022、R0021、R0020 等按渔场/生境池走上面的 logistic；捕捞/狩猎/采集量 `H_q` 不得超过 `max(0, B_q - stock_floor_q)`；`stock_floor_q` 默认 `round_half_away(0.1·K_q(T))` 并可被 13 标定/生态退化调整。不得扣成负或消灭繁殖群体。禁渔期/轮休/配额以后通过限制 `H_q`（ActionDef 前置）或调整 `stock_floor_q` 接入。
- **天然与养殖共用 R0022**：池塘养鱼另建人工鱼池/鱼群，投苗来自 R0022 的鱼苗或留种，不靠天然渔场的 logistic 再生；两处来源都可在账本中创建同一 `R0022` 的 lot。
- **副产品**：R0024 兽皮、R0025 骨角、R0031 动物油脂是狩猎/屠宰时由动物生物量产生的一次性副产品，不设独立“再生种群”。R0030 蜂蜡、R0028 橡胶、R0029 生漆按各自林分/蜂群池再生。
- **R0035 野生种质**：是**可及性**（该生境是否存在可用的野生近缘种群），首版用量为 `presence`，不按 kg 扣；只有毁林/过度捕猎导致祖种群下降时，把可及性置 false/降低。驯化建立管理种群后，由 `Herd`/作物品种记录承担后续。

**土壤肥力方程**（指数型代理量，不做氮磷钾质量守恒；日界结算，日率从年参数 `/360` 换算，符号保持不动点标量，最终夹在 `[0,1]`）：

```text
F_p(T+24) = clip(F_p(T) + [
  (r_F_year,p/360)·(F_cap,p - F_p(T))
  + κ_c·compost_equiv_p(t)
  - e_Y·Y_p(t)
  - e_ero·erosion_p(t)
  - e_sal·salinization_p(t)
], 0, 1)
```

`r_F_year,p` 休耕/自然恢复年率；`κ_c` 堆肥/粪肥的肥力日归还系数；`e_Y` 收获带走的肥力；`e_ero/e_sal` 侵蚀/盐化日损失。轮作、豆科、秸秆还田只通过改变这些项生效，不直接给“轮作 +20% 产量”这种脱离状态的隐藏加成。肥力影响下季产量，侵蚀/盐化向下游传播，可用技术/梯田/排水设施减缓。`F` 是 0–1 代理值，按规则版本定点精度存储；最终一步定点舍入，不用浮点尾差决定状态。

**水文账面**：

```text
soil_water(T+24) = clip(soil_water(T) + P_eff + irrigation + runon
  - ET_crop - drainage, 0, S_max)
ET_crop = Kc·ET0·Ks(soil_water)
withdrawal_total ≤ accessible_water
downstream_Q(T+24) = max(0, Q_up(T) + return_flow - Σ withdrawals - Q_env)
```

`P_eff` 是有效降水；`S_max` 默认 50–200 mm（建议 100 mm）；`ET0` 由气候供；`Ks` 是水分胁迫系数。地表水、灌溉、生活饮用水竞争：同一 `WaterNode` 先扣环境流/最小下泄，再按家户、牲畜、工业的请求分配。首版不做完整河网时，每个聚落至少绑定一个河段/水井节点，并记录取水的上游影响。

**灾害**：不直接拿年概率做日 Bernoulli，也不用聚合期望损失。先按 §0.1 由 13 给的 `q_event_year`、暴露 `exposure`、预防 `prevention` 算结算窗 `ΔT_ticks` 的实际发生概率：

```text
p_event = 1 - (1 - clip(q_event_year · exposure · (1 - prevention), 0, 1))^(ΔT_ticks / 8640)
u_occ = u(R("eco.hazard", 判定tick, 受灾对象稳定数值ID, hazard_period_id或day_index, 0, 0, "occur:<kind>"))
z_event = (u_occ < p_event)
```

`q_event_year` 已经按季节/地块/场所校准（或无灾害则 0）；`prevention` 只乘风险，不设“某年必发生”。发生后才应用损失；损失率 `δ` 由同一规则版本的分布分位函数对独立 `R(..., "loss:<kind>")` 抽取（分布/分位表是 13/规则参数，不在 03 临时自定），无分布参数的夹具可配置固定损失率。灾害可以同时打击产量、存量、设施耐久：

```text
Y' = (1-δ_Y)·Y
B' = (1-δ_B)·B
I_affected' = (1-δ_I)·I_affected
F' = F - δ_F
```

`q_event_year` 按灾害类型、季节、地块和场所给（旱、涝、霜冻、热害、病虫害、火灾、疫病）；灌溉/排水/耐逆品种/防火带只乘 `prevention`。损失只写对应存量/产量/资产状态；大型灾害可在渲染层有叙事，但不能改变已抽结果。日界事件用 `ΔT_ticks=24`；独立灾害窗口用该窗的真实 tick 长度，不能另造第二套概率。

### 1.5 气候、季节与年份不是一回事

- 每个有生态的地块或气候格有**日气候序列** `T_d, P_d, radiation`（`d=day_index=floor(T/24)`，存成 `day_start_tick=d×24:int64`）。08 确定性气候模型直接输出；若有随机日距平，用气候正常值 + 按 §0.1 `eco.climate` 域逐地块/逐日抽：

```text
T_d = T_normal(day_of_year) + ε_T,   u_T = u(R("eco.climate", d×24, 气候格_id, d, 0, 0, "temp"))
P_d = max(0, P_normal(day_of_year) + ε_P),   u_P = u(R("eco.climate", d×24, 气候格_id, d, 0, 0, "precip"))
```

  `ε_T/ε_P` 是规则版本/13 给定分布的分位映射（或 08 的确定性距平函数），不在 03 硬编码。默认只存正常值和派生日距平，不存每日全世界天气；正常值由 08 的气候带/日历给。C1 手编夹具明确给日序列，保证可复现。
- 作物用**有效积温**与水分限制：`GDD_t = Σ max(0, T_d - T_base)`，成熟需 `GDD_req`；`f_clim = clip(GDD/GDD_req,0,1) × (1 - frost_loss) × (1 - heat_loss) × …`。播种/收获有物候窗口，但窗口是温度、降水和品种参数的结果，不是硬编码“3 月必播种”。
- 季节影响：牧草生长、鱼群繁殖/洄游、野生动物可猎期、饲草需求（冬季更高）、薪柴需求、劳力可用工时、晾晒/制盐、仓储温湿度和腐败率。`season` 枚举只用于显示与粗粒度查表；实际计算尽量用 `day_of_year`、累计温水和日天气。
- **年份只作知识条目的历史先验/展示**：是否能用 T0018 不读 `year`；T0277 不会到 1824 年自动可用。相同技术、相同技能、相同前置和资源，在不同年份标签的相同环境状态中应给出同样结果（除非其他子系统改变知识/需求/气候）。

### 1.6 量纲、重叠资源与守恒

**单位与标签解析归 12**：03 不新增第二套 UnitRegistry、不把 `unit` 字符串或 `subtype_tags` 拿来自由匹配。12 的 `UnitRegistry`/`CompileRecipe` 给每个 `resource_id` 的 `unit_code`、到基准单位的固定换算、可接受子型与 `substitution_group`；`material_label -> resource_id` 的候选、已解析、未解析都按契约 F.6 输出。03 只消费编译后的 `NormalizedRecipe` 和 `qty_actual_q/unit_code`，无法解析的路线为 `non_executable`，不能靠字符串回退偷执行。

- 以下是请 12 统一的常用 `unit_code` 口径，不是 03 自定的替代注册表：质量 `kg`/`g`（内部用最小整数克或 12 指定原子单位）；水量 `m³`/`L`（1 m³=1000 L）；能量 `MJ`，R0090 的 kWh 按 3.6 MJ/kWh 定点换算；`head`/`piece` 计数，`ha` 面积。功率 `kW` 与能量 `MJ`/kWh 分开，风能/水能不得直接与煤的重量相加。
- R0046 家畜首版以整数 `head` + 物种/年龄/性别标签记；R0047 役畜是 R0046 中 `draft=true` 的**服务视图**，不另作为可买卖库存，避免同一头牛记两遍。R0044 饲草与 R0045 秸秆有重叠，收获时只选择归入其中一类或分账给两类但总数来自同一收获量，不能分别凭空增加。R0018/R0019 同理。
- 双单位资源（R0122 件/t、R0090 kWh/MWh、R0049 L/kg 等）由 12 注册表固定一个原子 `unit_code`，另一个只作展示或经显式密度/单位换算。未给换算的路线标 `unresolved/non_executable`，不允许静默混加；不把候选换算变成已解析。03 的实现默认采用 R0122 kg（件数为展示估算）、R0126 纱线 kg、R0090 kWh→MJ、R0046 head；若 12 的注册表与此不同，以 12 为准并更新本文样例。
- 条件类（R0001、R0002 等）是 `[0,1]` 状态，不参与库存的“总和守恒”；流量类不计入库存守恒。生态生物量、库存、资产、WIP 各自守恒或按明示损耗闭合。

**总账不变量**：设 `Stock_i` 是某物品体系内所有账户的库存总和：

```text
闭合 + 入库/生产 + 捕获 + 转入 = 出库/消费 + 腐败/损耗 + 转出 + 报废
```

每次库存/自然池变动都以一个逻辑 `Transaction` 提交，**唯一持久化是 02 `resource_stocks` 与新行的 `stock_ledger`**；03 不再建自己的 `stock_ledger` 表：

```text
Transaction{txn_id, tick:int64, reason, event_ref, postings: InventoryPosting[]}
InventoryPosting {                         // 与一条 02 stock_ledger 行 1:1
  ledger_id, tx_id, tick:int64, stock_id, resource_id, unit_code,
  delta:int, reason, event_id, counterparty_stock_id?
}
```

- `txn_id` 是提交事务 id，`event_id`/`event_ref` 是 01 `EventRecord` 的同一事件 id；每笔必须非空。`reason` 至少区分 `produce/consume/transfer_in/transfer_out/waste/decay/regen/natural_mortality/adjust`（最终枚举随 02 `stock_ledger` 定，但 03 的语义不得合并）。`tick` 与事务提交 tick 相同；`delta` 以 `unit_code` 的原子单位计且为整数。
- `InventoryPosting` 是 03 对一条 02 `stock_ledger` 行的只读投影，1:1 对应，不另造账本字段；归属账户由 `stock_id` 的 `owner_ref/location_ref` 与 `stock_class` 派生，`resource_id/unit_code` 取库存主档，子型只作 12 的解析/选择条件。`InventoryLot`= `ResourceStock(stock_class='inventory_lot')` 领域别名，`StockPool`=`ResourceStock(stock_class='ecological_pool')` 领域别名。其字段见 §1.6 与 §3.4.1。
- 同一 `resource_id/unit_code` 的物理守恒：`Σ delta` 计入同事务的自然源/汇、损耗或系统边界账户后为零；`Σ stock.quantity.amount` 或自然池 `standing_stock_q` 不得为负，`stock_floor_q` 达标才允许捕获。自然池扣减与库存/产出贷记、捕获/采集、消费、腐烂、损耗、转入/转出均在同一 tick 事务内；跨界排放/蒸发用 02 明示的外部账户或 `boundary_ref`，不能用“燃料质量=熟料质量”的错误闭合。
- 所有库存/流量数量是整数定点，float 只作离线期望/验收统计。每个事务由 01 的 tick 事务协调器在 ActionDef 的 `apply`/日界结算中调用同一个 02 库存写接口，整组 postings 原子提交、回滚一起发生；半提交或负库存不得进入下一 state。

---

## 2. 从 `tech_resource_inputs` 到可执行配方

### 2.1 为什么不能直接把它当 BOM

抽查统计（2026-12-23）：

- 567 个 tech 全部有映射；2,860 条 input。必要性计数：`core=762, common=910, optional=1,178, uncertain=10`；角色计数：`material=1,359, tool_material=689, energy=390, auxiliary=316, condition=106`。
- **290 个 tech 同时有 ≥2 条 `common`**，222 个有 ≥2 条 `core`，76 个没有任何 `core`；33 个 tech 的 `inputs=[]`（多数是制度/知识/组织节点）。因此“一条 input 一条扣减”或“core 全要、common 全要”都会错。
- 例子：T0383 合成氨把天然气 R0078、煤 R0076 都列为 common，却分别是两条制氢路线；T0195 铝电解把氧化铝 R0145 列为直接原料，又把铝土矿 R0080 列为上游常见路线；T0044 制盐把卤水 R0013 列 core、岩盐 R0075 列 optional，但岩盐是另一条直接原料路线；T0001 轮子的青铜、石、熟铁是不同材质/升级选项，不应每次全扣。
- `outputs[]` 是文字标签，不是 resource_id；例如 T0018 输出“陶器（炊煮、储藏、盛水容器）”，T0277 输出“水泥熟料→水泥”，T0025 输出“栽培小麦”，T0027 输出“家猪”。其中有的对应库存，有的是生物种群/驯化里程碑，有的是阶段中间体或服务能力。
- 结论：**运行时只读经过审核的 `NormalizedRecipe`，不读原始 inputs/outputs 做结算。** 版本化保存编译依据与原始行号/provenance，方便修正。

### 2.2 运行时数据形状：12 编译输出的只读别名

`NormalizedRecipe` 是 12 `CompileRecipe(tech_resource_inputs + object recipes + UnitRegistry) -> ExecutableRecipe` 输出的别名；03 不在本文件重新定义字段，最终字段名、嵌套类型和校验以未来 `../design-workstreams/12-recipe-compiler-and-units.md` 为准。契约 F.6 的最小学面为：

```text
NormalizedRecipe = ExecutableRecipe {
  recipe_id, version,
  inputs[{resource_id | stock_kind, qty_min, qty_max, unit_code, role, substitute_group}],
  outputs / byproducts / loss,
  required_skills, tools / stations, duration_ticks, process_ref, valid_tech_ids
}
```

- **03 只读**：`CompileRecipe` 由 12 拥有；03 不实现第二编译器，不把原始 `inputs/outputs` 字符串、`qty_per_batch`、`duration_days`、`labor_hours`、`batch_unit` 或 `Route/RequirementClause/RequirementOption/OutputSpec` 当作运行时 schema。后几个词即使出现在 12 的审核/调试数据里，也不是 03 可写字段；所有提交读 `ExecutableRecipe` 投影。
- **数量**：每个 input 用 `qty_min/qty_max` 与 `unit_code`。03 按 12 的规则从区间取定 `qty_actual_q:int`（缺省取 `qty_min`，固定种子/固定动作取定值），实际扣减/预留恰为这个整数；不足 `qty_min` 则不启动，不按原始 tech 文本把 `common` 全扣。换算、原子单位和舍入以 12 `UnitRegistry` 为准，03 不再并行列基/单位表。
- **角色**：`role` 取 12 编译后的值（语义沿用契约角色 `material/tool_material/energy/auxiliary/condition`）；下面 §2.3 表格只解释 03 消费这些角色时必须维持的守恒。某个角色是否消耗、复用、按件磨损或只检查能力，由 12 的 `process_ref`/编译输出指定；02/01 的资产状态提供当前耐久，03 不另设 `consume/recoverable/wear` 字段。
- **配方版本**：06 的 `RecipeVersion` 包裹 12 的同一数值，`recipe_version_id` 指向 `compiled_recipe_id`（= 12 的 `recipe_id/version` 绑定）；06 只加生命周期/来源/状态，不改 inputs、输出、时长或单位。03 的结算凭据和 06 的 `TrialRecord` 引用 `recipe_version_id`/`compiled_recipe_id`，见 §3.4。
- **路线白名单**：12 只对显式可选路线作定量编译，契约 F.6 默认只给 5–10 条 MVP 可执行路线；其余为 `non_executable`，150 个 `needs_resource_link` 按 resolved/candidate/unresolved 逐条登记。03 只消费 12 标记可执行且已登记的那些，不自行增加、编译或计数。C1 的 03 领域夹具只依赖 `T0018:open_burn`、`T0065:stone_mill` 及可选 `T0061:compost`（准确 id/数量由 12 注册表落定）；§2.4 的 T0277/T0383 等是 C2 兼容性说明，不是 C1 内容。

### 2.3 角色的消费语义（不新增字段）

| `role` | 03 在动作 `apply` 中的语义 | 不变量/典型例子 |
|---|---|---|
| `material` 原材料 | 从 `InventoryLot` 或当期收获流按 `qty_actual_q` 扣量，转入 WIP/转化；实际库存必须足够 | 黏土、木材、矿石、种子、饲料、粮谷。水作为 material 时从水账户扣，不作为无限条件。 |
| `tool_material` 工具/设施材料 | 必须存在可用的 `Asset` 才能开工；按 12 `process_ref`/10 `ActionDef` 的复用、磨损与产能规则处理，不能默认把工具整体扣掉 | 石磨、铁锅、陶器容器、犁、窑炉。耐久为 0→不可用，需要修理/重造；只有 12 明确标为批耗材的磨料等才按批次消耗。 |
| `energy` 能源 | 由 `process_ref` 区分库存燃料/电力（实际扣）、流量（风/水/太阳在动作占用时长内的功率可用性）、役畜服务（R0046 中符合条件的家畜，不重复库存） | 木炭/煤/薪柴按载体量扣；水车不扣“水能库存”；役畜扣饲料与劳役但不在每批把牛扣没。能量需求按 10/12 的效率与时长算。 |
| `auxiliary` 辅料/助剂 | 默认按 12 的 `qty_actual_q` 消耗；可回收触媒/助剂由 `process_ref` 标出只计磨损/损耗 | 制盐燃料是 energy；堆肥灰、酿酒曲；催化剂不整批扣。 |
| `condition` 条件 | 对地块/水域/气候/设施/权利状态做阈值或区间校验；**不扣库存**；若实际取用水或占用，则作为 material/land reservation 另记 | R0001 耕地、R0002 肥力、R0003 牧场、R0004 林地、R0016 日照、渔场/港湾。 |

- `R0035 野生种质` 在驯化/育种节点只编译为“野生近缘存在/可及”的条件，不是按 kg 从种质库存扣；R0047 役畜只能由健康、适龄、经驯化的 R0046 个体提供，不是免费动力。
- `R0006 淡水` 在 T0039 灌溉或 T0018 制陶中若被 12 编为 material，就必须按 `unit_code` 从 `WaterNode` 可用水/地块根区水扣；不能因原始目录写 `condition` 就忽略真实取水。R0016 只提供辐射条件，需要设备时另占用资产。

### 2.4 显式选项、输出与例子（12 编译，03 消费）

1. **路线是显式 OR**：多个可选路线由 12 编译成各自明确的配方/`inputs`，03 只选择该动作实例的 `recipe_version_id` 已选定的一个；不把几个 `common` 拼在一起，不从多路线各扣一半。03 不定义 `priority`、`ANY`、`min_n` 等运行时字段；由 12/10/04 按各自 owner 决定。比如 T0383 的 `steam_methane`（R0078 天然气）与 `coal_gasification`（R0076 煤）是互斥路线，不是两个都扣；它是 C2 说明。
2. **替代与通用→具体只在 12 的 `substitute_group`/显式编译选项内发生**；03 不解析 `subtype_tags`、不把“谷物”自动换成小麦、稻或面粉。只有 12 输出明确列出的 `resource_id`/可替换组才可选。03 的库存挑选规则固定为：优先到期更早（`expires_tick` 升序），再按 `acquired_tick` 早者优先，最后 `stock_id` 稳定升序；不掷骰。避免同批已预留的 lot 被二次分配。
3. **输出**：12 的 `outputs/byproducts/loss` 须区分类别并给 `unit_code` 与数量/守恒规则；03 按下表落账，不解析原始中文输出标签，也不自定 `kind` 字段枚举：

| 结算类别 | 03 处理 | 例 |
|---|---|---|
| 同质库存品 | 产出/副产品记所有者 `ResourceStock(stock_class='inventory_lot')`，按 `unit_code` 入账 | T0018 陶器→R0122 kg（件数只作展示/容量换算）；T0065 面粉/谷浆；T0277 水泥→R0118 |
| 工具/设施资产 | 进入 02 `object_instances`/Asset，按耐久/容量使用，不按普通消耗品 | 磨盘、窑炉、犁、塘埂、仓库 |
| 服务/状态/能力 | 只改 modifier/能力/制度/状态引用，不凭空生库存；仍可要求资产和劳动成本 | 轮式运输、灌溉能力、地力改良 |
| 驯化/育种里程碑 | 只解锁品种、管理标签/路线；不直接发粮、发牲畜，库存变化必须来自实际生产动作 | T0025 “栽培小麦”、T0027 “家猪” |
| 内部中间体 | 归 WIP/内部库并写明所属 `owner_ref`、`recipe_version_id`、批次时限；默认不可交易，不伪装成 R 条目 | T0277 熟料、未入目录的中间体 |
| 无法确认/未编译 | `non_executable/unresolved`，不静默丢弃，不替换成不相关资源，也不生成库存 | 目录无对应 ID 且 12 未给内部项边界的标签 |

   多产出配方的主/副产物与损耗按 12 的守恒式闭合（同质量/同原子单位维度下 `Σ产出+损耗 = 投入+显式外部投入`）；不强行把牲畜头数、件数套进质量等式。`outputs=[]` 的 33 个 tech 是能力/规则型，仍有知识、劳动、组织或制度成本，不是零成本凭空生效。

4. **四个不能误读的例子**：
   - **A／T0018 陶器**：露天堆烧例的编译稿若被 12 列入 5–10 条白名单，应只含该路线必需材料/能源及实际取水；R0058 黏土、R0019 薪柴、R0006 水的消耗量取 `qty_actual_q`，R0057 砂只有 12 把它编进所选升级路线时才可扣。成品按 R0122 kg 入账，开裂/碎裂/烟熏作为显式损耗；`common` 不是一律忽略，T0001 青铜/铁升级则不能自动全扣。`T0018:open_burn:v1` 仅为建议编译标签，最终 id 由 12 定。
   - **B／T0277 水泥**：熟料是内部中间体，`calcine → finish_grind` 是 12 `process_ref`/多个配方表达的两阶段；煤与木炭是两条互斥供能路线，R0061 石膏在粉磨阶段才扣，R0006 只在被选路线需要时扣。最终只有 R0118 成品可交易；缺少研磨电力/设备输入时 12 应标 unresolved/不可执行，03 不偷偷加隐藏扣减。此例为 C2。
   - **C／T0025 小麦驯化**：是 `BioTransition`/知识里程碑，不是普通批次配方，也不产生“1 份野草换 1 份小麦”的 postings；R0001/R0002/R0006 只作条件检查，R0035 只作可及性，里程碑只解锁品种和种植路线。真正的种麦由 10 的 ActionDef + 12 的已编译配方执行播种→生长→收获，才生成 R0037 小麦和 R0045 秸秆库存；`year=-9000` 仅历史展示。
   - **D／T0027 家猪驯化**：同样先经 `BioTransition` 的野生管理/驯化过程，只有已有受管理种群达到 S3 才给管理标签和 R0046[猪] 养殖路线；不能凭里程碑生成活猪。养殖阶段按逐头/逐畜群的饲料、饮水、繁殖、死亡和产出结算。目录没有的猪肉/蛋/奶酪等，只在 12 给出内部项/派生项时可入账，不能映射成 R0021 野味；是否扩展目录由资源治理/lead 决定，不阻塞 C1。
---

## 3. 生产函数与家户闭环

### 3.1 通用生产骨架

对一个家户/组织在一个 tick 或一项任务中的生产活动：

```text
E_eff = Σ_members h_member · b_health,m · b_nutrition,m · b_fatigue,m
L_req = 基础劳动小时(批次, 地块/畜群, 12 process_ref) × tool_labor_factor
f_L   = min(1, E_eff / max(L_req, ε))
f_S   = s_min + (1 - s_min) · (skill_level/100)^γ          # 确定性产能修正，0≤skill≤100
f_T   = clamp(工具质量×可利用率, 0, 1.25)
f_Q   = 地块/水域质量、季节、病害等控制因子
Y_pot = Y_ref × A_eff × f_L × f_S × f_T × f_Q × f_W × f_N × f_clim
```

- `A_eff` 是占用的有效面积/规模（`area_ha × suitability` 或畜群/批次规模）；`Y_ref` 是给定生态区、品种、技术基线下的**潜在单产**，不是全球常数。`f_Q/f_W/f_N/f_clim` 分别吸收地块、水分、养分与气候限制。工具可经 `tool_labor_factor` 缩短 `L_req`，但工时节省与质量乘数不得重复计成两次增产。
- `skill_level` 是 06 的 0–100 技能等级/知识前置（由 10 读取），`s_min` 建议 0.25–0.5、`γ` 建议 0.5–1.0，由 13 标定。没有相应知识/工具/前置不能进入高技能路线；技能成长/练习写回 06，03 只读等级。`f_S` 是确定性的生产率修正，**不是检定加值**，03 不据此自定 d20 或 DC。
- `b_health/b_nutrition/b_fatigue` 消费 09 的健康/营养/疲劳状态及 `status_def.effect_profile` 给出的单值劳动系数，03 不读 STR、CON 等多个属性再另算一套，也不定义三档健康系数。病、伤、孕、哺、饥荒对 `E_eff` 的影响由 09 的状态效果给；不另设隐藏的“饥荒死亡率”。
- **实际结果只用 R 抽样**：`Y_pot` 只是未抽样的潜在值/校准锚点，不是写账的随机结果，其统计期望只用于离线校验。每个实际动作按 §0.1 的 `R("eco.action", 尝试tick, actor_id, action_instance_id, 0, ActionStep.attempt_no, tag)` 抽 `yield` 档/乘数；若 `ActionDef`/10 要求技能或属性检定，动作先调 `CheckResolver`，只应用模板规定的 `tier` 效果，再用 `R` 的独立 `yield/loss` 抽取，不把检定结果与随机产量合并成一个自造骰。无二次零均值扰动；如需增加产量方差，必须由 13 分配并登记到同一 `yield` 分布，不叠加隐藏方差。
- **动作时长**一律来自 10 `ActionDef.duration_ticks` 或 12 `ExecutableRecipe.duration_ticks`，使用 `int64` tick；不再有 `duration_days` 或把小时与 tick 混加的字段。家户的日循环只是 24 tick 的调度窗口，不是另一个时钟。

### 3.2 四类活动

#### 采集、狩猎、捕捞（自然流量→库存）

对每个渔场/猎区/采集地块：

```text
H_pot = q_catch · E_eff · gear_factor · f_season · B_q^β
m_yield ← R("eco.action", 尝试tick, actor_id, action_instance_id, 0, attempt_no, "yield")
H_q = min(round_half_away(H_pot × m_yield), max(0, B_q - stock_floor_q))
立即过账 H_q（自然池负行 + 库存/产出正行），日界再按 §1.4 加 G_q 和扣 M_q
```

- `E_eff` 来自实际投入的小时数/人数/工具/技能；`q_catch` 是标准努力量可捕获率；`β=1.0` 首版默认（越少越难抓），可标定到 0.5–1.0。`stock_floor_q` 默认取 `round_half_away(0.1·K_q)`，低于它不可继续无限取。若允许在饥饿时动繁殖群体，必须由 10 的显式 `ActionDef` 和 04 决策允许，并承担恢复失败风险；C1 默认没有这个越界动作，不能靠临时改库存底限实现。
- R0020 野生植物、R0018/R0019 林木、R0022 鱼、R0021 猎物都先检查可及性（距离、季节、地形）与 `RightHolding`；`gear_factor` 对应 T0024 渔网、T0023 鱼钩、T0017 弓箭等工具/技术，不代表有工具就必丰收。R0018/R0019 从同一林木池 `standing_stock_q` 扣，不双计。
- 一次采集/捕捞的时长、负重、路途小时计入 `L_req`，并由 10 `ActionDef` 的时长/搬运限制控制；C1 夹具给显式的负重上限，升级校准由 10/13 登记。生态层至少把实际入库量限制在该上限内，不能假设无限搬运。

#### 种植（土地、水、肥力、种子与季節）

```text
Y_pre = A_eff · y_ref(crop,variety) · f_clim(GDD,热害,霜冻)
        · f_W(soil_water/irrigation) · f_N(F/N) · f_L · f_S · f_T
seed_used = 12 inputs 中该品种种子的 qty_actual_q（R0037[subtype=wheat, viable_seed=true] 等）
m_yield ← R("eco.action", 收获tick, actor_id, action_instance_id, 0, attempt_no, "yield")
Y_grain = max(0, Y_pre · (1 - loss_preharvest) · m_yield)
straw = r_straw · Y_grain（归入 R0045 或留田，二者只取一）
```

- 播种窗口由温度/水分/品种决定；播前按 `ActionDef`/12 配方预留并预扣种子，收获时把籽粒记入 R0037 对应子型、秸秆记 R0045。**不得用 R0037 的通用“谷物”满足小麦种子需求，也不得把淀粉/面粉当种子。** 播种量以 12 的 `qty_min/qty_max`/`qty_actual_q` 为准，不再自定 `seed_rate` 字段；留种需求写入 `safety_targets.seed_q`。
- 水分：根区土壤水由降水/灌溉补充，`f_W` 由水分胁迫决定；`f_N` 由 R0002 肥力指数决定；`f_clim` 由积温与极端温度决定。`A_eff` 由耕地适宜性、坡度、盐渍、侵蚀和对应 `RightHolding` 算；季节性 `loss_preharvest` 由天气/病虫害决定，若随机则在对应收获事件的 `eco.action` 用独立 `loss` tag 抽取，不能用聚合期望替代。
- 收获后留种、秸秆/糠秕作饲料/燃料/还田；轮作、豆科、堆肥仅通过 §1.4 的 `F` 方程生效，不直接加“魔法肥力”。养分不足和连作退化的后果落在 `f_N` 与下一季实际单产上。

#### 畜牧（家养种群的维持、繁殖、产出）

- 被管理畜群按 `Herd.cohorts`（至少幼年、成年雌、成年雄）和物种参数记整数头数。每头动物有持久稳定数值 `unit_id`（存 `unit_key/id` 映射，不能拿数组下标）；**所有繁殖、出生、死亡、疫病都逐头调用 `R("eco.herd", ...)`，不得用 `Binomial(n,p)` 或聚合期望一次生成 n 头的结果。** 母畜受孕记为 `conceive_tick`，预计分娩 `birth_tick` 为 int64 tick（由 09/13 的妊娠参数给）。

```text
DM_need = Σ_cohort n_c · W_c · intake_rate · season_factor
f_feed  = min(1, supplied_DM / max(DM_need, ε))
# 每头适龄母畜 i（breeding_check_tick=T_b，cycle_no=本轮次）：
conceive_i = 1[ u(R("eco.herd", T_b, unit_id_i, herd_id, 0, cycle_no, "conceive"))
                < clip(p_conception·f_feed·f_health_i, 0, 1) ]
# 到 birth_tick 的每头妊娠母畜 i：
born_i = 1[ u(R("eco.herd", birth_tick_i, unit_id_i, herd_id, 0, cycle_no, "born")) < p_birth_i ]
# 每个日界对每头活畜 i：
u_epi = u(R("eco.herd", T, unit_id_i, herd_id, 0, 1, "epidemic"))
outbreak_i = 1[u_epi < p_epidemic_i]
death_i = 1[u(R("eco.herd", T, unit_id_i, herd_id, 0, 1, "death"))
              < min(1, p_base_death_day_i + m_under·(1-f_feed)^2 + m_epi·outbreak_i)]
Herd.count(T+24) = Herd.count(T) + Σ born_i - Σ death_i - slaughter
```

- `p_base_death_day_i = 1-(1-p_base_death_year_i)^(1/360)`（按 §0.1），`p_conception/p_birth/p_epidemic/m_under/m_epi` 由 13/09 给，`f_health_i` 消费 09 的健康状态效果；03 不另定妊娠、发病或死亡阈值。动物死亡按 09 的原因/钩子写伤病或死亡事件，不从家户劳动里凭空扣人。
- 饲料 R0044、饮水、盐/矿物质（首版可略）、牧场/圈舍条件是必要投入；放牧占用草地承载力，超载使 `pasture_suitability/cover` 与未来产草下降。喂不足先降产奶/繁殖/增重，再升死亡率；不能饿着牛还按满产扣奶。
- 产出按物种/年龄/生理期：R0049 生乳只在哺乳期产生，R0050 羊毛按剪毛周期（剪毛时点 tick），R0051 蚕茧按养蚕批次，R0048 家禽产蛋/肉，R0046 家畜产肉/皮/脂。**目录没有的肉、蛋、奶酪、植物油脂等**只在 12 给出带来源的内部项/派生项时才可入账并登记，不能写成 R0021 野味或消失；扩目录与否不阻塞 C1。
- 役畜 R0047 的畜力服务从 R0046 中 `draft=true` 的成年个体派生，使用后不减少头数，但消耗饲料、劳役和健康，老后可转肉畜；R0048 家禽与 R0046 家畜按目录区分。瞬时服务不产生 `ResourceStock` 行，畜力消耗按 12/10 模板从饲料/体力扣除。

#### 加工（投入 → 多产出、时长、损耗）

```text
Q_in = 12 inputs 的 qty_actual_q（按所选 ExecutableRecipe 版本）
Y_proc = YieldNominal(recipe_version) × f_S × f_tool_quality
Σ_out_mass_equiv + loss ≡ Q_in_mass_equiv + 外部投入（若显式记）
time = duration_ticks(recipe_version)         # int64 tick，来自 12
labor = 10 ActionDef / 12 process_ref 的必需劳动小时 × 批次规模，03 不自造 labor_hours 字段
```

- 对质量可闭合的工序，`Y_proc` 是满足上述等式的分配系数，不是凭空乘出来的“增产魔法”；多产出/副产物/损耗由 12 的 `outputs/byproducts/loss` 给出并固定份额/守恒。非质量品（牲畜头数、件数）走各自维度，不强行套质量等式。`T0065` 石磨、`T0071` 水磨、`T0309` 陶窑、`T0277` 水泥等还须检查资产耐久/容量、工时和两阶段内部中间体；`duration_ticks` 与主动劳动小时分开，磨坊可排队占用，产能上限用 `Asset.capacity_per_24tick`（即每 24 tick 的产能）。
- 开工时投入进入 WIP 账户并预留/扣料，完成时结算输出/损耗；取消或失败按 12 的配方/10 的 ActionDef 规则退回未加工部分或记损耗。库存只在原子事务中变化，任何阶段不得负库存。
- 若模板要求技能或属性检定，调用 10 `CheckResolver` 并保存 receipt_id；失败/大失败档只按模板规则改变产出或损耗，不在 03 内设难度、加值或骰子公式。

### 3.3 家户劳动分配、库存与消费闭环

每户（或共同生活的家户单位）有：

```text
Household {
  members: [PersonId],
  stocks: [ResourceStockRef], assets: [object_instance_id], rights: [right_holding_id],
  reservations: [inventory_reservation_id], wip: [wip_ref], obligations: [obligation_id],
  safety_targets: {food_ticks:int64, seed_q:int, feed_q:int, fuel_q:int, water_ticks:int64}
}
```

**时间口径与日循环**：`T=0` 是初始夹具/生成状态，此时不结算；此后每 24 tick 的日界 `T=24,48,…` 是唯一日常结算点。动作在任意 tick 可发生并即时过账，不能等日界重复扣。日内用餐/饮水按排定的 tick 从已预留的口粮/水扣一次。以下为每个日界的顺序（`T=0` 的初始化插入到第 2 步之前）：

1. **环境日结（先闭上一日）**：按 §1.4/§0.1 对 `StockPool` 计算 `G_q/M_q`、对肥力/土壤水/水文/设备耐久结算 `[T−24,T)`；读取 09 的当前健康/营养/疲劳状态与可用劳动力。此步的 R 只按 §0.1 `eco.climate/eco.hazard` 白名单取；普通天气插值不掷骰。
2. **需求与目标**：按人口结构计算下一餐/下一收获或交易窗口的 kcal、蛋白、水、饲料、种子、燃料需求及安全库存。`safety_targets.food_ticks`/`water_ticks` 是覆盖时长（int64 tick，例如 14 日=336 tick），`seed_q/feed_q/fuel_q` 是数量；明确种子/饲料专用库存，不能先当口粮吃。
3. **分配劳动与任务**：每成员可用工时 `H_m`，已预约任务合计不得超过；先安排不可延误的喂养/灌溉/收获/分娩等窗口，再按缺口补任务。默认 C1 用满足式贪心，不做全局最优（04 的偏好/家户决策作为排序项，03 不抽偏好骰）：

```text
score(task) = 缺口权重 · 04 返回的估算净产出价值(task) / max(劳动小时(task), ε)
              + 04 HouseholdDecision 的偏好/习惯项
若资源可预留且工具/条件/权利可用：
    选 score 最高的可行任务块（不超剩余工时；平手按 action template_id 稳定排序）
否则记录 unmet_reason（缺水/缺种/缺工具/季节不对/技能不足/无权利）
```

   这里的估算收益只作决策排序，不写库存；实际产出由动作 tick 的 `R(...)`/`CheckResolver` 决定。有市场时参考价给种植/养殖/采集方向信号，但不允许“价格高就无视口粮安全”。缺粮/缺种/缺饲料时保留种子/饲料优先级高于一般制造品；是否快饿死时动 seed/feed 由 04 的显式决策规则选择并记录，无隐藏字段。
4. **执行与完成**：`ActionDef.duration_ticks`/12 `duration_ticks` 推进，开始时预留/扣料，中/终态只在明确 tick 过账；随机结果调用 §0.1 的唯一 R/10 CheckResolver；每笔带 `event_id/txn_id`。技能练习/成长写回 06，03 只消费技能值。
5. **入库、仓储与腐败**：产出入 `ResourceStock(stock_class='inventory_lot')`；日界按 `expires_tick/acquired_tick/stock_id` 排序先到期/先入先出，并先按储存方式算腐败再安排消耗；溢出/无仓容按 02 库存容量或明确 `open_storage` 规则丢弃并留 loss posting，不能静默蒸发。无仓容 C1 夹具可采用 `open_storage`，但不另造隐式存储容量。
6. **进餐与身体接口**：从可食 `ResourceStock` 中按每人每餐计划取用，按食物组成表计算每人每日 kcal/蛋白/水摄入（水单列 L）；每次扣减产生库存 posting。03 汇总 `NutritionIntake` 并给 09；若不足由 03 按 09 阈值发 `NutritionShortfall`。09 拥有营养储备/健康状态、死亡风险和劳动系数写回；03 不改健康表、不决定疾病/死亡。
7. **交换窗口**：仅当 `T%168==0` 的日界后走 §4 市场清算，否则只做互惠债务到期检查；只交易安全库存之外的可售盈余，卖方先预留，交易双方库存守恒。
8. **每日对账**：检查每账本 `opening + inflows - outflows = closing`、库存/自然池≥0、工具 durability 在范围、WIP 有归属和到期 tick、预留不超量；有差异立即停下报错（不 clamp 掉错误）。

**储藏与腐败默认式**（`T_half_ticks` 是 int64 tick；`store_mode,item` 的 `T_half` 年/日参数先按 §0.1 转 tick，由 12 的 `unit_code` 与 13 的储藏参数表给）：

```text
k_ticks = ln(2) / T_half_ticks(store_mode, resource_id, T, RH)
q_after_spoil = round_half_away(q_before · exp(-k_ticks · ΔT_ticks))
loss = q_before - q_after_spoil            # reason=decay 的库存负 postings，附 event_id
```

默认只在日界 `ΔT_ticks=24` 结算一次；若某路线需要日内按小时腐坏，就按实际经过的 int64 tick 调用同一公式并原子过账，不能另设日/小时两套规则。陶器密封、地窖、干燥、盐腌、烟熏、冷藏等只通过 12/13 的 `T_half_ticks` 倍率改变 `k_ticks`，不得把储藏技术变成“损耗归零”。`expires_tick` 到期与腐败并行取更早者；到期库存优先按 §3.4 的损耗接口处理。

**营养/健康接口（03→09，接口字段固定；09 可扩字段，不改下列字段名）**：

- 03 每日按人保存一整日的 `NutritionIntake`：`{person_id, day_start_tick:int64, intake_kcal, intake_protein_g, intake_water_L, source_posting_ids[]}`。`day_start_tick` 是该日开始的 tick（`T−24`），整数值为 0–24 的日量；`source_posting_ids[]` 指向实际餐食/饮水库存行。需求基准（成人 kcal/蛋白/水等、年龄/体型/妊哺/劳动修正）由 09/13 的参数包给，C1 可先采用 §5.1 的建议起点标定，03 不另造健康阈值。
- 当 `intake_kcal/intake_protein_g/intake_water_L` 低于 09 公布的需求，或 09 的当前营养状态要求记录短缺时，03 在日界发出 `NutritionShortfall`：

```text
NutritionShortfall {
  event_id, tick:int64, person_id, day_start_tick:int64,
  intake_kcal, intake_protein_g, intake_water_L,
  energy_reserve_ticks:int64, protein_deficit_ticks:int64,
  hydration_status, nutrition_flags[], source_posting_ids[], schema_version
}
```

`tick` 是发出事件的下一个日界，`day_start_tick` 是实际摄入日。`intake_*` 与 `source_posting_ids[]` 由 03 根据已过账消耗计算并对其正确性负责；`energy_reserve_ticks`、`protein_deficit_ticks`、`hydration_status`、`nutrition_flags[]` 是 09 营养/健康状态投影（09 是写入方，03 只读并在事件里带当前快照）；09 收到 intake/shortfall 后更新 canonical 状态、阈值、疾病/死亡风险和 `effect_profile`。07 的健康/伤病/死亡叙事只引用 01/09 事件与本题短缺口，03 不写声望或健康结论。

- `energy_reserve_ticks` 建议用 14 游戏日=336 tick 作为初始等效储量（校准范围 7–30 日=168–720 tick）；蛋白短期观察窗建议 7–28 日=168–672 tick；严重脱水风险的 1–3 日是 24–72 tick。**这些只是给 09/13 的初始建议，不是 03 的执行阈值**；C1 参数包以 09 落表为准，变动要登记 13。
- 生产系统的 `b_nutrition`、`b_health`、`b_fatigue` 一律从 09 的当前 `status_def.effect_profile` 读，不在 03 内置“正常 1.0/轻 0.75/重 0.5”；09 未给或状态未知时按 01 的非法/缺前置处理，不能假设加成。营养不足→劳动下降→收成下降→更不足的下行螺旋通过每 tick 的状态、事件和数值传播，不使用脚本强制“饥荒必死/必活”。
- 盐/微量营养：C1 只记录 R0130 食盐消费与 `micronutrient_ok`（若 09 启用）；铁/碘/维生素等由 09 决定是否模拟，无食物组成表就明确未模拟，不写隐含加成。

### 3.4 跨流写入口与领域凭据

本节固定 03 对 02 库存、生态池、市场、01 行动/事件与 06 试制的接口字段。函数/表名可随 02/01 实现，语义与字段口径不可另起第二套。

#### 3.4.1 库存申领、提交与退回（02 库存服务）

03 的动作前先由 12 的规则确定 `qty_actual_q` 和 `unit_code`，再在冻结状态一次预留全部投入；任何阶段不超卖、不部分回滚。逻辑预留记录（02 库存服务持久化，03 不另建可用量字段）：

```text
InventoryReservation {reservation_id, action_instance_id, actor_ref, stock_id, resource_id,
  unit_code, qty_q:int, created_tick:int64, expires_tick:int64, status: active|consumed|released|expired}
InventoryPort.reserve(actor_ref, action_instance_id, resource_id, unit_code, qty_actual_q, need_until_tick) -> reservation_id
InventoryPort.commit(reservation_id, event_id, reason) -> InventoryPosting[]   # 转入 WIP/消费/交易
InventoryPort.release(reservation_id, event_id) -> InventoryPosting[]          # 退回未使用预留，无库存 delta
```

`reserve` 检查对应 `ResourceStock.quantity.amount`、库存状态 `available`、`owner_ref/location_ref`、05 权利、隔离/保质与可用量；`expires_tick` 是该动作最迟完成/释放时刻。动作 `apply` 通过 `commit` 生成 `reason` 对应的 postings（如 `consume` 入 WIP），完成/取消按 10/12 规则 `commit` 或 `release`；过期预留由 02 的 `tick` 清理产生同样有 `event_id` 的释放记录。市场卖单也复用它，`need_until_tick=settlement_tick`。任何预留/提交/释放都在 01 的同一 tick 事务中，`event_id` 必填；库存数量字段只写 02 的 `quantity.amount`，`InventoryPosting.delta` 与 `StockLedger` 同形。

#### 3.4.2 损耗

- **已入库存的损耗**：腐败 `reason=decay`、丢弃/溢出 `reason=waste`、加工副产物/失败损耗（按 12 的 `loss` 份额）均写成 02 `stock_ledger` 的负 `InventoryPosting`，并在同一 `ProductionReceipt.loss_posting_ids[]` 里引用；没有独立“损耗库存表”，也不允许直接 `qty -= loss`。自然池日界损失写 `reason=natural_mortality`；矿藏只按 §1.4 非可再生开采扣，无再生率。每笔损耗附 `event_id` 和（若适用）`cause` 进入 01 事件 payload，07 可读该事件作为灾害/伤病卡证据。
- **未入账的田内/生态损失**：例如尚未收获的田间损失只让实际收获 `Y_grain` 降低，不产生库存负行；它由 §3.1/§3.2 的 `loss_preharvest` 因子、对应动作的 `R("eco.action",..., "loss")` 或 `R("eco.hazard",...)` 结果决定，记在同一次 `event_id` 的动作结果。已捕获后运输/储存的损失才走上面的库存损耗 postings；两种不重复扣。

#### 3.4.3 生态回补

- 日界 §1.4 计算的净生长 `G_q` 用 02 库存服务写入自然池 `ResourceStock(stock_class='ecological_pool').standing_stock_q` 的正 `InventoryPosting(reason='regen', event_id=日结事件id, tick=T)`；自然死亡/灾害损失写负行 `reason='natural_mortality'`（或 02 最终登记的同类 reason），`delta` 以池的 `unit_code` 原子单位计。`regen_rate` 从 02/03 池的登记字段读，实际回补额以当日 `G_q` 为准，不直接改 `standing_stock_q` 绕过 ledger。
- 人工抚育/造林/堆肥等只经日常动作：例如堆肥的原料扣减是库存 `consume`，肥力归还按 §1.4 `F` 方程的 `κ_c` 项更新 `PlotState.fertility`（不生成“肥力库存”）；造林改变 `K_wood`/`forest_cover`，林木蓄积仍只在日界按 `G_q` 入 natural pool。生态池回报与法权归属无关：给组织/公共持有者的分配在 05/02 的 `owner_ref` 与交易中处理，03 不另造公共池所有权。

#### 3.4.4 市场出清接口（03 领域服务 / 02 库存服务）

C1 只做 §4.2 的本地 168 tick 窗口、以粮谷为记账等价物的最小市场；真实货币、跨区贸易、信用、税是 C2/05。字段：

```text
MarketWindow {window_id, market_id, open_tick:int64, settlement_tick:int64, period_ticks:int64 = 168}
MarketOrder {order_id, window_id, household_id, side: sell|buy, resource_id, unit_code,
             qty_q:int, limit_price_q:int, created_tick:int64, expires_tick:int64, status}
MarketClearingResult {window_id, settlement_tick, matches:[{match_id, buy_order_id, sell_order_id,
  resource_id, unit_code, qty_q:int, unit_price_q:int, txn_id, event_id}],
  unfilled:[order_id...], price_after:[{resource_id, price_q:int}], price_update_tick:int64, evidence_event_ids[]}
MarketPort.submit(order) -> order_id              # 03 根据 04 的家户决定生成；卖出先 InventoryPort.reserve
MarketPort.clear(window_id) -> MarketClearingResult   # settlement_tick 一次出清
```

- `window_id` 默认在 `T=168,336,…`（`T%168==0` 且为日界）结转；`open_tick` 是上一窗口结束后订单可进入的 tick，`settlement_tick` 是本窗口下一倍数 tick；`expires_tick=settlement_tick`。若 13 改 `period_ticks`，须是 24 的整数倍并登记。买/卖订单由 04 的家户决策提供意图，03 只转成可执行订单并校验库存/安全库存（不能越过种子、饲料、饮水的最低保障）；03 不抽偏好或议价骰。
- 出清：`clear` 在同一 tick 事务内先检查卖方预留与买方支付能力，再按价格优先/时间优先、稳态 `order_id` 打破平手执行；成交量为整数原子单位 `qty_q`，成交价/数量整数 `*_q`。每笔成交生成买卖双方 `InventoryPosting`（卖方 `transfer_out`、买方 `transfer_in` 或等价交换行，附同一 `event_id`/`txn_id`）、买方等价物/货币与卖方 `transfer` 行，库存总账守恒；未成交卖方 `release` 预留，买方无扣减。部分成交按最小的可整数化数量撮合，余量保持订单余额；0 量/价格越界/重复订单拒绝并记录原因，不修改他人订单。
- 价格 `price_q` 是每 168 tick 窗口版本化的历史价（`price_update_tick` 为生效 tick）；C1 用上一窗口的本地参考价并按 §4.2 计算下一窗口，不按不存在的连续时间更新。出清的所有库存结果必须经 02 的 `Transaction/InventoryPosting`，03 不直接改库存数量。
- 买/卖订单的 `event_id`、`MarketClearingResult.evidence_event_ids[]`、`txn_id` 由 01 事件/事务协调器给；07 可读成交事件作关系/声誉证据，但 03 不生成 `ReputationSignal`，05 的公共现货/税另走其组织接口。

#### 3.4.5 `ProductionReceipt`（03 的领域结算凭据）

03 不另造 01 的通用 `ActionReceipt`；`ProductionReceipt` 是动作 `EventRecord.payload`/领域凭据集里的 03 子结构，记录一次生产/采集/加工/消费相关动作的账本证据。字段固定为：

```text
ProductionReceipt {
  receipt_id, event_id, tick:int64, actor_id, action_instance_id, attempt_no:int,
  recipe_version_id?, compiled_recipe_id?,
  status: completed|partial|failed,
  input_posting_ids[], output_posting_ids[], loss_posting_ids[],
  tx_id
}
```

- 写入口：01 tick 事务协调器在动作 `apply/complete/cancel` 时调用 03 `settle_action`，03 通过 §3.4.1 的 `InventoryPort.commit/release` 写 02 `stock_ledger`，同时写入本凭据（同一 `event_id`、`tx_id`）。`status` 是 03 的领域动作结果（`completed` 至少完成一组计划动作；`partial` 部分产出/失败仍有库存变化；`failed` 无正产出但可有损耗），不替代 10 的检定档或 01 的行动状态。若 01 已产生 `ActionReceipt.receipt_id`，`ProductionReceipt.receipt_id` 用同一个值；否则用该动作的 `event_id` 作稳定 receipt_id，不新建平行事件序列。
- `recipe_version_id?`/`compiled_recipe_id?` 对需要配方的动作必填并解析到 06 `RecipeVersion`/12 编译输出；非 12 配方动作（纯采集/照料等）可为空。`input_posting_ids[]` 是实际消耗/WIP 的 ledger_id；`output_posting_ids[]` 是实际产出/副产品的 ledger_id；`loss_posting_ids[]` 是损耗/废止行。预留未使用而没有 delta 的不放进这些数组，只在 01 的行动日志/取消事件中留 refs。
- 06 的 `TrialRecord` 至少写 `production_receipt_id`, `inventory_txn_id`, `posting_ids[]`（可包含 input/output/loss 的 ledger_id）, `event_id`（并可用 `recipe_version_id` 查 12 数值）；它只读本凭据和 02 账行，不能篡改 posting 来改变库存。03→04→06→07→05 的完整时序由 06 的跨流表收口，本条只给 03 的字段与写入方。

---

## 4. 微小交换、互惠与价格

### 4.1 互惠/借贷（不依赖货币）

最低限度的互惠通道：

- 家户或组织之间基于亲缘/邻里/信任发起 `transfer`（赠予、无息粮种借出、劳力换物）。正式登记的互惠用 `ReciprocityObligation{obligation_id, from_household, to_household, resource_id, quantity{amount,unit_code}, opened_tick:int64, due_tick:int64, reason, status}`，`status∈open|settled|defaulted|cancelled`；不形成正式债务的礼赠只记事件，不凭空生成义务。到期不还按 07 的关系/声誉规则处理，03 不自动扣“道德值”，也不因声望直接改库存。
- C1 默认只支持同聚落/邻近关系的食物与种子季节性借用；额度受 `sellable_q = max(0, available_q - safety_stock_q - reserved_q)` 约束，不许借出后把自家口粮变负。借出 `transfer_out`、借入 `transfer_in`，到期归还反向过账，全部带 `event_id/txn_id` 且同一 `resource_id/unit_code` 守恒；不创造物品。利息/高利贷/正式契约归 05 的 C2 制度接口，03 不实现。
- 互惠是市场不完善或价格缺失时的兜底：缺粮户可向关系近且有余粮者请求小额转移；失败后才由 04/09 的饥荒应对路径处理。关系强度/可信度只作 04/07 给的优先级输入，不替代库存与权利约束；03 不生成 `ReputationSignal`。

### 4.2 最简本地市场（C1）

首版不做全国统一价、连续双向拍卖、期货或信用证。默认每个聚落每 **168 tick（7 游戏日，=168 小时）** 开一次小型清算窗口；C2 可按 13 标定改为 `period_ticks∈[168,720]` 且为 24 的整数倍。窗口、订单和结算记录用 §3.4.4 的 `MarketWindow/MarketOrder/MarketClearingResult/MarketPort`；T 一律 `int64 tick`。

1. **记账单位**：C1 以当地主食（默认 R0037 谷物当量，1 单位谷物=1 价值单位）为 numeraire；价格字段 `price_q` 是整数定点“价值单位/基准单位”，不是实物库存。C2 的货币/银行/信用/长途贸易由后续工作流接入 05 的资产/制度接口，03 不私造货币库存；没有货币时仍可按谷物当量报价、实际以物易物。
2. **形成可售与需求**：每户先满足自身/未来窗口的安全库存（例如 `future_food_ticks=2160`（90 日）口粮 + 种子 + 饲料 + 其他已承诺），只有 `sellable_q = max(0, available_q - safety_stock_q - reserved_q)` 才卖；需求 `want_q = max(0, target_stock_q - available_q)`。所有量为所交易 `resource_id` 的 `unit_code` 整数原子单位，不能把 kg、个、L 混加；不许卖空。
3. **超额需求/供给信号**（W 是当前 168 tick 窗口，不是连续时间）：

```text
D_g(W) = Σ_hh want_q_hh(g)
S_g(W) = Σ_hh sellable_q_hh(g)
scarcity_g(W) = (D_g(W) + ε_g) / (S_g(W) + ε_g)
price_q_g(W_next) = clip(round_half_away(price_q_g(W) · (scarcity_g(W))^η), p_min, p_max)
```

   `η` 默认 0.25（建议 0.1–0.5），`ε_g` 取该物 `base_unit` 相对量的小正常数（如对应 1 kg/1 件的量，标定后固定），`p_min/p_max` 默认 0.1–10 倍初始参考价。`price_q_g(W_next)` 在结算 tick=T 写入 `price_update_tick=T`；下一次窗口/生产决策读这个按窗口版本化的价，不读写不存在的 `p(t+1)` 连续值。幂运算的中等比先按 13 的定点/查表规则计算，最终 `round_half_away` 到价格最小单位后再夹界。无供给而需求持续时价格升到上限、**不成交**，必须依靠互惠/04 的应对，不是涨价就有粮。
4. **撮合与配给**：`MarketPort.clear(window_id)` 在 `settlement_tick` 同一 tick 一次撮合；`MarketPort.submit` 对卖单先 `InventoryPort.reserve`。默认买方按 `limit_price_q` 高者优先、卖方按低者优先，同价按 `order_id` 稳定排序；需求紧迫度只可进入 04 给订单的排序/限价或 05 的 C2 配给规则，不由 03 偷抽偏好骰。对同种物品，成交量不超过 `min(D_g,S_g)`；未满足的 `unfilled[]`/短缺日志进入调试与 07 事件，C1 默认按可成交的整数数量撮合、剩余未成交，不做额外行政配给。成交后卖方库存减、买方加，等价物/货币按 §3.4.4 过账，等量同物品守恒；价格是交换比率，不凭空增财富。货币/信用若在 C2 启用，则由 05 资产账与库存账同事务，不能负发币。
5. **价格与观察**：`MarketClearingResult.price_after`/`price_update_tick` 是成交与下一窗口的参考，供 04 的生产/劳动配置估值；价格冲击不直接改知识/技能、不跳过 06 的前置或 10 的行动门槛。价格上下限、库存、短缺原因进入调试面板。市场产生的 `event_id/txn_id` 可被 07 读作交易证据，但声誉由 07 写、03 不写。

**公共储备/税（C2，05 owner；C1 全部关闭）**：03 不自定 `LevyPolicy/PublicReserve` 的字段，也不建第二套财政账本；具体表/字段由 05 的政治制度设计给。若 C2 的 05 规则需要经济侧输入，只通过只读视图提供 `resource_stocks/stock_ledger`、家户可售量、市场稀缺度与 `InventoryPort` 的转库钩子。所有税/公共储备/以工代赈都是经 05 授权的库存转移，带 `event_id/int64 tick`，不是生产、不创造物品。C1 的税吏、财政、公共工程、公共储备、价格上限开关均 `false`，不得在实现前给默认税负。

---

## 5. 初始值、范围与标定方法

> 以下数字全部是**【建议校准起点/范围】**，不是实测、测试结果或史实定值。环境/物种/地区不同应取不同参数包；试跑后只保留通过标定的版本，并记录参数 ID/版本/种子/夹具。没有给出的参数按同法试跑，不从常识硬编码成定理。**本节所有“日”是 24 tick、所有“年”是 360 游戏日=8,640 tick；运行时字段 T½、率、期限均用 tick，`1 tick=1 小时`。** 表中同时列 tick 的 T½ 以免换算歧义。

### 5.1 口粮、营养与劳动（每游戏日=24 tick；建议值供 09/13 参数包标定）

| 参数 | 建议范围 | 默认起点 | 单位/说明 |
|---|---:|---:|---|
| 成人能量需求 | 2,000–2,500 | 2,100 | kcal/游戏日（24 tick）；年龄、体型、孕哺、劳动另调，最终由 09 的营养参数表给 |
| 成人蛋白需求 | 45–65 | 55 | g/游戏日（24 tick） |
| 饮用淡水 | 2–4 | 2.5 | L/游戏日（24 tick）；热天/哺乳/重劳动可上调 |
| 成人有效生产劳动 | 6–10 | 8 | 工时/游戏日，即 6–10 tick 劳动当量/24 tick 窗；儿童、老人、病伤按 09 状态系数折减，不是全部清醒时间 |
| 成人年口粮粗当量 | 220–300 | 250 | kg 原粮/成人·年（360 日=8,640 tick）；按 3,300 kcal/kg × 0.93 可食折算约 2,100 kcal/日，**只作离线量级检查**，实际按每日营养成分算 |
| 能量体内储备（供 09 状态表） | 7–30 日 = 168–720 tick | 14 日=336 tick | `energy_reserve_ticks:int64`；由 09 的健康/营养状态持有，是身体储备投影，不是粮仓，03 只读快照 |
| 孕/哺额外能量 | 约 +300/+500 kcal/日 | +300/+500 | 由 09/13 定义孕期、哺乳期（tick）与年龄/营养修正；03 不设阈值 |
| 营养不足的劳动系数 | 由 09 `status_def.effect_profile` 给 | 由 09 当前参数包给 | 03 只读 `b_nutrition`、`b_health`、`b_fatigue` 单值，不再内置“正常 1.0/轻 0.75/重 0.5” |
| 蛋白短期观察窗 / 严重脱水风险窗（供 09） | 7–28 日=168–672 tick / 1–3 日=24–72 tick | 由 09 参数包给 | 仅界面说明，03 不自己判健康/死亡，也不凭一条短缺直接下死亡结论 |

### 5.2 单产、种子与畜群（每季/每公顷或每头每日=24 tick；年=360 日=8,640 tick）

| 参数（每季/每公顷或每头每日） | 建议范围 | 默认起点 | 说明 |
|---|---:|---:|---|
| 小麦 R0037 | 500–1,500 kg/ha | 800 | 雨养/传统参考，受水土和品种影响；不是保证产量 |
| 水稻 | 1,000–3,000 kg/ha | 1,500 | 灌区/气候不同差异大 |
| 玉米 | 800–2,500 kg/ha | 1,200 | 同上 |
| 粟黍 | 400–1,200 kg/ha | 700 | 耐旱粗放基线 |
| 马铃薯鲜块茎 | 3,000–10,000 kg/ha | 6,000 | 鲜重；需折算干物质/可食能量 |
| 豆类籽粒 | 400–1,200 kg/ha | 700 | 固氮/轮作另按肥力方程 |
| 小麦播种量（13 校准参考，不是 03 字段） | 80–160 kg/ha | 120 | 由 12 的 `qty_min/qty_max` 发布，实际按 `qty_actual_q` 扣种；留种量在 13 取播种量 1.1–1.3 倍安全系数 |
| 麦秸/麦粒质量比 | 0.6–1.2 | 0.8 | R0045 与 R0037 的共产出比例，受 12 loss/byproduct 约束 |
| 草地可食干物质 | 500–3,000 kg DM/ha·年（8,640 tick） | 1,000 | 粗放牧草到改良草地；放牧利用比例 0.3–0.6，默认 0.45 |
| 标准家畜单位 | 约 250 kg 活重 | 250 kg | 日粮按体重 2–3% 干物质/日（24 tick），默认 2.5%；幼畜/哺乳另调 |
| 家畜基础死亡率 | 2–10%/年 | 5% | 幼畜更高；先按 §0.1 `p_day=1-(1-p_year)^(1/360)` 转日率，再逐头 `R("eco.herd",...,"death")`；缺饲/疫病按 §3.2 加项 |
| 牛产奶（哺乳成年母牛） | 2–8 L/日，200–300 日/年 | 3 L/日、240 日 | 日=24 tick；日数/年=360 日×24；品种/饲料/健康影响；猪/肉用家畜不自动产奶 |
| 羊毛/羊 | 1–4 kg/只·年 | 2 kg/只·年 | 只按剪毛周期的 tick 检查；年=8,640 tick |
| 家鸡产蛋 | 60–150 枚/只·年 | 90 枚/只·年 | 以 R0048 计数，按日检查 24 tick，需饲料/圈舍 |

本表“年/日”值只用于生成离线校准期望和派生**逐日/逐头**概率；实际繁殖、出生、死亡、产蛋/产奶等按 §0.1/§3.2 的 `R("eco.herd",...)` 逐头/逐批次单位抽样，不能用年均值跳过骰子；表列值不是已经跑出的游戏统计。

### 5.3 再生、地力、水、腐烂与工具

| 参数 | 建议范围 | 默认起点 | 说明 |
|---|---:|---:|---|
| 内禀年增长率 r（鱼/野味/牧草/野生植物/林木） | 鱼 0.2–1.0；野味 0.2–0.8；牧草 0.2–0.8；野生植物 0.1–0.6；林木生物量 0.01–0.08 | 按夹具给值 | **转日率 = r_year/360**；按 §0.1 日步长（24 tick）积分；同一地区不同物种不共用默认。林木 r 是生物量，商业材积另按 08/13 蓄积参数，不混单位 |
| 初始生物量 B0/K | 0.2–0.8 | 0.5 | 08 生成给；C1 夹具由 08 的测试初值显式设 |
| 可采下限 `stock_floor_q`/K | 0.05–0.15 | 0.10 | 写入 02 `ResourceStock.stock_floor_q`；03 用 `stock_floor_q=round_half_away(f·K_q)`；是否放开过度利用路线是 C2 玩法参数，默认回收护底线 |
| 初始肥力 F0 | 0.3–0.8 | 0.6 | 0–1 指数 |
| 休耕/轮作恢复速率 r_F | 0.02–0.12/年 | 0.05/年 | 先按 `/360` 得日率；向本地 `F_cap` 恢复；过量集约降低 `F_cap` |
| 无还田连作地力损失 | 0.01–0.06 F/年 | 0.03/年 | 除 360 得日率；参考产量/气候下由产量项 `e_Y·Y` 驱动 |
| 根区最大土壤水 S_max | 50–200 mm | 100 mm | 由土壤质地/土层定；产流阈值和 ET 由 13 参数包按 08 土壤/气候标定 |
| 非再生矿藏 | r=0 | — | 开采即减少，无自然补给；储量由地图夹具/08 给 |
| 干粮密封/干燥 T½ | 180–1,825 日 = 4,320–43,800 tick | 730 日=17,520 tick | 约 0.5–5 年；控制温湿度/虫害后取上限；`T_half_ticks=int64` |
| 干粮开放/潮湿 T½ | 30–365 日 = 720–8,760 tick | 180 日=4,320 tick | 与密封差异来自 mode 参数 |
| 面粉 T½ | 60–365 日 = 1,440–8,760 tick | 180 日=4,320 tick | 比原粮短；磨粉后的仓储 trade-off |
| 新鲜鱼/肉 T½ | 0.5–4 日 = 12–96 tick | 1.5 日=36 tick | 温暖无保存环境；盐腌/烟熏/干燥可比默认长 3–12 倍 |
| 新鲜乳 T½ | 0.3–2 日 = 8–48 tick | 0.5 日=12 tick | `days_to_ticks(0.3)=ceil(7.2)=8`；加工成奶酪/发酵后另设 |
| 新鲜果蔬 T½ | 3–30 日 = 72–720 tick | 7 日=168 tick | 不耐藏品类可取低值；根茎/冷窖另调 |
| 储藏技术倍率（T½ 相对默认） | 陶器密封 1.2–2×；干燥/盐腌/烟熏 3–12×；冷藏 5–20× | 1× | 先对天/默认 `T_half_ticks` 乘倍率后 `round_half_away` 再按 §0.1 转 tick；每次只乘已采用且可执行的储藏方式，不无限叠乘 |
| 技能乘数 `f_S` | `s_min=0.25–0.5, γ=0.5–1.0` | `0.35, 0.7` | 确定性产量修正；`s=0` 也有基本劳动，`s=100` 为 1；技能门槛由 12/10 按路线和 CheckResolver 另控，不是检定加值 |
| 工具质量乘数 `f_T` | 0.75–1.25，上限 1.25 | 1.0 | 质量/可靠性；工时节省单独算，避免重复加成 |
| 工具工时系数 | 0.25–1.0（相对徒手/简易工具 1.0） | 按工具标定 | 越省工→需求小时越少；机械/畜力极端 case 可低于 0.25，需试跑，不预设 |
| 工具耐久 | 100–10,000 次 | 按工具标定 | 石磨、陶器、铁锅分别设；不使用不磨损，用坏才需修造；耐久是整数次数，不是 tick |
| 加工名义收率 | 0.5–0.95；质量闭合类须 ≤1 | 按工艺标定 | 例：陶器烧成、石磨出粉、榨油；多产出与损耗按 12 的守恒份额，不凭空创造质量 |
| 灾害事件概率 q | 每生长季/年 0.01–0.1（灾害类型×生态区） | 夹具显式给 | 先按 §0.1 年概率→日/季概率换算；逐地块/池按 `R("eco.hazard",...,"occur:<kind>")` 抽；频率/损失分布由 08/13 给，不能硬编码必灾年 |
| 灾害损失比例 δ | 轻 0.05–0.2；重 0.2–0.8 | 按类型给 | 同时按产量/存量/设施分项用同域独立 `loss:<kind>` tag 逐对象抽样；防护技术只降低暴露/损失，不产出物资 |

**单位/舍入提醒**：本表可在校准脚本中用人可读的日/year表达，但运行记录、tick 日程、随机输入、到期/腐坏/lot 排序只接受 `int64 tick`；年率线性流 `/360`，年度概率用 §0.1 的幂换算，不是 `/360` 概率；连续 logistic 用 `r_year/360` 的日步长，与解析解比时把步长误差计入容差。

### 5.4 标定步骤（建议；不把未跑结果当通过）

1. **单位和守恒先行**：在任何行为出现前跑 §7 的 C1 基准 BM-ECO-1/2/5；账本差一克都不能进入试跑。C0 的 01 内核前提由 01 自己验，不由本文替代。
2. **单家户手算夹具**：一户两人一小块小麦地 + 一个 R0046 畜群，固定天气/无贸易，跑 1 年（8,640 tick），核对播种、种子、劳动小时、口粮、水、饲料、F 和产量；与手算潜在值/解析期望离线比，实际库存用逐次 R 结果。
3. **C1 子系统单村夹具**（10–30 户、1–3 异质地块斑块、168 tick 本地市场，独立夹具或总体验收的闭合切片；**不是总体 MVP-0**）：固定天气跑 3–5 年（25,920–43,200 tick）；调 `y_ref`、劳动需求、`T_half_ticks`，检查多数年份口粮可闭合且存在季节性余缺，不要求人人全年满仓。本步骤不能替代契约 E 的 3 聚落/5,000 轻量总体集成验收。
4. **C2 随机生态长跑**：同一参数包多种子跑 30–200 年，检查鱼类/林地不因正常采集立即灭绝、超载放牧/毁林在 1–3 年（8,640–25,920 tick）有可观测退化、偶发连年歉收耗库存并触发互惠/配给、不可再生矿不反弹。记录均值/分位数/灭绝率/饥荒频率，不能只看一个平均值；这项是 C2 参数标定，不算 C1 通过或 C3 性能证据。
5. **敏感性与可复现**：对 `y_ref, L_req, r_year, T_half_ticks, q_event, yield/loss 分布参数` 做单因素/分组扫描，报告区间与推荐参数包；同一 `world.seed` 重跑逐 tick 完全一致，不同 seed 的个体抽样不同。参数表按生物群系/时代技术集合拆包，**不按真实历史年份强制开关**。
6. **合入门槛**：建议至少确定“参考年成、1 次旱灾、2 年连歉、1 次鱼群/林地过度利用、1 次畜疫”五组情景的目标范围，由 13 提供参数包、lead 审阅；本文数字只作扫描起点，不表示已达成。

---

## 6. C1 生态系统夹具、范围与性能分级

### 6.1 `ECO-MVP-0` 是 C1 子系统验收，不是独立总体 MVP

**范围声明（集成契约 E）**：本文编号 `ECO-MVP-0` 仅指 **C1 的生态系统夹具/子系统验收**，不是总体 MVP，也不是另一个独立总体 MVP。**Integrated MVP-0 的总体范围只按契约 E 冻结**：1 个小河谷（手工编写/08 生成）、3 个聚落、5,000 个轻量存活个体、最多 64 个细算缓存、连续 8 个游戏年（`T=0..69,120`，`next_tick=69,121`）、10–20 个 ActionDef 的最小生态内容；并保留契约 E 的家庭法/成文规范/纠纷、知识物件创新/书册传播与声望/采纳等最低横切样本。03 的 10–30 户、1–3 地块/异质斑块、168 tick（7 日）本地市场只是该子系统闭合验收的小夹具（可独立跑，也可作为大夹具切片），不是总体人口规模，不得把它写成“首个可玩 MVP”或替代契约 E 的集成冻结。Integrated MVP-0 仍须让 03 的库存、生产、消费、市场接口能服务全部 5,000 轻量个体/3 聚落；小夹具不是集成范围。

**C1 夹具纳入**：

- 状态：R0001 耕地、R0002 肥力、R0003 牧草地、R0004 林地、R0006 淡水的简化水账户；按 08 输出初始化 `PlotState/StockPool/WaterNode` 的夹具初值（08 的 Schema）。用一个公共林地/水池测试生态池回补、捕捞与 `RightHolding` 准入。
- 物种/链：小麦 R0037（含种子、留种、秸秆 R0045） + 豆类 R0039（轮作/蛋白） + 家猪 R0046（以已家养 S3 或简单受管猪群开局） + 野生鱼 R0022（或 R0020 野生植物作备选）；C1 不必同时做多个畜种。**完整五轴驯化的 C1 内容仅是已有管理种/家养 S3 或简单受管畜群；S0→S3 的完整演化放 C2。**
- 工艺：12 的 F.6 白名单默认只有 5–10 条 MVP 可执行路线，准确条目/计数由 12 文档锁定，03 不另造白名单。C1 的 03 验收只依赖 `T0018:open_burn`（陶器 R0122，作耐久储藏资产/密封储藏模式；燃料 R0019、用火）、`T0065:stone_mill`（小麦→面粉 R0128，麸皮到 R0045）及可选 `T0061:compost`（地力循环）。`T0025/T0027` 仅作 C1 里程碑夹具验证“解锁不直接发库存”，不是 12 可执行配方；`T0277/T0383` 等化工/多路线样例只属 C2。C1 不做全部 567 条工艺/技术。
- 家户：口粮/蛋白/水、种子/饲料/燃料储备、劳动分配、储藏腐败；营养/健康状态由 09 提供，03 发 `NutritionIntake/NutritionShortfall`（§3.3）。简化两人/多人户与儿童需求只按 09 的年龄/状态参数。
- 流通：168 tick（7 日）本地谷物当量市场/以物易物，加邻里有期限互惠；按 §4.2/§3.4.4 的契约实现，公共税/公共储备 C1 全关（C2/05）。
- 驯化：C1 先以已管理 S3/简单家畜群插槽开局，并可用 `T0025/T0027` 的里程碑夹具验证无凭空库存；完整五轴 S0→S3 演化在 C2 接入，不宣称 C1 已演示完整驯化。

**明确不做（均为 C2/C3 或非本工流范围）**：水泥/金属/化工全线、矿山冶金、远洋/长距离贸易、真实货币信用银行、税收/公共工程、完整地下水流域、全球一般均衡、每种野生植物/动物的物种级模拟、微量营养完整模型、品质等级细分；这些不进入 C1 验收，也不阻塞 `ECO-MVP-0` 子系统夹具。

### 6.2 性能策略（不破坏随机性与守恒）

- **事件驱动为主**：作物只在播种、关键物候检查、收获/灾害时更新；畜牧需料/繁殖按日或窗口批量调度，但每头/每批的结果仍按 §0.1 `R("eco.herd",...)` 逐单位抽样，不能用批量期望替代。加工开工入 WIP、完成时结算。不要每 tick 逐片叶子/每条交易遍历。
- **聚合野生生态，不聚合家户决策**：野生鱼/草/林按斑块池 O(斑块) 更新；家户/Herd 按实际对象更新；家户层汇总工时预算和食物分配预算，不替每个 `ActionStep.actor` 或每头畜抽签。被管理种群只在繁殖/产出检查点逐头结算，避免每 tick 无谓遍历；轻量个体仍由 01 按其规则决定其行动与随机。
- **分桶库存**：`ResourceStock` 可按 `(owner_ref, resource_id, unit_code, subtype, quality?, storage_mode, expires_tick)` 合并等价的活跃 lot，每桶 O(1) 数量 + 到期堆；不同到期/质量/储存条件不得错误合并。保留活跃任务/WIP/有期限的 lot；到期/腐坏按 §3.3 用 `int64 tick`。
- **路线与配方缓存**：03 只缓存/展开 12 `ExecutableRecipe`（本文别名 `NormalizedRecipe`）的只读结果，按 `compiled_recipe_id/valid_tech_ids` 与工具状态失效；不在 03 内重新编译或复制选取器。交易按聚落邻近图局部结算，不做全局 N² 匹配；同质邻居/批量撮合可缓存需求曲线。
- **随机向量化但逐行动者派生**：可按 tick 批量生成 `R` 结果，必须保持 `(world.seed, tick, actor_id, action_id, step_no, attempt_no, draw_tag)` 等价；同一 seed 向量化/逐户运行结果相同。期望值只用于离线校验/显示，不得以“远景用期望”绕过 R 或改写权威状态。
- **账本开销分级**：提交路径始终做整数非负/余额/预留/单位检查；完整逐笔审计与对账可在调试/验收开启或按日抽样复核；抽样也只做检查，不改变世界。生产版保留关键事务日志和错误即停的保守策略；`InventoryPosting` 不因抽样而漏记。
- **预算与可观测性**：记录每 tick 生态更新、家户决策、市场、账本校验的耗时/对象数。**10k 户 × 100 年及其它大规模压力只属 C3 profiling**，用于找瓶颈和测量实际基准，不是 C1/C2 验收门槛，也不先承诺未测毫秒数。每次吞吐/缓存优化都重跑守恒与固定种子一致性基准；C1 的 5,000 轻量/≤64 细算总体预算由契约 E/13 给，不能拿 10–30 户夹具耗时外推声称通过。

---

## 7. 可执行验收基准（每项标明 C0/C1/C2/C3）

以下用**独立小夹具 + 自动化脚本**执行，不依赖 UI；随机夹具固定 `world.seed`，确定性夹具不用随机结果。每项应是 CI/本地脚本可复现的断言；**本文未声称任何项已跑出或已通过**。C0 只属 01 内核/契约 E 的小冒烟，本表不重复；本表 C1 门槛是 BM-ECO-1/2/3/5/6/7/8/9/10，BM-ECO-4/11 属 C2，BM-ECO-12 属 C3 profiling。C2/C3 项不得阻塞 C1 子系统验收，C1 项也不得冒充 Integrated MVP-0 的总体验收（总体 E2E 见契约 E/06/12）。

| ID | 基准/夹具与操作 | 通过条件 |
|---|---|---|
| **BM-ECO-1（C1）负库存禁止与原子扣减** | 一户持有 R0037 10 kg，同一 tick 发两次各耗 6 kg 的合法请求/预留；再发一次耗 11 kg 的请求（走 `InventoryPort.reserve/commit`）。 | 只有一个 6 kg 成功，另一个因余额不足被拒绝；最终库存 4 kg；拒绝请求不产生 WIP/产出/部分扣减；所有时刻库存≥0、预留不超可用量。 |
| **BM-ECO-2（C1）总账守恒与质量闭合** | 100 kg 干燥 R0037 进石磨，设定名义产出 75 kg R0128 + 20 kg R0045 + 5 kg 明确 loss；记录 02 开闭账。再用卖方预留/commit 做 10 kg R0037 同聚落市场转账。 | 加工后 `75+20+5=100`，开账=闭账+全部去向；`ProductionReceipt` 的 input/output/loss posting_ids 指向同一 `event_id/tx_id` 的账行；转账前后两户同物品合计不变；有账 loss 可追；生产/交易没有生成额外库存。 |
| **BM-ECO-3（C1）季节与年份** | 固定日气候夹具，同一小麦地/种子/劳力/工具跑三份：①适播窗（按 24 tick 日界）播种；②晚播错过积温窗口；③把年份标签改 +1000、气候/物候相同。 | ①到窗口有正产量；②GDD 不足导致 0 或显著低产（阈值由夹具给定），仍按规则扣种子/劳动；③与①逐项结果相同；技术 ID 的年份不改可用性。 |
| **BM-ECO-4（C2，化工内容）替代路线不得全扣** | C2 预置 T0383 合成氨两条已编译路线 `steam_methane` 与 `coal_gasification`，初始同时有 R0078 天然气、R0076 煤、R0090 电力及其他必需项。分别选 A、B 各做一批。 | A 只扣 R0078 不扣 R0076；B 只扣 R0076 不扣 R0078；未选路线库存不动；两条路线都不能执行时失败且无扣减。 |
| **BM-ECO-5（C1）角色语义：工具/条件不按批消耗** | 石磨资产 R0056 用耐久=10 的 `Asset` 夹具，R0037 足够，跑 10 批磨粉；再用无耐久工具跑 1 批；另跑一次耕地操作，检查 R0001 状态和地表水可用量。 | 每批只衰减工具 durability，不把 R0056 整件扣除；耐久到 0 后新批次不可执行；耕地改肥力/土壤水但不把 R0001 `arable_suitability` 当库存扣负；水按实际取用扣 `WaterNode`。 |
| **BM-ECO-6（C1）通用→具体 fallback 与子型约束** | 库存有 R0037 稻谷和 R0037 小麦（带 `subtype=wheat`）各 100 kg，另有 R0128 面粉。分别发：①通用谷物口粮需求；②小麦种子需求；③强制小麦子型的需求，库存小麦全部被锁住/不足时用稻谷替代。 | ①按 12 的显式允许列表成功选择，有确定性优先级和审计 trace；②只在有 `wheat + viable_seed=true` 的小麦 lot 时成功（未标记普通小麦/稻谷/面粉失败）；③缺少允许子型时失败，不以稻谷/面粉/未标记 lot 充数；没有隐式跨维度换算。 |
| **BM-ECO-7（C1）储藏、腐败与到期顺序** | 1000 g 干粮分别放密封干燥（T½=730 日=17,520 tick）与开放潮湿（T½=180 日=4,320 tick），各跑 90 日=2,160 tick 无取用；另放 100 g 鲜鱼（T½=1.5 日=36 tick）跑 5 日=120 tick；再放两份同时到期/不同到期的同物品 lot，检查消耗顺序。 | 两粮库余额均单调不增，密封余额>开放余额，开账−闭账=账上 reason=decay 的 loss；鱼余额≥0且大部分已计腐败；消耗按 `expires_tick` 先到期/先入先出、损耗不丢账；继续吃空库存被拒绝；24 tick 日界结算口径一致。 |
| **BM-ECO-8（C1）家户工时、口粮与短缺接口** | 2 成人+1 儿童，初始谷 10 kg、水充足；每 24 tick 劳动预算总 16 h（=16 tick 当量），候选任务小时合计 24 h，跑 10 日=240 tick；另跑一份不给粮只给水的对照（同一 seed）。 | 每日分配工时≤预算；口粮消耗≤库存，按成员生成 kcal/蛋白/水摄入并写当日 `NutritionIntake`；无粮对照中粮不为负，储备耗尽后日界产生 `NutritionShortfall` 并交给 09，09 返回其状态/`effect_profile` 后劳动/健康修正生效；无隐藏“自动存活”或未记账死亡。 |
| **BM-ECO-9（C1）再生与不可再生** | 孤立鱼池 `K=1000, B0=0.2K, r=0.5/年`，无捕捞跑 360 日=8,640 tick（按 §0.1 日步长 24 tick、`r_day=r_year/360`）；再做一次请求超量捕捞。另放 100 t 不可再生矿，一个游戏年（360 日）采 30 t，无再补给。 | 鱼池每日夹在 `[0,K]`，1 年后接近连续 logistic 解析值（在 24 tick 日步长容差内，由夹具固定容差）；超量捕捞被裁到 `B−B_floor` 或拒绝，绝不负；矿一年后=70 t、无自然增长；`r=0` 时任何年份都不反弹。 |
| **BM-ECO-10（C1）价格/交换与守恒** | 两户 A 只有 100 kg 谷物、B 只有 100 kg 鱼；都保留 20 kg 安全库存；168 tick 市场窗口按 `MarketPort.clear` 结算一次。另跑供给 S=0、需求>0 的价格更新，再跑正常成交。 | S>0 时正成交量且交易后双方库存≥0、各自总量不变、卖方预留已 commit/release；S=0 时无成交、下一窗口价按式上升且被 `p_max` 限制、无除零/NaN；正常成交在限价内且 C1 谷物当量记账平衡，成交 `event_id/txn_id` 可审计。 |
| **BM-ECO-11（C2，12 主验；03 只验消费）输出与 uncertain 隔离** | 由 12 `CompileRecipe` 编译全量 567 行审计，03 只读其结果并验上述 5–10 条 C1 白名单的跑通；断言 uncertain 的 10 条从不进入 executable route；检查无输出文本被当 item_id；逐条核对 T0018→R0122、T0277→内部熟料+最终 R0118、T0025/T0027→milestone、无映射 T0062 输出 blocked；运行 `has_direct_resource_inputs=false` 的 tech。 | 12 的编译审计通过：uncertain 配额/quarantine 正确；每个可执行 option 有 selector/role/qty/kind；未映射不静默丢弃/不生成库存；T0025/T0027 不直接产生 R0037/R0046 lot；零物料输入 tech 不凭“无投入”自动免费生效；03 不把原始文本/旧 Schema 当运行时字段。 |
| **BM-ECO-12（C3 profiling）随机可复现、轻量层不取期望** | 同一初始家户状态用同 seed 跑 5000 户（或 5000 重复）；另用不同 seed 跑一组；记录每户收成/成功次数与样本均值；以二项/泊松解析期望作离线对照（统计样本量不是 C1 规模门槛）。 | 同 seed 每户逐项完全一致，不同 seed 的个体结果有差异；样本均值落在解析期望的合理置信区间（例如 ±3 SE，写在脚本）；任一轻量家户结果不是常数均值；观察/加速不改变结果。本项仅 profiling/统计校验，不作 C1/C2 gate，也不承诺已测量的性能数字。 |

---

## 8. 关键默认与责任归属（按契约收敛，不再列未指派接口）

| 议题 | 03 默认/接口（已经可直接做夹具） | owner / 落点 |
|---|---|---|
| 混合/双口径单位 | 03 不自定单位；读取 12 `UnitRegistry` 的 canonical `unit_code` 和整数定点 q，例如 kg/g、L、MJ、head 只是校准参考。无显式换算不得相加 | 12 RecipeCompiler/Units 拥有单位与解析，契约 F.6；03 §1.6/§2.2 只读 |
| 目录缺少的派生食物 | 只有 12 把带来源的内部/派生项编译进 `ExecutableRecipe` 才能入账；不冒充 R0021 野味，不改原始 156 目录。C1 仅用已编译的粮/豆/鱼/薯/乳等，缺项路线为 `non_executable` 并登记原因 | 12/资源治理拥有解析和审批；是否扩目录是产品选择，不阻塞 03 C1 |
| 营养/健康字段与阈值 | §3.3 的 `NutritionIntake/NutritionShortfall` 字段、写入口和只读 `effect_profile`；能量/蛋白/水摄入与 09 交互，健康/死亡阈值不在 03 | 09 Health/Population 是 canonical owner；07 健康叙事只读 01/09 事件 |
| 地图/气候/流域/初始量 | 08 输出 `PlotState`、`StockPool`、`WaterNode`、季节/气候带和鱼/林/矿初始值；03 只按 §1.2–1.4 读并日结；无地图时 C1 使用 08 夹具的显式初值 | 08 Worldgen 拥有初值与气候/地块 Schema；13 给参数包 |
| 家户劳动与消费偏好 | 03 只做满足式工时/安全库存约束与库存赋值；04 给偏好排序/目标/可接受工作，不在 03 再抽偏好骰；实际动作随机用 §0.1 `eco.action` | 04 决策提供排序输入；01 定 `ActionStep.attempt_no`；03 执行并记账 |
| 地块/公共草场/林地权利 | 03 不建私有产权表；通过 05 的 `RightHolding` 读取 `right_id/object_kind/object_ref/right_kind/scope_layer/scope_place_ref/share_ppm/valid_from_tick/valid_to_tick/status/version` 与 owner/plot_tenures；无有效使用/管理权不得采集/放牧 | 05 组织制度拥有 `RightHolding` 语义；02 已有 `right_holdings/rights_transitions/claim_records` 表，03 只读 |
| 市场 numeraire/货币 | C1 以 R0037 谷物当量记账、每 168 tick 窗口出清，η=0.25、价上下限 0.1–10×、无币；C2 货币/银行/信用/长途贸易由 05 资产账与本账同事务 | 03 拥有 C1 本地市场（§3.4.4/§4.2）；05 拥有 C2 货币/财政/制度 |
| 税与公共储备 | C1 开关全关，03 不自定 `LevyPolicy/PublicReserve`；C2 由 05 给 schema，只通过 `InventoryPort`/只读库存与稀缺度接口；不额外发钱/物 | 05 政治/制度 owner；C2 才实现，C1 不因未实现阻塞 |
| 通用资源替代关系/子型 | 只用 12 编译出的显式 `substitution_group`/`subtype`/允许列表；无审核映射的路线 `non_executable`，不得跨维度偷换 | 12 RecipeCompiler/Units 拥有；03 验收用 BM-ECO-6 只读 | 
| 标签/工具/角色/配方与 06 版本 | `NormalizedRecipe` 是 12 `ExecutableRecipe` 的别名/只读投影；06 `RecipeVersion.recipe_version_id→compiled_recipe_id`，03 不自定 `Route/RequirementClause/OutputSpec/qty_per_batch`；`ProductionReceipt.recipe_version_id` 回指 06 | 12 编译与选择器语义；06 知识/发明/采用与版本包装；03 只读并执行/记账 |
| 配方技能/属性难度 | 03 不自定 d20、加值、DC 或成功档；需要检定时调用 10 `CheckResolver`，保存 receipt 并在产出/损耗上只用其返回 tier；健康/营养作确定产能修正 | 10 CheckResolver 公式与 ActionDef 参数；03 §0.1/§3.1 调用 |
| 生产/损耗/回补/市场记账 | 02 `resource_stocks/stock_ledger` 是唯一账本；03 `InventoryPosting` 1:1 ledger 行，`Transaction` 只是逻辑信封；Reservation、InventoryPort、MarketPort、ProductionReceipt 字段见 §3.4 | 02 库存表与写入；03 领域服务/01 tick 协调器；06 TrialRecord 只读引用 |
| 灾害/腐烂/再生/单产的校准 | §5 只是建议起点；13 确定参数包版本/范围，再用 C1 夹具试跑；未跑不声称通过 | 13 校准/参数包与 lead 审阅；本文数字不是实测 |
| 驯化演化 | C1 以管理 S3/简单受管家畜开局，`T0025/T0027` 只验里程碑不发库存；完整五轴 S0→S3 在 C2 | 06/08 资料与后续 C2 内容；不阻塞 C1 |

**Lead v1.0.1 收口**：00-H 已裁定——（1）数值默认、阈值和 C1/C2 情景目标是 13 的标定队列（C1 用已登记默认值）；（2）根资源目录保持 156 项，C2 是否排期完整五轴驯化、化工、货币、税等属后版本范围，C1 不要求；（3）跨文档联动的模块 owner 按 00-F 与 10 的统一接口，03 只实现其生产/生态子账。03 没有待 lead 的接口选择，不得据此在 C1 暂停守恒/时基实现。

### 跨文档联动（lead 核对；03 已定义字段但不能替其他文修改）

- **02 状态/数据模型**：`resource_stocks`/`stock_ledger`/`right_holdings` 已有；需 02 的库存服务落地 §3.4.1 的 `InventoryReservation`/`InventoryPort.reserve/commit/release`，在 `stock_ledger.reason` 白名单接受 03 的 `produce/consume/transfer_in/transfer_out/waste/decay/regen/natural_mortality/adjust` 与损耗 rule；保留 `event_id/tx_id` 必填。`Transaction` 不另建表，`InventoryPosting` 是 ledger 行的 03 投影/同义字段。
- **04 选择/预算**：04 返回家户偏好排序/目标/工作时间预算；03 只把排序送进 §3.3/§4.2，不另抽偏好，04 的随机走唯一 R（不新增 03 domain）。
- **05 权利/制度**：03 只读 `RightHolding`（`valid_from_tick/valid_to_tick/status`），C1 的税/公共储备/货币关；C2 的 05 需从其 schema 提供 `LevyPolicy/PublicReserve` 与货币/资产接口，03 不代造。
- **06 知识/版本/试制**：`RecipeVersion.recipe_version_id→compiled_recipe_id`；06 的 `TrialRecord` 引用 `production_receipt_id/inventory_txn_id/posting_ids[]/event_id`（§3.4.5），不篡改 posting；时序主表由 06 的跨流表收口。
- **07 事件/声誉**：03 的交易/损耗/灾害/生产回执走 01 标准 `event_id`；07 消费事件并写 `ReputationSignal`，03 不写关系/声誉；健康/伤病叙事只读 01/09 与 `NutritionShortfall`。需要 07 登记事件类型/证据字段但无需 03 增加重复事件。
- **08 世界生成**：需提供 §1.2–1.4 的 `PlotState/StockPool/WaterNode` 初值与季节/气候参数，C1 夹具用显式值；`right_holdings` 的对象 ID 由 05/02 对齐。
- **09 健康/人口**：需接收 §3.3 的 `NutritionIntake/NutritionShortfall` 字段，回给 03 当前状态/`effect_profile`；`energy_reserve_ticks/protein_deficit_ticks` 是 09 状态投影，03 只是随事件带快照。09 若改字段名，须同步本表与测试。
- **10 ActionDef/CheckResolver**：ActionDef 提供 `duration_ticks`、`attempt_no`、需要的检定与工时；03 在需要时调用 `CheckResolver`，只消费其 tier/receipt；10 不重新抽 03 的生产 `yield/loss`，03 不重算 d20/DC。
- **12 RecipeCompiler/Units**：`ExecutableRecipe`/`UnitRegistry`/5–10 条 MVP 白名单与审计归 12；03 的 `NormalizedRecipe` 只是别名/只读，不自定义冲突字段；C1 只依赖 T0018/T0065（可选 T0061），C2 例 T0277/T0383 不阻塞 C1。

### 给 lead 的最小合入清单

1. 接受“**原始 inputs/outputs 不是运行时数据；先由 12 编译**”作为资源接入总原则；MVP 可执行路线默认 5–10 条由 12 登记，03 C1 仅依赖 T0018/T0065/可选 T0061；T0025/T0027 是里程碑不是可执行路线。
2. 在 12 落地 `ExecutableRecipe`/`UnitRegistry`，在 02 落地 `resource_stocks/stock_ledger` + `InventoryReservation/InventoryPort`；先跑 C1 的 BM-ECO-1/2/5；不再建 `RuntimeItemSpec` 第二套单位表/双分录自造账。
3. 08 输出 `PlotState/StockPool/WaterNode` 初值；09 接 `NutritionIntake/NutritionShortfall`/`effect_profile`；05 `RightHolding` 可直接读取；10 `CheckResolver`；06 `TrialRecord` 引用 03 `ProductionReceipt`（§3.4.5）；C1 所有制度开关关闭。
4. 按 §6 建立 **C1 `ECO-MVP-0` 子系统夹具**（10–30 户、1–3 地块、168 tick 市场），并与契约 E 的 **Integrated MVP-0**（1 河谷/3 聚落/5,000 轻量/≤64 细算/8 年/10–20 ActionDefs）分开报；C3 的 10k 户×100 年仅 profiling，不作验收承诺。
5. 按 §7 的 12 条基准分级跑：C1 门槛为 1/2/3/5/6/7/8/9/10，C2 为 4/11（12 主验），C3 为 12 统计/压力；先定种/固定天气/固定参数包，再调“好玩”的数值。不得把建议值、未跑基准或期望值写成已通过/已实现的测试数字。

Closed review issues（03 范围）：#1、#2、#3、#9、#11、#12；#13 的 03 入账/凭据字段已给出，其余跨流收口由 06/07 与 lead 追踪。
