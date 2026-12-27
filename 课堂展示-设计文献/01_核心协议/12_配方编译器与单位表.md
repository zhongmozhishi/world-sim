# 12. 配方编译器与单位注册表

> **集成修订 v1.0（2026-12-23）**　状态：可执行的设计契约，**未实现、未运行**。  
> 范围：`data/resources/*`、`data/objects/{objects,object_recipes,craft_processes,object_tech_links,material_resource_candidates}.jsonl`、03/04/06/10 的接口对齐。本文只拥有单位表、候选裁定、`ExecutableRecipe`、编译入口和运行时扣料规则；不拥有 03 库存账本、06 知识写入、10 检定与调度。

## 0. 先给结论

1. **原始资源表有 156 个资源；技术—资源 inputs 只有定性 `role/necessity`，没有 numeric quantity/unit，不能直接扣料。** 定量只取对象配方/替代配方或 10 的显式 ActionDef；`tech_resource_inputs` 只做资源/用途溯源。
2. **260 个物件配方中没有任何一个在本次交付里被宣布可量产。** 54 个材料标签只有 `candidate_hint`，11 个标签的 150 条 link 是 `needs_resource_link`；候选不是已链接，`resolved` 数暂为 0。对象配方还另有工具引用缺口（§3、§6）。
3. 编译器只允许**显式白名单 9 条**进入考虑：其中 **5 条当前编译为 executable**（采食、播种、收获、磨谷、粗原型试制，均来自 10 的模板），**4 条是 blocked/unresolved 目标**（木勺、喂食槽量产、石磨、纸）。其余 **270 条**不在白名单，一律 `non_executable`，不假装 260 个物件都能造。计数口径：260 个物件配方 + 10 v1.0.1 的 19 个 ActionDef（14 通用 + 5 健康动作）= 279 个候选；5 executable + 4 unresolved + 270 non_executable = 279。
4. **`NormalizedRecipe` 是 03 对编译结果的历史叫法，唯一结构是本文的 `ExecutableRecipe`。** 06 的 `RecipeVersion` 是不可变数值的版本包裹：`RecipeVersion.recipe_version_id` 指向 `compiled_recipe_id`，不是第二份 BOM。粗原型试制只产生 `ObjPrototype(status="prototype")` 和 draft 证据，不产生 validated 配方。
5. 时钟采用 01 的 **1 tick = 1 游戏小时，24 tick/日**；所有 `duration_ticks`、`valid_from_tick`、`validated_tick` 都是同一整数 tick 轴。00-H.1 已冻结全项目采用本时基（§9）。

## 1. 实际数据与复算口径

### 1.1 输入事实

| 来源 | 实测 | 编译器可用的事实 |
|---|---:|---|
| `data/resources/resources.jsonl` | 156 行 | `id,name,category,category_zh,unit,renewability,renewal_note,occurrence,spatial_form,world_hint,notes,schema_version`。`unit` 是资源描述字符串，不是 `unit_code`；须经 §2 映射，映射失败即不可编译。 |
| `data/resources/tech_resource_inputs.jsonl` | 567 行 | `tech_id,tech_name,domain,inputs,outputs,note,has_direct_resource_inputs,schema_version`；inputs 元素是 `resource_id,resource_name,role,necessity,note`（core/optional 等），**无 min/max/unit**。不得从 `necessity=core` 编造数量。 |
| `data/objects/object_recipes.jsonl` | 260 配方；155 个 alternatives（分布在 100 个主配方） | 主 `inputs` 721 行；替代 `inputs` 314 行；合计 1035 行。其中 **1032 行 `type="material"`**，3 行 `type="object"`（陶灯、铁锅、陶壶），不是材料。`min/max` 1035 行皆数值、`unit` 1035 行皆非空。`yield` 是非空文字，`waste` 多为文字区间，不是可直接入账的数量。 |
| 同上的标签/单位 | 主输入 62 标签/13 单位；替代输入 44 标签/10 单位；合计 68 标签/14 单位；材料独占 65 标签 | 1032 个 material occurrence 才有候选文件；3 个 `type="object"` 是物件输入，走 instance/stock_kind，绝不能当资源标签。 |
| `data/objects/object_tech_links.jsonl` | 849 条 recipe×material 去重 link | `material_links[].status`：`candidate_hint=699`、`needs_resource_link=150`；没有 `resolved`。去重后 849 条；`type="object"` 的 3 行无 material link，所以 1032 material occurrence ≠ 849 link ≠ 150 needs。 |
| `data/objects/material_resource_candidates.jsonl` | 65 行：54 `candidate_hint` + 11 `needs_resource_link` | 字段 `material,input_occurrences,status,candidates,note`。54 个 hint 覆盖 834 次 occurrence；11 个 needs 覆盖 198 次 occurrence；834+198=1032。150 是 link 行数，198 是这些标签在配方中的出现次数，二者不可互换。 |
| `data/objects/objects.jsonl` / `craft_processes.jsonl` | 各 260；object 260、process 260 | `object_recipes.output_object` 可连 objects；工艺含 `skill_ids,skill_names,tools,workstation,labor_days,duration_days,tech_refs,tool_object_refs,alternative_processes`。`tools` 名称与 `tool_object_refs` 不总一一对应。 |

**文件缺口（实测）**：任务消息提到的 `data/objects/resource_coverage_map.json` 在项目中不存在；`data/resources/` 也无同名文件。本表数字全部从上述 JSONL 直接复算，不引用该缺失文件。复算命令见附录 A。

### 1.2 材料标签与资源链接的实际分布

| 口径 | 总数 | resolved（已裁定连接） | candidate（仅候选） | unresolved |
|---|---:|---:|---:|---:|
| material 标签（65） | 65 | 0 | 54 | 11 |
| recipe×material link（849） | 849 | 0 | 699 | 150 |
| 11 个 unresolved 标签的 occurrence（198） | 198 | 0 | 0 | 198 |
| 54 个 candidate 标签的 occurrence（834） | 834 | 0 | 834 | 0 |

- 11 个 unresolved 标签依次是：**麻绳 97、石灰砂浆 33、茅草 23、瓦 16、木榫 13、土坯 6、铁箍 3、羽毛 3、磁石 2、蜡烛 1、藤 1**。它们的 `candidates` 全部为空，note 明说“留 TODO，不猜 resource_id”。
- 150 条 `needs_resource_link` 逐条见 §3.3；全部 `unresolved`，没有一条被偷偷升级为 `candidate` 或 `resolved`。其中有 64 条麻绳、26 条石灰砂浆等，不能把 150 条说成 150 种材料。
- 缺失的 3 个 `type="object"` 输入（陶灯 1 盏→O0024、铁锅 2–6 口→O0032、陶壶 2–4 只→O0023）已有 `object_id`，应读库存里的对象实例，不是给它们硬找 R id。它们在 `object_tech_links.material_links` 中缺失，属版本口径差，不是材料 needs。

## 2. `UnitRegistry`：单位、量纲、精度与换算

数量一律用十进制定点数 `Decimal` 或等价的整数最小单位；不得用二进制浮点累加库存。每条数量携带 `{amount, unit_code}`；进入账本前换成该量纲的基准单位，账本存整数最小单位（base quantum），记录原单位/原值仅供审计。`min_increment` 是换算到基准单位后的最小可表示步长，也是允许量化的唯一规则，禁止四舍五入暗改需求。

