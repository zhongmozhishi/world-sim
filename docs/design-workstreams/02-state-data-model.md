# 02 · 运行状态数据模型

> **集成修订 v1.0（2026-12-23）**：按 [00-integration-contract.md](00-integration-contract.md) 的 C（全员状态与量纲）与 F（接口归属与修补）重写本文件，取代 v0.2 提案。与旧稿不兼容之处直接以本版为准，旧稿只当作废记录。
>
> **Closed review issues: #1, #3, #5, #6, #8, #11, #15, #16**
>
> - #1/#15：以 `TimeUnit` 整数 tick 契约收口时基，持久层无浮点时间、无 365。
> - #5：所有活着的人（含轻量）权威保存 `attributes_u8[24]`、`emotion_pack_u16[12]`、`emotion_last_tick`、稀疏 `skills`；细算只是附加层。
> - #6：关系权威改为 07 的 `ties`（Tie 精确形状）；声誉只保留 07 的派生投影（`reputation_proj_q`）；旧 `relationships`/`reputation_q`/`fame`/`prestige`/`notoriety` 字段删除。
> - #8：增加 `right_holdings`、`rights_transitions`、`claim_records`；`plot_tenures.role_kind='use_right'` 迁到 `right_holdings(right_kind='use')`；`resource_stocks` 补 05 所需生态/流量字段。
> - #11：本文只引用 `CheckResolver`（归新 10），不定义其公式、DC、结果档位或技能加值。
> - #16：物件目录已落盘，删除“尚未产出/为空”；按 `data/objects/*.jsonl` 实际字段重写 `ObjectDef` 绑定与 BM-DATA-8，旧 `f/n/m/r/pr/par` 别名全部废止。
> - #3：全部 BM 标 C0/C1/C2/C3，与契约 E 冻结的 Integrated MVP-0（= C1）对齐；本文不新增另一个 MVP。

**适用范围**：`world-sim/world-state` 的规范持久状态、序列化、快照/迁移、轻量/细算（LOD）表示、引用完整性约束与验收基准。**不定义**：规则公式与参数（01/03/04/05/06/07/08/09/10/11/12/13 各自所有）、检定的技能加值或 DC（10）、编译后的配方数值（12）、UI 文本（11）。

**谁说了算（单一权威，本文不复制成第二份规则）**

| 主题 | 权威 | 本文只做什么 |
|---|---|---|
| 整数时基、唯一随机服务、全员状态与量纲、接口归属 | 00（A/B/C/E/F） | 落成字段、类型与不变量 |
| 时基、调度、命令/tick 事务、checkpoint | 01 | 提供表与引用 |
| 生态存量/流量、配方产出、资源命名 | 03 | 存 `resource_stocks` 等字段，读 03 语义 |
| 24 属性/12 情绪的数值演化与衰减 | 04 | 保存权威 `q` 容器；细算层放 04 子账 |
| 组织、产权、法令、权利、纠纷 | 05 | 存 `right_holdings` 等表；完整 owner 只在单槽 |
| 技能/知识/蓝图/配方创新 | 06 | 存 `knowledge`/`blueprints`/`book_copies`/`skills` 形状 |
| Tie、声誉、传播 | 07 | 存 `ties`；`reputation_proj_q` 只是派生缓存 |
| 世界生成、健康、检定、LLM、单位登记 | 08 / 09 / **10 CheckResolver** / 11 / 12 / 13 | 只引用 ID/引用，不定义规则 |

**本文硬口径（与 00 契约逐条对应，读到后面都按此解释）**

1. **全员状态在 `persons` 行里，不看 LOD**：`lod` 只决定预取/展示/文本与全关系展开，不决定属性、情绪、技能是否存在。轻量人也有完整的 24 属性、12 情绪、`emotion_last_tick`、稀疏技能。
2. **唯一情绪刻度是整数 `q∈[0,10000]`**：04 内部用 `e=q/10000`，UI 的 0–100 只是 `q/100` 显示。写回 `q'=round_half_up(clip(e,0,1)*10000)`；显示层不得回写。
3. **关系权威是 07 的 `Tie`**，表名 `ties`（删旧 `relationships`，不保留同名只读投影，避免两种写入）。非人际关系不进 `ties`。
4. **声誉权威在 07**，02 只有派生投影 `reputation_proj_q`；`unknown` 不是 0。
5. **产权在 05**；完整 owner 只在 `ObjectInstance.owner_ref` / `ResourceStock.owner_ref` / `plot_tenures(role_kind='owner')` 的单槽；`right_holdings` 只装限定权，不是第二 owner。
6. **只有一个随机服务**：`R(...)`（01 §4 / 契约 B）。02 不存共享 RNG 状态，不存“下一掷”的连续流；派生用的 `origin_key` 只许产先天基线，不许产动态情绪。
7. **CheckResolver 是 10 的唯一入口**：本文所有提到“检定”的地方都只写“调用 10 的 CheckResolver”，不写其 `d20+…`、`DC` 阶梯或成功/失败档位。
8. **所有 BM 分级**：C0 = 契约 E 的内核最小集；C1 = Integrated MVP-0 合格线（唯一可称 MVP）；C2 = 完整系统、C1 后阶段；C3 = 压测/性能/校准目标，不是 C1 门槛。

---

## 1. 两层分离：静态目录 vs. 运行状态

| 层 | 装什么 | 在哪、怎么变 |
|---|---|---|
| A 知识目录 | 技术节点、技能定义、书/知识条目、别名 | `data/knowledge/*`；带版本与 digest，只读装载；由 06 的解释器使用 |
| B 资源目录 | 资源实体 `R0001…` 等、单位、投入候选 | `data/resources/*`；新 12 做 `unit_code` 登记与编译；只读 |
| C 物件目录 | 物件定义 `O0001–O0260`、物件配方 `R0001–R0260`、工艺 `P0001–P0260`、技术链接、候选缺口 | **真实存在**：`data/objects/objects.jsonl`、`object_recipes.jsonl`、`craft_processes.jsonl`、`object_tech_links.jsonl`、`tech_entity_coverage.jsonl`、`material_resource_candidates.jsonl`、`catalog_meta.json`（schema_version 0.2）。只读装载，绑定见 §4.7、§4.7.1、§7.3 |
| D 规则与参数 | 04 情绪参数、05 法条/阈值、03 生态参数、10 检定表、11 提示模板、13 校准登记 | 各自文档 + `rule_binding` 摘要；状态文件**不复制注释性规则** |
| E 运行状态 | 本文件 §2–§6 的 `tables`、journal、索引/缓存 | 只在 world-state 的规范 JSON / 快照 / 事件日志中，随 tick 事务变化 |

> 目录不是“设计代码片段集合”。任何运行状态引用目录实体都用**规范 id**（typed ref + 对应 `*_ids` 字段），目录只读；目录升版走 §7.3 迁移，绝不就地改运行记录。

---

## 2. `WorldState` 顶层

```text
WorldState {
  state_schema_version: "1.0.0"
  world_id: "W000001"
  seed: string
  ruleset_hash: string                 // 01/04/... 规则内容 + 参数摘要；不含目录与 LLM 产物
  next_tick: int64                     // 下一个未结算 tick；世界已结算到 next_tick-1
  catalog_binding: {
    knowledge:  {version, digest}
    resources:  {version, digest}
    objects:    {catalog:"data/objects/objects.jsonl", schema_version:"0.2", digest:"sha256:<fixture-pin>"}
    units:      {version, digest}      // 新 12 的 UnitRegistry 登记
    event_cards:{version, digest}      // 07 事件卡目录（C1 可空但字段在）
  }
  rule_binding: {
    ordering: {attributes: string, skills_digest: string, emotions: string}
    mechanics: {config_digest: string, check_resolver: "workstream-10", ...}
  }
  id_allocator: {prefix -> next_serial:int}
  journal: {next_seq:int, head_event_id: Ref|null, tick_log_head: Ref|null, command_log_head: Ref|null}
  tables: {
    // 人/家/组织
    persons, person_details, households, organizations, settlements, plots, plot_tenures,
    // 产权（05）
    right_holdings, rights_transitions, claim_records,
    // 物与生态（03/05）
    object_instances, resource_stocks, stock_ledger,
    // 知识与传播（06/07）
    knowledge, blueprints, book_copies, memories, reputation_proj_q,
    // 关系、角色与健康（07/05/09；健康表 §4.19–§4.23）
    ties, role_assignments, statuses, person_health, pregnancies, birth_records, health_events,
    // 04 细算子账（附加层）
    emotions, affect_updates, appraisal_records,
    // 01 控制面与日志
    plans, action_steps, scheduled_events, events, tick_log, command_log,
    // 其他模块子账（03 畜群、05 纠纷/法令、07 印象/报告等）挂在其权威模块名下
    ...
  }
  indexes_caches: {...}                // 见 §5.3；全部派生、可重建、可丢弃
}
```

**顶层约定**

- `state_schema_version` 是状态格式版本（本版 `"1.0.0"`）；目录各自 `version/schema_version` 独立，不混用。旧 `0.2.0` 快照按 §7.3 迁移后才是本版。
- `next_tick`：下一个待结算 tick。`tick < next_tick` 已结算，`tick ≥ next_tick` 是 01 的未来事件桶；`tick` 一律 int64，不允许浮点。`next_tick == 1001` 表示已结算到 tick 1000。
- `ruleset_hash` 只绑定规则与参数；目录 `digest` 在 `catalog_binding`；LLM 文本、缓存、时间戳、观察者显示不影响它。`rule_binding` 里 `check_resolver` 只是指针 `"workstream-10"`（模块存在性由装载检查，不在本文件复制其内容）。
- `journal` 只追加。`events` 按 `seq` 连续、`event_id` 永不复用；`tick_log`/`command_log` 各自有序。
- `tables` 中 01 的 `plans/action_steps/scheduled_events/events/tick_log/command_log`、03 的畜群/井/库存子账、04 的细算 `emotions/affect_updates/appraisal_records`、05 的组织/法令/纠纷、06 的 blueprint/learning、07 的印象/报告/传播队列，**行的权威 schema 由各自 owner 定**；本文只固定它们与核心表的引用边界和读取口径。其他 owner 的表不得再定义本文已定的 `persons.attributes_u8`、`ties`、`reputation_proj_q`、`right_holdings` 的同名字段。09 的 `person_health/pregnancies/birth_records/health_events/statuses` 字段已在 §4.19–§4.23 登记，行内容与词条语义（含 canonical `status_def_id`、severity 子档、`effect_profile`）归 09；02 持表与引用边界，不另存一套词条。
- `indexes_caches`（§5.3）是可丢弃缓存；规范哈希、快照比较、迁移都不得包含它们。`unresolved_refs` 字段删除：未知引用是校验错误，不是合法运行状态。

### 2.1 与各工作流对象的映射（只列接口，不重定义对方）

| 对方对象 | 02 落点 | 口径 |
|---|---|---|
| 03 `InventoryLot` | `resource_stocks`（`stock_class='inventory_lot'`） | 人/户/组织所有的一批可数库存；带 `owner_ref`、`location_ref` |
| 03 `StockPool` | `resource_stocks`（`stock_class='ecological_pool'`） | `standing_stock_q↔qty_base`、`carrying_capacity_q↔K`、`stock_floor_q↔floor`、`regen_rate↔r_year`（整数/游戏年）、`ecological_state↔state`、`depletion_state` 为 03 的耗竭档；同一池不是任何人的私有库存，所有权由 `owner_ref`/限权表达。存量/流量语义以 03 为准，本表只给字段 |
| 03 `PlotState`、`Asset`、`Herd` 等 | `plots.plot_state`（JSON 子对象）、`object_instances`、03 畜群子账 | 地块的土壤/植被/池引用放 `plot_state`；畜群/个体不进 `object_instances`，除非目录有对应 `O####` |
| 04 `AffectUpdate`、细算 `emotions` 行 | 04 子账 `affect_updates`/`emotions` | 细算行是附加层；与人 `emotion_pack_u16` 同 tick 同事务一致（§4.1、§4.11） |
| 04/07 记忆与印象 | `memories` + 07 印象/报告子账 | `reputation_proj_q` 只能由 07 重算/覆盖（§4.14） |
| 07 `Tie` | `ties` | 唯一权威写入点；无 `relationships` 表 |
| 05 `RightHolding` 等 | `right_holdings`/`rights_transitions`/`claim_records` | 逐字段见 §4.15–§4.17；字段名与 05 同步 |
| 05 完整所有权 | `ObjectInstance.owner_ref` / `ResourceStock.owner_ref` / `plot_tenures(owner)` | 单槽；不做第二 owner |
| 01 `ScheduledEvent`、计划、控制状态 | `tables.plans/action_steps/scheduled_events` | 见 01；02 只留引用 |

### 2.2 随机与 LOD 的不变量

- 所有随机（事件、抽样、尝试、抽样观察）都经唯一 `R(...)`（01 §4 / 契约 B 的 SHA-256 域分离式）；**同一输入确定性重放**。02 不存共享 RNG 游标，不存调用序流。
- 期望值、概率均值、上界估计只能做离线校验/展示；**规范结算逐行动者/逐单位抽样**。聚合展示不得回写为事实；观察者放大某人的细节不改变任何骰子。
- LOD 只影响：细算预取、全关系展开、文本生成缓存、UI 展示。它不改变 `attributes_u8`、`emotion_pack_u16`、`emotion_last_tick`、`skills`、`ties`、库存或权利。
- `persons.lod` 的升格/降格协议见 §4.1.1；细算层不得拥有第二份“真实属性/真实情绪”。

---

## 3. 标识、引用与生命周期

### 3.1 目录与运行时 id

- 资产 id 的前缀与段位固定为：运行时 `P`（人）/`HH`（户）/`SET`（聚落）/`PLOT`（地块）/`TEN`（地块保有权）/`OBJ`（物件实例）/`STK`（库存批次）/`ORG`（组织）/`KNW`/`BP`/`ROLE`/`STAT`/`MEM`/`EVT`/`LED`/`MPOP`，均“前缀 + 6 位十进制序号”从 1 起（`P000001`、`HH000001`、`TEN000001`、`OBJ000001`、`STK000001`）。
- 目录 id：技术 `T####`、资源 `R####`、物件定义 `O####`、物件配方 `R####`（配方命名空间独立于资源）、工艺 `P####`（工艺命名空间独立于运行时 person 的 `P000001`：读 `process_id` 字段时绝不当人）、技能/知识 id 由 06 定（`skills.json` 实际 id，例如 `F05`、`C01`、`L06`）。**不同命名空间的同形前缀不得互相当引用**；所有跨表引用用 typed ref（`{kind,id}`）或带正确 `*_id` 字段名。
- 目录 id **只读**；运行时 id 单调不回收。`id_allocator[prefix]=next_serial` 只能增；删除/死亡/消耗/解体后不复用。`right_holdings`/`rights_transitions`/`claim_records` 用 `RGT`/`RTR`/`CLM` 前缀（`RGT000001` 等）；`ties` 无独立行 id，主键是 `(source, target)`。

### 3.2 typed refs（规范形状）

