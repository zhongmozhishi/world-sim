# 07 事件系统与关系／声誉网络

> 集成修订 v1.0（2026-12-23）
> 修订依据：[00 集成契约](00-integration-contract.md) A/B/C/E/F 及独立评审 07 相关条目。
> 状态：设计草案（集成修订后）；不包含引擎实现。
> 上游依据：[design-state.md](../design-state.md) v0.6、[domestication-rules.md](../domestication-rules.md)、[knowledge-graph.md](../knowledge-graph.md)。
> 文中具体概率、系数、时长、阈值，除直接引用上游规则外，都是【待定】的演示默认值，不是实测参数。标定应另做参数实验，不把示例当平衡结论。
> 时基：**1 tick = 1 游戏小时；24 tick/日、720 tick/月、2,160 tick/季、8,640 tick/年（360 游戏日）**。本文字段、冷却、到期、半衰期、传播延迟与公式一律使用整数 tick；日/月仅用于括注解释。
> 权威：`Tie` 与声誉四维（`recognition/esteem/trust/infamy`）以 07 为唯一权威；02 的 `relationships` 与 `reputation_proj_q` 只能是从本稿数据重建的只读投影。
>
> Closed review issues（本稿权威侧）：#1、#2、#6、#14；#3 的 07 BM 分级与压测范围、#11 的检验入口、#12 的 07 接口、#13 的跨流字段已在 07 侧关闭，跨文档归并项见 §9。
> **阶段修订（Lead 2026-12-23 方案 B，[00 §I](00-integration-contract.md)）**：§7 的 E2E-2 整条由 C1 移入 C2；C1 的端到端验收只含 §7.1 E2E-1。

本文覆盖事件卡、有向关系边、声誉传播与择偶／合作／师徒纽带形成。调度器的时钟与批处理、决策内核的效用函数、健康／财产／法律的正式数据模型均不在本文重写；这里只给出它们必须提供的输入和本模块提交的原子变化。

## 0. 范围与不变量

1. **全量人物存在。** 事件与关系不依赖玩家是否正在看。近处与远处都用同一模型逐行动者（或逐单位）抽样；期望只用于离线校验和展示，不代替规范结算。展示视图不参与概率。
2. **日常生产不逐次开卡。** 伐木、耕作、取水、赶路由生产速率和进度模型推进。事件卡只负责分叉：受伤、发病、冲突、关系形成或破裂、状态跨过新门槛。事件可以在短时间内改变状态，但也能同时修改以后每日常规的概率（例如伤病使产出减半）。
3. **年份不是开关。** 卡片用能力、知识、工具、资源、制度、季节、行为和健康状态作前提。例如“有煮沸知识且能稳定获得容器”可预防水源病；不是“公元某年后疫病消失”。
4. **客观事实与主观印象分开。** 事件记录发生了什么；关系、怨恨、声誉是某人的评价。只有见证、可信传播或事后查证才改变评价，不能因为系统知道真相就全员知道。
5. **不设主角叙事权重。** 曝光、受伤、患病、被赞扬按暴露与状态选择，不按“是否为玩家角色、是否已有名、是否是英雄”加权。叙事文本在事实提交后生成，不能反过来决定骰子。
6. **可审计。** 每个持久变化能追到事件卡版本、掷骰／选择收据、作用于谁的哪个状态，以及哪份报告导致哪次印象更新。

## 1. 共用接口、随机流与原子操作

### 1.1 本模块读写的对象

| 对象 | 本模块读 | 本模块写 | 所属方 |
|---|---|---|---|
| 人物客观状态 | 年龄、职业、地点、场景、健康标签、疲劳、营养、情绪、技能、目标、意图、知识 | 只通过事件结果补丁请求修改；不能直接改属性或技能公式 | 人物数据模型、健康、决策内核 |
| `EventCard`／`EventInstance`／事件日志 | 卡版本、条件、冷却、后续 | 本模块 | 事件模块 `EV` |
| 有向关系边 `Tie[a→b]`（07 权威） | 类型、五维权重、正式引用、最近互动 | 本模块；出生、婚姻、师徒等类型须与相应来源同事务同步 | 关系模块 `RL`；02 仅只读投影 |
| 记忆与印象 | 事件与收据；自身已有印象 | 本模块产生记忆／印象记录；情绪强度与衰减遵循情绪模型 | 关系／事件与情绪、记忆接口 |
| 资产、债务契约、法律婚姻、组织成员 | 债务余额、婚姻状态、成员资格、可转移的财产引用 | 通过拥有者接口；只在同一事务提交 | 经济、法律、组织 |
| 报告、待投递包、传播预算 | 关系、信道、距离、通信能力 | 本模块 | 传播子模块 `PROP` |

除 `Tie` 必须保持 §3.1 的精确字段外，其他对象的适配不得改变语义；事件卡不直接写别人的表，也不另造同义的声誉或关系表。

### 1.2 标识与确定性随机

- `card_id` 稳定；`version` 在任何改变条件、判定或结果表的编辑后递增。已打开的实例固定绑定打开时的卡版本，不用新版本重算旧账。
- `instance_seq` 是同一规范主体、同一 `card_id` 的实例序号，从 0 起；只在 `EV.open` 成功后递增，不因查询、重绘、重放或 `EV.void` 消耗。`instance_id` 由 `(actor_id, card_id, instance_seq)` 作稳定 ID 编码（或由稳定 ID 注册表分配），不调用随机服务，不依赖遍历顺位。同一 `request_id` 的重放复用已分配的实例与序号。
- **唯一随机服务**是 01 §4 的 `R(domain, tick, actor_id, action_id, step_no, attempt_no, draw_tag) -> u64`，种子隐式来自 `world.seed`。事件抽样只用 `domain="event"`；只以 `world.seed` 进入 01 的派生式，不自造生成器、额外秘密输入、可变全局随机状态或按调用顺序分配的随机数。

  ```text
  R("event", tick, actor_id, card_id, instance_seq, 1, "<purpose>|<draw_no>")
  ```

  | 契约 B 字段 | 07 事件域取值／来源 |
  |---|---|
  | `domain` | 固定 `event` |
  | `tick` | 本次事件实例的规范评估/抽样 tick；在实例上固定，不取墙钟、查询时刻或日志展开时刻 |
  | `actor_id` | 主体的稳定数值 ID：单人用其 02/01 注册的 `sid(person)`；无序对先排序 `lo=min(sid(a),sid(b))`、`hi=max(...)`，用 `pair_subject_id=(uint64(lo)<<32)|uint64(hi)` 作为规范主体数值 ID（两 ID 为注册的 32 位稳定整数，永不复用）；群体/地点用其稳定数值主体 ID。`subject_key` 只是实例内的可读规范键，不能替代 `actor_id` 进入随机串。 |
  | `action_id` | `card_id` |
  | `step_no` | `instance_seq`（非负整数，来源见上） |
  | `attempt_no` | 固定 `1` |
  | `draw_tag` | `"<purpose>|<draw_no>"`；`draw_no` 为同一实例、同一 `purpose` 内从 0 起递增的抽样序号；新增抽样另起序号或新 `purpose`，不移动已取数 |

  `purpose` 白名单：`candidate_time`、`exposure_fire`、`check`、`outcome_detail`、`gossip_send`、`gossip_distort`、`bond_choice`、`sample`。原记号中的 `purpose/subject_key/card_id/instance_id/draw_no` 分别映射到 `draw_tag` 前缀、`actor_id`、`action_id`、`instance_seq`、`draw_tag` 后缀；`world_seed` 只作为 `world.seed` 隐式进入 01 的派生式。`check` 的 `draw_no` 及优势/劣势消耗顺序由 10 定义，07 只传键上下文并保存 `CheckResolver` 收据。
- 有序对无方向：风险、打开与结果只按排序后的规范主体抽一次；避免 A→B 与 B→A 各抽一次。需要角色区分时角色随规范顺序保存，角色变化不改变 `actor_id/pair_subject_id`。
- 人物行动判定仍由 04 的 `decision`/`resolve` 域键控，07 不重抽；本模块的传播、关系形成等需要随机数时也只用上面的 `event` 域，不调用行动者流。
- 排序哈希只能用**只读**调用 `R("event-order", tick, actor_id, card_id, instance_seq, 1, "order|0")`（`domain="event-order"` 仅用于排序/破同分）；它不写日志、不扣冷却、不占用 `event` 域抽样，也不改变任何状态。
- 进行候选抽取、打开事件和提交结果时，都不能调用“玩家是否在看”“候选列表当前下标”“日志是否折叠”之类会变的量。同一世界种子、同版本、同操作序列必须得到同一历史。

### 1.3 本模块的原子操作

“原子”表示一个操作要么完整生效，要么全部不生效；重试同一 `request_id` 返回第一次的收据，不重复扣血、不重复发报告、不重复计冷却。实现可在主循环的同一事务中加入以下阶段。

| 原子操作 | 前提与写入 | 失败／幂等语义 |
|---|---|---|
| `EV.scan_hazards(window, scene_snapshot)` | 只读；返回可能候选、条件失败原因、每个卡牌的积分风险与建议抽样值。不创建事件日志，不写冷却。 | 纯查询；同一输入不得消耗随机流。 |
| `EV.open(card_ref, subject_key, environment, trigger_receipt)` | 校验前提与版本；确认有真实触发（如已选择去砍这棵树、已决定当面争执）；保留主体与卡牌资源并建 `pending` 实例。 | 前提在打开时已不成立则拒绝且不写；资源冲突可延期重试。打开本身不扣血、不记恶名。 |
| `EV.commit(instance_id, choice_receipt?, check_receipt?)` | 再次校验前提与冷却；取统一判定内核的四档结果；按选定结果一次性应用状态补丁、关系评价证据、记忆、情绪评价输入、后续与冷却、初始报告与日志。 | 任一补丁校验失败整笔回滚；若外部前提在打开后失效则 `void` 释放保留，不消耗冷却。已成功提交的重试不再掷骰。 |
| `EV.void(instance_id, cause)` | 只释放保留并记一条原因日志，不产生结果、关系变化或冷却。 | 对已提交实例拒绝；对已 void 实例幂等。 |
| `RL.apply_interaction(receipt)` | 处理事件内外的普通社交互动：按角色分别更新有向边、非对称评价、小额恩情与互动记忆。可由 `EV.commit` 内部调用，也可由日常选择调用。 | 同一收据只应用一次；没有实际接触或对方未接受的行为不能凭空造亲密关系。 |
| `RL.tell(speaker, listener_or_channel, memory_ref)` | 确认说话者确实持有该记忆／印象、对象可达、信道可用；把报告封成带创建时间、跳数、来源链的待投递包，并计入说话者传播预算。 | 不直接改听者印象；重复叙述先查重，预算耗尽或无可信内容则拒绝。 |
| `PROP.enqueue_signal(signal, channel_ref, due_tick)` | 把 05/06/03 的 `ReputationSignal` 封成待投递包；只校验受众与信道、排期，不改印象。 | 同一 `signal_id/request_id/channel_ref` 幂等；无信道/过期拒收。 |
| `PROP.deliver(envelope_id)` | 到达到期时间才执行；校验信道仍存在；接收后在同一事务写一条 `ReputationSignal.received`（§1.5），再安排下一跳或仅记“听过但未采信”。 | 到期前读不到；同一包每跳只投一次；**`ReputationSignal.received` 的唯一写入口**；信道中断则失效，不瞬移补发。 |
| `REP.apply_received(received_id)` | 消费一条已写入的 `ReputationSignal.received` 及其 `evidence_id`，按受众评价模板更新该接收者的一条私人印象/信念；记录来源与 `revision`。 | 同一 `received_id` 至多应用一次；不得写全服标量或直接改 `Tie`。 |
| `RL.form_bond(bond_proposal)` | 在双方同意（或规则允许的监护同意）与外部资格通过后，一次性创建纽带、方向性关系类型和必要的成员／法律引用。 | 任一资格或同意失败整笔不成立；同一 proposal 不生成两个婚姻或两份师徒契约。 |
| `RL.dissolve_bond(bond_id, cause, authority_receipt?)` | 校验解除依据（双方解除、契约期限、法律裁决或组织决定），结束有效的类型标志，保留历史边与记忆，应用相应紧张／怨恨变化。 | 法律上仍存续时不能靠坏印象自行删婚姻；重试幂等。 |
| `REP.cache_snapshot(target, context)` | 从可见印象样本计算派生展示快照，带上 `as_of_tick/confidence`。 | 缓存可丢弃或重算；不是权威输入，也不能被事件直接当作属性增加。 |

声誉没有直接设置 `trust` 分值的写入口。改变它只有三件事：第一手评价进入某人印象、别人把报告投递给某人、以及时间衰减／重估。事件结果中的“对在场者产生一条评价证据”不等于给目标加一个全局分数。

### 1.4 同一时刻、级联与回滚

- **顺序。** 同一 tick 的多个实例需要一个确定的全序。调度层可以给出固定顺序；若没有，默认按 `(tick, phase_order, R("event-order", tick, actor_id, card_id, instance_seq, 1, "order|0"))` 排序。本模块只要求顺序确定，不规定调度器怎么分批。
- **同时性的两类冲突。** 独立效果（一个擦伤与另一个村子的声誉报告）都应用。属同一资源锁的效果，例如同一人同 tick 的两张急性失能卡、同一无序对同 tick 的两张同一纠纷卡，先按上述顺序打开者保留，后到者得到 `deferred_conflict`；后到者不消耗冷却、不掷结果骰。若前一个已改变后一个的前提，则后一个 `void`，也不扣冷却。
- **打开不等于锁定整个世界。** `open` 只保留卡牌声明的资源键，例如 `person:health:acute`、`pair:a|b:water_dispute`，不保留所有关系。保留在 `commit/void` 时释放。
- **级联。** 后续默认至少延后 24 tick，具体由卡声明；同一时刻的真实连锁可标 `immediate`，但必须沿用根事件的 `cause_root_id`，默认最多 4 层，超出的后续变成待审队列或日志告警，不递归无限生成。一次战役或疫情里同一个 tick 的多人结果，不逐人递归出“下一张卡”；用对应的速率／周期模型或批量效果处理。
- **事务。** 先校验全部效果，再统一写人物状态、财产／法律适配器、关系、记忆、日志，最后提交外部引用。外部模块无法参加同一事务时，宁可返回失败并保留可重试的 `pending`，不做“先扣工资、报告以后再说”的半提交。日志若只是展示副本，允许从已提交事实重建。

### 1.5 跨流接口（契约 F.9）

以下名字是跨流对齐用的**字段契约**；07 只读邻居对象或通过其公开入口提交，不直接改写它们的权威表。行动回执采用 04 §1.9 的定稿，库存与采用采用 03 §3.4.1、06 §6.2 的定稿；本节的 07 读视图不向它们添加旧稿的平行动作字段、`inventory_txn_id` 或旧库存投影。

**行动回执（04 执行／结算层写，07 只读）**

