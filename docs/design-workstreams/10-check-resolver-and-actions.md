# 集成修订 v1.0（2026-12-23）

# 10｜检定内核 CheckResolver 与 C1 行动模板（v1.0.1）

**作者归属**：本文件唯一拥有检定公式、掷骰档位与 C1 `ActionDef` 模板库；**09 唯一拥有 canonical 健康状态登记（`status_defs`）、severity 子档与 `effect_profile`**，10 的 CheckResolver 只读取其 `check_mods` 并按 §1.6 匹配。01 拥有 tick/行动状态机，02 持久化 `statuses` 与健康表，03 拥有生产与库存结算，04 拥有选择与主类别，06 拥有试制/知识状态，07 拥有事件卡，09 拥有健康/人口演化，12 拥有资源、单位与配方编译；本文件只定义这些接口之间的契约，不替代它们。

**状态**：设计规格，不是实现说明，也没有实测结果。下文所有数值、示例与基准（BM）都是**未来实现必须满足或通过验收的规格**。标为“默认”的数为未标定的 C1 初始参数；改参数必须升模板版本或进入参数表，不能静默改旧账。

**优先级**：`00-integration-contract.md` 的契约 B、F.4、F.5、G 为上位；本文件不复写 00 中已有枚举的权威定义。00 F.1 的 `collective` 示例比总签名多一个实参，是笔误；本文件一律使用 B 的 7 参签名。

**阶段归属（Lead 2026-12-23 方案 B，[00 §I](00-integration-contract.md)）**：C1 只验喂食槽粗原型试制（BM-KNOW-12a）；验证配方→采用→stable 整段与 E2E-2 归 C2。

---

## 1. 单一检定入口 CheckResolver

### 1.1 权威公式与所有权

**任何**属性/技能检定、对抗、事件判定和行动判定都只调用 `CheckResolver`。04、06、07、03 不得复制公式、另算技能加值、另定暴击区间或直接读 `R()` 造 d20。

```text
total = d20
      + attr_mod
      + skill_bonus
      + status_mod
      + context_mod
attr_mod   = attr is null ? 0 : floor((attr_value − 10) / 2)
skill_bonus= skill_id is null ? 0 : floor(skill_grade / 10)
```

- `attr_value`：02 的 24 属性之一，合法范围整数 **3..18**。`attr` 可省略/为 `null`，此时 `attr_mod=0`，收据的 `attr_value/attr_mod` 明示 `null/0`。**不得把缺省属性默认成 10**。
- `skill_grade`：02 `skills[skill_id].grade`，整数 **0..100**，缺省为 0；`skill_id` 可省略/为 `null`，此时 `skill_bonus=0`。未知技能 ID 是请求错误，不是 grade 0。技能等级 35→+3，100→+10；不截到 ±5，也不另乘权重。
- `floor`：向下取整（向 −∞），尤其负数：`attr=9 → floor(−0.5)=−1`，`attr=3 → floor(−3.5)=−4`。实现不得用向零截断。先由原始 3..18 算 `attr_mod`，不先把属性压到 8/20。技能满值 100 得 +10 是公式结果，不再加“满级奖励”。
- `status_mod`：只由 `CheckResolver` 从 `actor` 在 **本次掷骰 tick** 的 09 `activeStatuses(tick)` 活跃行及其 `effect_profile.check_mods` 求和，调用方不得以数值入参重写。按 §1.6 归一化并匹配 09 的 canonical `{check_tag, mode?, value?}` 项后求和、封顶：`status_mod = clip(Σ value_m, −10, +10)`。
- `context_mod`：调用方传入的**非状态情境项** `[{source, value, check_tag?, attrs?, skills?}]`；每项 `source` 是本场景内唯一的稳定字符串，`value` 为整数。逐项匹配后求和、封顶：`context_mod = clip(Σ c_m, −10, +10)`。状态项的内部来源键固定为 `status:<status_id>`（一个活跃状态行只由一个来源一次计入，不设层数）；context 的 `source` 不得使用 `status:` 前缀，也不得等于正在生效的任一状态 id。同一 `source` 重复、或同一来源改头换面再次作为 context 传入，必须报 `DUPLICATE_MODIFIER_SOURCE`，不得默默相加。上下文来源示例：合用的工具、足够光照、有帮手、被束缚。
- 两项封顶是防止无限叠 buff 的版本 1 默认值；收据必须同时保存原始和、最终值，测试可区分。场景专用卡片若要求不同封顶，必须在其版本和 `CheckSpec` 显式声明并使用新的 `resolver_version`，不能局部改公式。
- 所有加值、DC、总值、差值为整数；不四舍五入到五、不做隐藏浮点。未来 Python/JS 实现分别用 `//`/`Math.floor`，负数用例见 BM-CHECK-01。

### 1.2 调用形状

```text
CheckResolver.resolveDc({actor_view, actor_id, spec, key}) -> CheckReceipt
CheckResolver.resolveOpposed({left, right, key}) -> OpposedReceipt
```

`spec`（04 的 `CheckSpec` 与其扩展一致）至少含：

```text
CheckSpec {
  attribute?: AttrCode | null;       // 缺省 null，不是默认 10
  skill_id?: string | null;          // 缺省 null
  dc?: 10 | 15 | 20 | 25;            // resolveDc 必填且只能四档
  check_tag?: string;                // 缺省 "generic"；用于状态/情境范围匹配
  context_mods?: ContextModifier[];
  context_roll_modes?: [{source, mode: "advantage"|"disadvantage", check_tag?, attrs?, skills?}];
}
```

`key` 只装契约 B 的键字段，不装种子、不装“当前显示页/候选下标”：

```text
RKey { domain, tick:int64, actor_id:uint64, action_id:uint64,
       step_no:uint32/nonnegative int, attempt_no:uint32>=1 }
```

- `actor_view` 必须给出该 tick 固定的只读视图：`getAttribute(code)`、`getSkillGrade(skill_id)`、`activeStatuses(tick)`（由 09 返回 `started_tick <= tick` 且 `resolved_tick is null` 的活跃 `statuses` 行；`expected_end_tick` 是 09 的复评窗，不由 Resolver 拿来当到期删除开关）。读取视图不得触发随机、推进时间或改任何状态。
- `tick` 是本次规范 resolve/事件评估 tick。行动步骤由 01 传入 `domain="resolve"`、`action_id=step_id`、`step_no=ActionStep.step_no`、`attempt_no=ActionStep.attempt_no`；事件卡由 07 传入 `domain="event"`、`action_id=card_id`、`step_no=instance_seq`、`attempt_no=1`。其他流若新增域或标签，须先在 00/其模块登记；Resolver 不猜域。
- `resolveDc` 只接受一个 d20 来源的模式：普通、优势或劣势；无“再掷一次取第二结果”、无“失败后重掷”、无“花点加骰”。
- `CheckResolver` 是纯函数：同 actor_view、spec、key、resolver_version 必得同 `CheckReceipt`。收据不是可写业务状态；01/07 将其引用在同一事件事务中持久化。重复请求返回原收据，不重掷、不扣冷却。

### 1.3 d20：精确映射

Resolver **只**通过 01 §4 的唯一入口：

```text
R(domain, tick, actor_id, action_id, step_no, attempt_no, draw_tag) -> u64
K = SHA-256(domain || seed || tick || actor_id || action_id || step_no || attempt_no || draw_tag)
d20(u) = 1 + floor(u * 20 / 2^64)     // 全整数，先乘后除，不用浮点
```

`seed` 就是 `world.seed`，只是省略式；变长域/ID 的长度前缀、`domain` 16 字节 ASCII 与整数小端序一律照抄 01 §4 和契约 B，决不在本文件重造编码。`draw_tag` 由域和角色决定；`draw_no` 是画签内的序号，不另加实参。不得用 `u % 20` 或 `d20 = u*20+1` 之类的不同映射。`2^64` 除以 20 非整除，故两端有 1 个 u64 值左右的极微小权重差；这是 01 既有定义的已知结果，不是新随机 bug。**不允许靠拒绝采样或额外重掷修正**，否则会改变键流与可重放性。若未来要严格均匀，必须升级 `R` 与全模块键版本，不属于本版。

#### 单次 DC 检定

| 模式 | 需要的 R 调用 | `draw_no` → `draw_tag`（`resolve` 域的行动默认） | 选用 |
|---|---|---|---|
| 普通 | 恰好 1 次 | 0 → `outcome`（**不带后缀**） | 唯一 d20 |
| 优势 | 恰好 2 次 | 0 → `outcome`；1 → `outcome\|1` | `max(d0,d1)` |
| 劣势 | 恰好 2 次 | 0 → `outcome`；1 → `outcome\|1` | `min(d0,d1)` |