```text
Ref   = {kind: "person"|"household"|"organization"|"plot"|"object_instance"|"resource_stock"|"settlement"|
               "right_holding"|"rights_transition"|"claim_record"|"tie"|"knowledge"|"blueprint"|"book_copy"|
               "event"|"memory"|"status"|"role_assignment"|"legal_order"|"polity"|"other",
         id: string}
owner_ref      : Ref|null       // 完整所有权，单槽；null 仅表示无主自然存量/未归属
holder_ref     : Ref            // 持有者/持有人：person|household|organization（限权、保管、库存占用）
location_ref   : Ref            // plot|object_instance|person（人在某处）
subject_ref    : Ref            // 被描述者；按表定义
```
- 引用必须类型匹配；`kind` 错（如把技能 id 当技术 id）是校验错误。`owner_ref` 只接 `person|household|organization`，`location_ref` 只接 `plot|object_instance`；不可把 `owner_ref` 写成字符串做模糊匹配。
- 相等性按 `(kind,id)` 全等；同 id 跨 kind 不存在同物。

### 3.3 通用生命周期

- 多数表行有 `created_tick:int64`、`updated_tick:int64`；可变注释/展示可多 `revision:int≥1`（CAS 用 where revision=旧值）。
- `lifecycle` 形状 `{state:string, started_tick:int64, ended_tick?:int64, end_reason?:string}`；区间半开 `[started_tick, ended_tick)`。角色/任职/活跃状态可结束留历史；`persons`/`households`/`organizations` 的 `lifecycle.state` 取值由各自表定。
- 不物理删除历史行：结束/失效走状态与 `ended_tick`（`right_holdings` 是 `status='extinguished'`）。不可变的目录/BU件用 `revision_of` 指旧版，不就地改旧版。
- `ties` 不设 ended 行：关系用 `last_update_tick`、`revision` 单调更新；`types` 可为空但行保留（07 定语义）。`reputation_proj_q` 可丢弃重建，不作历史证据。

### 3.4 不再有 `UNK_*` / 未知目录占位

v1.0 起校验严格：`OBJECT_DEF` 引用必须命中 `objects.jsonl` 的真实 `id`；`process_ids`/`recipe_ids` 同理。没有 `unresolved_refs`，没有 `UNK_OBJ_PIG`、`UNK_OBJ_TROUGH`、`UNK_<KIND>_<SLUG>` 之类的合法占位。目录缺口由 12 的 `unresolved` 候选登记与 06/12 的缺口清单记录（不冒充已链接），运行状态引用不到就不落该引用（见 §4.7 生物体口径与 §10）。

---

## 4. 字段表（规范形状）

> 记号：`?` = 可缺省；`[]` = 数组；`int`/`uint`/`int64` 均为整数；q 为定点整数。所有 `*_tick` 为 `TimeUnit=int64`。类型串 `"person"` 等是 typed ref 的 kind，不是字段名重写。

### 4.0 `TimeUnit` 契约（新增，关闭 #1/#15）

- **`TimeUnit = int64 tick`**。`1 tick = 1 游戏小时`；`1 日 = 24 tick`；`1 月 = 30 日 = 720 tick`；`1 季 = 90 日 = 2160 tick`；`1 年 = 12 月 = 360 日 = 8640 tick`。**没有 365 日年、没有浮点 tick、没有秒字段**（游戏内“秒”只可是 UI 的派生显示）。
- 所有持久化时间、到期、冷却、租约、妊娠/病程、税期、评估间隔、接触时间、有效期都是 `int64 tick`，字段名一律 `*_tick`（例：`birth_tick`、`emotion_last_tick`、`last_contact_tick`、`valid_from_tick`、`valid_to_tick`、`emotion_last_tick`）。**删去可空浮点时间**：必填的时点不可空；可空只能是语义上真正可选（如 `valid_to_tick?` 缺失=无固定到期），不得用 `null` 逃避赋值。
- 正值时长从人类单位读入：`days_to_ticks(d) = ceil(d*24)`，`months_to_ticks(m)=m*720`，`years_to_ticks(y)=y*8640`；其它非整数换算（概率/年率）保持整数分子分母并写出舍入规则（记在 `rule_binding`/13 登记）。
- 日历显示（派生，不落库）：对 `t≥0`，`year=floor(t/8640)+1`、`month=floor((t%8640)/720)+1`、`day=floor((t%720)/24)+1`、`hour=t%24`；tick 0 是历元起点（第 1 年 1 月 1 日 0 时），历史出生等可负 tick。显示可写“第 X 年 M 月 D 日 H 时”，不得再存“日数”字段。
- **禁止**：`tick: float`、`*_tick: null` 的必填字段、`days`/`hours`/`years` 作为规范时长列、“年率除以 365”、“日率按 24 tick 外再乘 365”。03 的年率→日率必须 `/360`，其 `dt` 是派生显示；结算积分用整数 tick 差（`ΔT` 小时）。04 的 `t=T/24` 仅派生浮点日，不得写回；04 半衰期以日表述时先 `×24` 转 tick。05 季税=2160、月结=720、年结=8640；合法性月结每 720 tick 或事件驱动。06 日增量在 `T%24==0` 的日界、月槽每 720 tick；07 半衰期/延迟全 tick；遗留 `t+1` 一律写成 `+1 tick` 或明确整数 tick 增量。

### 4.1 `persons`（全员权威；`lod` 不是数据有无的分界）

```text
Person {
  person_id: "P000001"          // PK
  display_name: string
  sex: "female"|"male"|"intersex"|"unknown"
  birth_tick: int64             // 可为负（历元前出生）
  lifecycle: {state:"alive"|"dead"|"missing"|"departed", started_tick:int64, ended_tick?:int64, end_reason?:string}
  lod: "light"|"detailed"
  primary_household_id: Ref|null // → households
  current_plot_id: Ref          // → plots
  // —— 全员权威（含所有轻量人）——
  attributes_u8: uint8[24]      // 固定顺序 24 项，每项 3..18；见下顺序表
  skills: { [skill_id:string]: {grade:uint8 0..100, xp:uint32≥0} }   // 稀疏；缺项=未习得=grade 0,xp 0；不批量存零值
  emotion_pack_u16: uint16[12]  // 固定顺序 喜,怒,哀,惧,爱,恶,惊,羞,愧,傲,妒,焦虑；每项 0..10000（q 刻度）
  emotion_last_tick: int64      // 这 12 个 q 的最后衰减/更新时刻；初始=出生 tick
  // —— 声誉（仅派生缓存引用，无标量权威）——
  reputation_proj_refs?: {scope_key:string, audience_key:string}[]  // 0..2 条最常用聚合投影的键，可空/可丢
  last_detail_archive_tick?: int64
  created_tick: int64
  updated_tick: int64
}
```
- **24 属性固定顺序**（`attributes_u8[i]` 的下标即此表，不存名字）：
  `0 STR, 1 CON, 2 DEX, 3 END, 4 IMM, 5 FER, 6 APP, 7 SEN, 8 INT, 9 MEM, 10 WIS, 11 FOC, 12 CRE, 13 LRN, 14 CHA, 15 ORAT, 16 EMP, 17 AGG, 18 RISK, 19 IND, 20 SEL, 21 REC, 22 NER, 23 OPN`。
  每项 `uint8`，**合法范围 3..18**，越界拒收（不是 clamp 后静默接受）。缺省初值由 08/04 的先天生成给出；本表只定容器。属性不因 LOD 改变。
- **情绪**：`emotion_pack_u16[12]` 顺序与 04 §2.3 表一致：`0 喜,1 怒,2 哀,3 惧,4 爱,5 恶,6 惊,7 羞,8 愧,9 傲,10 妒,11 焦虑`。取值 `q∈[0,10000]` 整数。**它是 04 情绪状态在 02 的权威容器**，不是“轻量近似”也不是“细算的投影”；`emotion_last_tick` 是这组 q 的最后更新时间，04 只用 `T` 的 tick 差做衰减（`Δtick` 整数）。任何对情绪的写入先在同一 tick 计算 `e`，再 `q'=round_half_up(clip(e,0,1)*10000)` 写入数组，并同事务更新 04 细算 `emotions` 行；二者不一致则事务拒绝。轻量人的写回同样经 04 规则与 `R(...)`，不得只在“升级后”才算情绪。
- **`round_half_up` 精确含义**：对非负 x，`floor(x+0.5)`（= 0.5 向上进到更大整数）；q 再 `clip(...,0,10000)`。`e` 是 04 算出的 `[0,1]` 双精度内部量，只在最后写 q 时舍入一次；不得先把 q/100 得到 51.2 再写回，也不得把 `q/100` 的 1 位小数存储。量化误差 `±0.00005` 的 `e`（每 1 q = 0.0001 强度）。显示一律 `q/100`（可显示 1–2 位小数），只读派生，不参与比较/相等断言/写回。例：`q=5123 → e=0.5123 → 显示 51.23`；`e=0.51235 → q'=round_half_up(5123.5)=5124`。
- **`skills`**：`skill_id` 是 06 目录的规范 id（示例 `F05`；全部以 `data/knowledge/skills.json` 与 06 为准）；值为 `{grade:uint8 0..100, xp:uint32}`。稀疏：未出现的技能≡`grade 0,xp 0`，不存零项；被降为 0 的项可删可留（归一化时删零以节省空间；语义相同）。同一技能只能一项。grade/xp 是运行时进度；目录版本换序不改变它们的归属（§7.3 按 skill_id 迁移）。
- **`lod='light'` 的人也有上述全部字段**；`person_details` 只放附加的细算资料（§4.1.1 表）。禁止写“轻量只有最小字段/情绪属性在账本外”。存储优化只能用列式/稀疏编码表达这些字段，不得删字段或降为 0。
- `reputation_proj_refs` 只是可选缓存键（最多 2 条），丢/缺/空都是 unknown；不允许在这里放任何数值声誉字段。旧 `reputation_q`、`fame/prestige/notoriety` 独立字段全部删除；见 §4.14。

#### 4.1.1 `person_details`（细算附加层，不是属性/情绪/技能的第二份权威）

```text
PersonDetails {              // PK person_id；仅 lod='detailed' 必有，但可有预热缓存
  person_id: Ref
  goals: Ref[]               // 04 目标结构，owner 04
  active_plan_ref?: Ref
  recent_action_refs: Ref[]
  recent_appraisal_refs: Ref[]
  last_promoted_tick?: int64
  last_demoted_tick?: int64
  text_cache_refs?: string[] // 派生文本，可丢；不是事实
  detail_state_ref?: string  // 04 细算子账句柄
}
```
**升格（light→detailed）**：只**新增**细算附加行/展开全关系与文本缓存，复制既有权威 `attributes_u8`/`skills`/`emotion_pack_u16`/`emotion_last_tick`；不得重掷属性、不得从分布重采样情绪、不得用期望值填。若 04 需要细算 `emotions` 初值，就从当前 `q` 展开同一刻度，标记升格初始化、不改变 q；`emotion_last_tick` 不变。**降格（detailed→light）**：把细算层对权威值的最新写回先按 04 同 tick 完成，然后可丢弃细算缓存；保留 `last_detail_archive_tick` 以便重升格恢复同一细档（可缓存但可重算）；**不删**权威 attributes/skills/emotion_pack/last_tick。两次升格不产生第二套情绪/属性；重复升转前后逐字段相等（除 lod/审计 tick），且不消耗随机数。

#### 4.1.2 其他健康/遗传子账（04/09 权威）

- 遗传易感等先天隐因子由 09/04 子账（如 `genetics`）存，**只产先天基线/隐因子**，不得由 `origin_key` 产动态情绪。
- 疾病/伤/营养状态存 `statuses`（§4.19），不是 `persons` 的平铺字段；量表/参数按 09/10。

### 4.2 `households`

```text
Household {
  household_id: "HH000001"    // PK
  display_name: string
  lifecycle: {state:"active"|"dissolved", started_tick:int64, ended_tick?:int64, end_reason?:string}
  primary_residence_plot_id: Ref|null   // → plots；流动/无定所可空
  created_tick: int64
  updated_tick: int64
}
```
- 户籍成员以 `persons.primary_household_id` 为准；**不设** `Household.members[]` 的权威数组（避免双写）。成员变更以 person 字段 CAS + 01 事件为准。
- 户可持 `resource_stocks`/`object_instances` 的 `owner_ref`，可占 `right_holdings` 的 `holder_ref`；与成员个人所有分开。家庭/住居的亲属关系在 `ties` 与 07/09 正式记录，不在 `households` 里塞关系数组。

### 4.3 `organizations`

```text
Organization {
  organization_id: "ORG000001"  // PK
  kind: string                  // 05 的 org kind：clan|workshop_firm|guild|academy|temple|government 等，完整枚举与成立条件以 05 为准
  display_name: string
  lifecycle: {state:"active"|"dissolved"|"merged"|"split", started_tick:int64, ended_tick?:int64, end_reason?:string}
  seat_plot_id: Ref|null        // → plots
  charter_ref?: Ref             // 05 的章程/法令
  rules_ref?: string            // 05 规则引用（不是把全文复制进状态）
  created_tick: int64
  updated_tick: int64
  revision: int
}
```
- 组织内部职务/成员/资产份额/法令由 05 的子表定义并引用本行；02 不把它们塞进 `Organization`：成员身份走 `role_assignments` 或 05 成员表，组织资产走 `owner_ref=organization`，限权走 `holder_ref`。C1 只需 data schema + 一条最小法例/纠纷（契约 E），不要求装载全部六类组织。

### 4.4 `settlements`

```text
Settlement {
  settlement_id: "SET000001"    // PK
  display_name: string
  lifecycle: {state:"active"|"abandoned"|"merged", started_tick:int64, ended_tick?:int64, end_reason?:string}
  center_plot_id: Ref|null      // → plots
  polity_ref?: Ref              // → 01/05 的 polity；没有则缺省
  plot_ids?: Ref[]              // 可选派生缓存；权威集合是 plots.settlement_id == 本行
  created_tick: int64
  updated_tick: int64
}
```
- 聚落↔地块的权威关系在 `plots.settlement_id`（每 plot 一个 primary settlement；07 的亲缘/政治层另论）。`plot_ids[]` 若存必须可重算，不参与规范哈希。

### 4.5 `plots` 与 `plot_tenures`

```text
Plot {
  plot_id: "PLOT000001"         // PK
  settlement_id: Ref            // → settlements
  geometry_ref: string          // 08 的网格/边界句柄
  area: {amount:int≥0, unit_code:string}
  plot_state: object            // 03/08 的 PlotState（土壤、植被、水源、pool_stock_refs 等）；对外的权威子账在 03
  created_tick: int64
  updated_tick: int64
}

PlotTenure {
  tenure_id: "TEN000001"        // PK
  plot_id: Ref
  holder_ref: Ref               // person|household|organization（各角色的相对主体）
  role_kind: "owner"|"steward"|"tenant"|"claim"|"tax_jurisdiction"
  started_tick: int64
  ended_tick?: int64            // 缺失=仍在生效；区间 [started, ended)
  source_event_id: Ref
  created_tick: int64
  updated_tick: int64
}
```
- **`role_kind` 最终集合就是上表 5 个值；`use_right` 已删除。** 地块的用益/通行/取水/采集等使用权一律走 `right_holdings`：`object_kind='plot'`、`object_ref=该 plot`、`right_kind='use'`，或更具体的层/份额字段；见 §4.15。任何地块使用权都不许再写回 `plot_tenures.role_kind`。
- **单槽**：同一 plot、同一 tick 生效的 `role_kind='owner'` 行至多 1 行；`owner` 的变更走 05 的完整槽转移事务，旧行写 `ended_tick`、新行插入，不得出现两个 active owner。`steward/tenant/claim/tax_jurisdiction` 保留为**地块专用关系**，可叠加、可多条（按 05 的排他规则）；它们不产生第二 owner，也不等于 `right_holdings`。`tax_jurisdiction` 的 holder 通常是 05 的政权/组织，按 typed ref 判定。
- `claim`（在地块上的争议主张）与 `claim_records`（05 的一般 claim 文书）不是同表；前者是地块专用关系，后者见 §4.17。二者都不改写 owner 直到有效转移。
- 不动产（房屋等）若登记为 `object_instance` 且位置在 plot：所有权仍在 `object_instances.owner_ref`；地块的 owner 不等于其上所有物件自动拥有（08/05 的附着规则另管）。`plot_tenures` 不复制物件归属。