```text
ActionReceipt {
  receipt_id, action_instance_id, actor_id, template_id, decision_key,
  step_no, attempt_no, started_tick, settled_tick,
  terminal_status: completed | failed | cancelled,
  check_result?: critical_success | success | failure | critical_failure,
  inventory_posting_refs[], evidence_ids[]
}
```

这是 04 §1.9 的终局回执：04 只选择并提交行动，由执行／结算层在动作实例终局写入；`check_result?` 只能引用 10 的返回值，纯资源动作为空；`inventory_posting_refs[]` 指向 03 `InventoryPosting.ledger_id`。07 的 `RL.apply_interaction(receipt)` 只消费已提交的终局回执及其 `evidence_ids[]` 指向的 07 `Evidence`／来源事件，不能凭计划、意图或 UI 点击更新关系。`settled_tick` 是实际结算 tick，`terminal_status` 是实际终态，`evidence_ids[]` 对应 §3.3 的 `{type,sign,strength}`；`s` 是 07 依据根事件实果与当事人处境的显著度评估，不是 `ActionReceipt` 字段。07 不要求 `target_ids/outcome/salience/evidence/witnesses/norm_context_ref/request_id` 等旧稿字段出现在该回执中；见证资格由实际事件在场者记录决定。

**库存过账（03 写 02 账本，07 只读）**

```text
Transaction{txn_id, tick:int64, reason, event_ref, postings: InventoryPosting[]}
InventoryPosting {
  ledger_id, tx_id, tick:int64, stock_id, resource_id, unit_code,
  delta:int, reason, event_id, counterparty_stock_id?
}
```

这是 03 §3.4.1 的权威形状：`Transaction` 是逻辑信封，`InventoryPosting` 与 02 `stock_ledger` 一行 1:1；`delta` 以 `unit_code` 的整数原子单位计，`event_id` 必填。旧 `account/item_id/unit/subtype` 只是从 `stock_id/resource_id/unit_code` 与物品目录派生的读视图，不另存账本，也不是 07 声明的权威字段。写入口是 03 的 `InventoryPort.commit(reservation_id, event_id, reason) -> InventoryPosting[]`（先 `reserve`，完成或取消按规则 `commit/release`），由 03／01 在同一 tick 事务中调用；07 只在事件中引用并核对已提交的 `ledger_id/tx_id`，不调用 `commit/release`，不写 `stock_ledger`、不创造物品。

**Adoption（06 写，07 只读）**

```text
Adoption {
  adoption_id, org_id, tech_id?, recipe_version?, started_tick,
  users[], cycles_ok, status: adopted | abandoned, abandoned_tick?,
  recipe_version_id?, trial_ids[], validation_ids?, last_cycle_tick?,
  authority_ref?
}
```

唯一写入口是 06 的 `KNOW.record_adoption(adoption)`（06 拥有；资格、试用与连续周期门槛由 06 判定）。`recipe_version` 是 07 读模型名，与 06 内名 `recipe_version_id` 同值；`authority_ref?` 指向 05 的 `decision_id/decree_id`。`Adoption` 只有 `adopted/abandoned` 两态；试用态另存 `AdoptionTrial`，不写入 Adoption、不要求 07 识别 `trial`。07 只读 `adoption_id/org_id/tech_id/started_tick/users/status` 与 `TechState.adopted_org_ids[]`，用于决定谁实际见证了哪项新做法以及是否产生后续传播候选；其余可选字段可忽略，Adoption 本身不直接改任何声誉分。

**输入评价信号与接收收据（05/06/03 → 07）**

```text
ReputationSignal {             // 05/06/03 产生的待投递证据，不是声誉分
  signal_id, subject_ref, source_tick, cause_ref, request_id,
  dimension: recognition | esteem | trust | infamy,
  audience_scope, evidence_refs[],
  visibility: private_report | public_announcement
}

ReputationSignal.received {    // 07 的接收收据；每个实际接收者一行
  received_id, signal_id, request_id, receiver_person_id,
  received_tick, evidence_id, envelope_id, hop
}
```

生产流通过自己的 outbox 提交 `ReputationSignal`，只能调用 07 的 `PROP.enqueue_signal(signal, channel_ref, due_tick)` 入队；**`PROP.deliver(envelope_id)` 是 `ReputationSignal.received` 的唯一写入口**，同一 `(signal_id, receiver_person_id, envelope_id)` 至多一条，`received_tick` 写实际送达 tick，`evidence_id` 指向 07 依该信号与原始证据落成的 `ReputationEvidence`。`REP.apply_received(received_id)` 只消费该收据，按接收者自己的评价模板写其私人印象；没有收据就没有接收，不得把信号直接写进 `persons.reputation_proj_q`、全服标量或 `Tie`。`request_id` 贯穿生产事件到接收收据，重放不重复提高置信度、不重复更新印象。

**时序（07 侧接口视图）**

1. **03 产出/库存**：生产结算先经 `InventoryPort.reserve`，由 `InventoryPort.commit(reservation_id, event_id, reason)` 写 `Transaction.postings[]`（逐行 `InventoryPosting`）；行动回执用 `inventory_posting_refs[]` 引用对应 `ledger_id`。07 只在事件中引用及核对实际消耗。
2. **04 选择/行动**：04 用行动模板选择并提交，执行／结算层在终局写 `ActionReceipt`；07 的 `EV.open` 只接受真实 `trigger_receipt`／`ActionReceipt`，`RL.apply_interaction` 只消费终局 `receipt_id`、`evidence_ids[]` 与对应 07 `Evidence`。
3. **06 学习/发明/采用**：06 读行动回执与库存过账，按自身规则写知识/试制记录；`Adoption` 由 `KNOW.record_adoption` 写入，并按需以 `PROP.enqueue_signal` 产生发明人、作者、师傅或试用者的 `ReputationSignal`。
4. **07 传播**：`PROP.enqueue_signal → PROP.deliver → ReputationSignal.received → REP.apply_received`；07 可向 05 的裁决/组织采纳提供授权的 `REP.aggregate` 或接收者自己的 `REP.belief` 视图，但只读，不回写组织表。
5. **05 组织采纳/法令 → 03 再产出**：05 读公开聚合或合法取得的人员评价，按自身制度写裁决/采纳/资源决定，并可发出自己的 `ReputationSignal`；其实际投入/产出仍走 03 `InventoryPort` 与 02 库存账本，07 再以新行动回执和事件证据承接，闭合“生产—行动—知识—传播—制度—再生产”链。

07 不定义 `05` 的组织采纳或 `06` 的技术 `Adoption` 资格，也不把 `ReputationSignal.received` 当作“已给某人加分”。语义边界是：**03 记实物与库存，04 记选择，06 记知识/试制/采用，07 记可追溯评价与传播，05 记制度决定**；每条链都可追到 `request_id/cause_ref/event_id/evidence_id`。

## 2. Part A：事件卡

### 2.1 事件卡的必填 schema

下面用接口伪模式表示，具体序列化键名可适配。所有字段都必须显式存在；不适用的写 `none`，不留“以后再补”。

```text
EventCard
  card_id, version, title, family, origin
      origin ∈ {nature, accident, social, mixed}
  scope
      subject_kind ∈ {person, pair, group, place}
      roles[]                         # 发起人、应答人、伤者、照护者等
      canonical_key_rule              # 尤其 pair 的排序与去重
  trigger
      scene_tags[], action_refs[]     # 例如采伐作业、同闸口取水
      trigger_receipt                 # 真实行为／意图回执，不由传播谣言代替
      aggregation ∈ {individual, cohort}
      exposure_calendar               # 可积分时段；按季节、天气、工作班次等状态
  preconditions[]
      predicate(state_or_relation)    # 可读取状态，不得读“是否主角”
      on_fail: reject | defer
  exposure
      rate_model                      # hazard 或等价离散概率；见 2.2
      base_rate, rate_unit            # 每 person·tick、每 24 tick 等；离散前先化为每 tick 强度
      max_per_window                  # 可空；防重复计数，不用它吞掉总风险
      modifiers[]
          when(predicate), factor     # 相对 hazard 比；环境、职业、地点、年龄、状态
      prevention[]                    # 降低曝光；需有实际工具／行为／制度
      aggregation_rule                # 群体事件如何由个人风险合成，不可全组一锅端
  resolution
      resolver_ref                    # CheckResolver（10）或健康等外部子模型；无判定写 none
      test_role, attribute, skill     # 特定卡可 none；加值/DC/四档只由 10 结算
      dc_or_opposed_rule, modifiers[] # 本卡传入 CheckResolver 的 DC／对手规则与情境修正
      tier_source                     # 四档 tier 只读自 CheckResolver 收据；健康只改病情
  outcomes                     # 恰好四档，每档是 OutcomeRow
      critical_success, success, failure, critical_failure
  observability
      common_log_fields[]             # 见下
      card_log_fields[]               # 本卡额外字段
      audience_rule                   # 世界真值日志、参与者可见、旁观者可见
      redaction_rule                  # 主角界面可少显示，但不得改事实

OutcomeRow
  selector                        # 哪一档、何时选它；自然 20/1 服从统一判定规则
  effects
      health/vital                # 伤病标签、剩余时长、修正；死亡是显式终态
      relations                   # 对各角色的评价证据；不强制镜像对方感受
      assets/debt/allocation      # 通过经济／水权等适配器；写数量、有效期、所有权
      knowledge                   # 只有确切学习渠道才写；一次经历不自动给技术
      status_add[], status_remove[]
      skill_experience_delta[]    # 可选；实际经验上限与成长曲线归成长模型
  memory                          # 轨迹角色、是否感知、显要度、半衰期（tick）
  emotion_appraisal               # 目标相容、责任归属、确定性、可控性等评估输入
  followups[]                     # 后续卡／健康评估、触发窗口、条件、最迟时间
  cooldown[]                      # 作用域（人、对、地点）与 cool_until_tick/冷却 tick；阻止重复不阻止治疗
```

补充约束：

- **条件必须可观察或可查证。** 卡不能写“此人命中注定”；年龄只是条件或乘子，不是脚本触发器。年龄、性别、职业既不得被默认当作因果，也不得在无说明时挂上风险；只允许有明确假设并可在版本说明中追溯的修正。
- **数值与标签分开。** 数值如 `work_rate×0.5`、`allocation +1 turn`；状态标签如 `enteric_fever_moderate` 及其预计结束时间。状态词条及 `effect_profile` 由 09 §3 的健康/人口唯一拥有（canonical status registry；10 的 CheckResolver 只消费其 `check_mods`），事件只交增加、移除和时长请求。到期由整数时钟处理，不靠下一张卡顺手删掉。所有时间字段是 `int64 tick`：落账行使用 02 §4.19 的 `started_tick, expected_end_tick?, resolved_tick?`，卡声明和接口只收 `duration_ticks`，不收浮点日数；旧素材的 30 日换算为 30×24=720 tick，`expected_end_tick=started_tick+duration_ticks`，`[started_tick, expected_end_tick)` 内有效。`expected_end_tick` 是 09 的复核时点，不自动结案；只有 09 的结算写 `resolved_tick` / `resolution` 后才结束。例如 `shoulder_contusion_moderate`（09 接受的 canonical alias）从 `T0` 起算：`T0+1`、`T0+719` 仍有效；`T0+720` 进入 09 复核，若已在该时点结算结束，则不再计入修正。tick 内触发按该 tick 的规范顺序落账，跨 tick 边界不在判定中途悄悄过期。
- **四档都要写全。** 大成功也必须有结果（可能只是避免伤害并得到一点练习）；不是只写失败分支。无判定卡可以把四档映射为严重度四档，但不得用随机数绕过健康模型已经声明的门槛。
- **情绪是评价而非命令。** 卡给评估维度（谁有意、是否违规范、是否在意的人受伤）作为 04 评价输入；情绪按 04 的统一评价规则生成，07 不直接写情绪字段。相同事件对不同角色、不同关系的人不必生成相同情绪。
- **日志最小字段。** `event_id, tick, card_id, version, origin, subject_key, actor_id, role_ids[], scene_ref, precondition_results, exposure_components{base, modifiers, protection, integrated_hazard, draw, fired}, check{resolver_ref, attribute, skill_ref, situational_mods, dc_or_opponent, raw_rolls, totals, tier, check_receipt_id}, outcome, before_after_refs, applied_effects[], rejected_effects[], memory_ids[], report_ids[], followup_ids[], cooldown_ids[], cause_root_id, cascade_depth, visibility, request_id`。`check` 是 10 的 `CheckResolver` 收据引用/镜像；07 不重算 `tier`。未触发暴露的常规班次不逐次写事件日志，只写聚合计次和抽样调试计数；否则日志比生产本身还大。

### 2.2 曝光、hazard 与加权抽样

事件卡不以“每 tick 掷一次、命中就发生”为默认模型。连续或离散时间里的风险率写成：

```text
λ_i(T) = λ0_tick × Π_k factor_k(state_i(T))       # 每人（或规范主体）每 tick 的风险率
Λ_i(W) = Σ_{T∈W} λ_i(T)                         # W 为整 tick 窗口 [T_start,T_end)
p_i(W) = 1 − exp(−Λ_i(W))
```

`λ0_tick` 必须已化到每 tick：原本以每 24 tick 给出的率先除以 24，以每个 8 tick 班次给出的率先除以 8，整数分子／分母按 01/02 的舍入规则处理。当窗口内状态与曝光恒定，离散 tick 形式为 `p = 1 − (1 − λ_tick)^n`，`n=T_end−T_start`；只要步长足够小，它与指数式一致。窗口边界不能把班次人数或暴露时长切掉：按实际工时 tick、取水次数、共同在场 tick 求和。复合因子采用可记录分解的乘积（即对数可加），默认单个卡的总乘子设上限，例如总计不超过 `20×λ0_tick`【待定】；达到上限仍累计原因计数。

各因素怎么进入：

- **环境**：雨季／洪水期、坡地、低温、拥挤、暴力冲突高发场景。环境多乘在 hazard 上；不能写“坏天气让判定更容易失败”时又重复乘一次而不说明。
- **职业与动作**：必须是真实正在做的事。伐木者正在砍树才吃伐木风险；正在打水的农民不因职业标签吃伐木职业乘子。职业也可以是保护因素（训练、工具、互相照看），此时放在 prevention。
- **地点**：同一地点、距离、暴露容器、坡面或同一口井。地点只描述实际接触；在村口路过一口井不等于喝了那里的水。
- **年龄与身体状态**：年龄进入易感或疲劳因子（例如 60 岁以上肠道热易感 ×1.5、疲劳高伐木风险 ×1.6）；不拿年龄作自动禁令。必须注明年长者的风险是生理易感、行为暴露、照护差异中的哪一种，不能混写。
- **状态与防护**：营养、疲劳、已有伤病、愤怒、焦虑、已有免疫或保护规则。预防只来自现实可及条件：训练、工具、同伴、干净水、隔离、公认配水表、第三方在场等。仅说“他决定小心一点”而没有对应工具或制度时，不给任意乘子；有真实避让动作而未接触时，是 `precondition=false`，不是乘一个很小的数。
- **可变状态的时间顺序**：`λ` 用该 tick 的 exposure snapshot，`resolution` 用实际触发 tick 的状态。若开工时健康、出事时已发病，不拿早先的健康快照硬算结果。