同一 `RKey` 内两签只差 `draw_tag`；普通只有一个 `outcome`。不得先查成败再决定是否掷第二签，也不得因结果不合意重抽。相等时两值相同，收据 `selected_draw_no=0` 仅作审计，不是再抽。

**07 的 `domain="event"` 单方检查**沿用其 `draw_tag="check|<draw_no>"` 前缀：普通只用 `check|0`；优势/劣势用 `check|0`（首签）和 `check|1`（第二签），取高/取低。角色的键字段完全按 07 §1.2：`actor_id` 为单主体的 sid 或规范 pair_subject_id，`action_id=card_id`、`step_no=instance_seq`、`attempt_no=1`、`tick` 固定为实例评估 tick。

**07 事件卡的双方对抗**共用一个事件键时，本版固定分道，避免两人的骰落到同一 `(key, draw_tag)`：

| 角色 | 首签 | 第二签（仅优/劣势） |
|---|---|---|
| `initiator` | `check\|0` | `check\|1` |
| `respondent` | `check\|2` | `check\|3` |

两方 `actor_id` 都是 07 已定义的规范主体 ID（通常为 `pair_subject_id`），不得改成“各自 sid”重造另一套事件键。普通对抗只取各角色首签；任一方优势/劣势仅取自己两条道。道号不因另一方是否有优势而移动。07 的 `purpose="check"` 白名单与 `draw_no` 的解释因此由本文件补全。**若未来有行动步骤级对抗**（非 07 卡），两方各有独立 `actor_id`，就各自使用 `outcome`/`outcome|1`，不需要角色分道；不得借用 07 的 `event` 域。

**其他域**（如 06 学习/知识检查）必须由拥有该域的模块给出 `domain` 和前缀；Resolver 只要求同模式的首/次画签不同且可稳定重建。C1 行动模板、捕获/收获/加工只使用 `resolve/outcome`，不另抽“产量骰”或“事故骰”：产量/后果由档位及确定性状态计算。

**手算向量（仅规格推演，不是引擎实测）**：

| u64（十进制或十六进制） | `d20(u)` |
|---|---:|
| `0` / `0x0000000000000000` | 1 |
| `2305843009213693952` / `0x2000000000000000` | 3 |
| `4611686018427387904` / `0x4000000000000000` | 6 |
| `9223372036854775808` / `0x8000000000000000` | 11 |
| `13835058055282163712` / `0xC000000000000000` | 16 |
| `16140901064495857664` / `0xE000000000000000` | 18 |
| `18446744073709551615` / `0xFFFFFFFFFFFFFFFF` | 20 |

面的起点为 `u_first(k) = ceil(k·2^64/20)`（k=1..19 对应面 2..20）；例如面 6 的第一个 u 是 `0x4000000000000000`，面 11 的第一个 u 是 `0x8000000000000000`，面 20 的第一个 u 是 `0xE666666666666667`，其前一个值仍是 19。边界用例至少覆盖这些跨面点，不要只测 u=0。

### 1.4 DC 阶梯与四档

`resolveDc` 的 `dc` 只能是 **10（容易）、15（标准）、20（困难）、25（极难）**，其余整数一律拒绝；`dc` 不等于属性+技能和，也不是 04 可选后果。

天然极值先于算术：

1. `selected_d20 == 20` → **大成功 `critical_success`**，即使 `total < dc`。
2. `selected_d20 == 1` → **大失败 `critical_failure`**，即使 `total >= dc`。
3. 否则 `margin = total − dc`：
   - `margin >= +5` → `critical_success`
   - `0 <= margin <= +4` → `success`
   - `−5 <= margin <= −1` → `failure`
   - `margin <= −6` → `critical_failure`

`critical_success` 不是自动完成不可能的动作：ActionDef 仍先检查前置；属性/技能可选只是“无加值也可试”，不是绕过工具、法权、材料、可见性或死亡。`CheckReceipt.tier` 是唯一档位名；不要再用 `partial_success`、`fail_forward` 等第二套档位，行动模板可在同一档内映射不同业务结果。

### 1.5 对抗 resolveOpposed

两方分别 `left/right`（或 `initiator/respondent`），各有独立 `actor_id`、可不同的 `attr/skill/status/context`，同一次调用共享 `receipt_id`。各自先按 §1.3/§1.4 的天然极值、优势/劣势得到 `selected_d20,total`；非天然极值**不按 margin 四档**，而是：

1. 若一方天然 20、另一方不是天然 20：天然 20 方 `critical_success`，另一方 `failure`（若其天然 1 则 `critical_failure`）；天然 20 方为 `winner_actor_id`。
2. 若一方天然 1、另一方不是天然 1 或 20：非 1 方 `success`（若其天然 20 已由 1 覆盖），1 方 `critical_failure`，非 1 方胜。
3. 其余正常骰：较高 `total` 的一方 `success`、低的一方 `failure`，较高者胜。`total` 相同则进入平手：`winner_actor_id = min_lex(actor_id_left, actor_id_right)`（按规范 ID 的稳定字节/字符串字典序，较小者胜），胜者 `success`、负者 `failure`；不额外调用 R，不看先攻/性别/展示顺序。
4. 双方同为天然 20：双方 `critical_success`；先比 `total`，高者胜，仍相同再按第 3 条 ID 平手。双方同为天然 1：双方 `critical_failure`；同样先比 `total`、再比 ID 定 `winner_actor_id`。此处 winner 只表示“对抗优先序”，不把大失败改成成功；卡片必须读双方 `tier`。

`OpposedReceipt` 至少含：`check_receipt_id`、`parties[left,right]{actor_id, selected_d20, total, tier, raw_rolls[], ...}`、`winner_actor_id`、`winner_tier`、`loser_tier`、`tie_break ∈ {none, actor_id_asc, total_then_actor_id_asc}`。为兼容 07 当前“消费单一 tier”的文字，提供只读别名 `tier = winner_tier`；新代码必须读 `parties[]`，不能把败者一律当 `critical_failure`。双方天然极值并存时尤其如此。07 EV-SOC-001 的 19 对 11、双方非天然例子按本规则是 **胜者 success、败者 failure**，与 07 的示例档位一致。

### 1.6 状态/情境修正的组装与优势来源

09 §3.1–§3.3 是状态词条与 `effect_profile` 的唯一来源。CheckResolver 只消费 `effect_profile.check_mods`；每条是 09 canonical 形状：

```text
{ check_tag:string, mode?:"advantage"|"disadvantage", value?:int }
```

- **唯一归一化**：不得另收旧稿的“数值 + 多选择器集合”形状，也没有第二条独立模式表。`value` 是数值项，`mode` 是掷骰模式项；两者必须恰有其一（有 `mode` 则不得同时有 `value`），否则 `INVALID_EFFECT_PROFILE`。一条只有一个 `check_tag`，不接受用集合字段选择多个标签。`value` 必须是整数；`mode` 只能是 `"advantage"`/`"disadvantage"`。
- **匹配**：`check_tag` 等于某个 AttrCode（如 `"CON"`）时是属性选择器，仅 `spec.attribute` 等于该代码才计入；本版 09 的 `"strength"` 是唯一非 AttrCode 拼写，归一化为属性选择器 `"STR"`，只对 STR 类检定生效；其余值与 `spec.check_tag` 精确、区分大小写匹配（`spec.check_tag` 缺省 `"generic"`）。匹配只决定该活跃状态行是否贡献一次，不按 `severity_q` 缩放，也没有叠层或层数乘数（09 §3.2 同一 `subject_ref+status_def_id` 至多一个活跃行）。
- **数值项**：`status_mod_raw = Σ 激活数值项的 value`（每个活跃 `status_id` 的每分量恰计一次），`status_mod = clip(status_mod_raw, −10, +10)`；收据保留两者。负数不夹到 1、不改骰面；总值仍按 §1.3/§1.4 四档。状态项计入 `status_terms`，`value` 原样记入。
- **模式项**：所有命中 09 模式项与 `spec.context_roll_modes` 的来源合并进 `roll_mode_sources[]`。同时存在 advantage 与 disadvantage → 抵消为 `normal`；只有一种 → 取该模式；多个同向来源不累加，仍只是该模式。状态模式项的来源是 `status:<status_id>`，在 `status_terms` 里以 `mode` 记出、`value` 不填；匹配条件同数值项，或由 context 模式项显式给 `attrs/skills/check_tag`。正常/优劣势只决定选哪颗 d20，不改四个加值、不折成 ±5。
- **情境项**仍为 §1.2 `ContextModifier {source, value, check_tag?, attrs?, skills?}`：已给字段取“与”（`spec.attribute ∈ attrs`、`spec.skill_id ∈ skills`、`spec.check_tag == check_tag`），省略＝不限。数值情境项独立求和并封顶 ±10（`context_mod_raw/context_mod`），不与 status 原始和混用。`source` 场景内唯一、不得以 `status:` 开头；把 `status:<status_id>` 伪作 context 再传即 `DUPLICATE_MODIFIER_SOURCE`，不掷骰。
- **活跃集合**只读 09 `activeStatuses(tick)`：`started_tick <= tick && resolved_tick == null`。仅 `expected_end_tick <= tick` 而 `resolved_tick == null` 不由 Resolver 判过期（是否续期或结算由 09 决定）；已结算、尚未开始或不在该视图中的行不产生 `status_terms`。
- **防重复计数**：同一状态的修正只来自 `status_mod`/`roll_mode_sources`。07 旧稿若已为同一活跃状态另写疲劳或营养不良的固定加值，必须删掉对应 context 项，只让该状态行产生修正；如果它是额外的环境挨饿/通宵等**不同 source**，才可另列并以唯一 source 保留。03 的 `b_health/b_nutrition/b_fatigue` 等是生产劳动乘数，不进 CheckResolver 的加值。