### 4.6 `resource_stocks` 与 `stock_ledger`

```text
ResourceStock {
  stock_id: "STK000001"          // PK
  resource_id: string            // → data/resources 的规范资源 id（如 R0044）
  quantity: {amount:int≥0, unit_code:string}
  owner_ref: Ref|null            // 完整槽。null=无主自然存量/未归属；不得同时用另一种结构表达同一 pool 的 owner
  location_ref: Ref              // plot|object_instance
  quality_q: uint16|null         // 0..10000 q；null=未评估，不是 0
  state: "available"|"reserved"|"in_transit"
  provenance: {event_id: Ref|null, parent_stock_ids: Ref[]}
  stock_class: "inventory_lot"|"ecological_pool"   // 新增；默认 "inventory_lot"；决定下面生态列是否适用
  // —— ecological_pool 专用扩展（05 BM-LAW-4/5/12 读取；inventory_lot 必须全为 null）——
  standing_stock_q: int|null            // ≥0；生态池现存总量，同一 unit_code；必与 quantity.amount 相等（双列一致性校验）
  carrying_capacity_q: int|null         // ≥0；03 StockPool.K，环境容纳量
  stock_floor_q: int|null               // ≥0；03 StockPool.floor，安全存量下限
  flow_state: object|null               // {as_of_tick:int64, inflow_q:int≥0, outflow_q:int≥0, harvest_q:int≥0, natural_loss_q:int≥0, net_flow_q:int}
                                          //   net_flow_q=inflow−outflow−harvest−natural_loss，可为负；as_of_tick 不晚于 next_tick-1
  ecological_state: "healthy"|"stressed"|"degraded"|"collapsed"|null
  regen_rate: int|null                   // 规范整数单位/游戏年（8640 tick 为一整年）；可为负；不可再生=0；不是“日率”
  depletion_state: "none"|"watch"|"overexploited"|"exhausted"|null
  ecology_updated_tick: int64|null       // 最近一次 03 结算该池生态列的时刻
  created_tick: int64
  updated_tick: int64
  revision: int                          // ≥1，CAS 写
}

StockLedger {
  ledger_id: "LED000001"        // PK
  tx_id: string                 // 同一原子事务
  tick: int64
  stock_id: Ref
  resource_id: string
  unit_code: string
  delta: int                    // 可负；同一条目单位一致
  reason: string                // 03/05 词表；MVP 至少 transfer_in|transfer_out|produce|consume|waste|decay|adjust；生态流入/再生/采集按 03
  event_id: Ref
  counterparty_stock_id?: Ref
}
```
- `resource_stocks` 是**批次/池的现态**；`stock_ledger` 是**不可变流量凭证**。`inventory_lot`：对每个 stock，流水 `delta` 的累计等于 `quantity.amount`（自创建/期初调整起，期初用 `reason='adjust'` 记）；`ecological_pool`：`standing_stock_q` 的每次变化必须在同一事务追加流水（inflow/regeneration/harvest/decay/waste…），且与 `flow_state` 同期快照的矛盾拒绝。`regen_rate`/`depletion_state`/`ecological_state` 只是 03 结算的**只读投影字段**，只能由 03 的结算事务写入，05 只读取校验。
- 单位显式：`quantity.unit_code`、input 配方单位、流水 `unit_code` 必须一致；跨单位换算只在新 12 的 `UnitRegistry` 里，不在本表存换算系数。`amount<0`、无对应流水的变更、`delta` 与账不符一律拒收。数量全部整数（种子示例 `g_dm` 为克干物质，见 §8）。
- `ecological_pool` 通常 `owner_ref=null`（自然公共存量）；05 的采集权/所有权不得把整池复制成私有库存：采出生成**新的 `inventory_lot`**（通常 `location_ref` 同 plot，`provenance.parent_stock_ids` 指池的 stock_id），池的 `standing_stock_q` 相应减少并在池流水记账。任何环境池的 `stock_class='inventory_lot'` 反之校验拒绝。
- `state='consumed'`/耗尽处理：池耗尽在 `ecological_state='collapsed'`/`depletion_state='exhausted'` 与 `standing_stock_q` 中表达（不物理删行）；批次耗尽设 `quantity.amount=0` 或 `state` 由 03 定，历史流水保留。`resource_stocks` 与 `stock_ledger` 同写同回滚。
- **存量/流量字段绑定**（给 05 BM-LAW-4/5/12）：可回收/不可再生判定读 `regen_rate`（0=不可再生）；超采判定读 `standing_stock_q`、`stock_floor_q`、`harvest_q`；再生结算写 `regen_rate`/`ecological_state`/`depletion_state`/`flow_state`/`ecology_updated_tick`；所有权/限权读 `owner_ref` 与 `right_holdings`。具体阈值与公式归 03/05，不在本文。

### 4.7 `object_instances`

```text
ObjectInstance {
  object_id: "OBJ000001"        // PK
  object_def_id: string         // → objects.jsonl 的真实 id，如 "O0069"；必须命中，否则校验错误
  display_name: string          // 实例名/昵称，可为空串
  owner_ref: Ref|null           // 完整槽单槽；只接 person|household|organization
  holder_ref: Ref|null          // 保管/占用/使用者（不是所有权）；可变
  location_ref: Ref             // plot|object_instance（容器内）
  lifecycle: {state:"intact"|"damaged"|"consumed"|"destroyed"|"lost", started_tick:int64, ended_tick?:int64, end_reason?:string}
  instance_state: object        // 实例级可变状态（JSON object）；结构由物件解释器/06/12 按 object_def 定，如槽的 intact 标志
  condition_q: uint16|null      // 0..10000 q；null=未评估
  created_tick: int64
  updated_tick: int64
  revision: int
}
```
- **不得**在 `object_instances` 里存 `object_def` 的静态复制（名称/配方/材料等从目录 id 读）；`display_name` 仅实例名。`owner_ref` 的第二来源只能是 05 的完整槽转移，`holder_ref` 可变（借用、保管）**不等于所有权**；一个实例任一时刻只有一个 `location_ref`（容器在另一个对象里时，位置为容器；容器链不得成环且同属一棵位置树）。
- **生物活体口径**：`objects.jsonl` 的 260 条是器物/设施/用品，**没有“猪”等活体动物的 ObjectDef**。因此 C1 的牲畜/畜群归 03 的畜群/个体子账（`tables.herds` 等，字段由 03 定），不得硬造 `object_def_id:"UNK_OBJ_PIG"` 或把猪塞进 `object_instances`。旧 F0 的 `OBJ000001` 猪实例与 `caretaker_of` 关系作废（见 §8、§10）。若未来目录新增活体 ObjectDef，再由 12/06 的绑定规则纳入；不在本版范围。

#### 4.7.1 静态 `ObjectDef` 绑定：真实 `data/objects/objects.jsonl`

**状态**：目录已落盘，260 条 id 为 `O0001–O0260`（连续、唯一）；`catalog_meta.json` 的 `schema_version` 为 `"0.2"`，`status` 自述“设计草案…不是最终全系统连接”。02 不再写“目录尚未产出/为空”。**`ObjectDef` 不是运行态表**，只是 `catalog_binding.objects` 指向的只读记录；运行实例只通过 `object_def_id` 引用它。

真实字段（`objects.jsonl` 每行的全部顶层键，逐字）：

| 字段（真实键） | 类型/形状 | O0069 喂食槽实值（例） |
|---|---|---|
| `id` | string，`O`+4 位 | `"O0069"` |
| `name` | string | `"喂食槽"` |
| `aliases` | string[] | `["食槽","猪槽","饲槽"]` |
| `category` | enum 7 类 | `"农牧与手工业"` |
| `scope` | string[]（受控词表） | `["家户"]` |
| `kind` | string（受控词表） | `"农畜器具"` |
| `description` | string | 长条槽说明 |
| `functions` | `{type,effect,note}[]` | 3 条：饲喂/减少损耗/易清洁 |
| `portability` | enum | `"多人搬运"` |
| `portability_detail` | string（可含注） | `"可搬运（石槽需多人）"` |
| `typical_owner` | string | `"家户/村社"` |
| `materials` | string[]（**材料标签**，不是资源 id） | `["木材","建筑石料","陶土","普通黏土","土坯"]` |
| `parameters` | object，键为参数名、**值为区间文本** | `{"长":"约0.8–3米","深":"约15–35厘米","壁厚":"约3–8厘米","寿命":"木槽3–8年，石槽10–30年"}` |
| `era` | string（文本） | 新石器时代起的说明 |
| `confidence` | enum 高/中/低 | `"高"` |
| `confidence_note` | string | 说明 |
| `recipe_ids` | string[] | `["R0069"]` |
| `process_ids` | string[] | `["P0069"]` |

> **实际 JSON 无 `section` 顶层键**（契约 F.11 的示例字段清单以实际文件为准）；不要向绑定器/校验器加 `section` 必填。`catalog_meta.json` 给出受控词表（`scope`/`portability`/`kind`/`confidence`）与各类计数（categories：家居日用 54、服饰与随身 13、农牧与手工业 59、公共设施与基础设施 55、交通与军事 29、测量与知识 10、艺术与娱乐 40；distinct_materials 65）。

**旧 `f/n/m/r/pr/par` 别名表整段作废**：它们从来不是数据文件字段，只是 v0.2 稿里的草写缩写。现行映射（只做读侧字段对应，不得落成第二套列）：
- 旧 `f`（functions）→ **`functions`**（数组 `{type,effect,note}`）；不是“函数名/字符串”。
- 旧 `n` → **`name`**；另 `aliases` 只用于检索/提及归一，不写进状态。
- 旧 `m` → **`materials`**（材料标签数组）；**不是** `resource_id` 的数值表，材料→资源候选在 `material_resource_candidates.jsonl`/`object_tech_links.material_links`（`status:'candidate_hint'` 等，是候选不是已链接）。
- 旧 `r` → **`recipe_ids`**（数组）；具体配方体读 `object_recipes.jsonl`（`recipe_id`）。
- 旧 `pr` → **`process_ids`**（数组）；具体工序体读 `craft_processes.jsonl`（`process_id`）。
- 旧 `par` → **`parameters`**（object，值为**文本区间**）；不得把 `"约0.8–3米"` 当数值输入传进定量配方，定量编译（在 12）才把文本/候选裁定成数。

**同目录的其他真实文件与关键字段（02 只绑定，不改数据）**：

- `object_recipes.jsonl`（260 行）：每行 `recipe_id, output_object, output_name, quantity, unit, inputs[{type,name,min,max,unit}], alternatives[{label,inputs,note}], yield, byproducts, waste, note, confidence`。例 R0069 主料木材 0.02–0.06 m³，另有整木凿槽/石槽/陶槽/土坯槽等 alternatives；`quantity/unit`、`inputs[].min/max/unit` 是**文本/候选范围**，`yield/byproducts/waste` 是说明文本 → 只有经 12 编译的 `ExecutableRecipe` 才可做库存扣减数值（见 §10），02 不自行换算。
- `craft_processes.jsonl`（260 行）：`process_id, recipe_id, object_id, object_name, process_name, steps[], skill_ids[], skill_names[], tools[], workstation, labor_days{min,max}, duration_days{min,max}, site_conditions, quality_factors[], tech_refs[], tech_ref_names[], unlinked_tech_labels[], alternative_processes[], confidence, tool_object_refs[{name,object_id,object_name}]`。例 P0069 木喂食槽制作：`skill_ids ["C01","L06"]`、`tools ["锯","木工刨","木工凿","手钻"]`、`workstation "木工工作台或院中"`、`labor_days 0.5–1.5`、`duration_days 1–3`、`tech_refs ["T0074","T0223","T0027"]`。`skill_ids` 是 06 目录的技能 id，不是运行态 `persons.skills` 的键写法之外的别的东西；`tool_object_refs` 是候选物件定义 id。**`labor_days`/`duration_days` 是目录的浮点“日”**，读入运行态必须先 `×24` 取整 (`ceil`) 成 tick（§4.0）；禁止把浮点日直接写进状态。
- `object_tech_links.jsonl`（260 行）：`object_id, object_name, recipe_id, process_id, tech_refs[{id,name,match_basis}], loose_tech_labels[], namesake_matches[], material_links[{material,status,candidates[{resource_id,resource_name,relation,basis,note}]}], gaps[]`。`status:'candidate_hint'` 只是候选；未链接不写成已链接。
- `tech_entity_coverage.jsonl`（567 行）、`material_resource_candidates.jsonl`（65 行）、`catalog_meta.json`（计数对象：objects 260、recipes 260、processes 260、object_tech_links 260、tech_nodes_total 567 等；`gap_needs_object_entry` 238、`not_entity_by_review` 253 等覆盖缺口是**内容缺口台账**，不是运行态未解析引用）。
- **没有 `trials*.jsonl` 文件**（不得引用不存在的文件）。06 的试制/粗原型记录由 06 的子账（`ObjPrototype`/`trial_record`/`RecipeVersion`）以 02 的 `object_instances`/`resource_stocks` 表示，不伪装成已有 trials 目录；`trials/processes` 这类旧稿占位一律删除。

### 4.8 知识、蓝图、书册

```text
Knowledge {
  knowledge_id: "KNW000001"     // PK（个人知道一条事）
  person_id: Ref
  subject_kind: "tech"|"book"|"language"|"place"|"custom"|"other"
  subject_ref: string           // 目录 id / 07 place / 06 book 等，按 subject_kind 解释
  mastery_q: uint16 0..10000
  accuracy_q: uint16 0..10000
  confidence_q: uint16 0..10000
  acquired_tick: int64
  last_used_tick?: int64
  source_event_id?: Ref
  source_blueprint_ids: Ref[]
  status: "active"|"decayed"|"forgotten"|"disproved"
  revision: int
}

Blueprint {
  blueprint_id: "BP000001"      // PK
  source_book_proto_id?: string // 06 的名著/知识原型 id；自创可空
  kind: "masterpiece"|"technical_record"|"recipe_manual"|"archive"|"other"
  title: string
  language: string
  author_person_ids: Ref[]
  created_tick: int64
  covers_tech_ids: string[]
  quality_q: uint16 0..10000
  accuracy_q: uint16 0..10000
  completeness_q: uint16 0..10000
  content_ref: string           // 内容寻址（06 定义），不是全文塞进状态
  content_digest: string
  revision_of?: Ref             // 新版指旧版；旧版不就地改
  revision: int
  status: "draft"|"validated"|"stable"|"retired"|"withdrawn"
  origin_role?: "first"|"copy"|"commentary"|"revision"|"derivative"|"unknown"  // 首著唯一性由 06 的 unique-first-authorship 裁定
  first_authorship?: {tick:int64, event_id:Ref}  // 仅取得 first 的 Blueprint 有；与 06 记录一致
}

BookCopy {
  object_id: Ref                // → object_instances（书是器物实例）
  blueprint_id: Ref
  copy_kind: "original"|"copy"|"excerpt"|"commentary"
  fidelity_q: uint16 0..10000
  completeness_q: uint16 0..10000
  legibility: "legible"|"faded"|"damaged"|"illegible"
  copied_from_object_id?: Ref
  copied_by_person_id?: Ref
  copy_tick?: int64
  access_policy_ref?: Ref
}
```
- 知识/技能参数与传播规则在 06；`q` 范围是本表的存储契约，换算/更新由 06/04 规则。`origin_role`/`first_authorship` 只是 06 裁定的落点，不在 02 重定义首著算法。书册的物理持有仍读 `object_instances.owner_ref`，`BookCopy` 不另造 owner。