**群体和地点。** 选择单位的风险与显示单位分开。若一张卡是“全村肠道热”，不能在村层掷一次，让全村同时中招或同时无事；正确做法是共同的暴露强度作用到每个易感者的 `λ_i`，分别抽样病例，显示时聚合为“雨季肠道热：最近 168 tick 内 7 例”。确实存在共同冲击（井污染）时，先抽污染事件改变水源状态，再由随后每个人喝该井的剂量风险出病例。地点事件也可以作为群体结果的一部分，但不能越过个人和健康模型直接写死亡。

**竞争候选和加权。** 对同一个人的互斥风险集合，若每个候选的有效风险率为 `λ_c`：

1. 对每个候选在窗口内积分，得 `Λ_c`。
2. 可以按风险化指数时钟 `T_c = −ln(1 − u_c) / λ_c` 抽最早者；它在窗口内的最先命中概率为 `1 − exp(−Λ_c)`，因此不会把各卡概率简单相加或等概率抽卡。等待超过窗口则本窗不命中；没命中的候选时钟没有“被消耗”，不进入冷却。
3. 用 `p_c` 做候选加权时，先排除 `p_c=0` 者和不满足前提者；对一族互斥候选，选中概率正比于各自 hazard 贡献，抽不中任何一张就是“本窗无事”。非互斥风险独立走各自 hazard；不能把两张描述同一风险的卡同时计入总率，它们要归入同一个 `hazard_family/exclusive_group`，用互斥或合并后的率。
4. 若用离散多项式／泊松抽样做等价实现，要求同样的窗口风险、同样的状态依赖和同样的方差假设；`Δ` 很小时必须注意 `1−∏(1−p_c)` 与泊松强度差，测试用同一公式对照。
5. 非更新过程类型的重复事件先经过 `cooldown`／易感期或恢复期，再用条件风险；不能把同一张卡的恒定 hazard 当成每 tick 独立伯努利。患病后恢复的易感者，其 `λ(t)` 取决于距上次患病时间、免疫状态与照护，不只看年龄。

**不刷屏、不重复、仍全量。** 展示与计算是两件事：采样必须覆盖全量轻量人，不能只算玩家附近的候选；展示只给相关人、观察者可见或达到重大阈值的日志。同一 720 tick 月内二十起伐木擦伤在总览合成一条“本月林业轻伤 20 例”，点开才有逐人收据；重大伤病、亲近人物事件、当事人经历的卡才单独浮现。聚合不是删事件：每个受影响的人仍有自己的状态、冷却和可追溯日志。候选完全相同的重复风险以 `hazard_family` 合并；卡版本变更不重算已存在的实例；冷却期内既不再次打开，也不“先抽了扔掉”。候选计算为纯函数，UI 的请求、排序、重绘不得消耗事件随机流。

### 2.3 可预防性与自然／社会事件

预防分三层，混在一处就无法验收：

| 层 | 作用位置 | 例子 | 可观测结果 |
|---|---|---|---|
| 避免暴露 | 置 `precondition=false` 或降 hazard | 不在大风时进林、把水源迁离污染井、第三方在场、暂缓冲突 | 候选消失，或同一状态上下文的 `λ` 下降 |
| 暴露后减害 | 修改判定加值或严重度映射 | 伐木训练、伤口清洁、安全帽、雨靴 | 同一曝露后结果档位分布或伤病时长变化 |
| 事后修复 | 结果之后的照护、补偿、和解、治疗 | 止血、照护、债务偿还、道歉 | 后续风险、恢复期、信任／紧张轨迹改变 |

日志必须保存三层各自的输入值，测试才能证明“预防有效”而不是随机噪声。事件的发生不能全部归咎于个体：环境病死率取决于公卫、营养与制度，社会事件取决于资源与规则；同时个体行动在它真实影响曝露／减害时有可测量的效果。

自然事件卡（意外、气候、病原暴露）由非意图的 hazard 驱动；结果不给被伤者自动打“违规范”标签。社会事件卡至少有两名有意参与者，由真实行为／目标冲突或协作机会触发；“发怒”不等于必然打人，“拿到好牌”也不等于必然欺压对手。社会卡的成败是公开互动中的协商／对抗结果，不覆盖当事人私下的偏好或同意。混合事件拆成“环境冲击卡 + 后续社会分配卡”，使责任归属有不同的评价来源。

**去英雄化检查清单。** 不按 recognition 提高被抽中概率；不因为某人没有动人故事就永远不出事；知名者会失败，沉默的农妇也会救人和被救。大成功／大失败对高技能与低技能者都存在，只是技能改变分布；不设置“玩家在场才成长”“英雄必不至于死”的暗规则。轻量者的结果分布与近处同模型个体的抽样分布一致；可见性只改文本和展示。如果某人因声誉获得更好工具或合作机会，那是之后的机会与曝露变化，不是给旧风险打折。

后续结果中的死亡必须是显式状态变化。事件卡可以把重伤交给健康模型在后续窗口重估，但不能在大失败里自动宣布死亡来制造戏剧性；所有死亡仍要由健康／伤害阈值给出可审计收据。

### 2.4 示例卡

三张卡的数值全部是【待定】演示默认，用来固定接口、走通算术和验收。它们不是历史统计，也不暗示所有聚落都有森林、灌溉、市场或相同的性别／婚姻规范。

#### 卡一：`EV-WORK-001` · 伐木落木伤人（v0.1）

| 字段 | 内容 |
|---|---|
| id／标题 | `EV-WORK-001` · 伐木落木伤人 |
| 类型 | `origin: accident`；非意图的物理伤害，不是“森林发怒”，也没有道德违规者。 |
| 适用范围与角色 | 个人卡；角色 `worker`。可有目睹／救援同伴，但不是必需；不按“户主”或“英雄”选人。 |
| 触发场景 | 在伐区执行采伐、修枝或搬运刚倒木头的真实工作时段。场景动作标签 `forestry.felling`、`forestry.timber_handling`；在村里走路、修屋不在范围。 |
| 前提条件 | 活着；当前场景确有伐木动作；可使用基本工具（卡片不绑定年代，有相应工具即可）；没有同卡 `pending`；不在该人／该卡的阻断冷却；没有会阻止出勤的急性失能。年龄不是前提，不把未成年人从曝光中隐匿。 |
| 暴露概率与修正 | `λ0_tick=0.0001`／人·tick（即 `0.0008`／人·8 tick 班）【待定】，每班按实际暴露 tick 线性折算。职业：正职伐木者 ×1.0，临时无训练砍伐者 ×1.8；地点：坡地或密林 ×1.5；年龄：低于 20 岁 ×1.4，55 岁以上 ×1.2（只作为草稿中的经验／疲劳代理，须标定）；状态：疲劳 ≥60 ×1.6。预防：F09≥25 且实际采用安全伐法、有可用的护具／同伴提醒时 ×0.75；总乘子上限默认 20×。所有乘子都记录其来源条件，不把已拿不到的工具算作防护。 |
| 判定属性／技能／难度 | `resolver_ref=CheckResolver.resolve`；输入为 `actor=worker, attribute=DEX, skill=F09, dc=15, situational_modifiers=[{source:"fatigue>=60", value:-2}]`。**07 不重复定义骰子、属性调整、技能加值、难度或结果档的公式**；天然极值、总值、比较与四档 `tier` 和 `check_receipt_id` 全由 10 返回。这里用 DEX 的肢体避让，不是以职业技能替代伤害发生。 |
| 可观测字段 | 共用字段；加 `slope_or_dense`, `occupation_class`, `fatigue_before`, `training_used`, `protective_equipment`, `felling_scene_ref`, `companions_present[]`。世界日志保存这些真值；给无关旁人的摘要只说“林场有人受伤”，不暴露完整健康记录。 |

| 结果档位 | 数值、标签、伤病／生死、关系、财产、知识 | 记忆与情绪评价 | 后续与冷却 |
|---|---|---|---|
| 大成功（10 返回 `critical_success`） | 树倒方向被控制，闪避成功。无伤病、无死亡、无强制关系变化；无财产转移；F09 经验 +2（是否成长由成长模型落账）；不新增技术知识。 | 感知到事件，记忆显要度 `s≈0.35`、半衰期 720 tick；评价：目标保全、意外高、结果可控；典型为惊后短暂喜／傲，强度约 10–20（04 生成）。 | 无后续；同人同卡冷却 336 tick。 |
| 成功（10 返回 `success`） | 轻度腕扭伤 `wrist_sprain_mild`，`duration_ticks=72`：重体力产出 ×0.8；期间恢复由健康模型管。无住院、无死亡。关系：若真的接受同伴包扎，另记伤者 → 施救者的候选 `Evidence{type:"care_received", sign:+1, strength:0.25}`，经 `RL.apply_interaction` 与 §3.3 公式更新，不镜像施救者。财产：误工机会成本随产出少算，无一次性资产转移。F09 经验 +1；无新技术知识。 | `s≈0.5`、半衰期 1,440 tick；评价：有损失但可应付、责任主要归于意外；典型情绪为惧 15、哀 10（不要求当事人公开表达）。 | 无后续；同人同卡冷却 `max(168 tick, 状态自然结束)`。 |
| 失败（10 返回 `failure`） | 中度肩部挫伤 `shoulder_contusion_moderate`，`duration_ticks=720`：重体力产出 ×0.5，力量类判定劣势。无死亡；健康模块决定是否进一步检查。关系：不自动把责任推给同伴或污名伤者；如确有人未尽提醒义务，伤者对该人的评价可另记候选 `Evidence{type:"negligent_warning", sign:-1, strength:0.30}`，仅为候选评价而非强制，权重由 §3.3 计算。财产：直接资产不变，误工损失由生产接口计算；若使用药品／照护服务，再按实际资源扣减。F09 经验 +1，无新技术知识。 | `s≈0.75`、半衰期 4,320 tick；评价：明确受伤、痛苦，主要责任归意外；若认为同伴本可提醒，责任归他人。典型惧 20、哀 25、怒 0–15（归责时才有）、焦虑 15。 | 第 72 tick 健康复评（非新事件卡）：有污染伤口且未清洁时交健康／感染模型评估；若持续失能，状态可依规则延长。同人同卡冷却至少 720 tick 且须状态结束。 |
| 大失败（10 返回 `critical_failure`） | 严重挤压伤 `crush_injury_severe`，`duration_ticks=2160`；`internal_bleeding`，`duration_ticks=168`（未获处理则持续）；重体力产出归零，不能正常行动。死亡不是直接掷骰结果：后续健康评估若达致命阈值才写 `vital_status=dead`。关系：不自动改好感；救援者实际帮助时按普通救援互动更新，听者只收到符合可见范围的信息。财产：治疗与照护消耗实际库存；无固定罚金。F09 经验不变，无新技术知识。 | 若存活，疼痛与危险使 `s≈1.0`、半衰期至少 8,760 tick；评价为高目标受阻、高不可控性、突发强惊吓；典型惧 50、哀 45、怒 20。若死亡，当事人不再有未来情绪，见证者的记忆与情绪另行生成。 | 立即进入急救后续，每 12–24 tick 由健康模型重估，直至稳定；治愈期可更长。同人同卡冷却 2,160 tick 或至状态结束；不可为了“再来一次”重复打开。 |

**一次演算（失败档）。** 28 岁正职伐木者，在斜坡林地上连续 5 个 8 tick 班（合计 40 tick）。该窗口疲劳 70，F09=35，采用训练过的安全伐法。每 tick 及整班风险率：

`λ_tick = 0.0001 × 1.0（职业） × 1.5（坡地） × 1.6（疲劳） × 0.75（训练） = 0.00018`

整班 8 tick 的 `λ_班 = 8 × 0.00018 = 0.00144`；5 个班积分 `Λ = 40 × 0.00018 = 0.0072`，`p = 1−e^(−0.0072) = 0.7174%`。若未采用安全伐法，`λ_tick=0.00024`、40 tick 的 `Λ=0.0096`、`p≈0.955%`；风险随该实际状态变化，不由年龄或年份单独开关。设该窗口的曝光抽签命中，构造 `CheckResolver.resolve(actor=worker, attribute=DEX, skill=F09, dc=15, situational_modifiers=[{source:"fatigue>=60", value:-2}], context=该实例的 R 键与收据)`；假设 10 返回 `tier=failure, total=7`（DEX=11、F09=35 的加值全由 10 计算，07 不展开公式）。

按 10 的 `failure` 收据应用肩部挫伤 720 tick、重体力 ×0.5、力量类判定劣势；健康、训练与疲劳照常进入之后每班的风险和产出。若收据为天然 1，则由 10 返回 `critical_failure`，按本卡落大失败档，但不能在卡里直接造一个未经健康模型确认的死亡。

#### 卡二：`EV-ENV-001` · 雨季肠道热（v0.1）

| 字段 | 内容 |
|---|---|
| id／标题 | `EV-ENV-001` · 雨季肠道热（虚构的总称，不对应某个真实病种；病原与临床边界由健康模型给）。 |
| 类型 | `origin: nature`；水源和卫生环境暴露，不把患病归为道德过错。 |
| 适用范围与角色 | 个人卡，可批量聚合成 `cohort` 显示；角色 `patient`。仅在风险聚落有实际饮水暴露的人。 |
| 触发场景 | 雨季／洪水后，在卫生设施不足的聚落连续居住并饮用了受污染的水。由天气／水源状态与饮水暴露 tick 触发，不由真实年份触发；安全井、煮沸知识和稳定容器都可使条件不成立。 |
| 前提条件 | 活着且处于该聚落；窗口内确有口腔摄入污染水路径且累计暴露至少 24 tick；不在同卡急性期、保留中或阻断冷却；没有由外部模型确认的完全免疫。年龄不是禁令。 |
| 暴露概率与修正 | `λ0_tick=0.0005/24`／人·tick（即 `0.0005`／24 tick 暴露窗口）【待定】。环境：雨季或洪水后 ×1.5；地点／水源：以未经处理的地表水为主要饮水 ×2.0；卫生：缺少粪便隔离且无安全储水 ×2.0；职业：取水者／污水接触者 ×1.2；年龄：5 岁以下 ×1.8、60 岁以上 ×1.5；状态：营养不良 ×1.6。预防：实际煮沸并安全储存饮水 ×0.5；已按规则获得免疫的状态另乘（见结果表）。无该知识、容器或燃料就不享受煮沸系数。 |
| 判定属性／技能／难度 | `resolver_ref=CheckResolver.resolve`；输入 `actor=patient, attribute=CON, skill=none, dc=15, situational_modifiers=[{source:"malnutrition", value:-2}]`。对尚未治疗的个体，`skill=none`，D01 不替患者“扛过去”；医师诊治发生在后续照护，不能把医师技能加到所有村民身上。天然 20／1、四档 `tier` 与 `check_receipt_id` 全由 10 返回；健康模型可改状态严重度，但须保留原始 `tier` 和收据。 |
| 可观测字段 | 共用字段；加 `settlement_id`, `season_state`, `rainfall_window`, `water_source`, `treatment_before`, `sanitation_state`, `age_band`, `nutrition_state`, `boil_safe_storage`, `exposed_tick_count`, `care_available`, `cohort_aggregate_ref`。世界日志保留个人病例，界面只显示“本 720 tick 肠道热 7 例”之类的聚合，不显示未诊断的病原真值。 |