### 1.7 CheckReceipt 最小内容

```text
CheckReceipt {
  check_receipt_id, resolver_version,
  tick, domain, actor_id, action_id, step_no, attempt_no,
  mode: "dc"|"opposed",
  check_tag,
  parties: [{
    side: "actor"|"initiator"|"respondent",
    actor_id, attribute?, attr_value?, attr_mod, skill_id?, skill_grade?, skill_bonus,
    dc, status_mod_raw, status_mod, context_mod_raw, context_mod,
    status_terms:[{status_id, status_def_id, check_tag, mode?, value?, contribution:int}], context_terms:[...],
    roll_mode_sources:[{source, mode}], roll_mode,
    raw_rolls:[{draw_no, draw_tag, u64, d20, selected:bool}],
    selected_d20, selected_draw_no, total, margin?, tier
  }],
  winner_actor_id?, winner_tier?, loser_tier?, tie_break?
}
```

`check_receipt_id` 是 01/07 同一事件事务内分配的稳定引用，记录在 `ActionReceipt.check_result` 或事件实例的 `check_receipt_ref`；渲染/查询直接读它，不得重新掷骰、重算总值或改写 tier。`raw_rolls` 必须包含所有实际消耗的 `R` 结果，不能只留选中骰。`status_terms` 只列命中的活跃行：`status_id`/`status_def_id` 原样取自 02 `statuses`，`contribution` 为数值项的 `value`（模式项为 0）；`status_mod_raw` 等于全部数值项 `contribution` 之和，`status_mod` 为其封顶值。

---

## 2. 健康状态的消费契约（词条登记归 09）

### 2.1 唯一 canonical 词条与 02 状态行

- 词条登记、severity 子档、duration、恢复与 `effect_profile` 的唯一 owner 是 `09-health-population.md` §3（canonical `status_defs` 见 §3.2，数值见 §3.3）。本文件**不拥有、不复制、不再登记**任何 `StatusDef`。旧稿的 10 个非 canonical 词条（营养不足、疲劳、外伤、发热感染、中毒、低体温、热射病、失明等）及其旧行字段、独立模式表、劳动与移动 ppm 列**全部删除**，既不生效，也不作别名；只有上述 09 canonical 的 10 个 `status_def_id` 是合法词条集。
- 09 canonical `status_def_id` 为 `wrist_sprain`、`shoulder_contusion`、`crush_injury`、`internal_bleeding`、`enteric_fever`、`dehydration`、`post_enteric_immunity`、`malnutrition`、`wound_infection`、`childbirth_complication`。`check_mods`/`effect_profile` 的形状与归一化见 §1.6；`category`、`care_required`、`incapacitated` 等由 09 §3 给出，10 不增删词条、不改 duration 或 severity。
- 状态行以 02 §4.19 `statuses` 为准：`status_id`、`subject_ref`、`status_def_id`、`category`、`phase`、`severity_q`、`started_tick`、`expected_end_tick?`、`resolved_tick?`、`resolution?`、`source_event_id?`、`effect_profile_ref?`。`severity_q` 的档位映射、`effect_profile_ref="SDEF/<status_def_id>/v1"` 以及 canonical/alias 解析均由 09 §3 定义；02 持行，10 只读。
- 同一 `(subject_ref,status_def_id)` 至多一个活跃行；`resolved_tick==null` 且 `started_tick<=tick` 才活跃。09 合并时保留较高 severity、`expected_end_tick` 取 `max`，不叠层（没有层数乘数）；自然结束、复评续窗、治疗缩短/移除、死亡结算都只能由 09 写 `resolved_tick/expected_end_tick/resolution`。`expected_end_tick` 不是 Resolver 的到期开关。

### 2.2 读写边界与调用

10 不直接写 `statuses`、`person_health`、`pregnancies`、`birth_records`、`health_events`；只调用 09 已登记的语义入口，传入档位/receipt 引用与 tick，不另设 `applyStatus/endStatus/applyCare/applyRest/applySleep` 这类 09 未发布的 API：

```text
Health.apply_action_result(action_def_id, actor_id, target_ids[], tier, tick, receipt_id)
Health.apply_event_outcome(event_card_id, tier, patient_id, source_event_id, cause_root_id, tick, contaminated?)
Health.apply_status_delta(subject_ref, status_def_or_alias, severity?, duration_override?, source_event_id, cause_root_id, tick)
Health.note_exertion(person_id, q, source_action_id)   // q 为非负整数；只转交疲惫负荷，不改 status
```

- 有领域效果的模板只有 09 §4.1 的 8 个 canonical 动作 id：ACT-EAT-MEAL、ACT-DRINK-WATER、ACT-SLEEP、ACT-REST、ACT-CARE、ACT-TREAT-HERB、ACT-TREAT-WOUND、ACT-BIRTH-ATTEND。10 的模板成功/失败后，把 `action_def_id` 与最终 `tier` 交 `Health.apply_action_result`；`check_spec=null` 的确定性动作没有 CheckReceipt，传 `tier="success"`（不是一次掷骰）；有检定的动作传 CheckReceipt 的 `tier`。`receipt_id` 是同一事务的 ActionReceipt 引用。
- 事件/非模板风险走 `apply_event_outcome` 或 `apply_status_delta`；severity、duration、别名与状态是否落地由 09 §3 决定。10 的事件与行动失败分支最多传风险信号（例如 `forage_mishap`），不得自定 `status_def_id`、severity 或写 `statuses`。07 的旧 `wrist_sprain_mild` 等名由 09 §3.2 的 aliases 解析，10 不维护旧名映射。
- 10 的额外照护模板（§3.3 `ACT-CLEAN-BANDAGE`、`ACT-NURSE-PATIENT`）是 10-local 检定变体，**不是** 09 canonical action id：成功后只能以 `action_def_id="ACT-CARE"` 调 `apply_action_result`，取得与 ACT-CARE 完全相同的领域效果；它们不收治疗费、不缩病程、不新建/移除任何状态，也不替代 09 的治疗或护理接口。

---

## 3. C1 ActionDef 模板库（19 个）

### 3.1 共同形状、产出与守恒规则

`ActionDef` 是**数据定义 + 01 约定的纯函数钩子**，不是可执行缓存，也不是可由 UI 随手写。模板 `kind/template_id` 同名、`version:int` 从 1 开始，`primary_category` 只能是 04 §2.1 的九码之一。每个 C1 模板默认 `max_attempts=1`、无自动重试；普通行动检查固定 `domain="resolve"`，第一签 `outcome`，第二签 `outcome|1`，与 §1.3 一致。模板 `resolve(view,attempt_ctx)` 只能构造计划并调用 CheckResolver，不写状态、不取随机；`apply` 的效果必须按收据档位确定。

共同字段至少：

```text
ActionDef {
  template_id, version, name_zh, primary_category,
  check_spec: CheckSpec | null,        // null = 无检定的纯资源动作
  duration_ticks, max_attempts, attempt_interval_ticks,
  claim_policy, preconditions[],       // 01 可读的硬前置
  labor_tag?: "general"|"heavy"|"fine",// 03/09 劳动乘数取用，不是在 Check 里再加一次
  completion_policy, cancel_policy,
  outcome_plan{critical_success,success,failure,critical_failure}, // 四档均须填，即使同效
  exertion_points:int,                 // 完成时交 Health.note_exertion；未标定默认
  skill_evidence_refs[], source_version
}
```