| `unit_code` | 源字符串/别名 | 量纲 `dimension` | 换算到基准（精确十进制） | 可小数 | 最小精度/步长 | 说明 |
|---|---|---|---:|---|---|---|
| `kg` | 公斤、千克 | mass（基准 g） | 1 kg = 1000 g | 是 | 0.001 kg = 1 g | 配方最常用质量；不得凭密度改写成体积。 |
| `g` | 克 | mass | 基准单位 | 否 | 1 g | 10 的 500/750 g 可精确表示；质量账本统一存整数克，不能写 0.5 g，需更细精度时另立版本。 |
| `t` | 吨、 tonnes | mass | 1 t = 1 000 000 g | 是 | 0.000001 t = 1 g | 只在替代配方出现 4 吨；与 `kg/g` 可换算但无质量到体积的跨量纲换算；允许小数吨也落到整数克。 |
| `m3` | 立方米（源文本"立方米"）、m³ | volume（基准 m³） | 1 m³ | 是 | 0.000001 m³ = 1 mL | 立木材积、水、木材体积；与 L 可换算。 |
| `L` | 升 | volume | 1 L = 0.001 m³ | 是 | 0.001 L = 1 mL | 1 m³ = 1000 L；0.04 m³ = 40 L。 |
| `m` | 米 | length（基准 m） | 1 m | 是 | 0.001 m = 1 mm | 只在少数配方出现，不能当件数。 |
| `m2` | 平方米 | area（基准 m²） | 1 m² | 是 | 0.000001 m² | 布料/面积素材；不与长度直接换算。 |
| `pcs` | 枚、个 | count_generic（计件，基准 件-equivalent） | 1 | **否** | 1 | 通用整件计数；`1.5`、`0.5` 枚必须拒绝；不把小数值吞成整数。 |
| `zhang` | 张 | count_tagged:张 | 1（同 tag 基准） | 否 | 1 | 纸的计数；不自动等于 `块`、`只`、`个`。 |
| `kuai` | 块 | count_tagged:块 | 1 | 否 | 1 | 计块；不把 1 块石头当 1 张纸。 |
| `zhan` | 盏 | count_tagged:盏 | 1 | 否 | 1 | 陶灯等计数。 |
| `zhi_only` | 只 | count_tagged:只 | 1 | 否 | 1 | 陶壶等计数；稳定 key 用 `count:只`。 |
| `zhi_stick` | 支 | count_tagged:支 | 1 | 否 | 1 | `支`与`只`分开登记，不互换；稳定 key 用 `count:支`，避免同音。 |
| `pian` | 片 | count_tagged:片 | 1 | 否 | 1 | 计片。 |
| `kou` | 口 | count_tagged:口 | 1 | 否 | 1 | 锅具等计数。 |
| `ba` | 把 | count_tagged:把 | 1 | 否 | 1 | 木勺产出单位；不能换成枚。 |
| `tiao` | 条 | count_tagged:条 | 1 | 否 | 1 | 喂食槽产出单位。 |
| `fu` | 副 | count_tagged:副 | 1 | 否 | 1 | 石磨产出单位。 |
| `person_day` | 人日 | labor_time（基准 人日） | 1 人日 | 是 | 0.01 人日 | 只用于工序劳动预算/计划；不得直接当库存扣减或自动加总成 tick。 |
| `tick` | tick、游戏小时 | time（基准 tick） | 1 tick = 1 游戏小时 | **否** | 1 tick | `duration_ticks`、`valid_from_tick`、`validated_tick` 共用；24 tick=1 日；人日换算须由排程决定，不硬编码一个固定小时数。 |

**规则 U1（解析）**：`resolve_unit(text)` 只认上表别名和大小写统一后的 `unit_code`；空白/未知/带量纲混拼（如“公斤/立方米”）→ `UnitError`。`公斤`→`kg`、`立方米`→`m3`、`升`→`L`；`枚/个`→`pcs`。源数据的所有 14 个 recipe 输入单位都已覆盖或明确标成独立 count tag。

**规则 U2（换算）**：`convert(q, from, to)` 当且仅当 dimension 相同、count tag 相同；`q_to = q × factor[from] / factor[to]`，用 Decimal 且分母整除到 `to.min_increment`，否则 `QuantumError`。`kg↔g↔t`、`m3↔L` 可；`张`/`枚`不跨 tag；**质量↔体积、面积↔长度、人日↔tick 一律拒绝，除非未来显式密度/排程表另立版本**。整数计数 `allow_decimal=false`：任何非整数或超过一步的小数拒绝，不静默 floor/ceil。

**规则 U3（显示与账本）**：账本库存存基准量（mass→g、volume→m³、generic count→件、tag count→各自 tag）；recipe 的原始 `qty_min/qty_max/unit_code` 不可变保留。展示时用原单位换算回来必须 exact；精度不足报错，不产生“-0.0000000001 库存”。`kWh` 是电力单位，本白名单未使用，不在 v1 注册表强行换算成焦耳；若 03 电力账本要接入，另立 `energy` 量纲条目并标注来源，不冒充已注册。

**与 02 的关系**：02 的 quantity 如有 `{amount, unit_code}`，`unit_code` 必须取本表稳定 key（`kg,g,t,m3,L,m,pcs,zhang,...,tick,person_day`），不接受把中文展示字符串当 key。02 的整数 `amount` 要与本表最小单位对齐：账本中用该量纲的整数 base quantum，`Decimal` 只存在编译/校验层。

## 3. 材料链接：候选裁定，不是替数据“猜结案”

### 3.1 两种状态机

- **candidate**：`material_resource_candidates.jsonl` 中 `status="candidate_hint"` 的 54 行。它们只是“可能有上游资源”的搜索提示；`relation` 常是“上游”而非同物（例如木材→R0018 立木蓄积）。候选可做 UI 提示、编译诊断、人工复核队列，**不能进入 `ExecutableRecipe.inputs[].resource_id` 作为已链接输入**。
- **unresolved**：11 个 `needs_resource_link` 标签、150 条 link，`candidates=[]`。不创建伪 R id，不把石灰砂浆写成 R0117 石灰、不把麻绳写成 R0023 纤维；只能登记阻断并给候选组件线索（线索也不是输入）。

### 3.2 裁定规则（按顺序，任一失败停止）

1. **状态门槛**：只有 raw `resolved` 或经变更审核写入的新 `resolved` 记录，才允许 `link_material(label) -> resource_id`。本次输入没有 resolved 记录，故输出显式 `unresolved_link`，不是猜 coin flip。
2. **同义/同名**：先按人工 curate 的 `label_alias` 精确匹配资源 `name/aliases`；只用通用语义猜测（如“木材”≈立木）不够。结果写入带版本、reviewer、basis、evidence 的 `material_link_policy`，不是运行时 LLM 临时决定。
3. **单位/量纲**：候选资源的 `unit` 经 U1 解析，且与配方标签需要的计量维度一致；木作配方 `木材 0.02–0.06 立方米` 不能直接连接“立木蓄积 R0018”当“已干材体积”，除非政策写清 standing→logs→sawn 的阶段转换、出材率、含水率/损耗、前后 `resource_id` 和允许的替代/退回；没有这些就保持 candidate/unresolved。`建筑石料` 的 t/m³ 双重文本也要先定计量库存口径，不能选一个数悄悄换。
4. **材质层级/上游**：同名不同 stage（原木→板材、纤维→绳、石灰→石灰砂浆、黏土→陶器）不能合并库存；上游候选只表示潜在投入物，不是直接替代。存在多个候选时按 `substitute_group` 显式登记可替代的已定连接；候选只有多个 hints 时不算可替代组。
5. **物料身份而非工具/物件**：`type="object"` 的陶灯/铁锅/陶壶从对象实例库存取，绝不当资源；工具实例不进入原料 inputs，见 §5 `tools`。`objects.materials` 标签只做目录，不做 BOM。
6. **审核输出**：`resolved` 需 `{material, resource_id, relation:"direct"|"converted_input", quantity_basis, unit_code, conversion_ref(if any), version, reviewer, evidence_refs}`。一个标签一个状态，不得因某条上下文能解释就批量把全部 occurrences 升级。

**本次结果**：54 个 hints 全保留 `candidate`；11 个 needs 全保留 `unresolved`；没有 resolved 条目。故所有依赖这些标签的对象配方都不能凭“先凑一个 id”进 executable。10 的粗原型 action 模板显式允许 `R0018/12 木质中间品`，这是 **ActionDef 的特例授权，仅限 ACT-TRIAL-TROUGH-ROUGH**；它不反推“木材”标签全局已 resolved，也不让 R0018 自动适用于木勺/石磨。

### 3.3 150 条 `needs_resource_link` 逐条登记

口径：每行是从 `object_tech_links.jsonl.material_links` 取出的 `(recipe_id, material)` link；`input_occurrences` 是该标签在 `material_resource_candidates.jsonl` 中的出现次数，不是该 recipe 的次数。所有行 `status=unresolved`、`candidate_resource_ids=[]`、`disposition=block compile; no inventory deduction; no guessed id`。完整逐条表如下（由实际 JSONL 生成，非手抄）：