| 结果档位 | 数值、标签、伤病／生死、关系、财产、知识 | 记忆与情绪评价 | 后续与冷却 |
|---|---|---|---|
| 大成功（10 返回 `critical_success`） | 亚临床／未发病：无持续疾病标签，无死亡；同 tick 短暂食欲差但工作率不变或默认 ×1.0。关系、财产无强制变化；不新增技术知识。 | 若无症状，当事人不必知道自己被暴露，不自动写“我躲过一劫”的记忆；世界日志只留暴露与判定事实。 | 无后续；同卡冷却 720 tick，是否获得短暂免疫由健康模型另定【待定】。 |
| 成功（10 返回 `success`） | `enteric_fever_mild` 120 tick：重体力产出 ×0.8，可由普通饮水休息支持；无死亡。生病后获 `post_enteric_immunity` 1,440 tick：同卡 hazard ×0.2（概念上为部分免疫，不是护身符）。若实际得到照护：患者 → 照护者的候选 `Evidence{type:"care_received", sign:+1, strength:0.45}`，权重由 §3.3 计算；照护者感受另按评价生成。财产：120 tick 的效率损失由生产接口计；吃掉的药、补液或粮食按实际库存扣。不自动授予医学知识。 | `s≈0.5`、半衰期 1,440 tick；评价：身体受阻，主要责任归环境／病原，有确定的病程；典型哀 15、焦虑 15、惧 10。 | tick 48–72 若非重病按普通恢复处理，不需新卡；同卡冷却 1,440 tick 或至免疫／恢复状态结束。 |
| 失败（10 返回 `failure`） | `enteric_fever_moderate` 240 tick、`dehydration_mild`：重体力产出 ×0.5，需要休息与补液；无即时死亡。获 `post_enteric_immunity` 1,440 tick（同卡 hazard ×0.2）。关系：实际接受照护时患者 → 照护者的候选 `Evidence{type:"care_received", sign:+1, strength:0.55}`，不默认村中所有人都会同情或愿意照顾。财产：若获得照护，按实际消耗药品／食物／工时由经济接口扣，不自动免费治疗；无技术知识自动增加。 | `s≈0.7`、半衰期 4,320 tick；评价：较严重的身体受阻、病程较长、环境责任、可控性中等；典型哀 30、惧 20、焦虑 25。 | tick 72 健康复评；若恶化，由健康模型调时长／严重度并决定是否转后续，不在本卡内自动升级成死亡。同卡冷却 1,440 tick。 |
| 大失败（10 返回 `critical_failure`） | `enteric_fever_severe` 336 tick、`dehydration_shock`；重体力产出归零，不能工作，需照护。无照护时 tick 24–72 按健康模型进入高风险随访，可能死亡；有及时补液／照护时风险下降，但结论由健康模型出。免疫状态与照护者关系按实际治疗记。财产：治疗消耗按库存／债务接口；不自动抄没家产。知识：不因一次濒死自动学会公共卫生。 | 若存活，`s≈1.0`、半衰期 8,760 tick；评价：高生存威胁、高不确定、对自身疲倦感到无力；典型惧 50、哀 40、焦虑 45。若死亡，他人记忆另行产生。 | 立即进入每 24 tick 的健康随访，至少 3 次；依病情决定后续康复和死亡。同卡冷却 2,160 tick；恢复后可重新暴露但受免疫状态与冷却约束。 |

**一次演算（失败档）。** 62 岁居民，在连续 240 tick（10 个 24-tick 暴露窗口）里喝未经处理的河水，雨季，缺卫生设施，营养不良，但坚持把水煮沸并安全储存。乘子为 `1.5（雨季）×2.0（地表水）×2.0（卫生）×1.2（职业取水者）×1.5（60 岁以上）×1.6（营养不良）×0.5（煮沸安全储存）`。若该人不是取水者，则职业×1.0。此处取 `λ_tick=(0.0005/24)×8.64=0.00018`【待定示例；乘子包含 1.2 职业】，240 tick `Λ=0.0432`，`p=1−e^(−0.0432)=4.23%`；若忽略暴露时段以外的停水 tick，则按实际饮用 tick 积分。为便于与下一个对照，另取不承担取水职业、其余相同的居民：`λ_tick=(0.0005/24)×7.2=0.00015`，240 tick `Λ=0.036`，`p=3.536%`。煮沸系数取走时 `λ_tick=0.0003`、240 tick `Λ=0.072`、`p≈6.95%`，可见预防发生在曝光前。

设这位非取水职业的居民暴露抽签命中。构造 `CheckResolver.resolve(actor=patient, attribute=CON, skill=none, dc=15, situational_modifiers=[{source:"malnutrition", value:-2}], context=该实例的 R 键与收据)`，假设 10 返回 `tier=failure, total=9`（CON=9 的属性调整由 10 计算，07 不展开公式）。

按 `failure` 收据获得 240 tick 中度肠道热与轻度脱水，重体力产出 ×0.5，并按结果表处理照护与消耗。若收据为天然 20，则按大成功亚临床处理；不能将未服药说成“成功靠技能硬扛”。本卡只说明个人风险，不声称某个真实病原的传播参数。

#### 卡三：`EV-SOC-001` · 灌溉配水纠纷（v0.1）

| 字段 | 内容 |
|---|---|
| id／标题 | `EV-SOC-001` · 灌溉配水纠纷 |
| 类型 | `origin: social`；资源冲突和当面协商／对抗，不是自然“灾祸”。 |
| 适用范围与角色 | 无序对卡；`initiator`（发起争议者）、`respondent`（被质问或反对者）。规范键把双方 ID 排序，双方各有不同技能，但仍只抽一次候选和一个对局。可由任一方发起；角色记录谁先提出，不按性别、职业或主从预设。 |
| 触发场景 | 缺水的轮灌溉，两人在同渠段／同一分水口有重叠取水需求或一方怀疑另一方多取。必须有一方实际选择 confront 的意图回执和面对面的可争议行为；单有传闻、心里不满或外人议论不能开此卡。 |
| 前提条件 | 双方活着且同处可争议的渠段；至少一方有可表达的用水主张；正处缺水分配或可观察争议；没有同对同卡 `pending`；不在冷却；没有已生效且正在执行的正式裁决直接排除此争议。没有灌溉制度时不能用此卡替代产权裁判，只能走普通协商。 |
| 暴露概率与修正 | `λ0_tick=0.002/24`／无序对·tick【待定】。环境：供水缺口 ≥50% ×2.0；地点：同渠同闸、取水动作相交 ×1.3；职业：双方都主要以灌溉农业为生 ×1.2，否则按实际 ×1.0；年龄：18–45 岁 ×1.2（草稿代理面对面行动能力，须标定）；状态：发起方愤怒 ≥40 ×1.5；关系：双方已有紧张 ≥50 ×1.5。预防：公认轮水表被遵守 ×0.5，积极在场的调停人 ×0.4，提前冷却期 ×0.7。乘子针对真实暴露与摩擦，不把“有旧怨”直接等同于会发生争端。 |
| 判定属性／技能／难度 | 调用 10 的 `CheckResolver.resolveOpposed`：输入 `initiator={actor, attribute:ORAT, skill_ref:G06_表达与说服, situational_modifiers}`, `respondent={actor, attribute:WIS, skill_ref:G05_逻辑推理与论证, situational_modifiers}`, 以及 `dc_or_opposed_rule`；属性和技能加值、同值、双天然极值、优势与否均由 10 计算，07 不复制公式或自定暴击法。本卡只消费返回的 `tier`、`check_receipt_id` 与每个当事人的总值。 |
| 可观测字段 | 共用字段；加 `pair_key`, `initiator`, `respondent`, `canal_or_gate_ref`, `water_deficit`, `rotation_rule_ref`, `prior_tension`, `mediator_present`, `water_allocation_before_after`, `witness_ids[]`, `claim_text_ref`, `tier_from_check_resolver`。公开争吵的可见内容才可成为旁观者报告，私下情绪不是公开声誉证据。 |

下表列出判定结果产生、实际在场者能够评价的 `Evidence{type,sign,strength}` 候选，不直接写关系权重，也不预写声誉数值。每项证据只进入对应方向、看到或经历它的当事人评价：`RL.apply_interaction` 按 §3.3 用 `Δw=clip(κ_w×s×e_w×habituation,±Δmax_w)` 更新该人的有向边；`REP.apply_received` 只接收已进入实际听者 `ReputationSignal.received` 的觉察证据，不能将本表复制给全村。表中的“发起人／应答人”指谁有资格评价，实际 `sign` 与 `strength` 是规则给评价器的输入，不是对接受程度、情绪或最终权重的强制。

| 结果档位（相对发起人） | 数值、标签、伤病／生死、关系、财产、知识 | 记忆与情绪评价 | 后续与冷却 |
|---|---|---|---|
| 大成功（统一规则返回） | 发起人的主张得到当场认可，配水簿若存在则记 `water_allocation：发起人取得接下来 3 个轮次各 1 份水时，应答人相应等量让出`；这是有期限的用水分配，不是永久产权。无伤病、无死亡。发起人→应答人证据 `{type:"concession_made",sign:+1,strength:0.45}`，还须实际感受到让步才评价；应答人→发起人 `{type:"claim_overruled",sign:-1,strength:0.80}`；在场非当事人→发起人 `{type:"public_claim_upheld",sign:+1,strength:0.45}`，只作为其能力／可信度的证词候选，不改变对谁“人品好”的全体结论。财产变动只由配水适配器登记。无正式知识增加。 | 发起人：目标满足、认为主张正当、可控，`s≈0.8`；应答人：目标受挫、认为被压制或损失不公，`s≈0.9`。两类记忆初始显著度半衰期暂取 4,320 tick。 | 下一轮配水核查是否兑现；若否认，另起协商／纠纷，不自动再抽同卡。同对冷却 168 tick。 |
| 成功（其余发起人占优且非天然极端） | 发起人取得 `水分配：下一轮次 1 份水时`，应答人让出同量；由配水簿／公认见证登记，到期失效。无伤病、无死亡。发起人→应答人 `{type:"concession_made",sign:+1,strength:0.30}`；应答人→发起人 `{type:"claim_partially_overruled",sign:-1,strength:0.55}`；旁观者不自动站队，仅明确感知、评价者保留 `{type:"public_claim_upheld",sign:+1,strength:0.25}` 证据。无直接财产没收；无知识增加。 | 发起人：目标部分满足、代价有限，`s≈0.6`，可能仍警惕；应答人：目标受阻、可控性低，`s≈0.7`。初始显著度半衰期暂取 2,160 tick。 | 下一轮配水核对是否兑现。同对冷却 120 tick。 |
| 失败（其余发起人未占优） | 水分配不变，无伤病、无死亡。发起人→应答人 `{type:"claim_blocked",sign:-1,strength:0.30}`（认为对方阻挡或添麻烦）；应答人→发起人 `{type:"claim_pressed_without_success",sign:-1,strength:0.25}`。没赢不等于全村都知道或都有恶名；未公开、未传播就不产生公众评价。无财产转移、无知识增加。 | 发起人：目标未达、些许失面，`s≈0.6`；应答人：目标保全但关系留下摩擦，`s≈0.5`，可能警惕也可能略满意。初始显著度半衰期暂取 2,160 tick。 | 若同渠继续缺水可在冷却后重新协商，但受同对冷却 72 tick 约束；冷却不是禁止合法申诉，只是不重复抽同一纠纷卡。 |
| 大失败（统一规则返回） | 发起人的主张被当场驳回且被在场非当事人视为无理取闹。水分配不变，无伤病、无死亡。发起人→应答人 `{type:"claim_publicly_rejected",sign:-1,strength:0.65}`；应答人→发起人 `{type:"unreasonable_public_claim",sign:-1,strength:0.55}`；在场非当事人→发起人 `{type:"witnessed_unreasonable_claim",sign:-1,strength:0.50}`，只经真实听见该证词者的 `ReputationSignal.received` 影响其对发起人的 trust／esteem 评价，不在本卡直写任何权重或全局声誉。无财产转移、无知识增加；若公认规则有滥诉成本，由制度模块另行处理，不借本卡硬造罚金。 | 发起人：公开受辱、目标完全受阻，`s≈0.9`；应答人：可能有松口气／轻傲，同时警惕升级，`s≈0.7`；见证者：对发起人能力／可信度形成负向评价，`s≈0.6`。初始显著度半衰期暂取 4,320 tick。 | tick 48 起若有可用第三方可进入调解机会（另卡／组织接口），不保证成功；同对冷却 240 tick 或等调解结束。 |

**一次演算（成功档）。** 甲（发起人）与乙（应答人）在同渠同闸口有水主张冲突，缺水 50%，双方愤怒和旧紧张都较高，无积极调停人，预期 48 tick 窗口内有两个可取水时段。取甲为主要灌溉农、乙同、年龄 30 岁左右，但职业和年龄的小乘子不在本算例里重复叠加；按环境、地点、状态与关系因子：

`λ_tick = (0.002/24) × 2.0 × 1.3 × 1.5 × 1.5 = 0.0004875`

48 tick `Λ=0.0234`、`p=1−e^(−0.0234)=2.313%`。若调停人积极在场，加 ×0.4 后 `λ_tick=0.000195`，同样 48 tick `Λ=0.00936`、`p≈0.932%`；这是真实第三方的预防效果。曝光抽签命中后，只把双方 `actor`、`attribute`（ORAT／WIS）、`skill_ref`（G06／G05）及情境修正交给 `CheckResolver.resolveOpposed`；夹具假设 10 返回甲的总值 19、乙的总值 11、均非天然极值、档位 `success` 及同一 `check_receipt_id`。乙让出下一轮次 1 份水时，甲在配水簿上记一次有期限份额；甲对乙生成 `{type:"concession_made",sign:+1,strength:0.30}`，其 `s≈0.6`，由 §3.3 算得各向边增量，不在此手算权重；乙对甲生成 `{type:"claim_partially_overruled",sign:-1,strength:0.55}`，由乙自己的评价映射更新。若水未获实际交付，登记“未兑现”，作为下一次协商或纠纷的输入，不在本卡内再次掷骰。

## 3. Part B：有向关系网络

### 3.1 边记录、五个权重和类型

关系是一个从观察者 `a` 指向对象 `b` 的稀疏有向边 `Tie[a→b]`。它表示 `a` 对 `b` 的关系状态，不表示 `b` 也这样感觉。A 与 B 可以同时存在两条方向相反的边，数值不同；也可以是 A 单方面把 B 当朋友，而 B 只把 A 当熟人。