**通用结算**：本库的材料/工具在开始时以 `InventoryPort.reserve` 预留，首次进入 resolve 的 attempt 一旦掷骰就消耗（失败也消耗，记 `waste`/配方指定 loss），成功才把实际产出/副产物入 `resource_stocks`；取消、阻塞或到期未进入 resolve 的预留经 `InventoryPort.release` 释放，不得有 delta。所有正/负变化由 03 `settle_action` 写 `stock_ledger`，回执为 `ProductionReceipt`，与 01 `ActionReceipt` 共用 `receipt_id/event_id/tx_id`。任何模板不得直接写 `quantity_q/standing_stock_q`。每次 resolve 的普通产出/损耗由档位确定，不再掷“产量骰”。`exertion_points` 是给 09 的请求值；`critical_failure` 再加同一数量的疲惫点。表中的 kg/L/m³ 是 12 编译后的 `unit_code` 与 `qty_actual_q` 的**默认夹具值**；12 的 `NormalizedRecipe` 给出别的精确量时，输入、产出、损耗按 12，本表给的语义/倍率仍是验收依据。凡依赖 12 绑定的条目（标 `†`）未有编译结果前为 `non_executable`，不得用文本/标签猜资源。

**模板内的技能择优**：`CheckSpec` 只接收单一的 `skill_id`（或 `null`），不存在 `skill_id_choice` 字段。只有 `ACT-TRIAL-TROUGH-ROUGH` 需要候选技能：`ActionDef.resolve` 在构造 `CheckSpec` 前按当前 `skills` 确定性解析 `resolved_skill_id = argmax_grade(["C01","L06"])`，grade 相同取 `C01`，缺失技能按 grade 0；解析结果写入收据的 `skill_id/skill_grade` 并冻结在该 attempt 内。它是纯查询，不调用 R、不算作另一次尝试；04/01 不需要知道候选规则。

### 3.2 生存与生产（10 个）

**ACT-FORAGE-WILD｜野外采食** —— `SUB`；`check_spec={attribute:SEN, skill_id:F01, dc:15, check_tag:"forage"}`；`duration_ticks=8`；`labor_tag=general`；`exertion_points=8`。
- 前置/资源：actor 可到达且有权使用的野生可食资源池（`ResourceStock.stock_class="ecological_pool"` 的 R0020，必要时季节可食性由 08 给）；`standing_stock_q > stock_floor_q`。按 07 的 `Claim` 对该池容量占量，额度不超过“本次可采上限”和“池高于 floor 的部分”。
- 工具/材料：无必需工具；不用 12 配方，无材料预留。
- 结果：`critical_success` 采得 **0.75 kg** R0020；`success` 采得 **0.50 kg**；`failure` 无产出；`critical_failure` 无产出并向 09 提 `forage_mishap` 风险信号（是否落状态、落哪个 canonical 词条只由 09 §3 决定，10 不写状态）。产出从池同事务扣等量，不得超采；无副产物。F01 经验证据引用该 CheckReceipt。

**ACT-FISH-NEARSHORE｜近岸捕捞** —— `SUB`；`check_spec={attribute:DEX, skill_id:F03, dc:15, check_tag:"fishing"}`；`duration_ticks=8`；`labor_tag=heavy`；`exertion_points=8`。
- 前置：可到达水域的 R0022 鱼池 `standing_stock_q > stock_floor_q`，捕捞权/使用权有效（05 的 `right_holdings`）；持有 `object_instances.tool_class` 属 `fishing_gear` 的可用工具且 `condition>0, durability>0`。分别 Claim 工具 exclusive 与鱼池容量。
- 材料：无消耗性材料；工具按 03/12 的磨损规则记，不在 Check 重复扣。
- 结果：`critical_success` **1.2 kg** R0022；`success` **0.8 kg**；`failure` 0；`critical_failure` 0，工具 durability −1（不低 0），若水域冷暴露条件成立，由 09 决定是否施加其 canonical 状态（如经 `apply_event_outcome`）；卡自身不指定词条或 severity。池扣同量，无副产物。

**ACT-SOW-GRAIN｜播种谷物** —— `SUB`；`check_spec={attribute:DEX, skill_id:F04, dc:10, check_tag:"sowing"}`；`duration_ticks=8`（1 个 0.1 ha 标准畦）；`labor_tag=general`；`exertion_points=8`。
- 前置：目标 `PlotState` 可耕地、权利有效、气候/物候窗口成立（03 §2 的 GDD/温度/土壤水，不按月份硬编码）；种子为 R0037 带 `subtype=wheat` 且 `viable_seed=true` 的可用 lot，数量按 12 `NormalizedRecipe`（03 参考 120 kg/ha，范围 80–160；0.1 ha 则默认 12 kg，只用 12 的 actual）；工具非必需（撒播）。Claim 地块 exclusive，工期覆盖整个行动。
- 材料：种子在开始预留并在 attempt 消耗，失败不返还（记 loss/waste）；可空工具。
- 结果：四档均产生一个播种批次记录（`owner_ref, plot_id, area_ha<=0.1, compiled_recipe_id, planted_tick`），不改 stock 成粮。`critical_success`：苗情系数 **1.10**；`success`：**1.00**；`failure`：**0.0**（种子已损失，无苗）；`critical_failure`：0 苗，且种子全 loss。苗情系数只由 03 作物模型用于后续 GDD/生物量，不直接立即产 R0037。至少无副产物；秸秆 R0045 只在收获时按配方出现。

**ACT-HARVEST-GRAIN｜收获谷物** —— `SUB`；`check_spec={attribute:STR, skill_id:F04, dc:15, check_tag:"harvest"}`；`duration_ticks=8`（同一 0.1 ha 批次）；`labor_tag=heavy`；`exertion_points=12`。
- 前置：目标 plot 有由 ACT-SOW-GRAIN 建立且达成熟条件的生长批次（03 的 GDD 与水分/灾害后状态），尚无人收割；权利和收获工具（`tool_class` 属 `harvest_tool`）有效且 `condition>0,durability>0`；Claim plot+作物批次 exclusive。
- 材料：无额外材料；工具磨损按 03。
- 结果：令 `Y_g`、`Y_s` 为 12/03 对该批次算出的基准 R0037/R0045 产额。`critical_success`：籽粒 **1.10×Y_g**、秸秆按配方同比例，且绝不超过 03 的 standing/`qty_max`；`success`：1.00×；`failure`：各 **0.50×**，剩余 0.50× 由 03 记 `waste/loss`；`critical_failure`：两个产物 **0**，全部按 `waste/loss` 记，工具 durability −1。收获关闭该生长批次，副产物为 R0045 秸秆（按 12 的产出/份额）；不另掷骰。

**ACT-MILL-GRAIN｜磨谷成粉** —— `SUB`；`check_spec={attribute:DEX, skill_id:F06, dc:10, check_tag:"milling"}`；`duration_ticks=4`（每 1.0 kg 谷）；`labor_tag=general`；`exertion_points=6`。
- 前置：持有可用 `grain_mill` 工具/磨盘（`condition>0`，Claim exclusive）和 R0037 谷物（默认 1.0 kg 同批）；12 必须给出可执行的磨粉 route（目标产物 R0128）；执行中独占工具与批次。
- 材料：1.0 kg R0037；开始预留，attempt 消耗。
- 结果：`critical_success` 产 **0.90 kg R0128** 面粉，loss/waste **0.10 kg**（若 12 编译出麸皮副产品，则按 12 拆分副产品，三项总量仍为 1.0 kg）；`success` 产 **0.85 kg** R0128 + **0.15 kg** loss（或配方副产品）；`failure` 产出 0，全部 **1.0 kg** 记 loss；`critical_failure` 同 failure，另工具 durability −1。不得输出超过 1.0 kg，负库存不得出现。

**ACT-COOK-PORRIDGE｜煮粥/热食** —— `SUB`；`check_spec={attribute:WIS, skill_id:F06, dc:10, check_tag:"cooking"}`；`duration_ticks=3`（每标准锅）；`labor_tag=general`；`exertion_points=4`。
- 前置：有可用 `cooking_pot`/R0122 类器具与炉位，Claim exclusive；持有 R0128 面粉 **0.25 kg**、R0006 清洁淡水 **1.0 L**、R0019 薪柴 **0.30 kg**（均为默认夹具，精确取 12 的 `qty_actual_q`）；水须是 inventory lot，不是直接扣无限自然水。 **† 12 须注册即食 `cooked_food` 的 resource_id/单位；在注册前本模板 `non_executable`，不得凭空写一个 R 号冒充。**
- 材料：上述三项全部在 attempt 消耗（燃烧/烹饪失败也消耗，记 loss/废气/水耗；具体 posting 由 03/12 对各载体定义，不把不同 unit 的 kg/L 硬称质量守恒）。
- 结果：`critical_success` 产出 **0.80 kg cooked_food**；`success` **0.65 kg cooked_food**；`failure` **0**，输入全 loss；`critical_failure` **0**，输入全 loss 且可向 09 报烫伤风险（是否成为状态只由 09 决定）。食物过期/变质仍按 03 的 `expires_tick`，本模板不把已变质材料变成安全食物。