| recipe_id | process_id | material（原始标签） | status | candidate_resource_ids | disposition |
|---|---|---|---|---|---|
| R0007 | P0007 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0011 | P0011 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0018 | P0018 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0033 | P0033 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0039 | P0039 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0041 | P0041 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0044 | P0044 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0047 | P0047 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0050 | P0050 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0051 | P0051 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0052 | P0052 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0053 | P0053 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0059 | P0059 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0071 | P0071 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0073 | P0073 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0079 | P0079 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0080 | P0080 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0081 | P0081 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0082 | P0082 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0092 | P0092 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0093 | P0093 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0097 | P0097 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0112 | P0112 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0113 | P0113 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0114 | P0114 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0115 | P0115 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0129 | P0129 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0130 | P0130 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0132 | P0132 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0133 | P0133 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0134 | P0134 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0161 | P0161 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0162 | P0162 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0166 | P0166 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0167 | P0167 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0169 | P0169 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0170 | P0170 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0171 | P0171 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0173 | P0173 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0174 | P0174 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0175 | P0175 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0176 | P0176 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0178 | P0178 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0179 | P0179 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0180 | P0180 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0181 | P0181 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0183 | P0183 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0184 | P0184 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0195 | P0195 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0229 | P0229 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0231 | P0231 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0233 | P0233 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0234 | P0234 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0236 | P0236 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0237 | P0237 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0238 | P0238 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0240 | P0240 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0241 | P0241 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0242 | P0242 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0243 | P0243 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0249 | P0249 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0250 | P0250 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0252 | P0252 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0254 | P0254 | 麻绳 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0031 | P0031 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0107 | P0107 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0108 | P0108 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0109 | P0109 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0110 | P0110 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0115 | P0115 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0116 | P0116 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0117 | P0117 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0118 | P0118 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0120 | P0120 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0121 | P0121 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0122 | P0122 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0123 | P0123 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0127 | P0127 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0131 | P0131 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0134 | P0134 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0136 | P0136 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0137 | P0137 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0140 | P0140 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0147 | P0147 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0148 | P0148 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0149 | P0149 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0150 | P0150 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0151 | P0151 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0153 | P0153 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0259 | P0259 | 石灰砂浆 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0041 | P0041 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0064 | P0064 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0065 | P0065 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0066 | P0066 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0067 | P0067 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0068 | P0068 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0075 | P0075 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0076 | P0076 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0100 | P0100 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0119 | P0119 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0137 | P0137 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0138 | P0138 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0143 | P0143 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0144 | P0144 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0145 | P0145 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0148 | P0148 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0155 | P0155 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0157 | P0157 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0207 | P0207 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0234 | P0234 | 茅草 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0142 | P0142 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0144 | P0144 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0147 | P0147 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0148 | P0148 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0149 | P0149 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0150 | P0150 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0151 | P0151 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0154 | P0154 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0156 | P0156 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0159 | P0159 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0207 | P0207 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0210 | P0210 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0259 | P0259 | 瓦 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0001 | P0001 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0002 | P0002 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0003 | P0003 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0004 | P0004 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0005 | P0005 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0006 | P0006 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0013 | P0013 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0014 | P0014 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0015 | P0015 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0016 | P0016 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0040 | P0040 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0084 | P0084 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0085 | P0085 | 木榫 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0031 | P0031 | 土坯 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0063 | P0063 | 土坯 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0065 | P0065 | 土坯 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0069 | P0069 | 土坯 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0076 | P0076 | 土坯 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0144 | P0144 | 土坯 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0045 | P0045 | 羽毛 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0250 | P0250 | 羽毛 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0039 | P0039 | 铁箍 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0042 | P0042 | 铁箍 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0043 | P0043 | 铁箍 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0177 | P0177 | 磁石 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0182 | P0182 | 藤 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |
| R0029 | P0029 | 蜡烛 | `unresolved` | `[]` | 阻断；不扣库存、不猜R号 |

### 3.4 54 个 candidate hint 的逐标签登记

这些行仍是 `candidate`。`candidate_resource_ids` 原样抄自 hints 的 `candidates.resource_id`；它是待审核线索，不是已连接输出。`relation` 可能是“上游/直接/替代”等，保留原义，不当作同库存。

| material（原始标签） | input_occurrences | raw status | candidate_resource_ids（仅 hints，非连接） | relation |
|---|---:|---|---|---|
| 木材 | 223 | `candidate`（源 `candidate_hint`） | `R0018` | 上游 |
| 建筑石料 | 94 | `candidate`（源 `candidate_hint`） | `R0056` | 名称包含 |
| 熟铁 | 64 | `candidate`（源 `candidate_hint`） | `R0105` | 直接 |
| 普通黏土 | 56 | `candidate`（源 `candidate_hint`） | `R0058` | 直接 |
| 竹材 | 48 | `candidate`（源 `candidate_hint`） | `R0026` | 直接 |
| 砖 | 41 | `candidate`（源 `candidate_hint`） | `R0120` | 直接 |
| 青铜 | 28 | `candidate`（源 `candidate_hint`） | `R0101` | 直接 |
| 皮革 | 24 | `candidate`（源 `candidate_hint`） | `R0127` | 直接 |
| 织物 | 24 | `candidate`（源 `candidate_hint`） | `R0125` | 直接 |
| 水 | 23 | `candidate`（源 `candidate_hint`） | `R0006` | 直接 |
| 陶土 | 19 | `candidate`（源 `candidate_hint`） | `R0058` | 直接 |
| 砂 | 13 | `candidate`（源 `candidate_hint`） | `R0057` | 直接 |
| 骨角 | 13 | `candidate`（源 `candidate_hint`） | `R0025` | 直接 |
| 砂砾 | 12 | `candidate`（源 `candidate_hint`） | `R0057` | 直接 |
| 桐油 | 9 | `candidate`（源 `candidate_hint`） | `R0142` | 近似 |
| 石灰 | 9 | `candidate`（源 `candidate_hint`） | `R0117` | 直接 |
| 矿物颜料 | 8 | `candidate`（源 `candidate_hint`） | `R0085` | 直接 |
| 稻草 | 8 | `candidate`（源 `candidate_hint`） | `R0045` | 直接 |
| 竹篾 | 8 | `candidate`（源 `candidate_hint`） | `R0026` | 上游 |
| 麻线 | 8 | `candidate`（源 `candidate_hint`） | `R0126` | 直接 |
| 丝线 | 7 | `candidate`（源 `candidate_hint`） | `R0126` | 直接 |
| 生漆 | 7 | `candidate`（源 `candidate_hint`） | `R0029` | 直接 |
| 水泥 | 6 | `candidate`（源 `candidate_hint`） | `R0118` | 直接 |
| 草木灰 | 6 | `candidate`（源 `candidate_hint`） | `R0108` | 直接 |
| 麻布 | 6 | `candidate`（源 `candidate_hint`） | `R0125` | 直接 |
| 植物纤维 | 5 | `candidate`（源 `candidate_hint`） | `R0023` | 直接 |
| 纸 | 5 | `candidate`（源 `candidate_hint`） | `R0123` | 直接 |
| 钢 | 5 | `candidate`（源 `candidate_hint`） | `R0106` | 直接 |
| 铜 | 5 | `candidate`（源 `candidate_hint`） | `R0095` | 直接 |
| 饲草/秸秆 | 5 | `candidate`（源 `candidate_hint`） | `R0044, R0045` | 名称包含, 名称包含 |
| 天然染料 | 4 | `candidate`（源 `candidate_hint`） | `R0033` | 直接 |
| 木炭 | 4 | `candidate`（源 `candidate_hint`） | `R0086` | 直接 |
| 蒲草 | 4 | `candidate`（源 `candidate_hint`） | `R0027` | 直接 |
| 墨 | 3 | `candidate`（源 `candidate_hint`） | `R0124` | 直接 |
| 芦苇 | 3 | `candidate`（源 `candidate_hint`） | `R0027` | 直接 |
| 蜂蜡 | 3 | `candidate`（源 `candidate_hint`） | `R0030` | 直接 |
| 兽皮 | 2 | `candidate`（源 `candidate_hint`） | `R0024` | 直接 |
| 动物油脂 | 2 | `candidate`（源 `candidate_hint`） | `R0031` | 直接 |
| 棉花 | 2 | `candidate`（源 `candidate_hint`） | `R0042` | 直接 |
| 生铁 | 2 | `candidate`（源 `candidate_hint`） | `R0104` | 直接 |
| 银 | 2 | `candidate`（源 `candidate_hint`） | `R0099` | 直接 |
| 食盐 | 2 | `candidate`（源 `candidate_hint`） | `R0130` | 直接 |
| 兽脂 | 1 | `candidate`（源 `candidate_hint`） | `R0031` | 名称包含 |
| 天然颜料 | 1 | `candidate`（源 `candidate_hint`） | `R0085` | 名称包含 |
| 植物染料 | 1 | `candidate`（源 `candidate_hint`） | `R0033` | 名称包含 |
| 玻璃 | 1 | `candidate`（源 `candidate_hint`） | `R0121` | 直接 |
| 石墨 | 1 | `candidate`（源 `candidate_hint`） | `R0083` | 直接 |
| 石料 | 1 | `candidate`（源 `candidate_hint`） | `R0056` | 直接 |
| 蚕茧 | 1 | `candidate`（源 `candidate_hint`） | `R0051` | 直接 |
| 铅 | 1 | `candidate`（源 `candidate_hint`） | `R0097` | 直接 |
| 锡 | 1 | `candidate`（源 `candidate_hint`） | `R0096` | 直接 |
| 陶 | 1 | `candidate`（源 `candidate_hint`） | `R0122` | 直接 |
| 高岭土 | 1 | `candidate`（源 `candidate_hint`） | `R0059` | 直接 |
| 黄铜 | 1 | `candidate`（源 `candidate_hint`） | `R0102` | 直接 |

**统一处置**：`candidate` 若进入编译，必须由 `resolve_material_link` 通过 §3.2 后产生新版本 resolved 映射；否则 compiler 返回 `{status:"unresolved", code:"MATERIAL_LINK_NOT_RESOLVED", material, candidate_hint_ids}`，不产 ExecutableRecipe。`unresolved` 直接返回 `{code:"MATERIAL_LINK_MISSING", material}`。两者都不改库存。

## 4. 编译接口与数据契约