```text
Tie
  source, target
  types[]                    # 可同时有 kin, neighbor, creditor 等
  weights
    intimacy  0..100         # 愿不愿常来往、透露私事、托付日常事务
    affect   -100..100       # 喜欢／厌恶，0 为中性；不是“关系强度”一个总分
    trust      0..100        # 对这个人可靠性、善意、不伤害自己的预期
    tension    0..100        # 未解决的戒心、敌意、觉得对方亏待自己
    favor    -100..100       # 社会恩情余额：>0 表示 a 欠 b，<0 表示 a 觉得 b 欠自己
  formal_refs                # kinship_id, marriage_id, apprenticeship_id, debt_ids[], agreement_ids[]
  last_contact_tick, last_update_tick, revision
  last_evidence_ids[]        # 最近几条来源，完整历史在记忆／日志
```

**权威与投影。** 上面的字段集就是合同 §C.3 的 `Tie`，07 是唯一权威写入方；`weights` 是整数刻度，写入后必须留在各自上下界内。02 的 `relationships`／`ties` 只可保留为按同一主键读取的只读投影（字段不增不减、不得另写旧权重）；若 02 删旧表而保留 `ties`，也只由 07 的 `RL.apply_interaction`、衰减任务和正式关系适配器在同一事务中提交。任何模块不得绕过 07 直接加 `trust`；对称婚姻或亲缘名义由来源模块提交两条有向边，并在 `formal_refs` 引用正式 ID，数值仍由各方向经历与评价生成。`last_contact_tick`、`last_update_tick` 用整数 tick；每次有效更新 `revision+1` 并追加 `last_evidence_ids[]`；正式引用与义务不受 casual 边缓存淘汰影响。

`favor` 是主观的互惠账，不是法律债务。实际借了多少粮、还了多少、谁有权追索，存经济／法律的债务记录；`creditor／debtor` 类型只引用该记录。`favor` 不会自动随时间变零；它只在受到帮助、偿还、明确免除或被评价重估时变化，死亡／断交也不自动勾销正式债务。

类型是角色标签，权重才是态度。一个人可以对亲人厌恶、不信任，同时仍是亲人；可以信任竞争对手，也可以不信任朋友。类型可共存，例如兄弟＋邻居＋债主＋对手，不能强制选择唯一类型。常用类型与默认初值如下；五元组按 `(亲密度, 好感, 信任, 紧张, 恩债)`【全部待定】。

| 类型（方向） | 来源与默认初值 | 备注／边界 |
|---|---|---|
| `acquaintance` 认识 | 首次真实接触后建立：`(10, 0, 30, 0, 0)` | 不是好友；只是知道彼此是谁、能想起面貌／名字。 |
| `kin` 血亲／姻亲 | 由谱系、同户照料关系生成；同住直系默认约 `(40, 20, 55, 0, 0)`，远亲更低 | 亲缘关系是客观记录，不是好感保证；亲等与禁婚范围归法律／文化。 |
| `neighbor` 邻居 | 同院、同街、同耕作片等真实相邻：`(20, 5, 30, 0, 0)` | 搬家、停耕等失去相邻后类型可结束；不会因住同一村就人人互为邻居。 |
| `friend` 朋友 | 双方自愿确认后建立；保留现有权重，不按初值重置 | 正向好感或互惠本身不等于双方已是朋友。 |
| `spouse` 配偶 | 与婚姻记录相连；关系权重继承求偶、共同生活和互动的结果，不由“结婚”直接写成爱 100 | 合法婚姻可以在感情很差时仍存续。类型本身不替代同意或法律资格。 |
| `teacher`／`apprentice` 师傅／学徒 | 师傅指向学徒记 `apprentice`，学徒指向师傅记 `teacher`；权重从已有信任与承认延伸 | 与组织学籍／契约关联；没有准入资格和双方同意不能仅凭 `trust` 建师徒名分。 |
| `creditor`／`debtor` 债主／债务人 | 欠的一方把对方标为 `creditor`，放贷／赊出的一方把对方标为 `debtor`；例如 B 借给 A，则 A→B 为 `creditor`、B→A 为 `debtor`；都引用具体 `debt_id` | 金额、利息、到期、担保在债务账。关系上的紧张＝是否感到对方拖欠、催逼或赖账，不等于余额。 |
| `competitor` 竞争者 | 同一市场、地块、职位、求偶对象等可替代目标的重复竞争：`(15, 0, 30, 10, 0)` | 竞争不等于仇恨；公平竞争中可维持尊重，也可能发展成朋友。 |
| `enemy` 仇敌 | 不是初次失败就贴标签。较严重、持续且未修复的伤害经 appraise 后由一方主动认定：`(5, −60, 5, 80, 0)` | 单方面足够，不需要对方承认。可解除／降级，但不会因时间到了自动解除。 |

### 3.2 初始关系怎样生成

1. **出生与谱系。** 从已有亲属和实际照料者继承／建立 `kin`，由真正的同户、抚养和共同生活产生 `neighbor`／接触。不把一个宗族的全部男女两两连边，也不自动给所有同姓人高信任。
2. **进入新聚落、换街坊、加入组织。** 住得近者可得 `neighbor`；组织成员资格记录在组织模块，不能直接写成“亲友”。只有一起干活、交换礼物等互动才提升权重。
3. **首次真实相遇。** 同处一个活动场景并可互相辨认，经收据建 `acquaintance`；它是单向可先存在，比如 A 注意到 B 而 B 没注意到 A。之后若双方相识，可各自有边。认识一个人不需要全局遍历。
4. **熟人介绍的候选**也先有确切介绍人和被介绍对象，不凭“声誉大”直接建 `friend`。传闻让 A 知道某位名人的成绩，只形成关于该名人的印象，不是关系边；有边才有私聊式传播，见 4.2。
5. **初值可文化／聚落参数化。** 有的聚落对外来者先验信任低、对同宗先验高；这些是制度与经历参数，不写成普遍人性常量。表中默认值只是所有配置缺失时的基线。

### 3.3 互动怎样更新好感、信任、恩情和紧张

统一输入是 §1.5 的 `ActionReceipt` 与其 `evidence_ids[]` 指向的 07 `Evidence`／来源事件，不另设同名 `InteractionReceipt` 或平行字段。`settled_tick` 是实际结算 tick，`terminal_status` 是实际终态，`check_result?` 只读自 10；`evidence_ids[]` 只读自执行／结算层已提交的终局回执。若一份回执有多项证据，逐项由 `evidence_ids[]` 解析为已落账的 07 `Evidence`；无证据时为空数组。`salience`（`s`）由 07 根据根事件实果、当事人处境与可见性评估，不从 `ActionReceipt` 读取不存在的同名字段。`inventory_posting_refs[]` 只能指向 03 已提交的 `InventoryPosting.ledger_id`；`Adoption` 是 06 已提交的独立采用记录。07 不重算它们，不从计划、聊天或声望宣称反造回执。只有当事、被赠予或被实际照料的人有权在自己的方向记直接证据；旁观者先记看到的事，是否给目标负面评价由自己的评价模板决定。

卡片、记忆或社交适配器交出的证据统一形状为 `Evidence{evidence_id, type, sign∈{−1,+1}, strength∈[0,1], actor_ref?, object_ref?, action_receipt_ref?, observed_tick, privacy_scope}`，并记录写入它的 `request_id`；`sign` 表示指向对象的赞成／损害方向，`strength` 是这次事实的证据强度，不是权重增量。`ActionReceipt.evidence_ids[]` 必须引用已落账的、带本字段集的 07 `Evidence`（其 `action_receipt_ref` 指向同一 `receipt_id`）；`{type,sign,strength}` 不能作为裸三元组绕过引用，也不要求它们成为 `ActionReceipt` 的顶层字段。对感知者 `a` 关于对象 `b` 的每个 `w∈{intimacy,affect,trust,tension,favor}`，先由 `a` 的评价模板在该 `type`、语境与当前状态下给出 `p_w(type,a,b,context)∈[−1,1]`（正向权重对好证据为 +，负向 tension 对威胁证据可为 +），再统一更新：

```text
e_w = sign × strength × p_w(type,a,b,context)             # e_w ∈ [−1,1]
Δw = clip(κ_w × s × e_w × habituation, −Δmax_w, +Δmax_w)  # 合同 §F.10 同一公式
w' = clip(w + Δw, w_min, w_max)
habituation = 1 / (1 + 0.5 × (n_same_type − 1))            # 仅重复累积；待定
```

`κ_w` 是更新步长，`s` 是本次根事件对该当事人的主观显著度（不是公众热度），`n_same_type` 只数最近 720 tick 内同一 `type` 且同一评价者的独立已采纳证据；同根传播重复到达不重复计数。`p_w` 可按评价者的人格、利益、既有关系、情绪与归责调整，不得由卡强行给所有观察者同一个方向或权重；`κ_w、p_w、Δmax_w` 的标定归 13。一次引入多条证据时按 `observed_tick, evidence_id` 逐条计算和裁剪，不把一条直接写成最终权重；`w'` 超出范围的仍 clip 到 schema 边界。负向权重 `affect／favor` 与正向权重都走同一式，禁止另加一个未经定义的情緒更新。只有实际感知并采纳、且意义足够的证据才更新。

| 互动（谁做了什么） | 先给哪条有向边评价 | 证据到评价方向的示例【待定，不是直接权重增量】 |
|---|---|---|
| A 帮 B 修屋、给孩子食物，B 真的受益 | 首先给 `B→A` 评价；A 对 B 的观感只在 A 自己评价“我是否乐意帮”时另给一条 | `B→A` 对 `{type:"material_help",sign:+1,strength:s_help}` 的 trust／affect 倾向为正、tension 倾向为负；`favor[B→A]` 的 `p_favor` 按实际成本与稀缺性，不因一句感谢就放大。 |
| A 按约还粮、守约 | `B→A`（出借人／观察者） | trust ↑ 明显，tension ↓（若有催债积怨）；affect 小幅 ↑，不一定变亲密。 |
| A 违约、赖账或私吞托付 | `B→A` | trust ↓ 大于 affect ↓，tension ↑；若涉及正式债务，欠款仍由账本保留，不因关系破裂消失。 |
| A 侮辱 B、排挤 B 或破坏其重要机会 | `B→A` | affect ↓，tension ↑，trust 视预期伤害能力下降；`B→A` 的亲近下降。A 是否感到愧、是否改变对 B 的边是 A 自己的评价，不默认镜像。 |
| A 送礼讨好 B，但 B 看出是为了操纵 | `B→A` | favor 可能小增而 trust 下降、tension 上升；礼物是否真的改善好感取决于 B 的评价框架，不因“送礼”必涨。 |
| 见证 A 救人或 A 公平分水 | 每个见证者自己的印象／对 A 的方向边 | `{type:"witnessed_public_good",sign:+1,strength}` 只给该见证者对 A 的 trust／esteem 评价；未与 A 相交的旁观者可能只形成单向印象，不因此拥有亲密关系。 |
| A 接受 B 的食物、在饥荒中得救 | `A→B` | `favor_A→B` 增额高于普通送礼；affect、trust 可涨，但若 A 认为受辱或有被施舍羞感，affect 未必同涨。 |

`favor` 的方向容易写反，必须固定读法：**正余额代表源觉得自己欠对象**。B 收到 A 的粮，由 B 把自己实际受助的 `{type:"material_help",sign:+1,strength}` 交给 §3.3 的证据评价，经 `p_favor` 产生 `favor[B→A]` 的正向更新，不从卡片直接加一个“数额”。B 还粮后，B 对这次履约／受偿的证据可重新评估 `favor[B→A]`（通常减少欠情）；A 是否仍觉得“欠了人情”或“被怠慢”，由 A 的边单独评估。恩情具有记忆性，但不应变成永久支配；长期索报会提高对方 tension 并降低 trust。

**不对称是常态。** A 救 B，B 可能感恩；A 可能没把这事记多久。B 受伤后责怪 A，A 可能只觉得是意外。系统分别保存两条边，不用一个“关系强度”平均。卡片提供的是证据类型、符号与强度，不是终值；`p_w` 写入须叠加个体差异、既有关系与先验；不能因一次互动把 720 tick 积累的信任完全抹掉，也不能一次大恩把 0 直接写成 100。

### 3.4 衰减、记忆、宽恕与和解

**权重衰减**向角色基线的回归，不是整条边到时删除：

```text
w(t+Δt) = baseline_w + (w(t) − baseline_w) × exp(−ln2 × Δt / τ_w)
```

好感／信任回到该类型的基线（熟人回到约 0／30），紧张默认回到 0，亲密度无来往则回落；目标基线可随关系类型变化。初拟半衰期：`affect=4,320 tick`、`trust=8,760 tick`、`tension=2,160 tick`、`intimacy=2,160 tick`【全部待定】。只要存在持续来往、共同抚养、契约义务或未愈合伤害，就由新事件重新承接，不能当作自动归零。`favor`、正式债务和法律婚姻不按此公式遗忘。若有强烈未解决怨怼，tension 有一条不随时间消失的地板，直到道歉、赔偿、和解或该记忆显著淡化后才解锁。

**记忆是证据，权重是倾向。** 事件卡把有情绪标记的互动写入稀疏记忆：谁、何时、何角色、发生了什么、是否故意、违背何规范、当时情绪、`salience`。记忆可被提示、共情、类似场景重新激活并影响重估；普通细节按各自以 tick 计的半衰期遗忘或从可检索记忆降级为模糊印象。即使具体时刻忘了，A 仍可能保留“这人不太可靠”的 trust 低值，但不能再准确编造当年细节。他人转述不是本人记忆，只标来源和置信。

**修复有门槛。** 道歉、偿还、公开澄清、照护或持续守约是新的证据，不是直接改对方权重的命令。默认由受伤者评估：是否承认行为、是否真诚、责任归谁、赔偿是否匹配、对方是否重犯、自己是否还重视这段关系。个人差异如 EMP、REC、NER、当前情绪会影响接受度。一次“对不起”可降低少量 tension；在严重且反复伤害后通常不足以恢复 trust，需要后续兑现。信任恢复比受损慢，不能简单设成对称加减相反数。加害人不能凭自己道歉就自动得到宽恕；对方不接受时，只能记录 attempted_repair，不能写 `trust` 涨。

**和解是两个方向的过程。** `RL.apply_interaction(reconcile)` 可同时接受双方各自提交的评价，分别更新 A→B 与 B→A，不要求镜像。和解可降低 tension、增加 affect／trust，撤销 `enemy` 类型；若正式婚姻、债务、师徒契约仍在，它们不因和解或友情自然产生／消失。修复失败可保留紧张并添加新记忆。默认的绝交或敌意判定只是查询标签，不是自动事件：若 `trust<15` 且 `tension>70` 可显示“关系恶劣”，但只有再次选择拒绝往来、报复等行为才改变边界；不把每个低信任瞬间都变成永久仇恨。