**ACT-DRAW-WATER｜取水** —— `SUB`；`check_spec={attribute:STR, skill_id:null, dc:10, check_tag:"hauling"}`（演示属性必需、技能可选的模板）；`duration_ticks=2`（每 10 L 批次）；`labor_tag=heavy`；`exertion_points=5`。
- 前置：可达的 R0006 淡水自然水节点或有权使用的水体，`available_q` 高于 05/03 的水权/生态保留；空闲容器工具（`tool_class="water_container"`，`condition>0`），Claim 容器 exclusive 与取水容量。无技能不影响可试，`skill_id:null`→0。
- 材料：无库存材料；水只能从该节点按取水 postings 转移。
- 结果：`critical_success` **12 L** 入 actor/家户 inventory lot，`success` **10 L**，同时源节点同量负 posting；`failure` 0 L，源不减（已花时间与疲惫）；`critical_failure` 0 L，容器 durability −1（不为负），无凭空水。副产物无。

**ACT-GATHER-FUEL｜拾集薪柴** —— `SUB`；`check_spec={attribute:SEN, skill_id:F01, dc:10, check_tag:"fuel"}`；`duration_ticks=4`（每 1.5 kg 批次）；`labor_tag=general`；`exertion_points=6`。
- 前置：可到达的 R0019 枯枝/灌木池（`standing_stock_q>stock_floor_q`，不与活立木 R0018 混）；使用权有效；无必需工具，Claim 该池容量。禁止从 R0018 立木库存转名代替。
- 材料：无。结果：`critical_success` **2.0 kg R0019**、`success` **1.5 kg**、`failure` **0**、`critical_failure` **0**（可交 09 野外擦伤评估；默认不强制状态，若落状态只能是 09 canonical 词条）；池同量扣减；无副产物。

**ACT-EAT-MEAL｜进食** —— `SUB`；`check_spec=null`；`duration_ticks=1`；`labor_tag` 无；`exertion_points=0`。
- 前置：03 的家户有可食库存 lot（`cooked_food`/R0128/12 的 `edible_food` 明确组之一；类型、份量由 12 的 meal serving 与 09 给出），actor 活着且能吞咽/进食；执行时只选择确定性库存排序（03 的到期→入库→stock_id），不掷骰。若目标食物不存在/已过期被隔离，返回 blocked，无四档。无材料预留跨越 tick。
- 结果：无 CheckReceipt 四档。成功提交 `reason="consume"`，按 12 默认份量从指定 lot 扣 `qty_actual_q`（夹具 0.25 kg 干当量），同事务发 03 `intake_kcal/intake_protein_g` 到 09 的每日营养入口；不直接改 `Hunger`。库存不足即失败为 `blocked`，不扣、不产、不掷骰。无产出/副产物。

**ACT-DRINK-WATER｜饮水** —— `SUB`；`check_spec=null`；`duration_ticks=1`；`exertion_points=0`。
- 前置：持有清洁 R0006 的 inventory lot，actor 能饮；不足或污染/已变质即 blocked，无检定。
- 结果：提交 consume 默认 **0.30 L**（12 可给精确量），同事务把 `intake_water_L` 交 09/03 日水合入口；不把未入库存的自然水直接扣来喝。无产出/副产物。

### 3.3 休息、照料与试制（4 个）

**ACT-REST｜休息/恢复** —— `REST`；`check_spec=null`；`duration_ticks=8`；`exertion_points=0`。
- 前置：actor 活着，无正在执行且不可中断的独占 step；不要求床。休息期间其他行动能否穿插由 01 的单 step 互斥决定，本模板自身不再开并行开销。无材料、无产出库存。
- 结果：无检定、无 CheckReceipt。到完成 tick 调 `Health.apply_action_result("ACT-REST", actor_id, [actor_id], "success", tick, event_id)`，按 09 §4.1/§2.3 使 `fatigue_q=max(0, fatigue_q−300)`；不新增、移除或缩短任何状态，不等同于 ACT-SLEEP（−5000），也不靠 `fatigue` 层数。无材料、无库存产出；取消无结算回执。

**ACT-CLEAN-BANDAGE｜清洁包扎** —— `CARE`；`check_spec={attribute:DEX, skill_id:"D03", dc:10, check_tag:"wound_care"}`，若 12 的 `skill_req` 允许急救替代，同一 Context 可用已登记的 G10 替代但只能选一个技能 bonus（本版默认用 D03，替代须 12 编译进模板版本）；`duration_ticks=1`；`labor_tag=general`；`exertion_points=3`。
- 前置：目标存活、非施术者本人，且是 ACT-CARE 的合法对象（活着 infant/child/elder，或有活跃 09 canonical 状态其 `effect_profile.care_required=true`，例如 `wound_infection` moderate）；不绑定某个“伤”或自造状态。持有施术者自己的清洁 R0006 淡水 **0.20 L** 与清洁布 R0125 **0.02 kg**（默认量，12 精确）；无必需器具；对目标申请 exclusive 照护 Claim，避开其他照护/排他治疗。对象已不满足即 blocked，不掷骰不扣材。
- 材料：水、布在首次 attempt 消耗（即使失败，记 loss/waste）；只在成功时成为一次照护，不改 09 canonical 动作定义。
- 结果：`success`/`critical_success` 均调用 `Health.apply_action_result("ACT-CARE", caregiver_id, [patient_id], tier, completion_tick, receipt_id)`；等价于一次 ACT-CARE 成功——`care_credit=min(3, +1)` 并记 `health.care_applied`。不改 duration、`expected_end_tick`、`resolved_tick` 或 severity。`failure`/`critical_failure` 无 care 效果（材料已耗），不造新状态。**这是 10-local 的带材料包扎照护，不是 canonical 医疗处理**：清创/止血/移除 `internal_bleeding` 或缩短感染病程只有 ACT-TREAT-WOUND 能做，本模板不做。

**ACT-NURSE-PATIENT｜照护病患** —— `CARE`；`check_spec={attribute:WIS, skill_id:"D03", dc:15, check_tag:"nursing"}`；`duration_ticks=4`；`labor_tag=general`；`exertion_points=4`。与 ACT-CLEAN-BANDAGE 同属 10-local 的备选照护检定（属性/DC/耗时/耗材不同），领域入口都只委托 canonical ACT-CARE。
- 前置：目标存活、非施术者本人，且是 ACT-CARE 的合法对象（活着 infant/child/elder，或有活跃 09 canonical 状态其 `effect_profile.care_required=true`，例如 `wound_infection` moderate、`enteric_fever` moderate）；不绑定任何旧词条。照顾者持有清洁 R0006 **0.50 L**（默认量），无必需药物；与患者申请 exclusive 照护时段。若患者已不满足则 blocked，不掷骰、不扣材料；材料在首次 attempt 消耗。
- 结果：`success`/`critical_success` 均调用 `Health.apply_action_result("ACT-CARE", caregiver_id, [patient_id], tier, completion_tick, receipt_id)`；等价于一次 ACT-CARE 成功，只增 `care_credit`（上限 3）并记 `health.care_applied`，不缩病程、不改 `expected_end_tick`/severity/状态。`failure`/`critical_failure` 无变化（照常记失败疲惫）。**这是 10-local 的带水看护照料变体，不是 canonical 医疗处理**：`ACT-TREAT-HERB` 是 H 病程缩短，`ACT-TREAT-WOUND` 是清创/止血，`ACT-CARE`/本模板都不提供这些疗效。

**ACT-TRIAL-TROUGH-ROUGH｜喂食槽粗原型试制** —— `EXP`；`check_spec={attribute:DEX, skill_id:<resolved_skill_id>, dc:15, check_tag:"craft_trial"}`，其中 `resolved_skill_id` 按 §3.1 从 `["C01","L06"]` 择优（相等取 `C01`）；`duration_ticks=72`（3 个自然日，符合 06/01 的 1–4 实际人日窗口）；`labor_tag=heavy`；`exertion_points=12`。
- 前置：actor 主技能 `max(grade(C01),grade(L06)) >= 10`，否则 blocked 且零消耗零掷骰（自然 20 也不得越过）；允许的木材材料 R0018/12 的木质中间品 **0.04 m³**（落在 06 O0069 的 0.02–0.06 m³ 中，精确量以 12 为准）；需木作工具类资产（`tool_class="woodworking_kit"`，condition>0）与可用工位，Claim 工具/工位/材料 exclusive；不需要已编译的成熟配方或蓝图（粗原型阶段）。
- 材料：木材 0.04 m³ 在 attempt 消耗，无论成败均不得返还成材（失败记 loss/waste，可回收料按 12 明确的 recoverable 规则，无明文不得返）；工具正常磨损，crit fail 额外 durability −1。
- 结果：`critical_success` 产生一件 `ObjPrototype(status="prototype", prototype_kind="trough", condition>0)` 实物和 **draft** 试制记录：`TrialRecord{actor_id, template_id, compiled_recipe_id?, input_posting_ids, output_refs, check_receipt_id, trial_tick}`；`success` 同样只产生可用粗原型（可有瑕疵，不变成 verified）；`failure` **无原型、无成品产物、无 RecipeVersion validated**，材料/时间已耗；`critical_failure` 同上，另可向 09 报 `trial_cut`（木刺/割擦伤）风险信号；是否落状态只由 09 在其 canonical 词条内决定。即使 `critical_success` 也只能是粗原型/draft，不得越过 06 的 **validated** 门槛（grade≥25、每次3有效工作日/参与者、至少2次独立成功且1次他人复现、关键改善≥10%，四项全过）。产出登记到 06 的 `ObjPrototype`/`RecipeVersion`（draft）及 03 账本引用，不创建已验证配方或量产路线。