### 4.9 `ties`（07 Tie 的精确形状；唯一人际关系权威表）

```text
Tie {
  source: Ref                   // 主键之一；person→person；kind='person'
  target: Ref                   // 另一主键；person→person；kind='person'；source≠target
  types: string[]               // 07 的 tie 类型词表（acquaintance|kin|neighbor|friend|spouse|teacher|apprentice|creditor|debtor|competitor|enemy|…）；可多值，可空数组；不按类型推导权重
  weights: {
    intimacy: int 0..100
    affect:   int -100..100
    trust:    int 0..100
    tension:  int 0..100
    favor:    int -100..100     // 07：favor>0 表示 source 欠 target；<0 表示 source 觉得 target 欠自己
  }
  formal_refs: object           // 07 的正式关系引用：{kinship_id?, marriage_id?, apprenticeship_id?, debt_ids?: Ref[], agreement_ids?: Ref[], ...}
  last_contact_tick: int64
  last_update_tick: int64
  revision: int                 // ≥1，CAS 用
  last_evidence_ids: Ref[]      // 最近证据事件 id；可为空数组
}
```
- **主键 `(source, target)`**；无 `relationship_id`。`source→target` 的方向是“此人对彼人的态度”；同一对人可以有两条方向相反、权重不同的 Tie（A 对 B 的信任≠B 对 A 的信任）。对称人际名义（婚姻、亲缘等）由来源模块在同一事务中写**两条有向 Tie**，并在各自 `formal_refs` 引用正式记录；不得自动由对称关系推导数值权重。
- `types` 可叠加（如 `["kin","neighbor"]`）；它是标签，不替代权重也不是规则阈值。`weights` 五个维度全为 int，范围如上；写入前由 07 的更新公式 `Δw=clip(...)` 保证范围，越界一律拒收。`favor` 的符号语义按 07，不是法律债务（法律债务需 05 的正式文书并在 `formal_refs` 引用）。
- `formal_refs` 里的正式义务/亲属关系**永不因热度上限（07 的 casual 热边 16–24 条）被丢弃**；截断只可截显示/预取缓存，不可截 `formal_refs`。`last_evidence_ids` 指事件/证据 id。
- **非人际关系不进 `ties`**：所有权在 `owner_ref`/`plot_tenures(owner)`；保管/使用权在 `holder_ref`/`right_holdings`；官员/职务在 `role_assignments`；疾病/伤病在 `statuses`；人与猪等动物/物件没有 `Tie`（旧夹具 `caretaker_of` 删除）。所有权、角色、状态变更更不可用 `Tie.weights` 表示。
- 旧 `relationships` 表的字段（`relationship_id`,`subject_ref`,`object_ref`,`kind`,`dimensions`,`started_tick`,`ended_tick`,`last_interaction_tick`,`source_event_id`,`evidence_event_ids`）**整段废除**；不存在同名只读投影。07 的直接写入口只用 `ties`。旧表按 §7.3 迁移时，能一一对应的（person→person 且有 07 证据）由 07 导入成新行，其余丢弃（例如 `caretaker_of` 到物件）。

### 4.10 `role_assignments`（角色/职务，不等于所有权）

```text
RoleAssignment {
  role_id: "ROLE000001"         // PK
  holder_ref: Ref               // person|household|organization
  scope_ref: Ref                // 组织/地块/聚落/家户等作用域
  role_kind: string             // 05/09 的任职类型词表（如 household_head、steward、village_head 等）；本文件不定枚举
  started_tick: int64
  ended_tick?: int64
  status: "active"|"ended"      // ended ⇔ ended_tick 存在且在 T 上已过
  source_event_id?: Ref
  created_tick: int64
  updated_tick: int64
  revision: int
}
```
- 同一 `(holder_ref, scope_ref, role_kind)` 在同一 tick 至多一个 active 行（半开区间不重叠）；换任先结束旧行再开新行。一个人可同时在多处/多类任职、可拥有多个 organization 的角色；这些角色不合并成 owner 槽、也不产生地块所有权。角色的具体命名、任期、俸禄由 05/09 的规则，不在 02。

### 4.11 04 细算子账接口（附加层，不另立权威）

- 04 持有 `emotions`（或契约 C.2 所称细算 `emotions` 行）、`affect_updates`、`appraisal_records` 等；其行字段/公式/参数由 04 定，**02 不复制 04 的公式**。唯一硬约束：`emotions` 的逻辑键 `(person_id, emotion_code)` 覆盖 12 种情绪，其当前 `intensity_q:int 0..10000` 必须等于同一 tick 该人 `persons.emotion_pack_u16[对应下标]`；`last_evaluated_tick` 与该人 `emotion_last_tick` 对齐到同一评估时刻。任一不一致，同 tick 同事务拒绝提交（契约 C.2）。
- 写入协议：04 以 `e=q/10000` 算 → `q'=round_half_up(clip(e,0,1)*10000)` → 同事务写 `emotion_pack_u16` 的该分量与细算行、更新 `emotion_last_tick`（在 T 上衰减）。轻量人无 `emotions` 行也可以（附加层未展开），但 `persons.emotion_pack_u16`/`emotion_last_tick` 仍权威存在并按其 q 生效；细算行若存在只是附加。升格时按 §4.1.1 从 q 展开。**禁止**把细算 `emotions` 当唯一真值、把 pack 说成其“缓存投影”。情绪只 12 种，不得新增第 13 种；`e` 不入库。
- 04 的派生日量 `t=T/24` 只用于内部计算；持久化的仍是 `*_tick`。半衰期以日表述时先 `×24` 转 tick，衰减只在被调用/结算时按整数 tick 差计算。

### 4.12 `memories`

```text
Memory {
  memory_id: "MEM000001"        // PK
  person_id: Ref
  event_id?: Ref                // 来源事件
  about_refs: Ref[]             // 涉及的实体（人/物件/组织/地块…）
  kind: string                  // 04/07 的记忆类型（episodic|semantic|social 等，以 04 为准）
  summary_key?: string          // 静态文本模板键；完整文本不写状态
  salience_q?: uint16 0..10000
  valence_q?: int -10000..10000 // 如有；以 04 字段为准
  formed_tick: int64
  last_recall_tick?: int64
  decay_state?: "fresh"|"faded"|"archived"
  revision: int
}
```
- 04/07 对记忆的字段与遗忘/提取规则为权威；本表只保证 id、人、事件引用、tick 形状。07 的私人印象/报告是声誉来源，存其自己的子账（`impressions`/`reports` 等），不复用 `reputation_proj_q` 做真值。

### 4.13 `events`、`tick_log`、`command_log`

```text
EventRecord {
  event_id: "EVT000001"         // PK，永不复用
  seq: int                      // 连续，无空洞
  tick: int64                   // 所结算的 tick（不是 next_tick）
  tx_id: string
  kind: string                  // 01/07 的事件类型；卡用 card_ref
  payload: object               // 规范事实入参（按 kind 的 schema）；不存 LLM 文本
  actor_ids: Ref[]
  subjects: Ref[]
  cause_ids: Ref[]              // 因果父事件
  card_ref?: string             // 07 事件卡 id
  effects: object[]             // 规范效果回执（写入了哪些表、前后值摘要）
  before_after_refs?: Ref[]     // 可核验的前后快照/账
  rng_audit?: object            // R(...) 的输入域/参数与抽取值审计；不是可改结果
  action_id?: string
  attempt_no?: int
  visibility: "public"|"private"|"restricted"|"system"
  summary_key?: string
}
```
- `events` 只追加；`seq` 从 1 连续、`event_id` 只由 `id_allocator.EVT` 发放；删除或改 `rng_audit/effects` 后重放必须哈希不符并拒绝。`tx_id` 用于把 `stock_ledger`、`ties.revision`、库存/权利/状态的同事务变更绑在一起；写盘失败回滚为全有或全无。`payload` 只存规范事实与校验必需；显示文本进 `indexes_caches`/11 派生目录，不进 `ruleset_hash`、不进事件事实。
- `tick_log`（每 tick 的结算头/审计，01 定义，至少 `{tick, first_event_seq, last_event_seq, pre_state_hash, post_state_hash}`）与 `command_log`（`command_id, effective_tick, origin, payload_digest, applied_event_id?, status`）由 01 拥有；02 只规定其记录必须引用规范 tick/事件且纳入 `journal`。

### 4.14 `reputation_proj_q`（07 声誉的派生投影；不是第二真相）

```text
ReputationProjection {         // 表名 reputation_proj_q；派生缓存，可重建/可丢弃
  subject_ref: Ref              // person；谁被评价
  scope_key: string             // 07 的 scope 键（如某聚落/行业/领域的 id 化键）
  audience_key: string          // 07 的受众键（某群体/公众/个人集合的 id 化键）
  as_of_tick: int64             // 该投影所依据的 07 印象/报告快照 tick
  recognition_q: uint16|null    // 0..10000；=round_half_up(coverage*10000)，coverage∈[0,1]
  esteem_q: uint16|null         // 0..10000；=round_half_up(esteem*100)，esteem∈[0,100]
  trust_q: uint16|null          // 0..10000；=round_half_up(trust*100)
  infamy_q: uint16|null         // 0..10000；=round_half_up(infamy*100)
  n_eff: uint32                 // 参与该受众聚合的有效样本量（07 定义）
  confidence_q: uint16|null     // 0..10000；07 的置信度（如有）；null=未知
  // 复合主键 (subject_ref, scope_key, audience_key)
}
```
- **命名口径**：四维固定 `recognition / esteem / trust / infamy`。`fame/prestige/notoriety` 只是旧别名（fame 对应 recognition 的覆盖语义、prestige 对应 esteem、notoriety 对应 infamy），**不再作为独立字段/独立权威存储**；`reputation_q` 旧名废止。`Person` 上只有可空 `reputation_proj_refs`，无任何数值声誉标量。
- **换算**：只由 07 的聚合结果量化成 `q`；同一 `round_half_up` 语义。示例：coverage 0.5123→`recognition_q=5123`；esteem 51.2→`esteem_q=5120`；trust 64.7→`trust_q=6470`；infamy 0.3→`infamy_q=30`。显示可读 `q/100`（如 esteem 51.20/100），但显示不回写。
- **`unknown` 不当 0**：某维度 `null` 或缺整行表示“07 无该受众/scope 的印象或证据不足 → unknown”，不是 0，不得参与均值/排序/阈值时按 0 代入；只有 07 给出的真实 0 才是 0（例如 infamy 明确“无人视其为恶”=0、recognition coverage 明确 0=无人识得）。`n_eff` 很小不自动当 unknown，但 UI 必须带 `n_eff/as_of_tick/confidence_q`；07 的 `unknown`/证据不足时投影行该维为 null。读者无法确认某维时必须回查 07 或显示“未知”。投影过期（`as_of_tick` 旧于 07 当前）时可标 stale，不改变真值。
- **权威在 07**：`reputation_proj_q` 仅由 07 的投影刷新器整行 upsert；其他模块只读。它是查询缓存，可重算——对 F0 可以不带该表的行；冲突时以 07 的私人印象/报告重算结果为准。05 所说的“初值”只能是 07 对默认 scope 的中性投影（trust/esteem=50→q5000，infamy=0，recognition coverage=0→q0），具体由 07 创立时受众印象给；05 不得全局直接 `+N`。`reputation_proj_q` 的写入不产生事件因果，不得反向修改 `ties`。
- 07 可为每个 subject 保留最多 2–3 个最常用聚合投影（`Person.reputation_proj_refs` 只是引用键）；没有预先计算时按需向 07 查询，**不要求**每人在 `persons` 中平铺 4 个 q。全量聚合是 C2/离线视图；C1 只验 schema 与显示/unknown 语义。

### 4.15 `right_holdings`（05 的限定权利；不是第二 owner）

```text
RightHolding {
  right_id: "RGT000001"         // PK
  legal_order_ref: Ref           // → 05 legal_order（授予/登记/法令来源）；必须可解析
  holder_ref: Ref                // person|household|organization
  object_kind: "object"|"plot"|"stock"   // object→object_instances；plot→plots；stock→resource_stocks
  object_ref: Ref                // 必须与 object_kind 对应（object_instance|plot|resource_stock）
  right_kind: "use"|"income"|"management"|"security"|"reversion"
  scope_layer: string|null       // 可叠加的层（如 surface|subsurface|water|forest|passage 等层码；词表由 05 解释器登记）；null=不分层
  scope_place_ref: Ref|null      // 可选：层内地点/地块细化；null=未限定
  share_ppm: int|null            // 0..1000000；只约束同一 right_kind 有效份额之和 ≤ 1000000；不是共有物百分比；null=未标份额（不是 0）
  valid_from_tick: int64
  valid_to_tick: int|null        // null/缺省=无固定到期；有值时必须 ≥ valid_from_tick
  source_event_id: Ref           // 产生本权利的 01 事件
  status: "active"|"suspended"|"extinguished"
  version: int                   // ≥1，CAS（转出/变更/到期都换版本）
}
```
- **`right_kind` 只 5 个值**；完整所有权、转让、排除/买卖不在 `right_kind` 里——完整槽只由 `ObjectInstance.owner_ref` / `ResourceStock.owner_ref` / `plot_tenures(role_kind='owner')` 单槽表达，变更经 `rights_transitions` 的 `title_kind='full'`。`RightHolding` 只是**限定权利**的登记，永远不是第二个 owner。`owner_ref` 为空的无主自然存量也可被授予采集/使用限权（`holder_ref` 为被授予者）。
- `object_kind` 与 `object_ref.kind` 必须匹配：`object` ↔ `object_instance`、`plot` ↔ `plot`、`stock` ↔ `resource_stock`。`use` 权利覆盖地块/物件/生态池的用益，`plot_tenures` 不再有 `use_right`；`income` 收益、`management` 管理、`security` 担保、`reversion` 归复各有 05 的语义。
- `scope_layer` 为 `null`=不分层；非空时是 05 scope 解释器登记的非空 ASCII token（本文件不把词表锁死，避免与 12 的领域层冲突）；`scope_place_ref` 仅用于层内再细化，其 kind 应可被 location/05 的 place 规则解析。`share_ppm` 上限 `1_000_000`（=100%，ppm 整数）。同一 `(object_kind, object_ref, right_kind, scope_layer, scope_place_ref)` 上所有 `status='active'` 行的非空 `share_ppm` 之和不得超过 `1_000_000`；空值视作不拆份额的完整限权（非 0），不得加总成 0。
- **有效期与状态**：在 tick T 该权利有效 iff `status='active' and valid_from_tick ≤ T and (valid_to_tick is null or T < valid_to_tick)`。`suspended` 不可行使，恢复 `active`；`extinguished` 终态不删除、不复用 `right_id`。到 `valid_to_tick` 后不再有效，05 在有效性/月结算事务中将其置 `extinguished`（不动 owner）。状态机 `active↔suspended`，`active|suspended→extinguished`；`extinguished` 不得复活（新授权发新 `right_id`）。任何状态/期限变更 `version+1`，期望版本不符拒绝；完整状态机与救济程序以 05 为准。
- 索引至少 `(object_kind, object_ref, status)`、`(holder_ref, status)`、`(legal_order_ref)`。历史内容（谁何时持何限权）从行与 05 的法令/`rights_transitions` 读，不改写 owner 字段。