## 4. 声誉：从他人印象聚合，不做全图广播

### 4.1 四个维度、作用域与时间

| 维度 | 记的是什么 | 来源 | 不意味着什么 |
|---|---|---|---|
| `recognition`（0..1，受众辨认覆盖率） | 某个受众中有多少比例能辨认这个人（名字、角色、面貌或作品对应到同一人）。是覆盖率，不是好坏评分。 | 见过、一同在场、别人提起、作品署名、公告与媒介传播；随遗忘、失联、丑闻变化。 | 出名不等于可信、受尊敬或无害；也不自动带来朋友。 |
| `esteem`（0..100，领域／范围评价） | 在某领域／范围内被认可的能力、成就、荣誉与可敬程度。 | 亲眼见到手艺、完成公共事务、作品、就任、被权威或懂行者评价；单次幸运不自动铸成长期评价。 | 不等于覆盖率，也不等于拥护者数；一个默默修得好水车的人可在本村受敬重而不广为人知。 |
| `trust`（0..100，领域／一般可靠性） | 对对象在特定领域或一般情境下守约、可靠、不故意利用自己的预期。 | 守约、欠债还钱、托付后完好、目击公平、被可信者担保等。 | 不等于“人缘好”或对所有人一样；仇敌可能仍认为对方讲信用。 |
| `infamy`（0..100，有害过错归责） | 被人相信曾故意做有害、违规范或不忠不义之事的程度。 | 目击、受害人控诉、权威公告、可信证词；以“相信其故意／有责”为要件。 | 疾病、贫穷、意外、被谣陷不等于恶名；它可高可低，不随其他维度自动连动。 |

每个分数都有 `scope`（如“木工活”“守债”“对本村公共水源分配”）与 `audience`（如“本村成年人”“行会成员”“适婚者及其家长”）。没有“整个人类都这样认为”。跨情境推断只能做较弱的一般化，不能把一个领域的低技能直接变成邪恶。四个维度不能合成为一张好人榜总分。

四维是唯一规范名；旧文档中的 `fame`、`prestige`、`notoriety` 仅分别作为 `recognition`、`esteem`、`infamy` 的迁移别名，不设独立字段、写入口或另一套刻度。02 的只读投影用 §9 的四元整型映射，不得由别名另造表。

### 4.2 评价、传播、八卦、偏差

**来源。** 第一手见证／亲历形成直接证据；当事人自述是利益相关证词，可信度按受众对其 trust 与该领域 know-how 评价折扣；权威文书不是自动真理，若有利益冲突或受压同样可折扣。未观察者得到的是“某人说……”的报告，不是客观结果直接改变自己的 `trust` 全局标量。

```text
ReportEnvelope
  report_id, root_claim_id       # 一根同源声明；转发不产生新根
  subject, dimension(s), scope
  alleged_fact                   # 例如“分配时多取了一份”而不是“此人坏”
  claimed_by / actual_speaker    # 对听者可见的是转述者，不一定知道最初来源
  told_as: witnessed | heard | inferred
  hop, confidence, salience, created_tick, due_tick, expires_tick
  delivery_path                  # 内部审计用；不是所有转述者都能知道
```

**渠道与延迟。** 第一手见证只给真的在场且有能力感知者；私聊／托信／拜访沿有向关系传播，需要活跃信道和一定亲密度、交流意愿，且传播方向不必反向；集市、公告、讲道、印刷等公开渠道需要确定的发布者、公众可及与通讯能力，可以向没有私人关系的听众传播，但它们同样是真实渠道而不是“全球即时公布”。对同一文本的阅读也不自动生成信任。

**不瞬移。** 对私聊式传播，每跳至少经过 `latency_min=24 tick`，再由距离、行走、传信技术加延迟【待定默认】。同一 24-tick 窗口内多人醒着也不能一跳同 tick 到所有听众；同一窗口的群聚传播必须保留该轮次之前的接收状态。传播包按时投递，`due_tick = 实际接收 tick + channel_delay_ticks`，其中信道延迟是 24 tick 的整数倍或经标定的非负整数 tick。信道中断、说话者改口而撤回、过期都会终止这一包；不补发成瞬时大广播。

**概率与衰减。**

```text
send_probability ≈ p0 × (intimacy/100)^α × (0.3+0.7×salience) × channel_factor
credibility_after_hops = trust(listener→speaker) × γ^(hop−1) × domain_competence
```

初拟 `p0≈0.25`、`α≈1`、`γ≈0.8`、超过 4–5 跳活跃转发大体停止、每个说话者每 24 tick 最多向 `r=2` 人主动转述该根声明【全部待定】。每次是否转述与失真都用 §1.2 的统一 `R("event", …)` 取值（`gossip_send`、`gossip_distort`），不另设随机源或按遍历次序掷随机。人越信任的转述者影响更大，但高 trust 不能把未经见的恶意断言变成事实；高 salience 可加快传，不等于提高真假。接收者已有相反证据时可能拒绝采信或只记为低置信度的传闻。

**偏差与谣言。** 每次复述可经失真抽样：准确、省略、夸大、把“看见”说成“我听说”，或把责任挪到某群人；低可见度、久隔、听者诱因、对对象已有的爱恶会影响。另有直接编造动机（嫉妒、报复、争资源）出自决策内核，不由传播函数偷偷创世。失真后写成新的声明版本，必须保留原始 `root_claim_id`，接收者看到的是当前版本与转述来源；知道真相的世界日志不因此自动纠正每个人。可信来源澄清、当事人申诉或后续事实可以降低某些人的置信度；未收到澄清的人仍可能保留旧印象。完全不实的指控可能降低对对象的 trust 与 esteem 评价，但不要求把所有负评都归类为谣言；真实过错也是传播证据。

**不把人数当真理。** 同一声明沿一条链转述五遍只增加传播覆盖，不增加五个独立证据。多个独立第一手来源可显著提高置信度；可信权威的核查可以增加权重但不能写成绝对真理。跨关系传播不写“所有人对某人的印象”，只写实际收到并在意的听者自己的印象。

### 4.3 印象聚合与轻量声誉值

每一份私人印象可由 `(target, dimension, scope, score, confidence, updated_tick, evidence_refs[], source_mix)` 表示；`recognition` 的个人分数是 `recognized∈{0,1}` 或概率置信，其他三维在 0..100。它属于观察者，随关系边或稀疏记忆保存；对没有关系但有耳闻的人，也可在自身记忆留一条短命印象，只含目标 ID 和来源，不必建完整关系边。目标本人不知道别人私下想什么，也不应因为知道自己被评价就改变行为；查询玩家可见的声誉只是公开聚合统计。

聚合是**查询与展示**，不是全体人物每次互动都更新的共享标量。用确定性分层样本估计受众印象【待定默认 `m=64`，必要时扩大】；分层与抽中序号只经 §1.2 的 `R("event", …)`，同一 `(target, as_of_tick, audience, scope)` 重算得到同一批样本，查询次数和界面展开不改变样本：

```text
样本 i 的权重 r_i = 确定性抽样包含概率 × 证据衰减 × 来源可信度
评分均值  Â_d = Σ r_i c_i score_i,d / Σ r_i c_i      # 只对有该维度印象者求和
认知覆盖 recognition = Σ r_i · recognized_i / Σ r_i  # 0..1，是覆盖，不是评分
置信 / 覆盖 = Σ r_i c_i / (Σ r_i c_i + κ_d)          # κ_d 为小伪计数【待定】
```

无印象是 `unknown`，不能当 0 分算进均值。显示时同时给 `n_有效`、`coverage`、`置信带`、不同评价的离散度；样本不足或分歧太大时显示“意见分裂／知之甚少”，不硬给一个看似精确的 `trust=73`。`recognition` 高只代表受众里能认出的人多；那批人未必给高评价。对一般受众的聚合不能用于某个具体人 b 的内心；b 用自己的 `belief`（§4.5）。

轻量层可在必要时缓存 2–3 个最常查询的聚合投影，例如 `recognition_coverage`、`trust_general_mean`、`infamy_general_mean`，每个带 `as_of_tick, n_eff, confidence`。它们由上述查询生成，过期即可重算，缺失即未知；不是可信的客观属性，也不是所有人共享的“系统声誉”。没有缓存时可低精度抽样，不能用期望值替代每个人的不同印象。详细展开声誉仅对受关注者或对象本人可见范围提供；其他人物只保留私人的短印象／关系权重。

### 4.4 印象如何进入机会，而不是变成硬加成

- **择偶。** 求偶者 b 读自己对候选 a 的印象域（如“对家庭负责”的 trust、其领域 esteem、可能影响亲属接纳的 infamy）。高 recognition 本身不自动提高吸引力：有人偏好知名度，有人避讳招眼。家长、宗族或媒人的意见是他们各自印象的加权输入，不能直接等于 b 的选择。被谣言中伤者损失的是若干人的印象，不是系统直接减一个魅力值。
- **合作。** 具体任务的搭档选择看 b 对 a 的领域 esteem、履约 trust、背信风险与既有紧张；泛泛的识别覆盖率只有通过任务相关领域证据才进入判断。高 trust 可让人愿意先交货后收钱，降低押金、见证或担保要求——条件由经济契约定义，不是把信任加到骰子。
- **师徒。** 学徒候选看师傅的领域 esteem 与实际可教能力、资源与信任；师傅看学徒的勤勉／已有基础与担保。仅有高覆盖率而无法教人、无工具或无空位时不会自动收徒。
- **资源、职位与追随。** 捐赠、公职推举、要求带头等由相应组织或制度读相关 esteem／trust 的授权记录或抽样意见；高 esteem 可以增加被推举概率，不直接夺走他人财产或职位。高 infamy 可触发回避、催债、拒绝托付，但要有相应行动者与制度；低 recognition 不等于低品德。
- **反向反馈。** 获得资源、追随或好伴侣会改变之后的行为与曝光机会，但不反向修改旧事件骰子；recognition 上升也不能让本该落在别人头上的降水改落在他头上。若曝光带来更多露面、署名或作品，再经新事件与传播形成正反馈，须记账来源，避免把“已经知名”写成每张卡的固定 ×2。

### 4.5 读取接口：个人信念、聚合展示和授权查询

| 查询 | 返回 | 用途与限制 |
|---|---|---|
| `REP.belief(observer, target, dimension, scope)` | `{state: unknown|known, score?, confidence, updated_tick, evidence_ids[], 可用来源摘要}` | observer 亲自形成的印象加上实际听过的报告。无证据返回 `unknown`，不造 50 分；`recognition` 的 score 视语境为是否认得，其余维度为 0..100。择偶、合作、师徒候选默认读这个，不读全村的聚集体。 |
| `REP.aggregate(audience_spec, target, dimension, scope)` | `{mean?, distribution?, recognition_coverage?, n_eff, confidence, dispersion, as_of_tick}` | 只为展示、公共统计或制度明确授权的查询。样本对 `audience_spec` 的代表性受方法限制；不能冒充全体真实意见。 |
| `REP.cache_snapshot(target, context)` | 上次聚合的投影快照 | 可丢弃、可重算，只在上下文确需低耗读取时用；带时效，过期即失效。 |
| `EV.log_visible(observer, event_id)` | 按 `audience_rule/redaction_rule` 裁剪的日志 | 玩家文本、记忆补充与裁决书可不同；裁剪不改变世界状态。 |

制度查询需要自己的授权收据（例如行会审阅本领域记录、配水簿查核近轮次）。个人对某人的 `belief` 不是读心；目标本人不能通过系统面板获得所有人私下怎么想，只能看到合理公开的信息与已告知自己的评价。

## 5. 择偶、合作与师徒：形成、边界和解除

### 5.1 先有候选，再有选择

不可能对全聚落甚至全世界的人做两两求偶或配对。候选默认从共在的场景、已有亲缘／邻居、同组织名册、经可信熟人介绍的人中生成，每轮每人最多查看约 24 个候选【待定】；只对进入候选和已有关心的人计算权重。候选人资格由外部约束先筛：年龄与亲属禁婚、是否已有禁止性婚姻、行会许可、工具与容量、是否实际有空；筛选后仍须本人选择。以下效用是选择倾向，不是对客观价值的断言；不同个体与文化的系数不同，示意默认 `β∈[0,2]`，无标定时全部取 1【待定】。候选之外还有“不行动／继续观察”，其效用必须入分母，不能强行配成一个结果。

### 5.2 择偶／求偶

考察 a 是否愿意向 b 发出求偶或结婚提议时，可读的偏好为：

```text
U_mate(a→b) = β1·affect⁺_a→b + β2·trust_a→b + β3·esteem领域_a→b
            + β4·吸引与偏好匹配(a,b) + β5·生活目标／资源适配(a,b)
            + β6·重要他人认可(a,b)
            − β7·infamy_a→b − β8·tension_a→b − β9·距离／交往成本
```

各项输入来自 a 自己的关系权重、对 b 的领域印象与对“共同生活是否可靠”的估计；`affect、trust、tension` 是 a→b 的私人 Tie 权重，`infamy` 是 a 对 b 的私人印象（不是公开聚合值）。吸引、价值观匹配与是否希望对方有较高 recognition，是个体差异（由决策内核／偏好给出），不能写成所有人一律偏好高 esteem、高资产。高 `infamy` 通常降低信任与安全感，但上式只是常见安全偏好；个别 a 的 `β7` 可异质甚至取负值以表示偏好强势或冒险，且其“吸引／偏好匹配”项不得重复计同一事实。由于声誉在个人那里可能是未知，未知不能被当成 infamy 满值。重要他人（家长、同辈、宗族）只能提出意见或自己的关系条件，不能覆盖 b 的拒绝。

`P(a 向 b 表达兴趣) ∝ exp(β·U_mate(a→b))` 只在候选＋不行动集合内计算；表达后 b 按自己的偏好、信任、恐惧、既有承诺决定是否回应，`U_mate(b→a)` 不由 a 的分值代替。求偶可多轮：邀请、相处、互惠、定情或婚姻提议是后续互动，不是一次 softmax 自动成婚。**正式的 `spouse`／婚姻关系必须另有双方同意收据（法律要求时加监护人同意）和法律模块的合格记录。** 无任何关系、甚至互不认识时，不得仅凭聚合声誉生成“嫁给第一名”的自动匹配。已有配偶、重婚限制、禁婚亲等与财产安排从法律／文化模块读；没有相关规则时不得擅自假定普遍一夫一妻或普遍包办。

### 5.3 合作

对具体任务 `t`，a 考虑 b 作为搭档或交易对象的倾向：

```text
U_coop(a→b, t) = a 的预期分得剩余 + βtrust·trust_a→b + βcomp·领域 esteem_a→b
               + βaff·affect_a→b + βapproval·旁观／担保人认可
               − βrisk·预计违背风险_a→b − βtense·tension_a→b − 机会成本
```