### 3.4 健康与人口动作（lead v1.0.1 从 09 §4.1 收编，5 个）

这 5 个模板覆盖 09 §4.1 的 5 个健康动作（09 另有 3 个不掷骰的动作在本节 §3.2/§3.3）；09 的 8 个 id 全部在 10 模板库中。其领域效果、阈值与材料量仍以 09 为准，10 不另立领域入口。**模板存在不等于可执行**：当前 C1 `executable` 白名单仍只按 12 §6 的 5 条（4 生产/生存动作 + 粗试制），本节的 5 个要等 12 绑定材料/工具/恢复 route 后才能进入可执行集；在此之前 `can_do=false`，不得凭年份或名称绕过。

**ACT-SLEEP｜睡眠** —— `REST`；`check_spec=null`；`duration_ticks=8`；`labor_tag` 无；`exertion_points=0`。
- 前置：actor 活着，01 单 step 互斥；无工具、无材料。中途被外部中断不结算；不得用取消重试刷恢复。
- 结果：无 CheckReceipt。完成时调 `Health.apply_action_result("ACT-SLEEP", actor_id, [actor_id], "success", tick, event_id)`：按 09 §4.1/§2.3 `fatigue_q=max(0,fatigue_q−5000)`；无库存产出。

**ACT-CARE｜日常照护** —— `CARE`；`check_spec={attribute:WIS, skill_id:"D03", dc:10, check_tag:"care"}`；`duration_ticks=4`；`labor_tag=general`；`exertion_points=4`。
- 前置：照护者活；目标为活着的 infant/child/elder 或有活跃 09 canonical 状态且其 `effect_profile.care_required=true` 者；不可自我照护；对目标申请排他照护 Claim；不耗材料。
- 结果：按 10 四档，`success`/`critical_success` 调 `Health.apply_action_result("ACT-CARE", caregiver_id, [patient_id], tier, tick, receipt_id)`，目标 `care_credit=min(3,+1)` 且写 `health.care_applied`；failure/大失败不增 care_credit。07 可据结果写 `care_received`，09 不直接改关系。

**ACT-TREAT-HERB｜草药治疗** —— `CARE`；`check_spec={attribute:INT, skill_id:"D04", dc:15, check_tag:"treat_herb"}`；`duration_ticks=4`；`labor_tag=general`；`exertion_points=4`。
- 前置：治疗者活；目标活且有 09 §3.2 可 H 治疗状态；开始 attempt 时按 09 §4.1 消耗 `R0032 5 g + R0019 0.25 kg + 水 0.5 L`（03 ledger），失败不返。
- 结果：按 09 §4.1 的 tier 领域效果执行：`success` 将目标 H 状态余期减 72 tick（下限 `T+24`），`critical_success` 再减 144 tick（不短于 `T+24`）；`failure`/`critical_failure` 无恢复。不解除 `natural_end=false` 的 `internal_bleeding`；不改 relationship。

**ACT-TREAT-WOUND｜清创/止血** —— `CARE`；`check_spec={attribute:DEX, skill_id:"D02", dc:15, check_tag:"treat_wound"}`；`duration_ticks=4`；`labor_tag=general`；`exertion_points=4`。
- 前置：治疗者活；目标有 `internal_bleeding`/`wound_infection`/`crush_injury` 或 07 明确标记的开放污染伤口；开始 attempt 消耗 `R0032 2 g + 水 1 L`（03 ledger），失败不返。
- 结果：按 09 §4.1：`success` 移除 `internal_bleeding`、将 `wound_infection`/`crush_injury` 余期减 240；`critical_success` 再额外移除 `wound_infection` 并将 `crush_injury` 余期减 480（不短于 `T+24`）；failure 无变化。

**ACT-BIRTH-ATTEND｜接生** —— `CARE`；`check_spec={attribute:DEX, skill_id:"D03", dc:15, check_tag:"birth_attend"}`；`duration_ticks=8`；`labor_tag=general`；`exertion_points=6`。
- 前置：施术者活；目标为活着的孕妇且 `pregnancy.state=="active"`，完成时必须仍在预产期前 `[T+1,T+48]` tick 内；开始 attempt 消耗 水 2 L + `R0032 2 g`（03 ledger），失败不返。
- 结果：`success`/`critical_success` 写 `pregnancy.attended_by=attendant_id, attended_tier=tier, attended_tick=completion_tick`；failure/大失败不写（原已无则仍无）。按 09 §4.3 的产时风险表处理，不直接改胎儿/母体数值；同一 active pregnancy 最后成功覆盖。

---

## 4. 未来验收基准（未运行，全部为待实现测试）

### 4.1 Check 基准

| 编号 | 级别 | 夹具 / 操作 | 通过判据 |
|---|---|---|---|
| **BM-CHECK-01** | C0 | 固定 actor、无状态/情境：①`attr=3`（→−4）、F 技能 grade35（→+3）、d20=10、DC15；②`attr/skill=null`、d20=12、DC15；③attr=9→−1；④grade100→+10。 | ①total=9，margin−6，`critical_failure`；若实现错用截断会得total10/margin−5/failure必须失败。②total=12、margin−3、failure，收据记录 attr/skill 为 null 而非默认attr10。③attr_mod=−1；④skill_bonus=+10。 |
| **BM-CHECK-02** | C0 | 分别构造 attr18(+4)+skill30(+3)，DC20：d20=18→total25、margin+5；d20=17→total24、margin+4。另 attr10/skill0 对DC15：d20=15（margin0）、14（−1）、10（−5）、9（−6）。 | 依次为 `critical_success, success, success, failure, failure, critical_failure`；恰好+5/−6纳大档，+4/−5为普通档。 |
| **BM-CHECK-03** | C0 | 天然极值：①attr18+skill100(great) d20=1、DC15，total=15本应成功；②attr3(−4)+skill null d20=20、DC25，total16本应margin−9。 | ①必须 `critical_failure` 而非success（收据margin=0、自然1标记）；②必须 `critical_success` 而非大失败；另断言 d20=19/2不作天然极值。 |
| **BM-CHECK-04** | C0 | 对普通/优势/劣势，固定attr12(+1)+skill25(+2)，DC15；键 `domain="resolve",tick=T,actor_id=A,action_id=S,step_no=1,attempt_no=1`，令两签 `u0=0x4000000000000000→6`、`u1=0xE000000000000000→18`。 | 普通只调一次R且tag=`outcome`，total9→critical_failure；优势两次 tags=`outcome`,`outcome\|1`，选18，total21→critical_success；劣势两次选6，total9→critical_failure。收据分别原始骰[6]/[6,18]/[6,18]、selected正确；同一请求第二次返回同收据不重掷。 |
| **BM-CHECK-05** | C0 | 优势两签交换顺序（u0=18/u1=6），再令两签同为6；对比一次普通。 | 交换后总值不变、selected_draw_no可不同但结果同；双骰同值时selected_draw_no=0且仍只有两次R调用，不出现第三次/重抽；普通路径只有一签。 |
| **BM-CHECK-06** | C1 | (a)对抗A=19/B=11、均非天然；(b)双方total15平手、无天然；(c)initiator天然20但total16，respondent天然20以外total20；(d)双方同天然20不同total；(e)双方天然1同total。event 域双方共用 pair_subject_id。 | (a)winner A、A=success、B=failure、tie_break none，`tier=success`别名；(b)胜者由较小actor_id字节序定，15/15→success/failure，无额外R，tie_break=`actor_id_asc`；(c)initiator `critical_success`且胜，不能仅因total16<20输；(d)双方均`critical_success`，高total者胜、再同才ID；(e)双方`critical_failure`，只由total/ID定winner，不能将一方改成success。各记录原始骰并由同一 `check_receipt_id` 进卡。 |
| **BM-CHECK-07** | C1 | event对抗双方各造优势 vs 普通，固定 R 存根，键 `domain="event",tick=T,actor_id=pair_subject_id,action_id=card,step_no=seq,attempt_no=1`；initiator u道路`check\|0`,`check\|1`，respondent `check\|2`,`check\|3`。另普通单方事件只取`check\|0`。 | 双方骰签严格按§1.3分道且互不覆盖：普通只取各自首签(0和2)；仅initiator优/劣势才多取1，不动respondent的2/3；总数恰为实际需要的R调用；单方普通只调`check\|0`；换成另一模式不得让未变的一侧抽数位移。 |
| **BM-CHECK-08** | C1 | CON attr12(+1)、F01 grade35(+3)，带一个活跃 09 canonical `malnutrition` moderate 行（`severity_q=5000`；09 §3.3 `check_mods=[{check_tag:"CON",value:-2}]`），情境 helper_present=+1，d20=12，DC15；另把内部键 `status:<status_id>` 作为 context.source 再传；再加 +12 纯情境项看封顶。另验 `shoulder_contusion` 的 `[check_tag:"strength",mode:"disadvantage"]` 只对 STR 类检定给劣势。 | 正常 total=12+1+3−2+1=15→success；收据 status_terms 恰含该 status_id/status_def_id=malnutrition/check_tag CON/value −2/contribution −2，context_terms 仅 helper_present（不把同一状态再算一次）；重复 source 报 `DUPLICATE_MODIFIER_SOURCE` 且不掷骰；+12 context 被 clip 到 +10、`context_mod_raw` 保留 12；`resolved_tick!=null`、未开始或不在 `activeStatuses(tick)` 的行不进入 status_terms；仅 `expected_end_tick<=tick` 的未结算行仍应出现（是否结算由 09 写）；`shoulder_contusion` 对 STR 给一次 disadvantage，对非 STR 不匹配。 |
| **BM-CHECK-09** | C0 | 非法输入：attr=2或19、skill_grade=-1或101、未知skill_id、dc=11、重复context source、同时给dc与opposed、缺RKey字段；重复纯预览合法请求。 | 每个非法请求返回明确错误码且不调用R、不写ActionReceipt、不推进attempt；合法预览同样0次R、0状态；校验规则完整（边界3/18、0/100可过）。 |