### 4.16 `rights_transitions`（05 的权利/权属转移凭证）

```text
RightsTransition {
  transfer_id: "RTR000001"      // PK
  legal_order_ref: Ref
  object_kind: "object"|"plot"|"stock"
  object_ref: Ref
  title_kind: "full"|"use"|"income"|"management"|"security"|"reversion"
  from_holder_ref: Ref|null     // 无人/无主→创建/先占/没收时可为 null（按 05 mode）
  to_holder_ref: Ref            // 必填
  right_id: Ref|null            // 限权转移时指向 RightHolding；完整权转移时为 null
  mode: "sale"|"gift"|"inheritance"|"contract"|"expropriation"|"spoils"|"creation"|"occupancy"|"accession"|"enforcement"|"redistribution"
  consideration_ref: Ref|null   // 对价（如支付/给付事件或文书）；可为空
  authority_ref: Ref|null       // 有权机关/裁判/登记 authority；法外用权可为空
  source_document_refs: Ref[]   // 至少 1 条；非空
  witness_refs: Ref[]|null
  effective_tick: int64         // 生效时刻（半开区间边界）
  recorded_tick: int64          // 登记时刻（01 事件 tick）
  expected_version: int         // 对完整槽/该 right 的 CAS 期望版本
  idempotency_key: string       // UNIQUE；重放同幂等键无额外效果
  status: "proposed"|"validated"|"effective"|"rejected"|"voided"
}
```
- `title_kind` 与 `right_kind` 同名五值表示**限权**的转移（此时 `right_id` 必须指一个 `RightHolding` 且其 `right_kind` 与之一致）；`full` 是完整所有权槽的转移：生效事务在 05 内对目标 `ObjectInstance.owner_ref`/`ResourceStock.owner_ref`/`plot_tenures(role_kind='owner')` 做单一 CAS 更换，绝不通过 `right_holdings`。`expected_version` 不符→不生效；`status` 状态机为 `proposed→validated→effective` 或 `proposed→rejected`；`effective→voided` 只允许经新的撤销/救济程序（另生撤销事件，不修改历史凭证）。`effective_tick > 当前 T` 的行仅为待生效（由 01 未来事件桶调度），`status` 仍为 `validated` 直到其结算。
- **它是权属事件凭证，不是 owner 的查询表**：当前 owner 永远查三个 owner 单槽；不要用 `rights_transitions` 扫出 owner。行只追加（除状态迁移/幂等键重放返回原行外不改）；同一 `idempotency_key` 重放返回既有结果不重复转移。`source_document_refs` 空、`from_holder_ref==to_holder_ref` 的“自转”无意义、`to_holder_ref` 空、`effective_tick < recorded_tick` 一律拒绝（具体校验以 05 和 10 的接口为界；10 只负责合法性里需 CheckResolver 的部分）。冲突/多继承人等由 05 规则处理，02 只存凭证。
- `from_holder_ref` 可为 null（`creation/occupancy/accession` 等从无到有）；`null` 不得与 `to_holder_ref` 相同。`mode` 为 05 的 11 值；出现未列 mode 属 schema 错误。完整槽在任一 tick 的有效 owner 必须恒为单槽，转移只换一次。

### 4.17 `claim_records`（05 的争议主张；不等于已成立权利）

```text
ClaimRecord {
  claim_id: "CLM000001"        // PK
  claimant_ref: Ref
  asserted_legal_order_ref: Ref  // 主张所依据/声称的 order；不代表已被承认
  object_ref: Ref               // 主张指向的 object_instance|plot|resource_stock
  claimed_title_kind: "full"|"limited"
  claimed_right_kind: "use"|"income"|"management"|"security"|"reversion"|null   // limited 时必填
  basis_refs: Ref[]             // 事实/证据/依据文书；至少 1 条
  evidence_ids: Ref[]           // 证据事件/材料 id；至少 1 条
  status: "asserted"|"recognized"|"rejected"|"withdrawn"
  authority_ref: Ref|null       // 作出 recognized/rejected 的机关；pending 可空
  created_tick: int64
}
```
- 状态机：`asserted→recognized|rejected|withdrawn`（终局），记录不删。`recognized` 只说明“该主张被承认（事实/权利基础成立）”，**本身不修改 owner**；须由 05 在裁决程序内另立一条有效的 `rights_transitions` 执行完整槽或限权转移。仅有 `claim_record.status='recognized'` 而无有效 transition 时 owner 不变；这是刻意的单一写入口，BM-DATA-12 验它。
- `claimed_right_kind` 仅 `claimed_title_kind='limited'` 时必填；`full` 时须 null。`claim_id` 不复用，与 `plot_tenures.role_kind='claim'`（地块专用关系）是两种记录：后者为权属声索关系，前者为一般争议档案；引用时用各自 id 字段，不混。

### 4.18 产权三表合并的不变量（与 05 同步的读法）

1. **单槽**：`ObjectInstance.owner_ref`、`ResourceStock.owner_ref`、`plot_tenures(owner)` 三处分别唯一；同一对象不能在 `right_holdings` 中多出 owner 行，也不存在 `right_kind='full'`/`'owner'`。新建/转移 full 只有 `rights_transitions(title_kind='full', status='effective')` 生效时写 owner 单槽。
2. **限定权不碰 owner**：`right_holdings` 插入/到期/撤销/份额变动不改任何 owner 字段；它只影响谁可用/收益/管理/担保/归复。`share_ppm` 只是同一 `right_kind` 的有效份额，不是共有物百分比，不可当第二 owner 的份额。
3. **凭证不改现态溢出**：`rights_transitions` 只在其生效事务中产生效果（owner 换槽或 right_id 生效/新领）；`claim_records` 只让 05 的裁决流程引用，不直接写 owner/right。
4. **校验对账（05 BM-LAW-4/5/12 可读）**：资源存量字段见 §4.6（`standing_stock_q`、`flow_state`、`ecological_state`、`regen_rate`、`depletion_state` 等扩展列）；权利字段见 §4.15–§4.17。05 校验时读这些**列名不改、不另设 05 私有同义字段**（如又建 `rights`/`shares` 表）。若 05 文档与本节有差异，以契约 F.2 与本节字段为准，由 lead 收口；本节为最终合并口径。

### 4.19 `statuses`（状态行；词条与 `effect_profile` 唯一归 09）

```text
Status {
  status_id: "STAT000001"       // PK
  subject_ref: Ref              // 通常 person|object_instance
  status_def_id: string         // 09 §3.2 canonical status_def_id（10 个）
  category: string              // 09 §3.2 canonical category（injury/illness/deficiency/deficiency-illness/protective/maternal 等）
  phase: string                 // onset|active|recovering|resolved 等，09 定义
  severity_q: uint16|null       // 0..10000；档位映射由 09 §3 给，null=未评估
  body_site?: string
  started_tick: int64
  expected_end_tick?: int64|null // 09 复评窗；不是 CheckResolver 的到期删除开关
  resolved_tick?: int64|null     // null=活跃；非 null=已结束，保留历史行
  resolution?: string|null       // 09 定义：结束原因（如 natural_end/treated/death）
  source_event_id?: Ref
  effect_profile_ref?: string    // "SDEF/<status_def_id>/v1"；只引用 09 §3 的 profile
  created_tick: int64
  updated_tick: int64
  revision: int
}
```

- **词条归 09，不归 10**：canonical `status_defs`、severity 子档、duration、恢复、`effect_profile` 与别名解析的唯一 owner 是 09 §3。02 只持状态行；`status_def_id` 为 09 canonical `wrist_sprain, shoulder_contusion, crush_injury, internal_bleeding, enteric_fever, dehydration, post_enteric_immunity, malnutrition, wound_infection, childbirth_complication`（09 增补时以 09 版本为准），`check_mods` 为 09 §3.3 的 `[{check_tag, mode?, value?}]`。10 旧词条（`injury_light` 等）与旧字段（`expires_tick/ended_tick/end_reason/stacks`）不在本 schema；10 的 `CheckResolver` 只读匹配，不在本文算加值/DC。
- 活跃条件为 `started_tick <= tick && resolved_tick == null`；09 的 canonical 规则下同一 `(subject_ref,status_def_id)` 至多一个活跃行，`expected_end_tick` 到期如何续窗或结算由 09 写。行只经 09 的 `Health.apply_action_result/apply_event_outcome/apply_status_delta` 等接口写；10、07、03 不直接 UPDATE。结束只写 `resolved_tick/resolution`，不物理删。

### 4.20 `person_health`（健康连续性容器；09 §1.2–§1.3 字段）

```text
PersonHealth {
  person_id: string                         // PK；02 persons 的外键
  phase: "infant"|"child"|"adult"|"elder"    // 死亡后保留最后阶段
  sex: "female"|"male"                      // 出生固定；受孕仅 female
  alive: boolean                            // 镜像；权威=Person.lifecycle.state
  birth_tick: int64
  nutrition_q: int                          // 0..10000 连续量
  nutrition_band: "ok"|"mild"|"moderate"|"severe"
  hydration_q: int                          // 0..10000
  hydration_band: "ok"|"mild"|"moderate"|"severe"
  fatigue_q: int                            // 0..10000；0=充分休息，10000=力竭
  fatigue_band: "rested"|"tired"|"exhausted"
  vitality_q: int                           // 0..10000；死亡阈=0
  growth_stall_days: int                    // 0..；<15 岁按日累计
  growth_ok_days: int                       // 仅成长统计
  stunted: boolean                          // <15 岁累计 stall>=30 后永久 true
  lactation_active: boolean
  lactation_until_tick: int64
  postpartum_until_tick: int64
  care_credit: int                          // 0..3；成功 care 获 1，日结消耗至多 1
  last_day_closed: int                       // 最近已成功结算 day_index；重放保护
  death_tick: int64|null
  death_event_id: string|null
  cause_code: string|null
  rule_version: "HEALTH-RG-1"
}
```

- 每个已建档人（含已故）有且仅有一行；T=0 的 5,000 个活人初值为 09 §1.2（`nutrition_q=9000, hydration_q=10000, fatigue_q=0, vitality_q=10000`，各 band 为 ok/rested，计数与 flag 为 0/false）。`nutrition_q/hydration_q/fatigue_q/vitality_q` 是连续量，`band` 是可由 q 判定的分档；不要另存 `fatigue_load` 或旧 `fatigue` 层数字段。死亡保留此行并写 `death_tick/death_event_id/cause_code`，`alive` 与 `Person.lifecycle.state` 同事务一致。写入归 09。

### 4.21 `pregnancies`（受孕/妊娠/产程；09 §1.4、§4.3）

```text
Pregnancy {
  pregnancy_id: string
  mother_id: string
  father_id: string
  conceive_tick: int64
  due_tick: int64                     // due_tick = conceive_tick + 6480
  state: "active"|"birthed"|"maternal_death"|"ended"
  attended_by: string|null
  attended_tier: string|null
  attended_tick: int64|null
  birth_event_id: string|null
  child_id: string|null
  rule_version: "HEALTH-RG-1"
}
```

- 仅 09 在资格检查命中时创建一行；同一 `mother_id` 的 `state="active"` 至多一行。`state` 由 09 在分娩/母体死亡/结束路径推进；`attended_*` 只由 `ACT-BIRTH-ATTEND` 的 success/critical_success 经 09 覆盖，failure 不改原值。`father_id/mother_id/child_id` 引用 `persons` 的 id，`birth_event_id` 引用健康事件；不复制 07 的关系边。

### 4.22 `birth_records`（出生登记；09 §1.3、§4.3）

```text
BirthRecord {
  birth_event_id: string
  child_id: string
  mother_id: string
  father_id: string
  pregnancy_id: string
  tick: int64
  live_born: boolean
  maternal_death: boolean
  neonatal_death: boolean
  cause_event_id: string|null
  rule_version: "HEALTH-RG-1"
}
```

- 每次 `health.birth` 对应一行，是 09 的出生登记，不是 07 的关系边；`birth_event_id` 为自然键/事件引用。新生 `Person`、`PersonHealth` 与记录同 tick 建档；`live_born/maternal_death/neonatal_death` 由 09 §4.3 的结局写，02 不按布尔值反推死因或改 `lifecycle`。

### 4.23 `health_events`（健康事件持久账；09 §4.2 统一结构）

```text
HealthEvent {
  event_id: string
  kind: string
  tick: int64
  person_id: string
  related_person_ids: string[]
  pregnancy_id?: string
  child_id?: string
  caregiver_id?: string
  status_id?: string
  status_def_id?: string
  severity?: string
  receipt_refs: string[]
  source_event_id?: string|null
  cause_code?: string
  cause_event_id?: string|null
  cause_root_id?: string|null
  before: {phase?: string, nutrition_band?: string, ...}
  after: {phase?: string, nutrition_band?: string, ...}
  rule_version: "HEALTH-RG-1"
}
```

- 01 的 `events` 是事件日志/调度权威；09 在 `health_events` 保存健康专用投影以便回放/查询，两者通过 `event_id` 相互引用，不另造第二套事件序号。`kind` 及必带字段按 09 §4.2 表（`health.birth/death/aging/illness_start/illness_end/nutrition_shortfall/nutrition_recovered/nutrition_band_changed/hydration_band_changed/conception/pregnancy_end/care_applied/treatment_applied` 等），只追加、不改历史；`before/after` 记录变化的相关字段，不复制整张 `PersonHealth`。`receipt_refs` 全部是同一事务的 receipt/ledger 引用；`status_def_id`/`severity` 仍取 09 canonical 词条。

---

## 5. 轻量/细算（LOD）表示

### 5.1 轻量人热列（逻辑字段，编码可列式/稀疏）

- `persons` 中每个活着的人都必须有：`attributes_u8[24]`（24 字节 payload，uint8）、`emotion_pack_u16[12]`（24 字节 payload，uint16，每项 0..10000）、`emotion_last_tick`（int64，8 字节）、稀疏 `skills`（每项 `skill_id: (grade:uint8, xp:uint32/varint)`；未出现=0）。这三组不是缓存，不能因为 `lod='light'` 省略；数据库可按列存、位压缩、zipf 字典压缩，但读取展开后必须逐字段同值。
- 其余轻量标量（id、sex、birth_tick、household/plot、lod、created/updated 等）约 20–30 字节；**不再有 4×uint16 的声誉标量**（旧 reputation_q 列删除）。粗估固定热列 ≈ 24+24+8+20–30 = 76–86 字节/人（未计稀疏技能、索引与 allocator）；10 万人约 7.6–8.6 MB、100 万人约 76–86 MB，这是**容量估算**不是 C1 性能门槛。
- 稀疏 `skills` 的规范顺序按 `skill_id` 字符串升序编码，保证规范哈希稳定；零值项在归一化时删除，缺项≡0。不得用“技能索引位置”当持久 id（目录重排只换目录，不换运行时技能归属）。
- `reputation_proj_refs` 最多 2 个键；无缓存投影不影响人作为人的任何行为（声誉由 07 印象查询驱动，不读缓存作真值）。