### 4.1 入口

```python
# 设计签名，不是已有实现。所有 amount 为 Decimal；失败以显式诊断返回，不抛半成品。
def CompileRecipe(
    tech_resource_inputs: Sequence[TechResourceInput],  # 定性溯源，只有 role/necessity，无 qty
    object_recipes: Sequence[ObjectRecipe],            # 260 条，含 alternatives/inputs
    unit_registry: UnitRegistry,                       # §2 唯一单位与换算
    processes: Sequence[CraftProcess],                  # 260 条；技能/工具/工位/工期
    resolved_material_links: MaterialLinkPolicy,       # 经审 resolved 清单；本次为空
    action_templates: Sequence[ActionDef] = (),         # 仅来自 10 的 19 条；白名单的路由来源
    allowlist: RouteAllowlist = MVP_ROUTES_V1,          # 显式 9 条；非全局自动扫描
    compiler_version: str = "rcp-compiler-v1.0",
) -> CompileResult:  # CompileResult(executable, blocked, non_executable, diagnostics)
    ...
```

**`CompileRecipe(tech_resource_inputs + object_recipes + UnitRegistry) -> ExecutableRecipe` 的约定**：若调用只给这三项而不给 process/tool provenance/allowlist，则 `duration_ticks`、技能、工具、工艺绑定不足，只能返回 `unresolved`，不补默认值。完整可用入口需加上表的 `processes`、`resolved_material_links`、`action_templates`、`allowlist`；三参数是概念最低输入，不是足够条件的假承诺。每个调用只编译一个明确候选或只返回白名单中的逐个结果；`CompileRecipe` 不改变源数据/06 版本状态，不写库。

**编译阶段（顺序）**：

1. 以 `recipe_id`/`template_id` 和版本快照识别源记录，计算内容摘要；仅接受 allowlist 明确的 9 条，其余立即 `non_executable{code:"NOT_IN_MVP_ALLOWLIST"}`，不尝试“看起来简单”。
2. 校验数量：每个 input `qty_min > 0`、`qty_max >= qty_min`、有限 Decimal（拒绝 NaN/Infinity/负数/0）、单位可由 U1 解析、同量纲换算 exact；`allow_decimal=false` 的计数必须是整数。`yield/waste` 文案中提取不出数值即 `loss_unquantified`，不能捏造百分比小数。
3. 解析投入：`type=material` 必须来自 `resolved_material_links`；`type=object` 用 `stock_kind:"object_instance"` + `object_id`；10 action 的批次/原型用 `stock_kind`，不硬找 R id。每个 `resource_id` 必须存在于 resources（R0006 水是资源库存/节点，不是自由无限水）；`cooked_food` 在真实 resources 中未注册→相关 cook 模板 `non_executable`，禁止编 R id。
4. 从 processes/action 绑定 required skills、tools、stations、tech_refs、duration。任何声明为必需的 tool/tool_class/station 无可解析绑定→blocked，不把缺失工具当“可选”。
5. 校验产出/副产物/损耗单位与守恒；若只有文字 waste 而无数量、或副产物无量，仅登记 `creditable=false`（不能给库存加分），并在 blocker 需要时降级 non_executable。每个 outcome 分支的计算必须写清。
6. 通过后组装 frozen `ExecutableRecipe`，`executable=true`；所有失败产生诊断并保留源指针，不产生部分可执行对象。

### 4.2 `ExecutableRecipe` 结构

```text
ExecutableRecipe {
  recipe_id: stable str                  # 编译产物 ID，不由中文名拼; 例如 rcp_act_mill_grain_v1
  version: int                           # compiled payload 版本；与 06 RecipeVersion.version 对齐
  compiler_version: str
  source: {kind:"action_template"|"object_recipe", id, version, process_ref}
  executable: true
  inputs: [InputSpec]                    # 每个 resource_id 与 stock_kind 二选一；实际 qty 见 §6
  outputs: [OutputSpec]                  # 库存/物件/原型/记录型；按 outcome 分支给出
  byproducts: [OutputSpec]               # 显式且可计量才 creditable；10 mill 本次不拆麸皮
  loss: [LossSpec]                       # 质量/件数/批次损耗或显式 residual_unquantified
  outcome_table: {critical_success: Outcome, success: Outcome, failure: Outcome, critical_failure: Outcome}
  required_skills: [SkillReq]            # hard_gate 仅显式阈值；其余是 process 技能/检定加成
  tools: [ToolReq]                       # 工具类 + 条件要求；不是原料库存
  stations: [StationReq]
  duration_ticks: int                    # 正整数；标准批次；扩量倍率由调用方新夹具，不改本值
  process_ref: str|null                 # action 用 template_ref 版本；object 用 process_id@version
  valid_tech_ids: [str]                  # OR 白名单；空=无技术门槛；语义见 §5.2
  valid_from_tick_policy: "compiled_at"|"action_available_from_T0"|"recipe_version.validated_tick"
  precision: {quantum_by_unit..., mode:"Decimal-exact"}
  provenance: {...}
}

InputSpec = {resource_id: str|null, stock_kind: str, object_id?: str|null,
             qty_min: Decimal, qty_max: Decimal, unit_code: str, role: str,
             substitute_group: str|null, optional: bool}
OutputSpec = {resource_id: str|null, stock_kind: str, object_id?: str, prototype_kind?: str,
              qty_expr: str, unit_code: str, creditable: bool}
LossSpec = {source_ref: str, qty_expr: str, unit_code: str, reason: str}
```

- `resource_id` 用于资源库存 lot（R0037 等）；`stock_kind` 用于非资源载体：`inventory_resource`（配合 resource_id）、`ecological_pool`（R0020 野生植物池）、`seed`（R0037 子类型 wheat/viable）、`growing_batch:wheat`、`inventory_lot`、`object_instance`、`object_prototype`、`test_record`。二者**恰选一个**：有 `resource_id` 则 `stock_kind` 仍标资源库存形态；`object_instance`/`growing_batch` 则 `resource_id=null`。库存扣减只能走 03 的 lot posting；`input` / `output` 不在 12 直接写表。
- `quantity_expr` 是 Decimal/有理数表达式：固定数或经批准的批属性符号（如 `batch.Y_g * 1.10`）。不允许运行期任意代码/LLM 生成式子。实际需要数量进入 `qty_actual_q`。
- **R0018 体积边界**：ACT-TRIAL 的 0.04 m³ 固定值、R0018 是显式模板动作；O0069 普通配方木材 0.02–0.06 m³ 仍是 candidate hint 且 stage 未定，不能因数值重叠就把该模板授权推广。R0019 薪柴是另一资源和另一池，不能用 R0018 改名代替（10 已禁止）。

### 4.3 一个完整的 executable JSON 示例（ACT-MILL-GRAIN，来自 10 原值）

```json
{
  "recipe_id": "rcp_act_mill_grain_v1", "version": 1, "compiler_version": "rcp-compiler-v1.0",
  "source": {"kind":"action_template","id":"ACT-MILL-GRAIN","version":"10-2026-12-23","process_ref":"ACT-MILL-GRAIN"},
  "executable": true,
  "inputs": [{"resource_id":"R0037","stock_kind":"inventory_resource","qty_min":"1.0","qty_max":"1.0","unit_code":"kg","role":"grain_for_milling","substitute_group":null,"optional":false}],
  "outputs": [
    {"resource_id":"R0128","stock_kind":"inventory_resource","qty_expr":"tier=critical_success ? 0.90 kg : tier=success ? 0.85 kg : 0 kg","unit_code":"kg","creditable":true}
  ],
  "byproducts": [],
  "loss": [{"source_ref":"R0037","qty_expr":"1.0 kg - product.R0128","unit_code":"kg","reason":"milling_loss_or_waste"}],
  "outcome_table": {
    "critical_success":{"product":{"R0128":{"kg":"0.90"}},"loss_kg":"0.10","tool_durability_delta":"0"},
    "success":{"product":{"R0128":{"kg":"0.85"}},"loss_kg":"0.15","tool_durability_delta":"0"},
    "failure":{"product":{},"loss_kg":"1.00","tool_durability_delta":"0"},
    "critical_failure":{"product":{},"loss_kg":"1.00","tool_durability_delta":"-1"}
  },
  "required_skills": [{"skill_id":"F06","role":"check_bonus","hard_gate":false,"check":"DEX/F06 DC10"}],
  "tools": [{"tool_class":"grain_mill","requires_condition_gt":0,"claim":"exclusive"}],
  "stations": [],
  "duration_ticks": 4,
  "process_ref": "ACT-MILL-GRAIN:2026-12-23",
  "valid_tech_ids": ["T0065"],
  "valid_from_tick_policy": "action_available_from_T0",
  "precision": {"mode":"Decimal-exact","mass_base":"g","min_increment_g":"1"}
}
```
注：JSON 中的条件表达式是规范表达式的示意；实现可按 `outcome_table` 查表，不执行此字符串。`T0065` 是 03 小麦磨粉技术依赖，10 的原模板仅要求 `grain_mill` 工具与检定；若 C1 夹具未给任何人可用的 T0065（见 §5.2），必须 blocked，不能先磨再宣称学到。按 00-H.6 已统一：保留 valid_tech_ids=["T0065"]，10 v1.0.1 的执行前置也调用 12 的 valid_tech_ids gate。