团队规模、分工与分配由经济／组织规则处理。合作可以是共同扛木、互借耕畜、合租船、雇工、共养孩子或长期契约；先有双方可接受的责任与分配，再由各自选择收据成立。一般性的 recognition 或 aggregate 不能替代对应领域的能力；过去的恶劣记录只经 a 自己知道或接收到的证据折进风险。一次成功合作可产生各自的信任与好感证据，下一次选择才会用到，不能倒添给本任务的判定骰子。正式雇佣、债务、土地安排写进各自契约，不因友好关系取消基本权利或忽略退出约定。

### 5.4 师徒

在具体技能领域 d、已有学徒容量与资源约束下，双方分别判断：

```text
学徒收益 U_learn(b→a,d) ≈ β1·(a的领域技能 − b当前技能)
                       + β2·a的教导能力 + β3·可用工具／场地／资料
                       + β4·trust_b→a − β5·义务与自由机会成本
                       − β6·既有紧张／风险

师傅意愿 U_teach(a→b,d) ≈ α1·b的基础与学习能力 + α2·勤勉／守约证据
                        + α3·trust_a→b + α4·报酬／扶助适配
                        + α5·共同生活或亲缘便利 − α6·教学时间与资源成本
                        − α7·冲突／失望旧记忆
```

两侧必须都有选择倾向并接受明确条件。师傅的领域技能阈值、许可证、行会授徒资格、学徒年龄与是否足够成熟，由技能／组织／法律接口确认；不是声誉高就可收徒。学徒可以住师傅家或仅定期来学，两者产生不同的相处曝光和关系变化。正式 `teacher／apprentice` 类型与组织学籍／契约引用在同一 `RL.form_bond` 中提交；没有正式制度的口传学艺可以只有关系类型和记忆，不虚造成员资格。父母替未成年子女安排需符合该世界法律；成年学徒的拒绝不能被“家族声誉”覆盖。

### 5.5 关系边界、结束与外部接口

关系类型不是所有权。配偶关系不授予对对方身体、财产或劳动的无限处置权；师徒不授予任意惩罚、扣留工具或侵占学徒作品产出；债主可依契约催索但不能自行拿人抵债；恩情、esteem 与 recognition 不创设强制服从。每次亲昵、劳动、迁居、财产处分等仍是独立行为，按同意与当世规则判定，必要时由负面事件或法律处理。本模型不把“关系好”当作免除伤害的授权。

| 结束情形 | 关系边／外部记录怎样处理 |
|---|---|
| 不再来往、友情淡去 | 亲密度与好感衰减；可撤去 `friend` 标签，保留普通认识与记忆；正式债务、子女义务不受影响。 |
| 迁居、邻居不再相邻 | 去掉 `neighbor`，留下弱 `acquaintance` 或印象；走动仍可维持。 |
| 和解、停止仇恨 | 受害者确认和平相处后撤去 `enemy`、紧张降至可接受范围；保留历史事实记录，可将反复伤害的旧记忆降权。 |
| 债务还清、免除或核销 | 有经济／法律收据后清账并撤 `creditor／debtor` 类型；关系好感可仍差、可仍好，不自动同步。 |
| 学徒期满、辞职、被逐 | 按契约／组织决定结束 `teacher／apprentice` 与相应成员资格；技能留在人身上，部分记忆与感情也可留下；纠纷另走赔偿或声誉。 |
| 婚姻解除 | 离婚、宣告无效、配偶死亡等须由授权法律记录给出；撤去或更新 `spouse` 与住家关系，不凭 gossip 自动离。财产分割、子女抚养与债务由法律／经济处理。 |
| 一方或双方死亡 | 人的行为、未来情绪与主动选择停止；关系与事件作为历史保存，正式债务／继承／婚姻终止由法律经济裁决；其他人对死者的记忆继续衰减并可影响其名誉、后人及作品传播。 |
| 组织除名 | 组织模块撤成员资格；私人关系按其实际互动变化，组织不能让所有人自动恨被除名者。 |

关系变化与外部事实的接口每次都带同一事务收据。比如婚姻成立时先验证双方未婚／符合资格，再写 `marriage_id` 和双方的 `spouse`，不会先上标签、后补合法性。关系破裂也先有法律或实际契约依据，再同步撤类型；历史记录不删除。

## 6. 轻量人物预算

- **只物化有向出边。** 不分配 `N×N` 全图；普通轻量人默认维护最活跃的约 16 条关系，硬顶 24 条【待定】。亲戚、配偶、师徒、活动债务等 `formal_refs` 不能为腾位置被静默删除；超过硬顶时只淘汰最弱的 `acquaintance`／久不往来无义务边，若正式关系本身超过上限，记录溢出而不是丢承诺。
- **不存“所有人如何看此人”的集表。** 每份私人印象放在观察者自己的短记录／边旁；面向公众的聚集体仅按需抽样重算，缓存最多 2–3 个带时效快照。世界不需要为每个无名者每 tick 重算全服声誉。
- **候选不扫全量。** 事件只过滤当前场景可达的卡与主体；求偶、合作、师徒从共在场、关系和组织名单取至多约 24 个候选；聚合查询抽样默认 64 人。精确人数可以调，但必须有上限和抽样证据，不能按世界总人数平方扩展。
- **传播有预算。** 同一说话者每 24 tick 对同一 root claim 最多主动转述 `r=2` 人，声明超过约 5 跳／过期或被澄清后停止活跃外传；待投递包到期只处理一次。高 recognition 不等于每人都被推送一次。
- **记忆有层级。** 日常低显著互动只更新权重，不写长段事件文；达到显著度阈值的才成为可检索记忆。完整事件日志属于世界审计档案，不等同于每个人的脑内记忆；轻量人没有读全日志的权限。
- **LOD 只改变表示，不改变事实。** 远处用分布抽样／期望校验时，仍保留相应关系边与正式义务；提升到近处只展开已存权重、记忆和决策，不重新随机生成另一套朋友或配偶。展示层聚合的结果与全量期望一致。

## 7. 可执行验收 `BM-EN`

分级按合同 E：**C1** 是 Integrated MVP-0 小河谷夹具内可执行、无 UI／无 LLM 的最小验收，必须含下节 E2E-1（配水纠纷）；E2E-2（喂食槽到可复制工艺）按 Lead 2026-12-23 方案 B 整条归 C2，不进 C1 出口。**C2** 是扩展传播、聚合与制度接入，不阻塞 C1；**C3** 只是 profiling／压力目标，不是 C1 合格线。下列数值均为测试夹具，不是性能承诺。统计试验用固定种子并预注册容差；大样本统计标定放 C3，C1 只跑小夹具和解析／枚举校核。

| 编号 | 构造与操作 | 通过标准 |
|---|---|---|
| `BM-EN-1`（C1）曝光影响概率 | 同一 `EV-WORK-001` 状态，固定其他条件，只分别改坡地×1.5、疲劳×1.6、安全训练×0.75、是否在伐木场景；`EV-ENV-001` 分别改雨季、安全储水、年龄易感。计算积分 hazard；C1 校核方向与解析式，10 万窗口抽样只属 C3 标定。 | 场景不成立／未暴露时为 0；各因子按卡上方向改变 `λ` 与窗口 `p`；整数化后的数值与 `1−exp(−Λ)` 一致；采样使用 §1.2 的 R 键，不用可变全局随机状态，也不依赖展示。 |
| `BM-EN-2`（C1）常规不逐次抽卡、冷却不消耗 | 断开曝光抽签，运行 1000 个常规伐木班／取水作业窗口（计数夹具，不是性能计时），记录 `EV.open` 与事件日志；再强制一次肩伤失败提交，在随后的 696 tick 内同一人反复处于原场景。 | 常规未命中不出现逐次事件卡或逐次事件日志；仅在曝光命中时开卡，不出现的暴露只记聚合计数；696 tick 冷却窗口内不打开同卡、不掷新的结果骰、不递归重复伤。冷却结束或前提允许时才可重新候选。 |
| `BM-EN-3`（C1）竞争 hazard 与无序对去重 | C1 在同一人物同时挂两张互斥候选，危险比设 3:1，用小夹具枚举命中路径并核对两张有效 hazard 的相对权重和归一化；给同一无序对从 A→B、B→A 两个入口喂入 `EV-SOC-001`。4 万个等价窗口的 75% 命中占比与约 ±0.43 个百分点二项容差的抽样标定只属 C3 profiling，不作 C1 门槛。 | C1 确认两卡有效竞争 rate 保持 3:1，未命中为“无事”而非硬选一个，竞争抽样不会双重命中；对称对只形成一个候选和一个实例，规范 `pair_subject_id` 不看输入排序。C3 才用固定种子报告 4 万窗口的实际区间；同族重复卡不叠率。 |
| `BM-EN-4`（C1）状态标签持续、到期和死亡终态 | 在 `T0` 强制提交 `shoulder_contusion_moderate`、`duration_ticks=720`，查询 `T0+1,T0+15,T0+29,T0+720` 的状态与修正；若有 09 已提交的致命健康事实，再查询死亡后参与资格。 | 到期前每次查询都有该标签及 `重体力×0.5`、力量劣势；在 `[T0,T0+720)` 有效，`T0+720` tick 边界结算时移除，不靠下一张卡顺手删；07 不定义死亡阈值，只消费健康模块的死亡事实并阻止其再作为活人候选或继续结算；标签来源、起止和收据可追。 |
| `BM-EN-5`（C2）无关系无私人传播 | A 目睹一件事并形成 `root_claim_1`。B 非见证者，世界里无 A→B 或任何到达 B 的活跃关系，也无公开渠道；运行 `RL.tell` 与 500 个到期投递 tick。再加一条 A→B 活跃边重跑。 | 第一段 `RL.tell` 因无信道被拒，或 `PROP.deliver` 永不生成对 B 的 `received`；B 的 `belief` 不出现该来源；控制组在至少最小延迟后由 `PROP.deliver` 写收据并可使 B 收到报告。公开广播另作合法渠道测试，不当私人边。 |
| `BM-EN-6`（C2）谣言不瞬移、不跳链 | 只有 A→B、B→C 两条活跃边，无 A→C，A 在 `T0` 产生报告；最小传信延迟 24 tick、每跳延迟 24 tick。另在到期前尝试对 C 早送或对无对应信封的 C 调用 `PROP.deliver`。 | B 最早在 `T0+24` 后收到；C 的最早接收 tick 严格晚于 B 的实际接收 tick 再加 24 tick；到期前 C 无该印象；缺信封或早送不能绕过唯一写入口；若 B 不信没继续传，C 永不知道。传播链每跳可追溯且同根重复转发不累加为多个独立证据。 |
| `BM-EN-7`（C1）同种子一致、观察不改历史 | 同一种子、版本、初始夹具与操作脚本跑两遍；另一遍只改变相机跟随人物、日志展开、聚合页查询次数。比较四档骰子、事件集合、状态、有向关系与私人印象的世界哈希。 | 两遍所有决策相关哈希相同；仅生成的可视文本／排序可不同。切换 LOD 前后同一易感、同条件轻量人的平均发病率与近处一致；不因是玩家人物把风险或成功档加权。 |
| `BM-EN-8`（C1）关系不对称、衰减、和解 | 固定一场 A 帮 B 的真实终局 `ActionReceipt`，其 `evidence_ids[]` 引用一条已落账的 07 `Evidence{type:"material_help",sign:+1,strength:0.8}`，07 对 B 评估显著度 `s=0.8`；设夹具 B 的评价模板对 trust／affect 为正向。查询两条方向；无新证据推进半衰期；再分别提交“道歉已接受”和“不接受”的已提交证据。 | 只有 B 实际收到并采纳该证据才按 §3.3 得 `B→A` 的 trust／affect 增量，A→B 不自动镜像；无新互动后 affect／trust／tension／intimacy 分别按 4,320／8,760／2,160／2,160 tick 半衰期趋向基线，正式义务不衰减；未接受的道歉不产生 trust 增量；接受可经负 tension 证据降低 tension，但单次增量受 `Δmax` 和 `clip` 约束，不把 trust 直接写回满分，正式债务不因和解消失。 |
| `BM-EN-9`（C2）印象聚合不把未知当 0、不重复计源 | 构造 5 人受众：2 个通过同一条转述链听说、1 个第一手见证、1 个独立反证、1 个不知道。在受众不超过采样上限的穷举夹具中，调用 `REP.belief`、`REP.aggregate` 与其缓存；重算样本分。 | 不知道者不计入分母成 0；同根链转发不增独立证据数；`recognition` 覆盖率与平均 `trust` 分开报告，`esteem`／`infamy` 不混为单一值；聚合值等于按权重手算；分歧大或低覆盖时输出低置信／意见分裂；任何事件都不得绕过证据与统一公式直接写全局 trust 分值；缓存过期或丢弃后由源数据重得。 |
| `BM-EN-10`（C2）偏差、假信息与澄清只到听者 | 让一个低显著、长远距离的复述产生失真；另一条有利益相关者诬告，经两跳到达部分听者；之后可信来源澄清。 | 每跳仍绑定 root id 和实际转述者；失真值不是原文被静默覆盖；只有实际接收并经评价的听者更新印象；未收到澄清者保留原印象，澄清不进行全图广播；系统世界日志中的真相对个人信念无直接写权。 |
| `BM-EN-11`（C2）形成要同意，外部状态同事务 | 给 a、b 最高求偶效用与高 `esteem`／`recognition`，但不给任一方同意；再给双方同意但法律禁婚（如未解除既有婚姻）；给足资格后提交婚姻。另试高声誉但未达到技能阈值的师徒，和已有口头同意却无行会准入。 | 高效用、高声誉都不等于同意／资格；无双方可审计同意收据或法定资格时零婚姻记录、零 `spouse` 边；成功时恰好一条 `marriage_id` 与两个方向类型；无效师徒不产生组织学籍；事务失败可完整回滚且重试不生成两个婚姻／学籍。 |
| `BM-EN-12`（C3 profiling）轻量网络有界且不丢正式义务的目标 | `N≥10,000` 是 C3 合成压力目标，不进 C1 CI 门槛、不设未经测量的耗时／内存合格线。C3 才逐步加入大量低强度相识使超过软顶和硬顶，穿插正式债务、婚姻、师徒、亲属与一次抽样聚合，检查写入表和读取计数。 | C3 profiling 报告记录实耗、峰值内存、实际读写条数与统计区间；功能目标仍是普通边软顶 16／硬顶 24，溢出只淘汰弱联系，正式关系与未清债务不丢失，不分全量 `N×N`，每次聚合有样本上限和 as-of；远处偏差只报告区间，不造 C1 性能合格线。 |
| `BM-EN-13`（C1）同时冲突与级联有界 | 同 tick 同一人物的两张冲突急性事件卡用两种输入顺位提交；给某结果配置 immediate 自我链，并触发连续后续。 | 只有确定全序中先提交者成功应用，另一个 `deferred_conflict` 且不消耗冷却不掷结果骰；冲突或前提失效释放保留；后续至少按声明延迟，级联保留 root id，超过默认深度 4 必须停并告警，不出现无限循环或同 tick 人数递归爆炸。 |