### 5.2 细算附加层

- 04 的细算 `emotions`、`affect_updates`、`appraisal_records`、`person_details`、全量 `ties` 展开缓存、最近事件索引、文本缓存可只对 `lod='detailed'` 的人保持。它们**不包含**第二份属性/技能/情绪权威；只可引用或按 §4.11 与 `emotion_pack_u16` 同 tick 一致。详细层可更多来源/文本/全关系展开与预取，不决定能不能算 24 属性/12 情绪（契约 C.1）。
- 细算公式/半衰期/评估频率读 04；`emotion_last_tick` 是唯一衰减基准；以日给参数须先 `×24`。

### 5.3 派生缓存表（`indexes_caches` 或同名可弃表；不是规范事实）

允许派生、必须带 `basis_seq`（或 `basis_event_seq`）与 `rule_digest`、可随时重算丢弃的包括：
- 有效属性/显示属性（基础 24 属性 + 状态/装备等按 04/10 的显示修正；不回写 `attributes_u8`）；健康带 `health_band`；年龄阶段显示。
- `ties` 按 `source` 的热边/前 K 展示缓存与 CSR 索引（**`formal_refs` 与正式义务不因 K 上限丢**，全量 `ties` 才是权威；截断只发生在缓存视图）。按 target 反向查询索引。 
- 库存合计、家畜汇总、地图统计、期望值/分布等展示（不参与抽样结算、不写回）。
- `reputation_proj_q` 是**可弃的声誉查询投影**（§4.14），不是本 `indexes_caches` 的私有副本；它是表但派生/可重建，规范 `state_hash` 计算排除它（§7.1）。
- 文本缓存（LLM/模板渲染的文本）以内容寻址存；不进 `ruleset_hash`/`state_hash`/事件事实。
**不再列**：`emotion_pack_u16`（它是权威，不是派生）；`reputation_q` 之类人上标量（已删）。

---

## 6. 完整性不变量（全部可机械校验）

1. **引用闭包**：所有 `Ref` 的 `(kind,id)` 命中对应表的既有行；目录 id（O/R/T/P 工艺/技能/资源）命中已绑定版本；`owner_ref`/`holder_ref`/`location_ref`/`rights_transitions.object_ref` 的类型正确；`object_kind` 与 `object_ref.kind` 对应。未知引用即错误，无 `UNK_*`。
2. **不可双归属**：`ObjectInstance.owner_ref`、`ResourceStock.owner_ref`、plot 的 active owner tenure 单槽；任一对象任一时刻只有一个完整 owner（null 仅无主自然存量/未归属）。`holder_ref`、`RightHolding`、`RoleAssignment`、`Tie` 均不构成第二个 owner。
3. **单位显式**：数量必须带 `unit_code`；`quantity.amount`/`delta`/`standing_stock_q` 是整数；换算只在 12 的 UnitRegistry；同一数量/流水的单位一致。`flow_state` 的净流量按同单位整数算术；不相符拒收。
4. **库存/存量的守恒**：每个 `stock_ledger` 行有 `event_id`/`tx_id` 且不物理变；`inventory_lot` 的 `quantity.amount = Σ delta`（从创建或期初 adjust 起）；`ecological_pool` 的 `standing_stock_q` 的每次变动有同期流水且与 `flow_state.net_flow_q` 一致（按 03 的结算规则）；`quantity.amount == standing_stock_q`（生态池双列相等）。无流水/负数量/负存量拒收。
5. **多重角色不混同所有权**：一个人可多条 `RoleAssignment`/双向 `Tie`/多限权/多租佃；这些不复制 `Person`，不产生第二 owner；同 `(holder_ref,scope_ref,role_kind)` 的 active 行不重叠；同 plot 同 tick active owner ≤1。
6. **历史不回写**：`events`、`stock_ledger`、已发生的 `rights_transitions` 不被改数值（只有状态迁移）；结束用 `ended_tick`/终态；旧 blueprint 不就地改（用 `revision_of`）；`right_id`/`event_id`/`people` 等 id 不复用。
7. **LOD 不改事实**：任何 `lod` 切换/缓存变化/文本生成不得改变 §5.1 的权威字段或 `ties`、库存、权利、owner；不得消耗 R 随机数重新决定它们。
8. **q 与时间**：`attributes_u8` 每项 3..18；`emotion_pack_u16` 12 项每项 0..10000；`skills[].grade` 0..100、`xp`≥0 整数；所有 `*_tick` 是 int64（无 float/null 必填空）；`emotion_last_tick` 非空；细算 `intensity_q` 与 pack 同 tick 一致。
9. **声誉非真相**：`reputation_proj_q` 行要么可由 07 的当前印象/报告重算同意，要么是过期缓存（stale）；null/缺行是 unknown 不是 0；任何其他表不得存 `fame/prestige/notoriety` 独立字段。修改投影不产生事件、不影响 `state_hash`。
10. **产权守恒**：每个 `RightHolding` 属于一个有效 `legal_order_ref`，`right_kind` 五值，`share_ppm∈[0,1e6]` 且同 key 的 active 之和 ≤1e6；`valid_to_tick` 不得先于 `valid_from_tick`；owner 只在单槽；`RightsTransition` 的 `idempotency_key` 唯一；`ClaimRecord` 不直接改 owner。
11. **事件/随机**：`events.seq` 连续无空洞；`event_id` 唯一；`R(...)` 审计在 `rng_audit`，同输入重放一致；`next_tick` 与已结算日志一致；`ruleset_hash` 不受派生缓存/LLM 文本影响。
12. **健康/人口引用与边界**：每个已建档人（含已故）有且仅有一行 `person_health`，其 `alive/phase/death_tick/death_event_id` 与 `persons.lifecycle` 同事务一致；每个 `birth_records` 行对应一个 `health.birth` 事件，`pregnancies.state="active"` 每 `mother_id` 至多一行且 `due_tick=conceive_tick+6480`；`health_events.event_id` 命中 `events`、只追加；`statuses.status_def_id`/`category`/`severity_q`/`effect_profile_ref`/`resolution` 均按 09 canonical 词条校验，`resolved_tick==null` 是活跃、`resolved_tick` 非空后仍保留历史，已死者不得新增活跃状态；同 `(subject_ref,status_def_id)` 至多一个活跃 status。02 不校验也不重算 09 的阈值/概率。

---

## 7. 序列化、快照、迁移与重放

### 7.1 规范编码与哈希

- 规范编码：UTF-8、无 BOM、JSON（RFC 8259）；对象键按 Unicode 码点升序、无多余空白；字符串 NFC；仅整数/布尔/null/字符串/数组/对象——**不用浮点**（运行时内部浮点 `e`/`t` 不入库）；缺省=省略该键，显式 null 仅在 schema 允许处；数组顺序有意义（除规范里声明为集合的数组按 `(kind,id)` 或字符串升序归一化）；ID 字符串大小写敏感。
- **`state_hash = sha256(canonical_json(authoritative_state))`**。`authoritative_state` 是 `WorldState` 除去 `indexes_caches`、纯文本缓存、`reputation_proj_q` 等声明为派生的表的投影；`state_hash` 输入包含 `state_schema_version`、`seed`、`ruleset_hash`、`catalog_binding`、`rule_binding`、`next_tick`、`journal`、全部权威表。`reputation_proj_q` 不进 hash（可重建缓存）；`llm`/UI 文本永不进。目录 `digest`、规则 `config_digest` 进 hash 以免错配目录的静默漂移。
- 读入校验：`state_schema_version` 精确匹配 `1.0.0` 才可严格装载；其他版本必先迁移；`ruleset_hash` 不符即拒（或显式迁移测试模式，不得生产静默接受）。

### 7.2 快照包络与文件格式

```text
Snapshot {
  format: "world-state/1.0"
  state_schema_version: "1.0.0"
  saved_at_tick: int64
  state_hash: "sha256:<hex>"        // canonical(authoritative_state)
  catalog_binding: {...}            // 与 state.catalog_binding 一致
  state: WorldState                 // 规范权威状态（含可为空的派生表；不含 indexes_caches）
  indexes_caches?: {...}            // 可省略；恢复时重建，不参与 hash，不要求与保存时相等
  producer: {module, version, ruleset_hash}
  migration?: {from: "0.2.0", applied: string[]}   // 仅迁移输出可带；不改变 state_hash 输入，除 version 本身
}
```
- 快照/检查点与命令日志的 checkpoint-replay 遵循 01：`world-state` 文件是权威全量；`events`+`command_log`+`tick_log` 是可重放增量。hash 不覆盖可弃缓存。`saved_at_tick` 必须与 `next_tick-1` 一致（快照已结算到的最后 tick）。
- 同一权威状态两次编码必须字节相等（字节级稳定）；JSON 解析后按规范编码再 hash 应等于 `state_hash`；快照写入前校验 hash，加载时再校验。

### 7.3 迁移

**v0.2 草案 → v1.0（唯一合法入口；一次性）**：输入为旧 `state_schema_version:"0.2.0"` 快照。迁移程序输出新快照 + `migration_report`（报告不属权威表，放 `derived/` 或快照 `migration` 字段）。规则：
1. 丢弃 `indexes_caches`、任何 `unresolved_refs`、旧 `reputation_q` 字段与动态文本缓存；`state_schema_version` 置 `"1.0.0"`，`next_tick` 不变。
2. **旧物件引用**：按**显式迁移映射** `{legacy_object_ref -> real object_def_id}` 修复（不是模糊匹配）。旧夹具的 `UNK_OBJ_TROUGH` 经“喂食槽”的 name/alias 精确匹配映射到 `O0069`（真实目录），保留原 `OBJ` 实例 id/所属/位置/数量（仅换 `object_def_id`）。若旧档只有槽实例，迁移成功。**`UNK_OBJ_PIG` 没有对应 ObjectDef**：含它的旧档迁移失败（`unmapped_object_def`），不得伪造 `O####`、不得把它塞成别的器物、不得新建 `UNK` 允许列表；报告给出原对象与原因（旧猪实例按 §4.7 归 03 畜群子账另建，不属此 ObjectInstance 迁移）。`object_def_id` 已是真实 id 的旧档通过校验。
3. **旧 `relationships` 行**：不换算为 `Tie` 权重（量纲/证据集不同，无 07 证据不编造）。`person→person` 且带 07 正式依据的，由 07 审核后重建两条有向 `Tie`；其余（如 `caretaker_of` 指向物件）不迁入运行态，逐条进 `migration_report` 后丢弃。迁移后必须无 `relationships` 表、`ties` 只含合法 07 形状。
4. **旧 `reputation_q`**：整个删除，不产生 `reputation_proj_q` 行（旧值无 07 私人印象证据，不能伪造投影）；`reputation_proj_refs` 不生成。需要展示的时由 07 以当前证据重算。旧 fame/prestige/notoriety 不保留列。
5. **旧 `plot_tenures.role_kind='use_right'`**：若存在可解析的 `source_event_id` 对应的 05 legal_order/法令，按 §4.15 迁为 `right_holdings`：`right_kind='use'`、`object_kind='plot'`、`object_ref=plot_id`、`holder_ref` 不变、`valid_from_tick=started_tick`、`valid_to_tick=ended_tick?`、`status = ended? 'extinguished':'active'`、`version=1`、`source_event_id` 保留；无合法 `legal_order_ref` 的草案行不得编造，进 `migration_report`（不静默造权）。`plot_tenures` 只保留 5 个合法 role_kind 行；其余不动。
6. **新增列默认**：`resource_stocks` 旧行 `stock_class='inventory_lot'`，所有生态扩展列 null；`version/revision` 从 1；`persons` 已有 24/12/稀疏技能的保持；缺少任何权威字段的旧行按错误处理（不补零/不重掷）。`ties` 新表空；`right_holdings`/`rights_transitions`/`claim_records`/`reputation_proj_q` 空表。
7. 目录/技能重排：运行时 `skills` 的键是 `skill_id` 字符串（不是技能目录下标）；迁移只比较 `skill_id` 并原值保留 grade/xp。目录升版若改名，按 06 的 alias/rename 映射表，不丢进度。任何无法映射的旧 skill id 保留在 `migration_report` 并拒绝该条迁移（不静默丢）。
8. 迁移后严格校验 §6 全部；重算 `state_hash`；写新快照。迁移须幂等：对同输入再次运行或对已是 1.0.0 的档运行给出 `already_migrated`（不双写）。
9. 回滚策略：旧档只读保留，迁移写新档；不得原地覆盖旧文件（快照版本化）。旧 `0.2.0` 不可再被运行时装载。

---

## 8. 统一夹具 F0（v1.0 版）与形状示例

**F0 口径**：`state_schema_version` `"1.0.0"`；`next_tick=1001`（已结算到 tick 1000）；一个聚落、一块地、一户、两名活着且均为 `lod='light'` 的人（李禾 P000001、李土 P000002）、一只真实的喂食槽实例（old trough → 新 `OBJ000001`，`object_def_id "O0069"`）、槽内一批 2500 `g_dm` 的 R0044 饲草、两条相反方向的 `ties`。**没有猪实例**（真实目录无活体猪 ObjectDef，见 §4.7/§10）；没有 `UNK_*`；没有 `relationships`；没有 `reputation_q`。所有时间为整数 tick；所有字段符合 §4。`<fixture-pin>` 由测试装载器按所绑目录字节摘要替换；示例为可读性省略了 `indexes_caches` 与 04 细算附加表（它们可为空/不存在）。