### 4.4 其余四条 executable 的实际绑定

| `recipe_id`（建议） | 输入（min=max） | 成功/关键成功产出 | 失败/关键失败 | 时长 tick | 工具/技能/技术 |
|---|---|---|---|---:|---|
| `rcp_act_forage_wild_v1` | 无库存投入；生态池 `R0020` 提取 | `critical_success` 750 g R0020；`success` 500 g R0020 入库存，源池同量负 posting | 0 g，源池不扣 | 8 | SEN/F01 检定 DC10；无必需工具；`valid_tech_ids=[]` |
| `rcp_act_sow_grain_v1` | R0037 小麦种子 12 kg（R0037 `subtype=wheat,viable_seed=true` 的 lot；10 默认 0.1 ha；03 参考 80–160 kg/ha 的 0.1 ha 为 8–16 kg，12 取 12 kg） | 四档均产生一个 SowingBatch 记录（不是粮食库存）；苗情系数：crit 1.10、success 1.00、failure 0.0、critfail 0.0 | 种子全耗，不返；无苗也记录失败批次/无收获资格；critfail 种子全 loss | 8 | DEX/F04 DC10；工具非必需；需可耕地、权利、物候；`valid_tech_ids=[]` |
| `rcp_act_harvest_grain_v1` | 无额外材料库存；消耗 1 个成熟 `growing_batch:wheat`（stock_kind，不是 R0037 库存） | 基准 `Y_g,Y_s` 由 03 对批次算；crit 籽粒 R0037 1.10×Y_g、秸秆 R0045 同 1.10×Y_s；success 1.00×；failure 各 0.50×，余 0.50× loss；critfail 两者 0、全 loss | 关闭生长批次；不超 standing/qty_max；无额外种子扣减 | 8 | STR/F04 DC15；`harvest_tool`（如 O0241 镰刀）有效；`valid_tech_ids=[]` |
| `rcp_act_trial_trough_rough_v1` | R0018，`qty_min=qty_max=0.04 m³`，仅木材试制中间品身份；不接普通木作标签 | crit/success：至多一件 `ObjPrototype(status=prototype,prototype_kind=trough,condition>0)` 实物 + draft TrialRecord；不产普通 O0069 成品；失败/关键失败无原型；成功也不 validated | 0.04 m³ 成败均耗；失败 loss；未明文可回收不返；critfail 可有轻伤请求，工具耐久按10 | 72 | 主技能 `max(C01,L06)>=10` 硬门槛，DEX/对应技能 DC15；`woodworking_kit`、可用工位、材料 exclusive；不需要 mature recipe/蓝图；`valid_tech_ids=[]` |

- `sowing` 的 SowingBatch 是 03 的状态记录，不是产物 `R####`；种子 subtype/viability 必须先验证，不能拿普通 edible grain 当种子。苗情系数不是立即产量。
- `harvest` 的 `Y_g/Y_s` 推导由 03 拥有；12 只声明符号和倍率，**不编造固定产量**。若 03 未给 `Y_g/Y_s` 的只读投影，则 harvest route 必须 blocked（待对齐项）。产出不能超过 standing/qty_max；`failure` 0.50×品与0.50×loss之和等于基准。
- `forage` 是提取型路线，不是无源造物：无库存投入但生态 standing pool 同量扣减；failure 源池不扣。它不是质量守恒的制造配方。
- 其余 9 个 10 模板不在白名单：包括 cook（`cooked_food` 在 resources 中不存在）、draw water、fish、gather fuel、eat/drink/rest/care 等；它们仍未获得 12 executable。真实资源存在 R0006/R0022 也不自动扩大 MVP。`healthy food`/book等无假 R id。

## 5. 版本、知识/采用 gate、04 与 06 关系

### 5.1 03 `NormalizedRecipe` 与 06 `RecipeVersion`：一个数值，两个 ID

- **03 的 `NormalizedRecipe` ≡ 本文 `ExecutableRecipe`**（包含 unit_code、qty_min/max、outcome 分支、tools/stations、duration、valid_tech_ids）。03 现有 `NormalizedRecipe` 字段名/结构全部以这里为准；不要再造一套“normalized BOM”或从 `tech_resource_inputs` 的 role/necessity 现算数量。03 缓存可以用 `compiled_recipe_id` 或 `compiled_recipe_id+version` 作 key，缓存失效由不可变产物变更驱动。
- **06 的 `RecipeVersion`（wrapper）** 字段事实（06 现有）：`recipe_version_id,compiled_recipe_id,version,parent_recipe_version_id(若支线),rough,status,author_ids,created_tick,validated_tick,stable_tick,trial_ids,validation_ids,evidence_refs`。`recipe_version_id` 是包裹 ID；`compiled_recipe_id` 指向本文产物的 `recipe_id`（对应 `version`）。改数量、单位、输入、输出、工具要求、valid_tech_ids 中任何内容→新 compiled `recipe_id`/新 version 或新内容摘要，旧 wrapper 不可就地改指向；wrapper 仅能在允许的 06 生命周期状态字段变更并保留历史。
- `RecipeVersion.status` 的 06 枚举是 `draft|validated|stable|deprecated`；`rough` 仅描述粗原型谱系，不是“已学会”。06 的 `validated_tick`、`stable_tick` 是 tick 时间，不能写成日数。`stable` 仍需 06 的 adoption 后 720 tick；12 不重定义这些阈值。
- **valid_from 语义**：建议 06 暴露派生只读字段 `valid_from_tick: int|null`，不新增第二份权威存储。`draft/rough-only` → null（只允许试制/验证活动，不允许题述的普通量产 `regular production`）；`validated`/`stable` → `validated_tick`（保持不变；stable_tick 不重置它）；`deprecated` 是否还允许必须由 06 的弃用事件另写，不在本轮猜。合法执行条件含 `current_tick >= valid_from_tick`，**闭区间/等号有效**。当前 tick=validated_tick 可用，早 1 tick 不可用；`current_tick` 是整数游戏小时，不是 wall-clock，也不是日期序数。若 06 暂不持久化该派生字段，运行期从 status+validated_tick 计算即可，不能另存一份不同值。
- **ActionDef 路线**（5 条 executable）由 10 的模板运行，不要求先有 RecipeVersion validated；其 `valid_from_tick_policy="action_available_from_T0"`，T 为整数且 `T>=0`。它们不借 wrapper 洗成“已验证成熟物件配方”。粗原型成功产生的 draft 记录仅供 06/03 后续试制证据，不把 ACT 模板本身升级为 validated 大槽配方。

### 5.2 `valid_tech_ids` 与 04/06 gate

**字段定义**：`valid_tech_ids` 是**替代性充分技术 ID 的白名单（任选其一，OR）**。空数组表示 recipe 不要求任何技术采用/技术知识前置（仍需技能、工具、检定、库存）。非空时，至少一个 id 满足以下可用性，才可继续；没有任何一个则 blocked，且不扣料。这个 OR 语义必须写进实现测试；如果 lead 要 AND，必须改名为 `required_tech_ids` 或加 `tech_gate_mode` 并新版本，不能同名异义。

**06 可用性谓词** `TechUsable(person/org, tech_id, T)`（设计接口，由 06 的所有权提供）：

1. 个人有可用知识/能力：06 的 `can_do` 或经其认可的可读文档/蓝图/教学投影，且知识状态在 T 对执行者可用；不能把 S0/S1 未验证的记忆直接当会做。06 的 Adoption/Recipe validation 细则为准。
2. 或组织层有当前有效的 `Adoption`：`org_id` 的技术采用记录 `status=="adopted"` 且该记录在 T 有效。`AdoptionTrial.status=="passed"` **不等于 adopted**；`ever_stage` 只是历史，不是当前授权；`status=="abandoned"` 不能作组织层替代依据。`Adoption.started_tick` 是试验起点，不等于 adopted_tick；不得用 started_tick 绕过正式 adoption 完成。
3. `valid_tech_ids` 全部无法满足→blocked（不掷骰、不 reserve、不扣库存）；验证化配方还另外受 §5.1 wrapper 状态/tick gate；两者 AND，不互相替代。
4. 不把 04 的决策概率、情绪、声誉或选择得分当 gate。04 只有感知候选与选择（`PerceptionSnapshot` 的“可用技能与知识”等只读输入），没有 Adoption/RecipeVersion 权威字段。04 应从 06/编译视图只读得到 `allowed_action_ids`/`allowed_recipe_ids` 再选；04 的 `DecisionResult` 不能授权被 blocked 的配方。任何“已读取候选”都不等于已 adopted/已会。