### 4.2 ActionDef 基准

| 编号 | 级别 | 夹具 / 操作 | 通过判据 |
|---|---|---|---|
| **BM-ACT-01** | C0 | 加载19个模板版本1（含 09 canonical 8 个动作 id 与 2 个 10-local 照护变体），逐项做静态契约校验。 | id唯一、version整数、主类别属04九码；每个 `check_spec` 的dc只在10/15/20/25；四档键齐全；需要视觉的模板带 `vision_required`，它只是供 01/09 消费的硬前置标签（10 不再定义视觉缺失类状态）；无模板自造R公式/自定产量骰；`check_spec=null` 的四项没有CheckReceipt；任何 effect_profile 只准 09 canonical 形状（无旧 schema 或额外模式表）。 |
| **BM-ACT-02** | C1 | 在T0开始 `ACT-TRIAL-TROUGH-ROUGH`，T0+71查询、T0+72 resolve；另在T0+50取消的有效动作。 | 72 tick前无CheckReceipt、库存未转loss、`attempt_no`不增；T0+72恰一次resolve且恰一条CheckReceipt；取消前调用release无ledger delta、无生产/经验，临时预留恢复。不可提前完成或同tick补两次。 |
| **BM-ACT-03** | C1 | F06=20(+2)、DEX12(+1)，固定`u=0x7FFFFFFFFFFFFFFF→d20=10`，`ACT-MILL-GRAIN`输入R0037 1.0 kg，DC10。再运行 d20不足导致 failure。 | 成功分支：total13、margin+3、success；入1.0 kg R0037、出0.85 kg R0128、loss0.15 kg，三条ledger与ProductionReceipt.input/output/loss一一引用，账面 `out+loss=input` 且库存不为负；失败分支同样已耗1.0 kg但output=0/loss=1.0，不能把失败材料原样返还或报成cancel；任何结果不多抽一个“产量骰”。 |
| **BM-ACT-04** | C1 | Q `C01=30`(+3)、DEX12(+1)、d20=10→total14 DC15，因此 `ACT-TRIAL-TROUGH-ROUGH` 为 failure；材料0.04 m³+工具齐。 | 72 tick过去、材料在首次attempt后消失为loss、无ObjPrototype、无已验证RecipeVersion；ActionReceipt.failure带check_receipt_id；再试必须新step_id/新action_id，不能把同次失败重试冒充原attempt。成功后也仍仅prototype/draft。 |
| **BM-ACT-05** | C1 | 对同一粗试制分别给 `max(C01,L06)=9`、技能≥10但缺木作工具、技能≥10工具齐但木材不足、技能≥10且全齐。 | 前三者 blocked，0次R、库存无负、不扣材、不收据；全齐才允许T0+72 resolve；`C01/L06`择优取高档，grade相等选C01固定、不能按字典/遍历顺序变bonus；收据 `skill_id` 是实际被选中的单一技能，不能同时计入两个技能加值；自然20不能绕过grade<10硬前置。 |
| **BM-ACT-06** | C1 | 用 `ACT-EAT-MEAL` 对库存限定的食物、`ACT-DRINK-WATER` 对 0.5 L R0006；令 `fatigue_q=1000` 后运行 `ACT-REST`；再给目标一个活跃 canonical `wound_infection` moderate（`care_required=true`）分别成功执行 `ACT-CLEAN-BANDAGE` 与 `ACT-NURSE-PATIENT`。 | EAT/DRINK 零 R、一次性消耗精确、库存不足 blocked 不扣；intake 交 09 字段同事务引用 event。REST 后 `fatigue_q=max(0,1000−300)`，不清营养/伤病，不新增或移除 status、无负疲惫。两个照护变体成功时只把 `action_def_id="ACT-CARE"` 交给 09，`care_credit` 只 +1（上限 3）并记 `health.care_applied`，不改 `expected_end_tick`/severity/`resolved_tick`，不缩病程、不建新状态；failure 无变化。只能对 ACT-CARE 合法对象行动，不再按旧 injury/fever 词条分支。 |
| **BM-ACT-07** | C1 | 用带计数的R存根跑 `ACT-HARVEST-GRAIN`（先固定成熟作物GDD态）在普通/advantage下，各跑两次相同快照；再催吐式尝试重抽样、查看UI、重开面板。 | 普通恰1次R(`outcome`)，优势恰2次(第2签`outcome\|1`)；产量/秸秆完全由tier和03状态/12配方算出，无额外随机；两次相同快照结果与库存hash相同；查询/折叠/重绘均为0次R、0写。失败仍扣已入WIP/材料的工时，产出0或0.5Y的规则须与tier一致且不超03 standing/12 qty_max。 |

### 4.3 跨流 E2E（接口/示例断言，不是已跑）

**E2E-1｜配水纠纷只从 CheckResolver 取一次对抗档（C1，承接 07 §6 EV-SOC-001 与 01 新 E2E-1）**

夹具：3 个相邻家户同一水渠；A 为 initiator、B 为 respondent；固定 seed；T0 同时取水缺口≥50%，07 的 exposure 命中后进入一次检查。事件键必须是 `domain="event",tick=T0,actor_id=pair_subject_id,action_id=card_id,step_no=instance_seq,attempt_no=1`。接口示例：A 属性 ORAT、技能 G06；B 属性 WIS、技能 G05；给各自固定状态/情境。使用设计算例 A total=19、B total=11（均非天然），按本稿 A 得 `success`、B 得 `failure`、`winner_actor_id=A`、同一 `check_receipt_id`。**断言**：07 实例只保存/消费收据和档位，不第二次写公式也不重抽；关系/情绪变化按 07 规则由档位和有向边触发，不能因 B 输就把 A 对 B 与 B 对 A 对称写入；后续05 RuleMatch/调查裁决只读事件和收据；04 下一次灌溉行动用 `decision`/`resolve` 自身键，不能复用或重放这次 event 骰；同一快照重放，CheckReceipt 的 selected_d20、total、tier、winner 与最终 world hash 完全一致；查询/展开不改变任何数。07 若抽到平手，按 §1.5 的稳定 ID 规则，不得加入额外掷骰。07 旧卡里的“天然1按大失败但健康死亡由09确认”需读收据 raw 骰，不由 10 决定死亡。

**喂食槽粗原型试制（C1，BM-KNOW-12a）｜10 只负责粗试制这一段；学习、采用与 E2E-2 整条归 C2（承接 01 与 06）**