### 7.1 C1 端到端验收 E2E-1：配水纠纷怎样改变下一次选择

这是合同 E 要求的 Integrated MVP-0 验收，由集成 harness 在固定三户小夹具上跑 07、04、05 的接口；07 只对自己的判定、证据及传播收据负责，其他流须交付同号联调。夹具是 A（上游）、B（中游）及邻居 C；A、B 于 `T0` 同时取水、缺口 ≥50%，满足 `EV-SOC-001` 的暴露与真实 `confront` 行动回执。A/B 角色不预设，下面只写方向。

1. **一次暴露、一次判定。** `05` 的可用水权／缺口事实与 `04` 的 `confront` 意图回执进入 07；以排序后的 A、B 稳定 ID 构成一个 `pair_subject_id`，只产生一个实例及一个 `CheckResolver.resolveOpposed` 收据，不能 A→B、B→A 各掷一次。07 以 `R("event", T0, pair_subject_id, "EV-SOC-001", instance_seq, 1, "<purpose>|<draw_no>")` 取曝光和实例随机数；属加值、DC、四档全由 10 返回，07 不设定。
2. **证据先于权重。** 07 将实际结果落成 `Evidence{type,sign,strength}`（由终局 `ActionReceipt.evidence_ids[]` 引用）并评估 `salience`，在真实感知的参与者处经 `RL.apply_interaction(receipt)` 按 §3.3／合同 F.10 的统一公式更新指定有向边；04 的情绪接口从同一来源事件生成情绪，不得用硬编码的关系权重增减值直接写边。B→A 的某维度变化不使 A→B 自动镜像；若 B 对判定不服，关系或情绪是否改变由 B 实际采纳证据决定。初始无对应的负面证据时，B 对 A 的 `recognition` 等全局展示值不变。
3. **有限传播与法律入口。** B 把实际见证或亲历报告给邻居 C，最早每跳 24 tick；07 只经 `PROP.enqueue_signal → PROP.deliver → ReputationSignal.received → REP.apply_received` 形成 C 的私人信念。05 的 RuleMatch 仅消费已提交报告／证词与制度规则，由 05 写调查或裁决；裁决作为新证据回到 07 时还须真实接收。禁止把报告或裁决直接写成所有人的声誉分。
4. **下一次选择读私人状态。** 到下一次灌溉选择，04 只读行动者自己的 Tie、私人信念与情绪，用其 `R_dec` 键计算候选概率，记录相较没有报告／证据的对照 `ΔP`；07 不替 04 重抽，也不向收益判定塞全局声誉硬加成。若 04 选择合法申诉或报复，必须是新的真实动作与回执。
5. **回放与可追。** 同一 `world.seed`、同输入、同顺序在下一次灌溉前（同一 tick 或下一 tick 的同一时点）重放，状态、日志和决策哈希一致。审计链须能从 `cause_root_id` 追到 `event_id`、`ActionReceipt.receipt_id`、`CheckResolver` 的 `check_receipt_id`、每个 `report_id`、`signal_id`、`PROP.deliver` 的 `evidence_id` 与 `received_id`、05 调查／裁决引用；查询 `REP.belief`／`REP.aggregate`、展开日志、渲染文本不得改任何受保护状态或骰子。

### 7.2 C2 端到端验收 E2E-2：喂食槽试制、学习、采用与反馈（2026-12-23 方案 B 由 C1 移入）

固定夹具 P（养猪户）、Q（木匠）、邻居 R；技能以 06/10 的统一阈值为准（本夹具验收 06 修订后的配方路径），主技能须达到粗原型资格。03 提供实际木料、工具、工位并可扣料，06 管知识／配方状态，10 管检定。**07 只验真实行为回执的可追溯评价，绝不由试制曝光、口头宣称、年份或 Adoption 本身自动加声誉分。**

1. **试制／修复与扣料。** P 提需求，Q 做第一次试制：06/10 按 `CheckResolver` 和统一配方阶段门槛决定成功、失败或修复，03 按实际动作扣料／记工时并产出 `InventoryPosting`；不可用技能、工具或年份解锁。07 仅记录这些已提交回执作为事件因，未成功不伪造实物或知识。跨流物量守恒与配方门槛归 06/03 的 C2 测试同号联调。
2. **记录、传播、试制。** 成功或修复后 Q 产出 `RoughPrototype{...}`（或 06 规定的升级产物）及实物并记录步骤；R 实际借看样品后按 06/10 较低 DC 试制，是否成功由统一收据决定，不能由 07 传播信号反推。07 的 `ReputationSignal` 只描述实际见证的教导、守诺或技能表现，不携带“技术已成”或“可采用”的规范字段。
3. **真实采用。** 新槽真实进入 P 家畜圈、按 03 的参数实际使用 `720 tick`；只有 06 已写 §1.5 的 `Adoption{adoption_id,org_id,tech_id?,recipe_version?,started_tick,users[],cycles_ok,status:adopted|abandoned,abandoned_tick?}` 且 03 有对应扣料／饲喂事务，07 才可读该引用作已采纳事实的来源。07 不写 Adoption； Adoption 也不替使用者决定喜欢／同意。若达稳定版，06/03 另须通过第二人复现与 ≥10% 改善的门槛，07 只消费其提交后的证据。
4. **反馈通过新回执。** 03 的饲喂、消耗、浪费、产出与 04 的后续决策由各自实际运行；实际照护或合作者若感知并采纳，可对相关人形成私人证据；无见证的远程使用者不自动互评。任何 `ReputationSignal.received` 都只能影响该接收者，不能因其身份或收据号直接改变全村/全服声誉，更不能反向替 03 生成库存。
5. **07 回放判据。** 两次同一 `world.seed` 运行的七流最终 hash 与审计事件一致；07 侧能追到 `ActionReceipt.receipt_id`／`evidence_ids[]`、`inventory_posting_refs[]`／`InventoryPosting.ledger_id`／`tx_id`、06 的 `Adoption.adoption_id` 与 `request_id`；只有真实回执和 `evidence_ids[]` 触发评价，Adoption 未被用来直接调高任何声誉标量，没有信号→采用→库存的倒置。03 恒等式、06 阶段资格、实测饲喂／增重差属于 E2E-2 的集成通过条件，须由各 owner 在 lead 的同一 harness 提供，07 不越权改其参数。

## 8. 未决与默认建议

以下问题不是漏写实现细节，而是缺少实测或需要其他工作流拍板。没有拍板前先采用“默认建议”，并显式版本化；测试可用它跑通，正式参数另标定。

| 未决项 | 默认建议 |
|---|---|
| 所有示例卡的基础率、乘子、DC、伤病持续、冷却、免疫系数都未标定。 | 保留本文件数值仅作接口回归夹具；首轮试运行记录实际事件频次、受伤／患病分布、误工与关系变动，再拟合。不能用“高文明年份”自动调低自然风险。 |
| 技能 0–100 到骰子结果的转换、属性调整与技能／状态加值、DC 和结果档。 | 10_check-resolver 是唯一入口：07 只保存并校验其 `resolver_ref`、`check_receipt_id`、`tier`，不在本稿定义公式、常数或转档阈值。 |
| 关系的 `κ_w`、半衰期、日常互动 salience 与记忆阈值。 | 先按 §3 初值：affect／trust／tension／intimacy 步长不超过 20，半衰期分别 4,320／8,760／2,160／2,160 tick；实践后校准，避免单次事件洗白或永久怨恨。 |
| 传闻失真概率、接受阈值、每跳可信度衰减 γ、每个说话者 24 tick 内的目标数。 | 默认 `γ≈0.8`、每人每 24 tick 最多 2 个目标、超过 5 跳停传；失真参数由情绪、关系与利益驱动部分提供，先保守低发，避免所有口述必失真。 |
| 聚合受众抽样与伪计数 `κ_d`。 | 默认 m=64、分层保底第一手见证并覆盖随机不知者、κ 约 8；在界面给覆盖／置信，样本不足显示未知。正式模拟决策不用聚合值。 |
| 法律婚龄、亲属禁婚、一夫几妻、离婚与财产、组织收徒资格、学徒年龄。 | 从法律／文化／组织插件读取；没有配置时不开放正式婚姻或正式学徒认定，只允许一般求偶与教学互动，不用现代默认强加给所有世界。 |
| 声誉缓存刷新频率和记忆／边预算。 | 软 16 硬 24 条活跃出边；缓存最多 2–3 个、过期即重算；显著事件记忆约至多 64–128 条可检索再加压缩印象【待定】。以实际运行内存测试调，不删正式义务换空间。 |
| 疾病真实传播、治疗、死亡阈值、财产／遗产清算。 | 分别由健康／经济／法律模型拥有；本文件只定义事件卡如何交来源、判定、照护、后续接口和留收据，不把临床与继承规则偷写进事件卡。 |

本文的边界到此：事件卡给有来源、有曝光、有副作用的变化；关系边给人对人不对称的历史；声誉是许多有偏、有限速的信念聚合成查询结果。把这三者接起来的最小闭环，是一条可追溯的“真实行为 → 见证／评价 → 有限传播 → 个人选择机会 → 新行为”，而不是一个能直接给所有人加分的全局名声属性。

## 9. 跨流对齐与归并项

§1.5 是唯一字段清单，本节只列 owner 与联调项，不授权 07 写其他流的表。以下凡未由对应 owner 交付的，均不作为 07 的本地兜底实现。

| 对象／动作 | 权威 owner 与所需动作 | 07 的边界／验收 |
|---|---|---|
| `Tie` | **07 唯一权威写入**；02 的 `relationships` 改成此形状或只读投影，可保留单张 `ties` 并删旧权威。字段严格为 `source, target, types[], weights{intimacy:0..100, affect:-100..100, trust:0..100, tension:0..100, favor:-100..100}, formal_refs, last_contact_tick, last_update_tick, revision, last_evidence_ids[]`；对称名义由来源模块提交两条有向边并引用正式 ID，不自动镜像数值。 | 02 必须交付同形状投影／同键读取与事务同步；其他流不得直接改权重。变更只由真实证据、衰减任务和正式关系适配器经 07 提交，按 `revision` 递增。 |
| `reputation_proj_q` | **07 是声誉唯一权威**；02 把旧 `reputation_q` 改此名或明确只读投影，字段固定为 `recognition_q=round(coverage*10000)`、`esteem_q=round(esteem*100)`、`trust_q=round(trust*100)`、`infamy_q=round(infamy*100)`，并带 `as_of_tick, scope_key, audience_key`。它是展示投影，可由 07 印象／报告重算，不是第二真相；无印象为 `unknown`，不能当 0 计入。 | 05 的旧“四维初值 50/100”只可解释成 07 某默认 scope 的中性投影（trust／esteem=50、infamy=0、recognition=0），由创立时受众印象实际给定；任何流不得全局直加。02 负责表名／DDL，07 负责写源值和投影重算。 |
| 公共随机、行动与回执 | 01 定 `R` 与时钟，04 定决策／动作模板；04 的执行／结算层写 04 §1.9 的终局 `ActionReceipt`（`receipt_id/action_instance_id/actor_id/template_id/decision_key/step_no/attempt_no/started_tick/settled_tick/terminal_status/check_result?/inventory_posting_refs[]/evidence_ids[]`）；07 只传上下文、按终局回执消费。 | 07 不要求回执含旧稿的 `salience/evidence/witnesses/norm_context_ref/inventory_txn_id/request_id`；所需证据由 07 的 `Evidence` 与来源事件落账，`s` 由 07 评估。04 在 E2E-1 中提供终局回执并更新自己侧的情绪；其 `R_dec` 决定与 07 `event` 域分开。 |
| 库存、过账、采用 | 03 以 `InventoryPort.reserve/commit/release` 写实际 `Transaction` 与 02 账本，逐行给出 `InventoryPosting{ledger_id,tx_id,tick,stock_id,resource_id,unit_code,delta,reason,event_id,counterparty_stock_id?}`；06 以 §1.5 的 `Adoption{...}` 与 `KNOW.record_adoption` 写采用记录并消费真实资料／技能；05 写 RuleMatch 调查与裁决。 | 行动回执的 `inventory_posting_refs[]` 指向 `ledger_id`，不是旧稿的 `inventory_txn_id`；07 只读已提交的 `ledger_id/tx_id/event_id`。06 的 `recipe_version` 与 `recipe_version_id` 同值，`Adoption` 不含 `trial`（试用另存 `AdoptionTrial`）；05 确认只消费已提交报告／证据、裁决写回仅作新证据。07 不写这些表、不凭信号生成 Adoption 或库存。 |
| `ReputationSignal` 与 `received` | 生产流经 `PROP.enqueue_signal` 入队；**07 的 `PROP.deliver(envelope_id)` 是 `received` 唯一写入口**，`REP.apply_received(received_id)` 只写接收者私人印象。06 的跨流时序表、05 的制度查询、03 的影响报告统一采用 §1.5 字段名，不能另造维度字段或直接写 Tie。 | 跨流联调须让 `signal_id/request_id/receiver_person_id/received_tick/evidence_id` 可追到源事件与物理／口头信道；同一 `(signal_id, receiver_person_id, envelope_id)` 幂等。无 envelope 或没有接收者时没有 received。 |
| 知识与健康证明 | 10_check-resolver 交付统一四档／advantage／receipt；09 健康／人口交付状态到期、伤病严重度、死亡与后续接口；08 交付小河谷与固定夹具。 | 07 只调用／校验引用，不自造检定公式或死亡阈值；09 的到期时钟为整数 tick，E2E-2 阶段资格由 06／10 定义，07 不复制发明门槛。 |

**Closed review issues（归并状态）：** 07 权威范围内已关闭 #1（tick）、#2（随机映射与只读顺序流）、#6（四维／Tie 口径、07 侧）、#14（EV-SOC-001 改为证据经统一公式）、#3 的 07 BM 分级与 C3 压测定位、#11 的 07 检验入口、#12 的 07 事件与健康接口边界、#13 的 07 跨流字段。

**仍需 lead 归并或其他 owner 回执：** 02 的 `Tie` 只读投影与 `reputation_proj_q` 量化字段；03 的 `InventoryPort` 实装、`Transaction`／`InventoryPosting` 与 07 的 `inventory_posting_refs[]`→`ledger_id` 实表联调；04 的终局 `ActionReceipt` 实际落地与 `evidence_ids[]` 引用 07 `Evidence` 的装配、情绪产出和 E2E-1 下一次选择 `ΔP`；05 的 RuleMatch／裁决证据回写与四维默认投影；06 的 `Adoption`／`AdoptionTrial`、E2E-2 配方路径（06 §6.1 的 ActionReceipt／InventoryPosting 已对齐 04 §1.9／03 §3.4.1）；10 的 `CheckResolver` 交付；09 的健康／死亡事实与 E2E-2 时间窗口；08 的 C1 小河谷夹具。`ReputationSignal` 与 `received` 已由 06 定稿逐字采用；其余跨文档项须在集成 harness 内以实际表／收据联调后，由 lead 关闭。