**本白名单值**：ACT-FORAGE/SOW/HARVEST/TRIAL `valid_tech_ids=[]`；ACT-MILL `["T0065"]`（03 的小麦磨粉技术；需至少一名执行者 can_do/可读知识或组织 adopted，C1 夹具需先提供可用 T0065，否则 blocked）；未来量产 O0036 `["T0074"]`、O0069 `["T0074","T0223","T0027"]`（OR，不要求全部 adopted）、O0089 `["T0065"]`、O0247 `["T0004"]`。后四条当前因材料/工具 unresolved，不产生 ExecutableRecipe，tech 列表仅列目标绑定供对齐，不声称已 executable。按 00-H.6，ACT-MILL 保留 `valid_tech_ids=["T0065"]`，且 10 v1.0.1 的执行前置也要求 12 的 valid_tech_ids gate；不得两边各写一套门。

## 6. 定量编译策略与 MVP 白名单

### 6.1 不假装 260 条都能跑

| 状态 | 数量 | 含义 |
|---|---:|---|
| executable（编译产物可运行） | **5** | 全部是 10 的 ActionDef：forage/sow/harvest/mill/trial。运行还受技能/工具/地块/材料/版本状态 gate。 |
| whitelisted but unresolved/blocked | **4** | O0036 木勺、O0069 木喂食槽量产、O0089 石磨、O0247 纸；原因逐条见 6.2。不是 executable，不写假 `resource_id`。 |
| non_executable（不在白名单） | **270** | 256 个其他物件配方 + 14 个其他 ActionDef。完整 260 条中 executable 0（当前）；不要拿少量路线外推全目录。 |

C 级：**C0** 只验证单位/Decimal/range/链接状态/守恒代数；**C1** 只跑这 5 条 action routes 和 rough trial 物件原型闭环，不要求 validated 成熟量产；**C2** 才测试木勺/纸等正式量产、RecipeVersion 验证生命周期与一本书传播；**C3** 是规模/性能/回放资源预算，不产生新配方能力。4 个目标配方未完成 C2 前置（链接/工具），不列 executable。一本书传播不在白名单，C2 也不得直接执行；它归 06 知识/试制社交事件模拟，非本文 BOM。

### 6.2 显式 allowlist V1（9 条）

| 路线 | 来源 | C | 状态 | 阻断/说明 |
|---|---|---:|---|---|
| ACT-FORAGE-WILD | 10 §3.1 | C1 | executable | 无库存投入；R0020 生态池提取。技能 F01 是 bonus 不是硬门槛。 |
| ACT-SOW-GRAIN | 10 §3.1 | C1 | executable | 固定配方 12 kg R0037/0.1 ha；批次记录非库存粮，失败耗种。 |
| ACT-HARVEST-GRAIN | 10 §3.1 | C1 | executable | 需成熟 batch；Y_g/Y_s 与03对账；harvest_tool 绑定。 |
| ACT-MILL-GRAIN | 10 §3.1 | C1 | executable | 1 kg R0037→0.85/0.90 kg R0128；损耗守恒；valid T0065 gate 已按 00-H.6 保留。 |
| ACT-TRIAL-TROUGH-ROUGH | 10 §3.2 | C1 | executable | 仅 R0018 0.04 m³、woodworking_kit、主技能≥10；产物只 prototype，不是 verified。 |
| O0036 木勺 / R0036 / P0036 | objects | C2 | unresolved | 主输入木材 0.001–0.003 m³ 仅 candidate_hint（→R0018 上游）；no resolved。工具有绑定 O0242斧/O0245凿/O0244刨，但材料 gate 未过；本轮不量产。 |
| O0069 木喂食槽 / R0069 / P0069 | objects | C2 | unresolved | 主配方木材 0.02–0.06 m³ 仅 candidate_hint；工艺 tools 列“手钻”但 `tool_object_refs` 只有锯/木工刨/木工凿 3 条、缺手钻引用（数据不一致），不能静默删手钻。仅粗试制模板 executable，不替代木槽量产物料/工具闭环。 |
| O0089 石磨 / R0089 / P0089 | objects | C2 | unresolved | 输入建筑石料/木材/熟铁只是 hints；tools 列锤/凿/锯/木工凿，refs 仅 O0243/O0245，缺锤/凿绑定；不把 ACT-MILL 可用当能造石磨。 |
| O0247 纸 / R0247 / P0247 | objects | C2 | unresolved | 植物纤维/水/石灰仅 candidate hints；过程 tools 五类但 `tool_object_refs=[]`，无绑定。纸产10张，waste为20–40%纤维文字，不可据此编造kg损耗。C2 扩展目标，不是当前可跑。 |

**替代路线不扩大范围**：O0069 的 4 个 alternatives 是整木凿槽、石喂食槽、陶喂食槽、土坯抹面槽；它们没有独立 `process_id`/独立工艺/工具/时长印证，且土坯是 needs，不能把 alt 材料清单当可编译配方。06/10 若默认含木/陶/石槽全部可编译，与本版实际数据冲突，需改为“仅木槽粗原型试制可跑；木槽量产及其他材质 blocked”。O0069 木材主方案 tech_refs 的 T0027 在对象链接名为“家猪驯化”（review实测），与木工关系可疑；不能把它当可直接替代 T0074 的充分技术依据，待06核名/改链接，本稿不因此阻塞原型模板（rough 无 tech gate）。

**失败即拒**：任何不在 allowlist 的 id、任何 O* 物件配方在无 resolved links 时、任何 draft wrapper 的 regular production、任何工具/技能/单位/守恒不过 → typed `CompileRejected`/`blocked`，无库存写；不得以“先试试”“先扣再补”绕过。

## 7. 运行期：数量区间、库存、损耗与失败

### 7.1 取 `qty_min` 还是 `qty_max`

- `qty_min/qty_max` 是**实际投入的允许闭区间**，不是随机产量范围。默认采用 **`qty_actual_q = qty_min`**（确定、可复现，无隐式 RNG）；调用方/玩家可在区间内显式给 `qty_actual_q`，需 Decimal exact、单位一致、min≤q≤max、满足最小步长且不超库存。若未来从种子随机取 q，必须使用 01 的命名 RNG 键并在 reserve 前确定、记录到 receipt；12 默认不启用，且同样不得超 max。10 的固定模板本次所有 min=max，只有规则保持供其它未来配方用。
- **不默认扣 max，不把 max 当需求；** `qty_max` 用于输入上限验证/容量规划，不是先扣的押金。运行时先选实际 q，再 03 reserve 该 q 的库存 lot；success/failure outcome 均按此 q 记账。库存不足/被污染/种子不可育 → 在掷骰前 blocked，不 reserve、不扣、不产。
- 03 的 `stock_id` lot 排序/到期/污染/权属由其规则；12 不拆 lot 混合，不把多资源合并成一个配方原料池。每一步以原子 stock posting 引用 lot、资源 id、qty base units；无负库存。

### 7.2 扣料时点与失败

- **ActionDef 路线**：开始时 03 `reserve` 全部材料（成功通过前置后）；10 首次 `resolve` attempt 时投入即消耗。即便失败/关键失败也不再返还成原料。取消若在未消耗前由 01/10 的 claim/cancel 政策处理，只释放 reserved，不凭空返已消耗；已消耗不能再“退款”。无 attempt 的 blocked 或 skill<10 rough gate 不消耗。
- **粗试制**：R0018 0.04 m³ 在 attempt 消耗，成败均不返还成材；成功出 prototype+draft 证据，失败把对应投入记 loss（无明确可回收规则不得回收）；关键失败可给轻伤/耐久−1，仍不产生成品。成功品是原型，不是普通 `O0069` inventory instance。
- **后续对象量产（绑定 resolved 后）**：同样 start reserve、attempt consume；`waste` 文字仅作说明；无单独可回收/损耗定量政策时不得回收或记副产物库存。材料损失与工具耐久损失是不同账：工具只在 10 明定 critfail durability−1；不把工具实例当原料扣掉/复制。

### 7.3 守恒、副产物、损耗

- **质量守恒（可计量同 base quantity 的制造）**：对每一 outcome：`inputs_consumed_qty = outputs_creditable_qty + byproducts_creditable_qty + loss_qty`，同资源/同 base 单位分别或按守恒维（mass 如 g；volume 如 m³）。10 的 mill 明确不拆麸皮：crit 1.000 kg = 0.900 面粉 +0.100 loss；success 0.850+0.150；failure/critfail 0+1.000；不得超1.000 kg，不双记 R0045。若未来拆麸皮，必须把部分 loss 移到 R0045 且三项总和仍1.000，重编新版本。
- **收获**：以基准籽粒/秸秆 Y_g,Y_s 为守恒维，crit/success按倍率；failure产品各0.50×、loss各0.50×；critfail0产品、loss全份，不单独再产一份。`Y_g/Y_s` 与03干燥/含水口径由03给，不能混 kg dry 与 kg fresh 后直接相加。
- **不同量纲不得硬称守恒**：谷物的质量与水的体积在日常配方不能相加成“总质量”；各载体分开记 consumption/loss/emission 单元。trial rough 的木材体积→原型无质量/体积产额映射，只能记 `inputs_consumed=0.04 m³`、`residual_unquantified`（成品条件/数量不入质量守恒）；不能宣称质量等价成立。SOW：种子12 kg→失败苗情0，种子全 loss；success不立即产粮，不能要求粮质量=种子质量。
- **副产物**：只有 `creditable=true` 且 `quantity_expr` 为定值/批准公式才入库存；`objects.recipes.byproducts` 的“边角料（可回用或薪柴）”是文字描述，本轮无 qty→credit=0，不自动生成 R0019 或任何资源。无qty的 waste 不被粉饰为0；记 unquantified，按不回收处理。