夹具：Q 木匠 `C01=30`(+3) 或 `L06` 更高者，DEX=12(+1)，`skill_grade>=10`，木料0.04 m³、工具/工位齐、固定 seed；T0 开始 `ACT-TRIAL-TROUGH-ROUGH`（72 tick）；固定 R存根令唯一 `outcome` 的 d20=10，则 total=10+3+1=14、DC15、margin−1→failure；另把 d20 改为 11→total15→success。**断言**：技能<10或无工具/木材时为blocked零R；成功时check收据的key为 `domain="resolve",action_id=step_id,step_no=step_no,attempt_no=1,tick=T0+72`，只耗一次 `outcome`（非优/劣），材料0.04 m³进input posting，生产回执把原型实物入 `ObjPrototype(status="prototype")`、试制记录 `RecipeVersion(draft)`，绝不能把success/天然20标成 `validated`。失败时试制已花72tick、材料进loss、无原型且不返材；重试用新action_id。只有06拿到 `ProductionReceipt`/`TrialRecord`/CheckReceipt 后，才可继续“记录→邻居R借样试制（学习自用低DC由06定义）→新槽入P家畜圈按03参数跑720 tick→采用”的后续（整段属 C2，不在 C1 验收）；10 不替06宣布验证通过，也不替03算30日增重/浪费。03/06/07 的证据引用必须收敛到同一个 `event_id/receipt_id/ledger_id`，两次重放终态与日志引用相同；无技能/无工具不得成功，年份标签不得改可用性。

---

## 5. 与其它工作流的接口（已按 09 canonical 收口）

| 对象 | 本文件已承诺/消费 | 仍需对方确认的事项 |
|---|---|---|
| **00 契约** | B 的 7 参 R 签名、K=域+seed+字段+SHA-256；F.4 DC 四档/天然极值；F.5 的 `statuses` 状态规范；E.5 的跨流验收；只用 B 7 参 | 00 F.5 已明确 canonical 状态登记与 `effect_profile` 归 09、10 只消费；若更新 evidence 索引，挂本文件和 09。00 F.1 的 collective 示例仍建议 lead 校掉（本文件不依赖它）；B.2 的 `resolve` 标签白名单需补优势/劣势第二签 `outcome\|1`（7 参不变，只用 `draw_tag` 区分）。 |
| **01 核心循环** | `resolve`/`outcome` 键、`attempt_no` 只在真正 resolve 时 1→递增、step_id=action_instance_id、ActionDef kind/version 和 resolve/apply 钩子、喂食槽粗试制的 72 tick（BM-KNOW-12a）；状态只按 09 `resolved_tick==null && started_tick<=tick` 活跃，不按 `expected_end_tick` 自动过期 | 确认 CheckReceipt 引用与事件 id 同事务持久化、ActionReceipt.check_result 消费本收据；01 §4 表目前只列 `outcome`，须为本库优/劣势登记 `outcome\|1`；`status_terms` 形状按本稿 §1.7，不再有旧字段。 |
| **02 数据表** | 24 属性 3..18、skills 稀疏 grade0..100、StockPool/InventoryLot 字段、`statuses` 前缀 STAT、ResourceStock/WaterNode | 02 §4.19–§4.23 已登记 `statuses`（含 `resolution`、`expected_end_tick`）及 §2.1 的持久投影；`statuses` 行按 `status_def_id` 关联 09 词条，不存 10 旧词条；请确认 `resource_stocks` 可记录 R0006 lot 及自然水节点账户、condition/durability 字段可写。 |
| **03 生态生产** | `PlotState`、`ResourceStock`、`InventoryPort.reserve/commit/release`、`Transaction/InventoryPosting`、`ProductionReceipt`、`NormalizedRecipe/Compiled`、`b_health/b_nutrition/b_fatigue`、`intake_*`、R0037+viable_seed、R0045/R0128/R0122/R0125/R0019/R0020/R0022/R0006 | 需 12 先编译播种/收获/磨粉/煮粥/试制的 route；`ACT-COOK-PORRIDGE` 标†：请 12 注册 `cooked_food`（否则列 non_executable）；03 的 `settle_action` 按本表把失败/损耗记入 ledger 和 ProductionReceipt；种子预扣以 12 actual 为准。本文件不重定义 b_*，它们是 03 的生产乘数，不在 CheckResolver 重复计分。 |
| **04 决策** | 九主类码、CheckSpec/ContextModifier、ActionReceipt.tier 引用 | 确认 CheckSpec 支持可选/null attr/skill（不是默认 10）、dc 四档；04 的 `context_mod` 不含同一状态的同源项；`attempt` 不做 UI 预览随机化；把 19 模板按 primary_category 消费，不自造效果。 |
| **06 知识/试制** | grade≥10/DC15/72 tick 粗试制；粗原型仅 draft；validated 门槛沿用 06；`TrialRecord` 字段见 03 与 00 | 06 仍拥有知识/发明、学习 DC、RecipeVersion 正式版本；`TrialRecord` 的 receipt/ledger 引用对齐到 03 的 `production_receipt_id, inventory_txn_id, posting_ids[], event_id` 及本模板的 check_receipt_id；不要因大成功把 rough 标 validated。 |
| **07 事件/网络** | event 域键、purpose 白名单、`check\|0..3` 分道、`resolveOpposed` 双方 tier/winner；07 状态旧名以 09 §3.2 aliases 为准 | 07 §1.2 的对事件对抗抽签号：0/1=initiator、2/3=respondent（本文件定）；EV-SOC-001 等文字中旧稿的疲劳阈值与 `malnutrition` 固定加值若与新状态同一来源，应删/改名由 `status_mod` 统一；旧名由 09 canonical aliases 精确解析（不再由 10 另立词条或“近似”）；07 若消费单一 `tier` 只当 `winner_tier` 别名，应读双方 tier。 |
| **09 健康/人口（canonical owner）** | 只读 09 §3.2 的 10 个 canonical 状态与 §3.3 `effect_profile`、§4.1 的 health API；10 不复制词条、不再有自己的 status_defs | 09 负责词条/severity/duration/恢复/别名，并持久化 `statuses` 与 `person_health/pregnancies/birth_records/health_events`。10 §3.4 的 5 个 canonical 健康动作与 09 §4.1 同 id；§3.3 的 `ACT-CLEAN-BANDAGE`/`ACT-NURSE-PATIENT` 是 10-local 照护变体，只委派 ACT-CARE，不得作为 `action_def_id` 传入 09。 |
| **12 编译/单位** | 单位/数量、NormalizedRecipe runtime 只读、qty_actual_q/unit_code；本表默认值 | 12 须登记/编译播种、收获、磨粉、煮粥的 recipe/route 及产物 ID（R0128、R0045、cooked_food）；提供工具 asset tool_class（fishing_gear, harvest_tool, grain_mill, cooking_pot, water_container, woodworking_kit）的有效性字段；不能把未解析标签当 resource_id 执行。 |

### 5.1 剩余风险

- **10-local 照护变体**：`ACT-CLEAN-BANDAGE`/`ACT-NURSE-PATIENT` 保留使模板总数为 19，但它们不是 09 canonical 动作 id，当前 12 可执行白名单仍只有 5 条；实现前须在 12 绑定材料/工具并验证它们只委托 ACT-CARE，不另给 care credit 或疗效。
- **12 配方数值与 item 绑定**：表中 kg/L/m³、0.1 ha、0.25/1.0/0.3 等是 C1 初始夹具默认，不是实测平衡；尤其 `cooked_food` 的 resource_id/单位尚须 12 注册。12 精确量可覆盖同名默认，但必须保持档位/守恒断言。
- **d20 的 u64 映射有固定微小偏差**：忠实 01 既有定义，不拒绝采样；若要严格均匀须升版本改全体键流，本版不做。
- **09 `check_tag` 的拼写**：09 v1.0.1 使用 `"strength"`（非 AttrCode 拼写）与 `"CON"` 混用；本文件 §1.6 将其归一化为 STR，若 09 后续改字面值须同步适配器而不是另立词条。

---

**Closed review issues:** independent-review 跨文档冲突 #11（技能加值公式无主、CheckResolver/判定内核缺位、健康状态词条及 effects 无定义；本文件提供统一公式，状态代价消费归 09 唯一词条表）；#11 所涉 04/06/07/03 的加值公式与 Check 入口分叉（统一收口到本文件）；#12 中「行动模板库/ActionDef 由谁产出」缺口（本文件提供 19 个模板，含 09 canonical 的 8 个健康动作 id 与 2 个本地照护变体）。**不声称**关闭 #12 的世界生成/地理气候、健康/人口整体，也不声称实现、跑测或验证通过。