```json
{
  "state_schema_version": "1.0.0",
  "world_id": "W000001",
  "seed": "fixture-seed-2026-12-23",
  "ruleset_hash": "<fixture-pin>",
  "next_tick": 1001,
  "catalog_binding": {
    "knowledge": {"version": "r0.1", "digest": "<fixture-pin>"},
    "resources": {"version": "r0.1", "digest": "<fixture-pin>"},
    "objects": {"catalog": "data/objects/objects.jsonl", "schema_version": "0.2", "digest": "<fixture-pin>"},
    "units": {"version": "r0.1", "digest": "<fixture-pin>"},
    "event_cards": {"version": "r0.1", "digest": "<fixture-pin>"}
  },
  "rule_binding": {
    "ordering": {"attributes": "v1.0", "skills_digest": "<fixture-pin>", "emotions": "q-u16-v1.0"},
    "mechanics": {"config_digest": "<fixture-pin>", "check_resolver": "workstream-10"}
  },
  "id_allocator": {"P": 3, "HH": 2, "SET": 2, "PLOT": 2, "OBJ": 2, "STK": 2, "TEN": 1, "RGT": 1, "RTR": 1, "CLM": 1},
  "journal": {"next_seq": 1, "head_event_id": null, "tick_log_head": null, "command_log_head": null},
  "tables": {
    "settlements": [
      {"settlement_id": "SET000001", "display_name": "河湾村",
       "lifecycle": {"state": "active", "started_tick": 0},
       "center_plot_id": {"kind": "plot", "id": "PLOT000001"},
       "created_tick": 0, "updated_tick": 0}
    ],
    "plots": [
      {"plot_id": "PLOT000001", "settlement_id": {"kind": "settlement", "id": "SET000001"},
       "geometry_ref": "fixture-cell:12,7", "area": {"amount": 1200, "unit_code": "m2"},
       "plot_state": {}, "created_tick": 0, "updated_tick": 0}
    ],
    "households": [
      {"household_id": "HH000001", "display_name": "李禾户",
       "lifecycle": {"state": "active", "started_tick": 0},
       "primary_residence_plot_id": {"kind": "plot", "id": "PLOT000001"},
       "created_tick": 0, "updated_tick": 0}
    ],
    "persons": [
      {"person_id": "P000001", "display_name": "李禾", "sex": "female", "birth_tick": -8000,
       "lifecycle": {"state": "alive", "started_tick": -8000}, "lod": "light",
       "primary_household_id": {"kind": "household", "id": "HH000001"},
       "current_plot_id": {"kind": "plot", "id": "PLOT000001"},
       "attributes_u8": [10, 11, 9, 12, 11, 10, 9, 10, 11, 10, 9, 10, 8, 11, 9, 8, 12, 5, 7, 12, 10, 11, 9, 8],
       "skills": {"F05": {"grade": 28, "xp": 420}},
       "emotion_pack_u16": [1200, 0, 0, 0, 1800, 0, 0, 0, 0, 0, 0, 0],
       "emotion_last_tick": 1000, "created_tick": 0, "updated_tick": 1000},
      {"person_id": "P000002", "display_name": "李土", "sex": "male", "birth_tick": -8300,
       "lifecycle": {"state": "alive", "started_tick": -8300}, "lod": "light",
       "primary_household_id": {"kind": "household", "id": "HH000001"},
       "current_plot_id": {"kind": "plot", "id": "PLOT000001"},
       "attributes_u8": [11, 12, 10, 13, 12, 11, 9, 10, 10, 11, 9, 10, 9, 10, 11, 9, 10, 9, 10, 11, 10, 9, 10, 9],
       "skills": {},
       "emotion_pack_u16": [800, 200, 0, 0, 1500, 0, 0, 0, 300, 0, 0, 180],
       "emotion_last_tick": 1000, "created_tick": 0, "updated_tick": 1000}
    ],
    "plot_tenures": [],
    "right_holdings": [],
    "rights_transitions": [],
    "claim_records": [],
    "object_instances": [
      {"object_id": "OBJ000001", "object_def_id": "O0069", "display_name": "槽",
       "owner_ref": {"kind": "household", "id": "HH000001"},
       "holder_ref": {"kind": "person", "id": "P000001"},
       "location_ref": {"kind": "plot", "id": "PLOT000001"},
       "lifecycle": {"state": "intact", "started_tick": 0},
       "instance_state": {"intact": true}, "condition_q": null,
       "created_tick": 0, "updated_tick": 1000, "revision": 1}
    ],
    "resource_stocks": [
      {"stock_id": "STK000001", "resource_id": "R0044",
       "quantity": {"amount": 2500, "unit_code": "g_dm"},
       "owner_ref": {"kind": "household", "id": "HH000001"},
       "location_ref": {"kind": "object_instance", "id": "OBJ000001"},
       "quality_q": null, "state": "available",
       "provenance": {"event_id": null, "parent_stock_ids": []},
       "stock_class": "inventory_lot",
       "standing_stock_q": null, "carrying_capacity_q": null, "stock_floor_q": null,
       "flow_state": null, "ecological_state": null, "regen_rate": null,
       "depletion_state": null, "ecology_updated_tick": null,
       "created_tick": 0, "updated_tick": 1000, "revision": 1}
    ],
    "stock_ledger": [],
    "ties": [
      {"source": {"kind": "person", "id": "P000001"}, "target": {"kind": "person", "id": "P000002"},
       "types": ["acquaintance"],
       "weights": {"intimacy": 62, "affect": 45, "trust": 70, "tension": 12, "favor": 0},
       "formal_refs": {}, "last_contact_tick": 998, "last_update_tick": 1000, "revision": 3, "last_evidence_ids": []},
      {"source": {"kind": "person", "id": "P000002"}, "target": {"kind": "person", "id": "P000001"},
       "types": ["acquaintance"],
       "weights": {"intimacy": 58, "affect": 40, "trust": 66, "tension": 15, "favor": 0},
       "formal_refs": {}, "last_contact_tick": 998, "last_update_tick": 1000, "revision": 2, "last_evidence_ids": []}
    ],
    "reputation_proj_q": [],
    "role_assignments": [],
    "statuses": [],
    "knowledge": [], "blueprints": [], "book_copies": [], "memories": [],
    "events": [], "tick_log": [], "command_log": []
  }
}
```

**F0 读法**：

- `OBJ000001` 是真实 `O0069 喂食槽` 的实例（`object_def_id` 必须精确指向 `O0069`）；槽归户 `HH000001` 所有，`P000001` 只是保管/使用者（`holder_ref` 非 owner）。`STK000001` 是 R0044 的 2500 克干物质库存，位于槽内（位置链 `PLOT000001 ← OBJ000001 ← STK000001`；对象槽在 plot，库存的 `location_ref` 是槽）；只有 `HH000001` 一个 owner，没有第二 owner。`quantity.unit_code "g_dm"` 是 12 的 UnitRegistry 登记的克干物质（目录资源 `R0044.unit` 标 "kg 干物质"；整数表示用克，`1 kg dm = 1000 g_dm`，换算归 12）。旧夹具的 2500 不变，但单位名明确；`quality_q:null` 是未评估（unknown），不是 0。
- 两个人都是 `lod='light'`，但都有完整 24 属性（每项 3..18）、12 情绪（0..10000）、`emotion_last_tick=1000`、稀疏 `skills`（P000001 会 `F05`，P000002 为空 `{}`）；不得因为 light 就省略它们。`emotion_pack_u16` 是当前权威 q，不是某个细算缓存。
- 两条 `ties` 是 `P000001→P000002` 与反向各一条，`weights` 五维全在范围内；没有 `relationship_id`/`dimensions`/`ended_tick`。`reputation_proj_q` 为空表示声誉 `unknown`（尚未由 07 计算），不是“所有人声誉 0”。
- `next_tick=1001`，已结算到 tick 1000；所有 `*_tick` 为整数；`ruleset_hash` 与目录 digest 解引用 `<fixture-pin>`。
- 外部事件日志与库存流水不在初始切片中；真实存档的每次数量变化必须同时产生 `events` 与 `stock_ledger`（§6.4）。

**形状示例（不属于 F0；用于说明 §4.14–§4.17 字段，引用 id 仅示意）**

```json
// reputation_proj_q 一行（07 的缓存投影；展示 q/100）
{"subject_ref": {"kind": "person", "id": "P000001"},
 "scope_key": "settlement:SET000001", "audience_key": "adults:SET000001",
 "as_of_tick": 1000, "recognition_q": 2500, "esteem_q": 5200, "trust_q": 6100,
 "infamy_q": 100, "n_eff": 12, "confidence_q": 4000}

// right_holdings 一行（限定 use；不是第二 owner）
{"right_id": "RGT000001", "legal_order_ref": {"kind": "legal_order", "id": "LO000123"},
 "holder_ref": {"kind": "person", "id": "P000002"},
 "object_kind": "object", "object_ref": {"kind": "object_instance", "id": "OBJ000001"},
 "right_kind": "use", "scope_layer": null, "scope_place_ref": null, "share_ppm": null,
 "valid_from_tick": 1000, "valid_to_tick": 1440,
 "source_event_id": {"kind": "event", "id": "EVT000001"},
 "status": "active", "version": 1}

// rights_transitions 一行（完整槽转移凭证；不在此表查 owner）
{"transfer_id": "RTR000001", "legal_order_ref": {"kind": "legal_order", "id": "LO000124"},
 "object_kind": "stock", "object_ref": {"kind": "resource_stock", "id": "STK000001"},
 "title_kind": "full", "from_holder_ref": {"kind": "household", "id": "HH000001"},
 "to_holder_ref": {"kind": "household", "id": "HH000002"}, "right_id": null,
 "mode": "sale", "consideration_ref": null, "authority_ref": null,
 "source_document_refs": [{"kind": "other", "id": "DOC000001"}], "witness_refs": [],
 "effective_tick": 1500, "recorded_tick": 1490, "expected_version": 1,
 "idempotency_key": "sale:LO000124:1", "status": "validated"}

// claim_records 一行（recognized 也不直接改 owner）
{"claim_id": "CLM000001", "claimant_ref": {"kind": "person", "id": "P000002"},
 "asserted_legal_order_ref": {"kind": "legal_order", "id": "LO000125"},
 "object_ref": {"kind": "plot", "id": "PLOT000001"},
 "claimed_title_kind": "limited", "claimed_right_kind": "use",
 "basis_refs": [{"kind": "event", "id": "EVT000002"}], "evidence_ids": [{"kind": "event", "id": "EVT000003"}],
 "status": "asserted", "authority_ref": null, "created_tick": 1500}
```

---

## 9. 验收基准 BM-DATA（等级按契约 E；C1 = Integrated MVP-0 唯一合格线）

**统一夹具**：F0（§8）钉住真实 `data/objects` 目录（`objects.jsonl` 260 条 `O0001–O0260`；`catalog_meta.json` schema 0.2）与各自规则/目录 digest；规范 JSON 编解码与 `validate(world_state)->errors[]` 是入口。严格模式**没有**“允许 UNK 的草稿夹具”，`UNK_*` 一律拒绝。C1 用例只依赖 F0 + 最小动作/事件；C2/C3 才扩展。

### BM-DATA-1 引用完整性与目录对齐（C1）
F0 经 `validate` 零错误；`OBJ000001.object_def_id=="O0069"` 命中真实目录；`objects.jsonl` 260 行 id 连续唯一（O0001–O0260），`catalog_meta.counts.objects==260`、categories 计数和=260；`catalog_binding.objects.schema_version=="0.2"` 与 digest 同实读文件；O0069→`recipe_ids ["R0069"]`、`process_ids ["P0069"]` 均可在 `object_recipes.jsonl`/`craft_processes.jsonl` 命中；`person.skills` 的键在 skills 目录命中。坏例全部被拒并给路径：不存在的 tech id、把技能 id 当技术 id、把 `O0069` 当 `OBJ` 实例 id、kind 错（`owner_ref` 指向 plot）、`object_def_id:"UNK_OBJ_TROUGH"`、`object_def_id:"O9999"`。**不存在“UNK 可保留”的例外**。

### BM-DATA-2 不可双归属 / 单一位置（C1）
给 `OBJ000001` 设第二个 owner（把 owner 改成数组/新增第二条拥有记录）拒；`STK000001` 同时登记 HH 与 P 为 owner 拒；给同一 OBJ 两个 `location_ref` 拒；把 `STK000001` 的 location 设成自己或容器环拒。合法操作：`holder_ref` 由 P000001 改 P000002（保管变更）→ owner 仍 HH000001；给 OBJ000001 增加一条 `RightHolding`（use，holder P000002）→ 仍只有 HH 一个 owner；经 `RightsTransition(title_kind='full')` 生效后旧 owner 失权、新 owner 唯一；同 key active `role_kind='owner'` 的 plot_tenures 两行拒。不变量：任一时刻每对象 owner 单槽。

### BM-DATA-3 单位、库存与流水守恒（C1）
F0 `STK000001`：R0044，2500 `g_dm`。转 500 到新 `STK000002`（同户/同槽）：2000 + 500 = 2500，两批新流水 `-500 transfer_out` 与 `+500 transfer_in` 同 `tx_id`，净和 0，合计不变；后续 `consume 100 g_dm` → delta −100、reason consume、quantity 2000→1900，合计相应减 100 且理由必须显式。拒：负数数量、余额为负、`unit_code` 不一致/缺单位、无流水改数量、流水引用不存在的 stock、不存在的 R id、整数溢出。`quality_q=null` 不当 0。消耗/损耗/浪费均须 `reason` 与 `event_id`；同一事务要么全写要么全不写。`g_dm` 由测试 UnitRegistry 登记（12）。

### BM-DATA-4 规范序列化回环（C1）
F0（含真实对象引用、稀疏技能、24 属性、12 情绪、两条 ties、空投影）编码→解码→再编码，`state_hash` 两次一致且字节级相同；整数不漂移（无 float：`attributes_u8` 是 int，`emotion_pack_u16` 是 int，tick 是 int）；缺省可选字段不带，显式 null 依 schema；改变 `indexes_caches`、文本缓存或 `reputation_proj_q`（派生）不改变 `state_hash`；而改任一权威字段（如把 `trust` 70→71 或 `xo`/`xp` 改）必改变。`state_schema_version` 仅 `"1.0.0"` 严格装载；`0.2.0` 需 §7.3 迁移后被接受；`ruleset_hash` 不匹配拒。

### BM-DATA-5 晋升/降级数据不丢（C1）
从 F0（两人均 light）取 S0 → 把 P000001 升 detailed（S1）→ 降 light（S2）→ 再升 detailed（S3）。除 `lod`/`last_promoted_tick`/`last_demoted_tick`/缓存字段外：`persons` 的 `attributes_u8[24]`、稀疏 `skills`、`emotion_pack_u16[12]`、`emotion_last_tick`、库存/物件/owner/`ties`/`rents` 等全部逐字段等于 S0；`emotion_pack_u16` 与升格时细算 `emotions.intensity_q` 对每一位一致（若 04 展开）；不消耗 `R(...)`、不重掷属性/情绪；首次展开的细档存档可恢复，重升格得到同一细档状态而不是两套；降格不能把 P000002 的 light 权威字段删掉（仍 24/12/技能）。全程 `ties` 反向两条都保留。

### BM-DATA-6 轻量人各自掷骰 / 观察不变性（C1）
同 seed 两跑：A 从不观察 P000001/P000002，B 展示聚合仪表盘、把 P000001 反复升降格并展示两人显示属性。两跑核心事实（事件、库存、关系、情绪 q、属性）一致；B 不因展示改任何 q/权重；另直接验算轻量人的键控抽样：`R(...)` 取出的 u64 与按契约 B 公式手算一致，记录的 `rng_audit` 可供复算；期望值/聚合不替代行动者抽样，观察不改键/不加入共享 RNG 流。P000002（light）情绪按 q 衰减正确（04 规则），不因从未 detailed 而瘫痪。

### BM-DATA-7 生命周期与 ID 不复用（C1）
人 dead、户 dissolved、OBJ destroyed、STK consumed 后，`id_allocator` 仍递增派新 id；旧 id 永不再发；旧记录仍可解析（`lifecycle`/ended_tick/状态），引用不被改写。新 ID > allocator 现有序列；合并/拆分用 `merged_into`/`split_from` 或 05 关系表，不覆盖旧行。`right_id`/`rights_transition id`/`event_id` 同样不复用（撤销用新事件+新 transition，不留空再发）。终态不是删除：`right_holdings.status='extinguished'` 行仍可查。