## 8. BM-RCP 验收基准（设计目标，尚未运行）

| BM | 级别 | 固定夹具/动作 | 必须通过的判据 |
|---|---|---|----|
| BM-RCP-01 | C0 | UnitRegistry 正反例：1 kg→g、1 m³→L、0.04 m³→40 L、1 t→g；`pcs` 1.5枚/0.5张；kg↔L；未知“公斤/立方米”。 | kg=1000 g、1 m³=1000 L、0.04 m³=40 L、1 t=1,000,000 g exact；非整数计数、跨量纲、未知别名均显式错误、无被吞小数；Decimal无浮点误差。 |
| BM-RCP-02 | C0 | 实际输入的54 candidate/11 needs；尝试把“木材”hint R0018 直接编 O0036；单列麻绳 needs。 | 仅候选不得产 resolved 输入；O0036返回 MATERIAL_LINK_NOT_RESOLVED，麻绳 MATERIAL_LINK_MISSING；不编 R id、不改库存；统计候选54/699、未解11/150（occurrence834/198）。 |
| BM-RCP-03 | C0 | range：min=0、max<min、NaN/Infinity、负、非整数计数、单位未知；合法 mill 1=1 kg 和最广木头范围。 | 非法全部拒编含具体字段与原因；合法 min≤max且 U1/U2/步长通过；不得把 max 当默认消耗；编译器输出不修改原记录。 |
| BM-RCP-04 | C0 | mill 四档固定 outcome_table；独立核算。 | crit 0.90+0.10=1.00；success .85+.15=1.00；failure/critfail 0+1.00=1.00；critfail另仅dur−1；无R0045重复加分、无>1kg、负库存拒绝。 |
| BM-RCP-05 | C1 | 03 夹具 R0037 lot=2.000 kg、grain_mill工具condition>0、执行者或有可用T0065知识；固定骰给success；另 lot=0.999 kg；对可选范围样例 q∈[min,max] 给q实际。 | 成功 reserve/consume 1.000 kg，R0128 +0.85、loss .15、total不增；不足1.000或T0065 gate不满足在掷骰前blocked零reserve；默认 actual=min；超range/非步长拒绝；失败仍扣1.000不返还；重复提交同 receipt 不双扣。 |
| BM-RCP-06 | C1 | 用一份 compiled `rcp_act_mill_grain_v1` 建06 wrapper；T=100 validated、current tick 99/100；不改变 compiled 内容只改 status；另尝试改 compiled qty。 | wrapper `recipe_version_id≠compiled_recipe_id` 且指针严格相等；version/recipe_id一致；compiled payload/hash在wrapper状态变化前后不变；current=100可用、99 blocked；draft不得regular；改qty必须新编译版本不覆盖旧值。 |
| BM-RCP-07 | C1 | 对 non_executable 未知模板/ cook/ book route、O0069量产、blocked材料/缺工具的O0089、以及 valid_tech_ids 无可用技术者提交执行。 | 全部在resolve/扣料前被拒并给原因（NOT_ALLOWLISTED/MATERIAL_LINK_*/TOOL_BINDING_MISSING/TECH_GATE）；库存、工具耐久、tick均零变化；cook因无 cooked_food id继续non_exec不能编R号；counts executable=5。 |
| BM-RCP-08 | C1 | 最小资源→物件端到端：固定 actor `max(C01,L06)=10`，一个可用 woodworking_kit 实例（condition>0）和工位，R0018 lot=0.040 m³，执行 ACT-TRIAL-TROUGH-ROUGH，crit/success 与 failure 各一 receipt。 | 成功：R0018 0.040 m³全耗（不返材），生成至多1个 `ObjPrototype(status=prototype,prototype_kind=trough)` + `TrialRecord` draft，compiled_recipe_id/输入posting关联；不出现普通O0069成品/validated/stable配方。失败：无原型、材料全loss；skill<10/无工具：blocked零消耗；不得把成功称“已验证”。 |
| BM-RCP-09 | C2 | 目标扩展：为 O0247/O0036 加经审 resolved links 与完整工具绑定；再按06给出validated wrapper后常规生产；并检查书传播。 | 当前稿对两类目标必须unresolved/non_executable、不能假装C2已通过；即使未来通过，产出数量按recipe（纸10张/勺1把）、材料范围/单位/损耗按表与实际；书本传播不是12可执行BOM，仍由06事件模拟承担，禁止伪造书产量资源。 |
| BM-RCP-10 | C3 | 固定种子和输入快照，将 5条 executable 的编译/校验各重复10,000次；mill ledger 回放10,000批；记录p95和分配。 | 重复编译输出字节/hash完全相同、无源文件写；账本每批守恒且无负库存，回放终态hash一致；只报告实测耗时，不把未标定毫秒数当承诺；不因规模上升把其它259条自动标 executable。 |

## 9. Closed review issues、跨文件对齐与未解析数据登记

### 9.1 本稿关闭/推进的独立评审项（仅设计契约）

- **独立评审 P1 #9（资源/配方/库存无桥、单位表待定）—本工作流的契约关闭**：已给实际字段/数量、唯一 UnitRegistry、resolved/candidate/unresolved 状态机、CompileRecipe/ExecutableRecipe、库存数量/损耗/失败、MVP白名单。**不是实现验证，也不清数据 TODO**。
- **独立评审 P0 #4（试制阈值冲突）—边界关闭**：12只承认 10 的粗原型试制模板→ObjPrototype draft；verified/validated/stable 的25阈值/两次成功/3工作日等归06，粗成功不能越级。全项目阈值最终文字仍由 lead 对其他文档统一。
- **独立评审 P0 #1（tick 三分裂）—全项目已统一**：00-H.1 裁定唯一时基为 01 的 1 tick=1 游戏小时、360 日/年；本表 unit tick、duration/valid_from 用整数 tick；06 日阈值 ×24、07 的 30 日=720 tick。12 不再自称单独关闭；全项目口径由 01 与 00-H.1 统一。
- **RecipesCompiler/单位表这条用户裁定项（评审末尾）**：65个标签与150 needs均有逐条登记/处置，MVP只跑显式5条，未把候选谎称已链接。150 data TODO 未被“清零”，它们继续阻断非白名单对象；验收不应要求本稿伪造 resolved。

### 9.2 对 03 / 06 / 10 的字段对齐（00-H 已收口）

**→ 03（ecology/production/consumption）**

- 以本文 `ExecutableRecipe` 为唯一 `NormalizedRecipe` 结构；字段必须同名：`recipe_id,version,inputs[{resource_id,stock_kind,qty_min,qty_max,unit_code,role,substitute_group}],outputs,byproducts,loss,required_skills,tools,stations,duration_ticks,process_ref,valid_tech_ids,outcome_table`。不得保留第二套无名结构。
- 库存账本接 `stock_kind`（`inventory_resource`/`ecological_pool`/`seed`/`growing_batch:wheat`/`object_instance`/`object_prototype`）和 base quantum；`qty_actual_q`默认min、须在闭区间、reserve/attempt consume/失败不返还；`m³↔L`可换，木材立木→材积转换不能凭名字。
- `Y_g/Y_s` 需有批次只读投影给 harvest；`SowingBatch.compiled_recipe_id` 指 `rcp_act_sow_grain_v1` 的 `recipe_id`，不是 06 wrapper id；收获不得超 standing/qty_max，秸秆 R0045按符号倍率记副产品，failure余量loss。
- `valid_tech_ids=[]`不要求知识；ACT-MILL 非空需可用 T0065 gate，按 00-H.6 已与 03/10/06 统一。R0019 与 R0018 绝不互替。

**→ 06（knowledge/skill/innovation）**

- `RecipeVersion.recipe_version_id` 是 wrapper id，`compiled_recipe_id`→本文 `recipe_id`；`version`和数值快照同源。wrapper状态/证据变， compiled payload绝不就地改；任何数值/单位/工具/valid_tech_ids更改→新compiled版本+新wrapper。
- 建议06派生 `valid_from_tick = validated_tick`（validated/stable，闭区间，等号可用）；draft为null，只许试制/验证，不得普通量产；stable_tick不替换valid_from；放弃/弃用终态需06写明。所有时间整数tick（01小时），720tick=30日，不再混用“日”。
- `valid_tech_ids`明确 OR：任一技术经可用 can_do/可读知识或当前 `Adoption.status="adopted"` 即可；`AdoptionTrial.passed≠adopted`，abandoned/ever_stage不算；04不拥有 Adoption/RecipeVersion gate。若06知识字段名与can_do不同，以06提供的只读谓词适配，不能另存第二份。
- 明确接受“只有粗原型模板成功，不产 validated mature trough”；06既有“每次试制3工作日”等阈值只适用于后续验证，不可压掉10的72tick粗原型。`rough` wrapper产物不能写成普通量产输入。

**→ 10（check/actions）**

- 5条 executable 绑定已引用10值：duration 8/8/8/4/72；trial hard gate `max(C01,L06)>=10`；outcomes、difficulty、attribute/skill ids依10原表；其他 14 模板保持 non_executable。`cooked_food` 未在resources注册，不造ID。
- 10§3.1 mill可编译出无麸皮版本（R0128+loss守恒）；若要麸皮副产品，须明确数量并改编译版本，不能把它当默认已存在。`ACT-MILL` 的 valid_tech_ids=["T0065"] 按 00-H.6 保留，10 v1.0.1 的执行前置同步要求该知识 gate。
- 10要求工具 class有效性，本稿登记：`grain_mill`＝O0089石磨工具实例；`harvest_tool`＝O0241镰刀；`woodworking_kit`＝至少有O0242斧/O0243锯/O0244木工刨/O0245木工凿中可用实例（需资产视图/绑定层赋 tool_class，不伪造data字段）；条件必须 `condition>0`、`durability>0`、无冲突Claim，原料库存不因工具复制/扣减。`fishing_gear`、`cooking_pot`、`water_container` 本轮不编译对应模板；fishing对象O0233渔网/O0246鱼钩、容器O0019陶罐/O0039木桶仅作目录候选，是否 class 有效由10/03对齐，不能因名字自动生效。对象 recipe 的 `tool_object_refs` 缺口见下。
- 对象 recipe process 技能无显式数值门槛，本稿不补造阈值：仅将过程 `skill_ids`登记为 process_skill/check_bonus/可做要求由10 CheckResolver决定；唯一硬数值是 trial 的10。若10期望量产木勺也硬 gate，应各自给数值政策并升版本。

### 9.3 数据不一致与未解析计数（已登记；C1 只有 5 条 executable，不受这些缺口阻断）

1. **`data/objects/resource_coverage_map.json` 不存在**（也没有 resources 同名文件）；任务提到的该读取不可完成。以 object_tech_links + candidates 两文件复算，849/699/150、65/54/11一致；不能引用不存在的map做源证。
2. **1035 vs 1032**：object recipes全部inputs 1035，其中3条是 `type="object"`（陶灯/铁锅/陶壶），不是 material；candidate文件只覆盖1032材料occurrence。68标签含3物件名，材料标签65。报价/统计时说明口径；这3条在 object_tech_links 无 material_links不是资源缺口。
3. **工具引用不全**：O0069 P0069 tools含手钻但tool_object_refs仅锯/木工刨/木工凿；O0089 tools含锤/凿但refs仅锯/木工凿；O0247 tools五类而refs=[]。是源数据不一致，本文不改，阻断对应对象target；需objects数据owner补/删明示后重新编译。O0089还涉及锤凿对象目录是否有对应物件，不能编 O id。
4. **木材/米等 stage/量纲**：木材→R0018仅为上游 candidate；立方米是立木材积不等于可直接投料木制品，转换率未定义；R0056 建筑石料资源 unit 文本 t/m³ 的歧义按 C1 不编译涉及它的对象/工艺处理，保持原文警示、不臆造换算，换算率留 C2 标定；R0037等直接资源必须校验资源unit映射，不能把 `resource.unit`当unit_code。
5. **待解150 needs**：当前全局150 link/11标签，恰好150条，其中麻绳64、石灰砂浆26、茅草20、瓦13、木榫13、土坯6、铁箍3、羽毛2、磁石1、蜡烛1、藤1；所有 disposition unresolved，没有资源 replacement 被虚构。54 candidate hints 699 links仍是候选。`cooked_food` 不存在故 cook non_exec；无资源名“麻绳”等不意味着可拿相近R号顶替。
6. **06与当前白名单的差异**：06曾默认木/陶/石槽可编译，实际只有木槽粗原型模板可跑，木槽量产/石陶槽 blocked；应改06默认清单或数据补齐。T0027名称在对象链接为“家猪驯化”而非木工，应核同名/错链。04没有 Adoption/RecipeVersion 权威字段，不要复制状态；请从06读只读视图。本稿不手改这些文件。

## 附录 A　只读复算脚本（实际使用，无写文件）

在项目根执行即可打印本文关键数；只读 JSONL，不依赖缺失 coverage map。Windows PowerShell：

```powershell
@'
import json, pathlib, collections
r = pathlib.Path("data")
def jl(p):
    return [json.loads(x) for x in (r/p).read_text(encoding="utf-8").splitlines() if x.strip()]
recipes = jl("objects/object_recipes.jsonl")
links = jl("objects/object_tech_links.jsonl")
cand = jl("objects/material_resource_candidates.jsonl")
procs = jl("objects/craft_processes.jsonl")
main=[]; alt=[]
for x in recipes:
    main += x.get("inputs", [])
    for a in x.get("alternatives", []): alt += a.get("inputs", [])
print("resources", len(jl("resources/resources.jsonl")), "tech_inputs", len(jl("resources/tech_resource_inputs.jsonl")))
print("objects/recipes/processes", *(len(jl(f"objects/{n}.jsonl")) for n in ["objects","object_recipes","craft_processes"]))
print("main/alt/alts/inputs", len(main), len(alt), sum(len(x.get("alternatives", [])) for x in recipes), len(main)+len(alt))
print("material_rows", sum(x.get("type")=="material" for x in main+alt), "nonmaterial", [(x.get("name"),x.get("type")) for x in main if x.get("type")!="material"])
print("tags/units/missing_unit", len({x["name"] for x in main+alt}), len({x["unit"] for x in main+alt}), sum(not x.get("unit") for x in main+alt))
ml = [m for x in links for m in x["material_links"]]
print("links", len(ml), collections.Counter(m["status"] for m in ml))
print("labels", len(cand), collections.Counter(x["status"] for x in cand))
print("candidate_occ", sum(x["input_occurrences"] for x in cand if x["status"]=="candidate_hint"), "needs_occ", sum(x["input_occurrences"] for x in cand if x["status"]=="needs_resource_link"))
print("distinct(recipe,material)", len({(x["recipe_id"],m["material"]) for x in links for m in x["material_links"]}))
for oid in ["O0069","O0089","O0247"]:
    p=next(p for p in procs if p["object_id"]==oid)
    print(oid, p["process_id"], "tools=", p["tools"], "refs=", [t["name"] for t in p["tool_object_refs"]])
print("coverage_map_exists", (r/"objects/resource_coverage_map.json").exists())
'@ | python -X utf8 -
```

期望要点：resources156/tech_inputs567；objects/recipes/processes=260/260/260；main721/alt314/alts155/inputs1035；material_rows1032；tags68/units14/missing_unit0；links849{candidate_hint699, needs_resource_link150}；labels65{candidate_hint54, needs_resource_link11}；candidate_occ834，needs_occ198；distinct(recipe,material)=849；O0069 refs缺手钻、O0089 refs缺锤凿、O0247 refs=[]；coverage_map_exists False。

## 附录 B　逐项注意（验收防作弊）

- 禁止从 `yield` 文字或 `waste` 文字正则猜精确产率/损耗；只有10模板/显式数值 outcome 才可入 executable。
- `ACT-MILL-GRAIN` 本轮不拆 R0045 麸皮，不把 loss 同时记成副产品；有拆分的未来版本必须改变编译摘要与守恒表。
- 计数单位不跨 tag 换算；kg/L 不硬加；m³水/木材体积只与 L 等同类换算；R0018立木不能当已加工材。任何单位错配/超精度在 reserve 前失败。
- `qty_min/qty_max` 是投入范围，不是库存区间 or 随机产出；默认min、显式actual在闭区间，reserve/consume用同一 q；失败消耗，blocked零消耗。
- 06 wrapper不能复制/编辑 compiled 数值；valid_from_tick用 validated_tick闭区间，等号有效；stable_tick不重设起点；draft不能regular production。
- 04不得授权；AdoptionTrial passed、ever_stage、概率、情绪都不等于 adopted/available；valid_tech_ids OR语义需单测。
- 一本书传播/制陶/铁锅等不在本轮5条，不能为了通过E2E给 `cooked_food`、铁锅、纸工具、书或麻绳编假ID；C1只有资源→粗原型（trial）这一物件级闭环，C2扩展未通过前不宣称完成。
- BM全部是设计验收目标，本次交付没有任何可执行实现或运行通过记录。