### BM-DATA-8 目录绑定与 v0.2→v1.0 迁移（真实 object id 重跑）（C1）
1. **目录实读断言**：`objects.jsonl` 260 行、id 连续唯一 `O0001–O0260`；抽取 `O0069` 断言 `name=="喂食槽"`、`aliases` 含 `"食槽","猪槽","饲槽"`、`category=="农牧与手工业"`、`scope==["家户"]`、`kind=="农畜器具"`、`functions` 为 3 条 `{type,effect,note}`、`materials` 为材料标签数组、`parameters` 为对象且 `parameters["长"]` 是含区间的文本 `"约0.8–3米"`、`recipe_ids==["R0069"]`、`process_ids==["P0069"]`、**无 `section` 顶层键**；`catalog_meta` counts 与 categories 一致。读侧绑定器按真实键 `name/aliases/functions/materials/recipe_ids/process_ids/parameters` 取值；若出现旧缩写 `f/n/m/r/pr/par` 作 schema 字段即失败（负例）。
2. **迁移成功例**：取 v0.2 旧夹具（只有 `UNK_OBJ_TROUGH` 的槽实例、旧 `relationships` 的 `P000001→OBJ000001 caretaker_of` 一条、`reputation_q` 四个旧数、无 `use_right`），走 §7.3：`UNK_OBJ_TROUGH` 经显式映射（name/alias 精确匹配喂食槽）→ `object_def_id:"O0069"`；`OBJ` 实例 id/owner/holder/location 与 `STK000001` 2500 g 等保留；`caretaker_of` 不能成为 Tie（target 是物件）→ 只进迁移报告、不入 `ties`；`reputation_q` 删除且不造投影；`state_schema_version=="1.0.0"`、`next_tick==1001`；无 `relationships`、无 `reputation_q`、无 `UNK_*`；迁移报告含 `unmapped/legacy_dropped` 明细；迁移后 `validate` 零错误；再次装载成功。相同输入迁移两次→同输出（或第二次报 already_migrated）且不双写。
3. **迁移失败例（闭失败）**：保留 `object_def_id:"UNK_OBJ_PIG"` 的旧猪实例的 v0.2 档，迁移必须拒绝并报 `unmapped_object_def`/`UNK_OBJ_PIG`，不得生成 v1.0 快照、不得伪造成其它 O####、不得把它换成 `OBJ` 器物或删除含它的库存作“成功”；报告写原因，由 03 畜群子账另行重建（§4.7）。另一负例：旧档案引 `O9999`/`R9999` 同样拒绝。
4. **技能迁移**：构造旧档 `skills` 按旧目录下标重排/新增技能 id 的版本迁移，断言按 `skill_id` 保留 `grade/xp`（P000001 的 F05 仍 grade 28 xp 420），不因目录换序丢/改；无法映射的旧 skill 进报告并拒（不静默丢）。
5. **迁移后实读重绑**：用迁移后的状态实例化 `ObjectInstance`，`object_def_id=="O0069"` 可重新加载目录完整 `functions/materials/parameters`；两次装载同 digest；`state_hash` 是迁移后重算的，旧 `state_hash` 不沿用。

### BM-DATA-9 事件原子性 / 幂等 / 重放（C0）
一个事务同时：写 `stock_ledger` 两行（转 100 g_dm 从 STK000001 到新 STK000002）、更新 `STK000001.quantity` 与 owner、更新一条 `ties`（`weights.trust`、`revision++`）、新增 `statuses` 一行（如急性饥饿）、追加 `events` 一行并推进 `next_tick`。在写盘前注入失败：全无变化（state_hash、seq、流水皆同）。同 `event_id`/`tx_id` 重试两次只生效一次（库存扣减不双、tie revision 只加一次、event 一条）。从上一 checkpoint 的事件+command_log 按 01 重放到目标 next_tick，得到同 state_hash；删/改 `rng_audit` 或 `effects` 后重放必须失败并报 hash/审计不符；`events.seq` 连续、无空洞；`before_after_refs`/账可核。C0 只验这条内核链；C1 的系统级 replay 也须通过同一链。

### BM-DATA-10 多重角色与单值约束并存（C1）
给 P000001 同时多条 `RoleAssignment`（不同 scope_ref/role_kind，如 household_head、steward）、两条方向 ties、两条限权（use/income 不同 right kind 或不同物）、一条 tenure tenant：全部可共存、各自可结束留区间；给同一 `(holder_ref, scope_ref, role_kind)` 加两个重叠 active 行拒；给同一 plot 两个 active owner tenure 拒；同 `right_kind` 的 active `share_ppm` 之和 >1e6 拒（单条 >1e6 拒）；给同一 `(source,target)` 重复 tie 行拒（应 upsert 同键）；`persons` 不得因多角色被复制成多行/多个 owner；`holder_ref` 变更不写 owner。C1 不要求六类组织全部装载（那是 C2）。

### BM-DATA-11 时间、量纲与情绪 q（C0）
断言：`1 日=24 tick`、`30 日=720 tick`、`1 年=360 日=8640 tick`、`1 季=2160 tick`；`days_to_ticks(1.5)=36`、`months_to_ticks(1)=720`、`years_to_ticks(1)=8640`；任何持久 `*_tick` 字段为整数（`type(v) is int`），无 float，无必填空；F0 `next_tick=1001` 且已结算末 tick 1000。q：`e=0.51235→round_half_up(5123.5)=5124`；`e=1.2` clip→10000；`e<0` clip→0；`q=5123` 显示 `51.23` 不回写；`q=5123` 换算 `e=0.5123`；`emotion_pack_u16` 长度 12、每项 int 0..10000、顺序固定若错序拒绝；`attributes_u8` 长度 24、每项 3..18，越界拒。04 细算行若存在，与其 pack 同 tick 不一致→事务拒绝。构造含 `365` 的年率换算/字段被 schema 校验拒绝（仅允许 360 日年/8640 tick）；构造 float tick 被类型校验拒绝。用旧夹具 30 日租期→720 tick。

### BM-DATA-12 产权三表与单槽接合（C1）
- F0 加 `RGT000001`（use on OBJ000001, holder P000002, valid [1000,1440), status active, version 1）：合法，`OBJ000001.owner_ref` 仍 HH000001；`RightHolding` 的 `right_kind` 不在五值/加 `owner`/`full` 被拒；对 plot 加 `plot_tenures.role_kind='use_right'` 被枚举拒绝（必须走 right_holdings）；`valid_to_tick < valid_from_tick` 拒；`share_ppm>1e6` 拒。
- 到期：在 T=1440 校验该权不再 effective（即使 05 尚未批处理），owner 不变；有效 `RightsTransition`（title_kind='use'，right_id=RGT000001，mode 合法）将 holder 换为第三人→P000002 不再持有、owner 仍 HH；`expected_version` 旧值→拒绝；同 `idempotency_key` 再放→无第二次效果。
- 完整槽：对 PLOT000001 已有 owner tenure（owner=P000001）时发 `RightsTransition(title_kind='full', object_kind='plot', to_holder=HH000001, status='effective', effective_tick≤T)` → owner tenure 旧行 ended_tick=T、新行 holder HH000001 且 T 起 active owner 恰 1；`status='proposed'`/`validated` 未生效时所有权不变；`from_holder` 不匹配/过期 `expected_version`/第二次并发 full 转移只有一个成功；`rights_transitions` 不用于查询 owner（查询输出 owner 来自三个单槽）。
- 主张：加 `CLM000001`（claimed_title_kind='limited', claimed_right_kind='use', status='asserted'）→ owner 不变；置 `status='recognized'` → owner 仍不变；再另立有效 `RightsTransition` 才改 owner/限权；`recognized` 无 transition 不得改，`claimed_title_kind='full'` 时 `claimed_right_kind` 必须 null；`limited` 缺 `claimed_right_kind` 拒；`basis_refs`/`evidence_ids` 空拒；claim 状态 `asserted→withdrawn` 后 owner 不变且记录保留。

### BM-DATA-13 声誉投影与 unknown（C1）
`reputation_proj_q` 行：`recognition_q/esteem_q/trust_q/infamy_q` 均可空、范围 0..10000；`coverage 0.5123→5123`、`esteem 51.2→5120`、`trust 64.7→6470`、`infamy 0.3→30`；`as_of_tick`、`scope_key`、`audience_key` 必填，PK 三元；`n_eff` 非负整数。缺行或某维 null→读 API 返回 unknown；不得当 0 参与均值/排序（06/07 读取测试：所有人为 unknown 时均值仍 unknown，不是 0）；`recognition_q=0` 且 `n_eff>0` 明确为“已知无人识得”才是真 0。改投影行（如 esteem_q 5000→9000）不产生/不改 `events`、不改 `ties`、不改变 `state_hash`、不改 owner；07 重新投影覆盖之。断言 F0 两人中没有任何 `reputation_q`/fame/prestige/notoriety 独立字段；只有 `reputation_proj_q` 表与（可选）`reputation_proj_refs` 键。`as_of_tick` 早于当前 07 状态时标记 stale，读回 07 权威或显示 stale，不把旧缓存当新真值。

### BM-DATA-14 生态存量扩展与 05 BM-LAW 读取（C2）
在 C2 的池夹具（不在 C1 必须装）：把 STK 设 `stock_class='ecological_pool'`、`standing_stock_q=50000`、`quantity.amount=50000`（同 `unit_code`）、`carrying_capacity_q=100000`、`stock_floor_q=10000`、`regen_rate=4000`（万分比/年整数：4000=0.40/年）、`ecological_state="healthy"`、`depletion_state="none"`、`flow_state={as_of_tick:1000, inflow_q:4000, outflow_q:0, harvest_q:1000, natural_loss_q:0, net_flow_q:3000}`、`ecology_updated_tick=1000`；在下一结算：`standing_stock_q` 变 53000、`quantity.amount` 同步 53000、流水 `+3000`、flow_state 的 as_of 更新、state 一致；仅改 standing 不写流水/flow_state → 拒；`inventory_lot` 上留任一生态列非 null 或 `regen_rate=0` 冒充当生态池 → 拒；`stock_class='ecological_pool'` 而 `standing_stock_q` 缺失/不等 `quantity.amount` → 拒；从池采出 800 生成新 `inventory_lot`（location=plot，parent_stock_ids=[池]）并池减 800、流水成对；不可再生池 regen_rate=0 仍合法。05 的 BM-LAW-4/5/12 读这些列与 `right_holdings` 校验越采/限权/存亡，不另建同义字段。**本 BM 为 C2；C1 只要求 §4 字段在 schema 存在并可被读取序列化（BM-DATA-1 涵盖）。**

---

## 10. 跨文档收口状态（Lead v1.0.1，2026-12-23）

**状态：全部跨文档待办已关闭；本文的 schema 不再待其他 owner 确认。** 权威口径见 `00-integration-contract.md` §H。

| 原事项 | 收口裁定 |
|---|---|
| 05 三处类型/措辞 | fix-org 已修并经复核：`net_flow_q` 可负；`scope_place_ref` 是 `Ref|null`；产权生效条件为 `status='effective'` 且 `effective_tick ≤ T`。现行 05 与本文 §4.15–§4.17 一致。 |
| 03 年/日率与 Field | `regen_rate` 为整数万分比/年（`300=0.03/年`）；03 先算 `g_year,p(T)=(regen_rate/10000)×13 季节/生态因子`，再除以 360 得日率。全项目 360 日/年、1 tick=1 小时，不再有 365 日基。`StockPool` 的映射就按本文 §4.6 的 `standing_stock_q/carrying_capacity_q/stock_floor_q/regen_rate/ecological_state/depletion_state/flow_state`。畜群 `Herd` 仍归 03 子账；C1 不需要活体猪 ObjectDef。 |
| 04 情绪表名 | 统一 `emotions`（本文旧称已全改）；仍与 `persons.emotion_pack_u16[12]` 同 tick 同事务一致，pack 为权威容器。`t=T/24` 仅派生。 |
| 12 单位/配方 | 以 12 v1.0 的 `UnitRegistry` 与 `ExecutableRecipe` 为准；对象文本量必须编译后进库存，不得直接当数。`scope_layer` 取值以 05/12 登记为准。 |
| 06 字段 | `origin_role`/`first_authorship` 采用 06 当前字段；首次署名唯一性按 E.6。`knowledge.subject_ref` 以 06 目录 id 为准。 |
| 10 检定/09 状态 | 09 §3 是 canonical `status_defs`/severity 子档/`effect_profile` 的唯一 owner（10 个 canonical 状态）；10 是唯一 `CheckResolver` 并消费 09 的 `check_mods`（§1.6）。本文已登记 `statuses` 与 §4.20–§4.23 的 `person_health/pregnancies/birth_records/health_events`，只持字段与引用，不定义加成/DC/状态效应，也不保留 10 旧词条。 |
| 活体猪/试制/候选缺口 | C1 的牲畜用 03 畜群子账；`trials` 归 06 子账。候选/未链接是数据覆盖说明，不是运行引用。 |
| 共有/份额 | `share_ppm` 只表示同一限权的份额；共有物股权不在 C1，C2+ 再升版。 |
| 性能数字 | §5.1 是估算，不构成 C1 门槛；C3 才 profiling，规模/SLO 由契约 E 的 Integrated MVP-0 统一定义。 |

截至本收口，本文没有需要 lead 选择的接口或类型歧义；仍开放的是 `13-calibration-and-registry.md` 中列出的数值默认、阈值与性能标定（不是 schema 冲突，C1 用已登记默认值）。若未来要改字段/枚举，走新版本和迁移，不在原表上悄悄改名。

### 10.1 旧名/旧值迁移对照（只读迁移用，**不是 schema**）

| 旧稿（v0.2） | v1.0 处置 |
|---|---|
| `relationships`、`relationship_id/subject_ref/object_ref/kind/dimensions/started_tick/ended_tick/last_interaction_tick/source_event_id/evidence_event_ids` | 删除；用 `ties`（07 精确形状）；旧行不换算权重，见 §7.3-3 |
| `reputation_q`（fame/prestige/notoriety/trust） | 删除；用 `reputation_proj_q` 四维 `recognition/esteem/trust/infamy` 的 07 投影；旧名只作别名（fame≈recognition 覆盖、prestige≈esteem、notoriety≈infamy） |
| `plot_tenures.role_kind='use_right'` | 删除；改 `right_holdings`（`right_kind='use'`）；见 §7.3-5 |
| `f/n/m/r/pr/par` 草图字段 | 废止；真实字段 `functions/name/materials/recipe_ids/process_ids/parameters`，见 §4.7.1 |
| `UNK_OBJ_TROUGH` | 仅迁移映射到真实 `O0069`（喂食槽）；v1.0 无 UNK |
| `UNK_OBJ_PIG` | 无真实 ObjectDef；迁移拒绝；畜群归 03 子账 |
| 年率 `/365`、`t+1` 日、float tick | 360 日年 / 8640 tick；一律整数 tick；`t+1` 写 `+1 tick` 或月结 720 tick |
| 草稿 v0.2“物件目录尚未产出/为空”“待与 02 合并” | 删除；目录已落盘；字段以本文为准、02/05 对齐见 §10 |

> 以上旧名只出现在本迁移对照、§7.3 迁移规则与 BM 负例中，**不是任何现行字段**。除这些显式迁移/别名行外，当前 schema、示例、正文不得使用 `relationships`、`reputation_q`、`fame/prestige/notoriety`、`365`、`use_right`、`UNK_OBJ_*`、`f/n/m/r/pr/par` 作为字段名或合法值。
