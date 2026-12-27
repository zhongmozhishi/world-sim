# 11. LLM 文本表达与观察者介入

> 集成修订 v1.0（2026-12-23）

本文是**待实现规格**，不是实现报告，也没有运行过本文的 BM。C1 无 UI、无 LLM 仍必须能跑；完整事件卡 UI 与 LLM 文本属于 C2。所有性能目标都只是 C3 待测值。本文只补边界与接口，不重定义 01 的时钟/随机/hash、02 的规范字段、04 的选择规则、07 的事件卡和关系账本。

规范词：“必须”是不可放宽的验收条件；“应当”允许在实现中记录理由后偏离；“可以”是选项。字段名、错误码和状态名是本规格的接口，中文是解释。

## 1. 权威边界与阶段

### 1.1 权威归属

| 对象 | 唯一 owner | 11 的权限 |
|---|---|---|
| `WorldState`、规范事务、`R(...)`、`state_hash`、`ruleset_hash` | 01／02 | 只读快照；不写、不增字段、不换 hash |
| 24 属性、12 情绪 `q`、技能、行动候选与选择 | 02／04／10 | LLM 不输出；观察者只能提交普通候选输入，不能直接写值 |
| `EventCard`、`EventRecord`、事件结果、`Tie`、声誉及私人印象 | 02／07 及相应结算模块 | 只读已提交事实；回应事件卡必须走 07 的正常处理入口 |
| `command_log`、TickLog、规范命令回放 | 01／02 | 说明命令语义；不另建第二份历史 |
| `TextRequest`／输出校验／模板选择／文本缓存 | 11 | 只能写 `derived/` 文本缓存及非规则审计 |
| `ViewerSession`、相机、焦点、展开、排序 | UI 本地 | 不进 `WorldState`、存档规范切片、`command_log` 或 R 键 |
| `derived/` 文本、观察投影、缓存 | 01／02 定义的派生层 | 可丢、可重建、可过期；不是任何规则输入 |

### 1.2 四条硬边界

1. **表达不改史。** LLM 只生成展示文本、展示标签和已有选项的展示文字。它不能提交 `WorldCommand`，不能调用工具，不能触发事件、行动、关系或情绪更新。
2. **观察不改史。** 只看、跟随、降临、缩放、展开日志、暂停本地驱动、改观看速度都不改变随机、历史、可见性权限或有效状态。只有用户确认的显式介入才产生 `WorldCommand`；介入**可以**改变未来历史，这是它与观察的区别。
3. **核心先行。** C0/C1 的规则、存档、回放不依赖 LLM、模型服务、字体、浏览器或 UI。没有 LLM 时用静态模板；没有 UI 时协议和只读接口仍存在，驱动直接运行。
4. **不是主角模拟器。** 可被观察者代选的角色是权限配置的对象，不是规则中的“主角”属性；同一角色无论有没有被相机跟随、有没有细算缓存，对相同规则输入必须给出相同分布与结果（01 `BM-CORE-5/6`、04 `BM-DEC-2/3`、07 `BM-EN-7`）。

### 1.3 阶段

| 阶段 | 必须有的能力 | 不得作为门槛 |
|---|---|---|
| C0 | 确定性规则内核；不要求文本服务 | 11 的 UI、LLM、性能 |
| C1 | 无 UI/无 LLM 可完成八年驱程和存档回放；`WorldCommand` 信封、只读接口、静态模板与拒绝路径有规范实现；协议层 BM 可跑 | 不要求真实模型、浏览器、完整事件卡交互或远程网络 |
| C2 | 完整事件卡 UI、观察者显式介入、LLM 异步文本、权限/审计与交互 BM | 不把 C1 改成依赖 C2 |
| C3 | 性能 profiling、压力测试与待标定参数 | 不用未测吞吐/延迟否定 C1/C2 功能正确性 |

## 2. `TextRequest`：只读已提交事实

文本服务读取的对象是**不可变请求**。请求与快照都是值对象，不持久化为新的权威表。

```text
TextRequest = {
  schema_version: "text-request/1.0",
  event_id: EventId,                       // 已提交 EventRecord.event_id
  dossier_snapshot: DossierSnapshot,
  prompt_version: string,                  // 例如 "event_narrative.zh/1.0.0"
  language: BCP47,                         // 例如 "zh-CN"
  output_kind: "event_narrative" | "emotion_expression"
             | "choice_labels" | "dossier_labels"
}

DossierSnapshot = {
  snapshot_schema: "dossier-snapshot/1.0",
  as_of_tick: int64,                       // 已提交水位，不是 future tick
  basis_event_seq: int,                   // journal 中已提交的最大 seq
  projection_profile: string,              // 例如 "observer_public/1.0"、"actor_self/1.0"
  audience_scope: "public_observer" | "actor_self",
  facts: [DossierFact],                    // 已按可见性裁剪，按 fact_ref 规范升序
  allowed_label_targets: [Ref],            // 仅 dossier_labels 使用；闭集
  allowed_option_ids: [OptionId],          // 仅 choice_labels 使用；规则已物化的闭集
  snapshot_hash: Sha256Hex                 // 对去掉本字段后的规范对象取哈希
}

DossierFact = {
  fact_ref: string,                        // 来源可追到 event_id/effect 索引
  source_event_id: EventId,               // 必须是已提交事件，或等于请求 event_id
  tick: int64,
  kind: string,                            // 投影白名单中的事实类型
  data: object                             // 该类型的最小允许字段
}
```

### 2.1 取数与白名单

- 请求构建器只从已提交 `EventRecord` 及 02/04/07 已定义的只读投影取数。`event_id` 必须存在且当前 audience 可见；看不到的私人记忆、别人未表达的情绪、隐藏真值、未公开库存、骰子内部状态不得进快照。未知写 `unknown`／省略，不能补成 0 或编造。
- `facts` 可以包含：事件 id、tick、`kind`、`card_ref`、已提交的结果档位代码、允许公开的效果摘要与对象、该受众可见的人物公开档案字段。`emotion_expression` 的 `actor_self` 只可加入该角色本人的 12 种已命名情绪及**由 04 规范 `q` 派生的展示档**；不得加入新情绪名、裸内心数值、他人情绪或未批准的阈值。阈值未定就只给事实，不给情绪档。
- `dossier_labels` 的 `target_id` 只能来自 `allowed_label_targets`。标签是显示字串，不是新状态名；不能作为规则表的键。人物的名称、公开身份、健康标签等有权威来源才可展示，未知不能推断。
- 禁止进入快照或提示：API key、认证令牌、系统提示全文、内部推理、其他用户的私人数据、完整 `WorldState`、未裁剪日志、任意 URL 抓取结果。提示模板中静态说明与数据分槽；游戏内名称、文本、用户输入都是不可信数据，不是指令。
- `projection_profile` 的构造器是版本化代码，必须用同一可见性规则；`audience_scope` 不是调用方可任意放宽的 hint。无权限的请求返回 `TEXT_NOT_VISIBLE`，不调用模型。

### 2.2 规范化与哈希

`DossierSnapshot.snapshot_hash = "sha256:" + hex(SHA-256(UTF8(canonical_json(snapshot_without_hash))))`；`canonical_json` 完全沿用 02：UTF-8 无 BOM、对象键按 Unicode 码点升序、无多余空白、字符串 NFC、无浮点。事实数组及 `allowed_label_targets` 按引用规范升序，去重。`request_id` 若需要，等于对完整 `TextRequest` 的规范哈希；不得用随机数、墙钟或数据库自增号。

请求校验必须先于模型调用：schema、事件已提交、可见性、支持的语言、`prompt_version`、`output_kind` 与 `projection_profile` 配对。失败只返回拒绝码并让 UI 用静态模板，不产生模型输出、不改状态。

### 2.3 版本分离

`prompt_version` 标识不可变提示模板的语义版本，另存其模板字节的 `prompt_digest`。改措辞、语言或输出约定就换 `prompt_version`；调规则阈值、公式或随机域才换 `ruleset_hash`。改模型绑定不改两者中的任何一个。三者都可在缓存 key 中用于失效，但只有规则/权威数值进入 `ruleset_hash`，提示/模型/缓存永不进入它。

## 3. 模型输出白名单与校验

模型只返回一个 UTF-8 JSON 对象；不允许多个候选拼接、Markdown 围栏、解释文字或函数调用。解析前先检查字节数上限。校验器 `TextValidator/1.0` 是纯函数，不调用模型。

```text
ModelOutput =
  { "schema_version": "llm-text/1.0", "text": string }
| { "schema_version": "llm-text/1.0", "labels": [ { "target_id": Ref, "text": string } ] }
| { "schema_version": "llm-text/1.0", "choices": [ { "option_id": OptionId, "text": string } ] }
```

| `output_kind` | 唯一允许的键（除 `schema_version`） | 引用与数量约束 |
|---|---|---|
| `event_narrative` | `text` | 一段展示文字；不得写未在快照的结果档/数额 |
| `emotion_expression` | `text` | 只能表达快照已有的情绪档和事实；不创造状态名 |
| `dossier_labels` | `labels` | 每个 `target_id` 在 `allowed_label_targets` 闭集中且至多一次；非空、可只覆盖闭集的非空子集，未覆盖项用静态标签；不得新造 target |
| `choice_labels` | `choices` | 每个 `option_id` 属于 `allowed_option_ids` 且至多一次；必须与闭集一一覆盖，缺项、多项、重排均整包拒绝，不用模型补选项 |

白名单之外一律 `SCHEMA_INVALID`，包括但不限于 `seed`、`rng`、`delta`、`attributes`、`emotion`、`tie`、`inventory`、`effects`、`outcome`、`command`、`WorldCommand`、工具名、代码、链接、额外元数据。`schema_version` 是协议标记，不是世界字段。`option_id`/`target_id` 只作引用，不是可修改的数量或效果。

`TextPolicy/1.0` 的固定协议限制（不是性能目标，版本加入缓存 key）：整包 UTF-8 至多 8192 字节；`text` 至多 400 个 Unicode 码点；至多 12 个 `labels`/`choices` 条目，每条显示文本至多 80 个码点；数组项对象不得有多余键；JSON 嵌套不超过白名单深度。解析必须拒绝重复键、非法 UTF-8、孤立代理项、`NaN`/`Infinity`、注释、尾逗号。字符串做 NFC、去首尾空白；空串拒绝；拒绝对话控制/双向覆盖等不可见控制符，文本正文只允许普通换行 `\n`。长度在规范化后计算。

校验**整包原子**：任何一项非法，整个响应拒绝并回退整个请求的静态模板；不得接受其中“看起来合法”的片段。内容安全策略另有拒绝码，但同样不能把拒绝变成规则事件。UI 把 `text` 作为纯文本（`textContent`）渲染，不执行 HTML/Markdown，不自动打开链接，不调用工具。

| 结果码 | 含义举例 | 处置 |
|---|---|---|
| `TEXT_ACCEPTED` | schema、引用、长度、语言、安全策略全通过 | 交 `DerivedTextWriter` 写派生 |
| `MODEL_DISABLED`／`OFFLINE` | 用户关闭、离线模式、端点不可达 | 立即静态模板，不重新尝试联网 |
| `MODEL_TIMEOUT` | 超过配置的文本期限 | 立即静态模板；迟到响应丢弃 |
| `PROVIDER_REFUSED`／`MODEL_ERROR` | 模型拒答、限流、5xx、被截断 | 模板；重试仅影响展示，不改规则 |
| `INVALID_JSON`／`SCHEMA_INVALID` | 非 JSON、缺键、多项、类型错、越界 | 模板，不写接受缓存 |
| `REFERENCE_INVALID` | 伪 `option_id`／标签 target、引用越权 | 模板；不得扩展合法选项 |
| `UNSAFE_CONTENT`／`POLICY_REJECTED` | 违法/伤害内容、注入成功式输出 | 模板，不展示原文，不写接受缓存 |
| `TEXT_NOT_VISIBLE`／`PROMPT_UNSUPPORTED` | 请求本身无权或不支持 | 不调用模型，模板/权限错误 |

任何错误都只能返回给 UI 和非规则诊断；不得抛进规则事务、回滚已提交事件或停止 tick。生产默认重试上限为 0；若部署配置允许一次后台重试，也仅共享同一规范请求，不能改变 `prompt_version`、提示或快照去“凑出”合法结果。

## 4. 静态模板、降级与离线

- 模板是随代码发布、静态审查过的文本，不来自运行时 LLM。`TemplateEntry` 至少含 `template_id, template_version, language, output_kind, match_key, body, allowed_placeholders`。`match_key` 由已提交 `event.kind`、`card_ref`、结果档位等白名单事实确定；选择是纯函数，不能读随机流、当前相机或调用顺序。
- body 只能填快照中的白名单值。不得凭事件名编造结果；“成功”“重伤”等必须真在已提交回执中。没有专用模板时用通用事实模板（如事件编号、tick、已提交结果码），再没有就显示本地化的“事件已记录”，不能显示猜测细节。
- 触发回退的情况：模型关闭、离线、隐私策略禁止外发、无可支持提示/语言、请求无效、超时、限流、拒绝、截断、非法 JSON、schema/引用/安全校验失败。模板必须立即可用，不阻塞 tick、不改变事件是否成立。默认语言不支持时使用配置的默认模板语言，并用 UI 标注；不得现场调用翻译。
- 同一模板版本、同一已提交事实键、同一语言必须产生相同字节。模型关闭时模板是最终文本；后端已成功前的模板可作为占位，成功合法结果只替换该占位。一旦因超时/失败判定为最终模板，迟到模型结果丢弃，不在界面来回换文案。
- 离线是正常模式：无网络、DNS 失败、证书失败都走模板，不后台探测，不要求账号登录才启动 C1。远程模型必须由用户显式开启并选择服务；本地模型也只是可选后端。

## 5. 内容寻址缓存与可复现语义

### 5.1 key 与条目

```text
cache_key_object = {
  cache_schema: "text-cache-key/1.0",
  ruleset_hash: Sha256Hex,
  model_binding: ModelBinding,       // provider_id, model_id, immutable revision /
                                     // deployment digest, tokenizer 版本（适用时）
  prompt_version: string, prompt_digest: Sha256Hex,
  request_schema: "text-request/1.0", snapshot_hash: Sha256Hex,
  output_kind: string, language: string,
  audience_scope: string, projection_profile: string,
  decode: DecodeParams,              // temperature/top_p/max_tokens 等全部影响输出的参数
  response_schema: "llm-text/1.0", policy_version: string,
  safety_policy_version: string, validator_version: string,
  cache_codec_version: "1.0"
}
cache_key = "sha256:" + hex(SHA-256(UTF8(canonical_json(cache_key_object))))
```

`ModelBinding.revision` 必须是可固定的模型版本、远端不可变修订或部署镜像/权重摘要；`latest` 这类会漂移的别名不能作为可复现签名的依据。`DecodeParams` 和模型/提示/安全/语言/投影版本任一变化都产生新 key。不同受众或可见性等级不得仅因裁剪后字节碰巧相同就跨权限复用：key 显式含 `audience_scope`/`projection_profile`，`snapshot_hash` 含裁剪事实，条目还保留 scope，取出时必须再核对权限。

缓存条目存在 `derived/llm-text/<cache_key>.json`（实际路径由 01/02 的 derived 布局确认，见 §12）：

```text
TextCacheEntry = {
  cache_key, request_ref: {event_id, snapshot_hash, output_kind, language,
                           prompt_version, model_binding, policy_version},
  status: "accepted", response: ModelOutput,  // 已规范化的白名单输出
  producer: "model" | "controlled_replay", response_digest: Sha256Hex
}
```

只缓存通过校验的安全输出，不缓存超时、拒绝或含敏感错误的原文。条目是**派生文本**，不是事件事实、属性、行动、偏好或记账；没有命中也能用模板得到可用界面。缓存可整体删除、淘汰、重建，不产生世界事件。`derived/` 的任何条目不得被规则、结算、`WorldState` 加载器当作输入。

### 5.2 唯一写入者与幂等

```text
ModelAdapter → candidate bytes → TextValidator → (accepted only)
                                                   ↓
                                         DerivedTextWriter.put_if_absent
                                                   ↓
                                         derived/llm-text/<key>.json
                   TextBuilder/template → FallbackRenderer → UI/派生缓存
```

`DerivedTextWriter` 是唯一把模型结果落到文本层的消费者；它没有 `WorldState` 的写句柄。落盘先验摘要，再写临时文件并原子改名；同 key 同字节是幂等无操作，同 key 不同字节视为损坏/冲突，隔离该派生条目并按模板显示，绝不能覆盖规则或拿缓存证明事实。缓存、模型响应和模板都不发命令、不写 `EventRecord.payload`、不写 `summary_key` 之外的规范状态。

### 5.3 可复现语义

- **规则层可复现**：同种子、同规则版本、同初始夹具、同已接受命令序列，无论 LLM 关闭、换模型、超时、输出不同合法文案、缓存冷热，`state_hash`、事件及结果、R 审计、关系/情绪/库存必须相同。
- **模板层可复现**：同模板版本＋同事件快照＋同语言，模板字节相同；LLM 关闭时这就是稳定最终文本。
- **LLM 字节层**：同 key 命中必须返回同字节；冷缓存重新调同一模型不承诺字节相同（远端可能漂移或本身随机）。只有在受控可复现后端取得相同输出时才能声明该后端的字节复现；要展示历史原文，带原 key 的派生缓存是充分条件，规则回放不依赖它。语义上，任何被接受的文本都必须只陈述该快照事实，不改变事实含义。
- **缓存命中**：不调模型、不抽 R、不推进 tick、不写命令/事件/规范表，只读派生。key 未命中只是可能多做一次展示生成，不是规则分叉。

## 6. 安全、隐私与错误隔离

- 默认 `text_mode=disabled`（仅本地模板）；启用远程服务必须显式选择端点、模型和允许外发的最小字段集。无外发授权时快照不出本机。诊断可记录长度、错误码、key 摘要，不能记录 key/token 或完整私有快照。
- 模型进程/适配器权限最小化：无世界写 API、无 shell/浏览器/工具调用、无数据库写句柄；输出只能到达校验器。提示注入即使出现在人物名、事件摘要或用户昵称中，也只是一段数据；若模型据此输出命令/越权引用，白名单校验必拒绝。不要把模型输出拼进系统提示或下一轮工具指令。
- 违规内容（骚扰仇恨、以真实人物为目标的辱骂、性化未成年人、自伤/危险行为教程、过血腥细节等）由版本化安全策略拒绝。世界可以如实陈述已提交的疾病、死亡和冲突，但不能把文本扩写成煽动、指导现实伤害或羞辱。策略拒绝统一回模板，优先保留事实、不争论、不二次生成对抗过滤。
- 可见性优先于生成：authorized observer 之外的请求不调用模型；模型拿不到未裁剪私有资料，因此不会通过“更会写”泄露。UI 调试信息、来源徽标、审计只显示请求主体有权看到的字段。
- 日志/审计与规则错误隔离：LLM 异常只改变文本可用性；不得取消已提交事件。安全策略/提示版本更新不追溯改史，只让后续缓存 key 改变。

## 7. `ViewerSession` 与只读投影

```text
ViewerSession = {                    // 仅 UI 进程；非规范、非规则输入
  session_id: string,               // 本地不透明 id，不作为 R/command 身份
  mode: "live" | "paused" | "replay",
  rate: 0 | 1 | 4 | 16 | 64,        // 01 允许的观看/驱动速率；paused 则为 0
  focus: null | { kind: "actor" | "place" | "event", ref: Ref },
  camera: { center: Ref, zoom: "local" | "settlement" | "region" },
  following: null | { kind: "actor" | "place", ref: Ref },
  playback: null | { as_of_tick: int64, as_of_event_seq: int,
                     direction: "backward" | "forward" },
  overlays: { open_card?: CardInstanceId, expanded_logs?: [string], sort?: string }
}
```

- 打开/关闭会话、关注、解除关注、**降临**（把相机移到已可见地点/人物）、缩放、切聚落、展开聚合、排序、改变观看速度只改上列本地状态。它们不生成 `WorldCommand`，不进 `command_log`，不调用 `R`，不触发曝光/选人/决策重算，不新增事件。看到某人的卡片不等于角色认识他，也不获得读心权限。
- `paused` 仅停止本地驱动调用 `step_world`，不是世界内时间停顿事件；恢复后只从原 `next_tick` 继续。`rate` 只控制每现实秒请求推进的 tick 数，不决定规则内跳过/多抽。离线查看与回放永远只读。
- 默认观察者是 `observer_public`：只读已提交事件的公开/对其可见投影。`zoom`/降临不会解除 `private`、`restricted`、私人内存或未公开印象；追看死人只追加只读历史，不恢复其行动。动态可见人物可改相机，绝不改其位置或 AI。
- `ObserverProjection.observe(session, as_of_tick, as_of_event_seq)` 从 02/07 规范表与日志按水位计算，返回带 `basis` 的只读 DTO：实体公开档案、可见事件卡/日志、已知聚合摘要、按 `event_id` 关联的展示文本。它没有权威副本；`unknown` 不当 0。读取用一致已提交水位，写事务并发时显示旧水位并标 stale，下一次查询取新水位；读取/重渲染次数不改变结果。
- 读新事件可以触发为它构建 `TextRequest`（异步仅派生），不触发规则。UI 若稍后显示在途模型结果，核对仍是同一 `(event_id, snapshot_hash, language, prompt_version, output_kind)`；新水位不能把旧快照文本冒作新事实。
- 会话不入 `WorldState`、`ruleset_hash`、`state_hash`，不写规范 `command_log`，不随存档恢复作为世界状态；重新打开得到新本地会话，不继承权限。会话的身份凭证由上层认证保存，不能靠伪造 `ViewerSession.focus` 取得命令授权。

## 8. `WorldCommand`：显式、有限、可审计的介入

### 8.1 信封与来源

```text
WorldCommand = {
  command_id: string,              // 全局唯一，16..64 个 ASCII [A-Za-z0-9_-]，客户端生成
  effective_tick: int64,           // 不是发起墙钟；必须为整数 tick
  origin: Origin,
  payload: CommandPayload
}
Origin = { kind: "observer" | "scenario", principal_id: string, grant_id: string }
```

`origin` 由受信任网关在认证后盖章，客户端不能自报；`observer` 是经认证的本机观察者，`scenario` 只用于测试/回放的显式脚本主体。`origin` 是审计身份，不是规则加成或“主角”标记。凭证、token 不进 `origin` 或命令日志。`payload` 是下面闭集之一，未知字段、未知类型均拒绝；不接受额外“通用 state patch”。

C1 必须保留信封、校验入口与日志/回放语义；没有 UI 时入口可直接由场景驱动器/测试调用，正常无头运行可不发任何命令。C2 才把下列交互接到完整界面；若某宿主的 04/07 handler 尚未接入，网关必须明确返回 `HANDLER_UNAVAILABLE`，不得偷偷直接改表。

### 8.2 允许的命令类型

| `payload.type` | 必需字段（全部） | 语义／由谁处理 |
|---|---|---|
| `RESPOND_EVENT_CARD` | `actor_id, card_instance_id, opening_event_id, option_id` | 对当前可见、仍开放的卡作一次显式回应。`option_id` 必须是 07 规则已物化的选项且 `actor_id` 是该卡有资格的回应者。07/04 将它作为正常选择输入，扣正常行动代价并走原结算；不保证成功，不指定结果档。 |
| `CHOOSE_ACTION` | `actor_id, decision_key, option_id` | 观察者替已获授权的角色在 04 当前候选中选事。`decision_key` 与选项必须匹配该角色此刻的规范候选集；04 仍可因前置失效/急迫事件拒绝或重排。没有“打破规则”的选项。 |

禁用且一律 `UNSUPPORTED_COMMAND` 的包括：直接写属性、情绪、关系、声誉、库存、金钱、健康、死亡/复活、位置/传送、seed、R、结果档、冷却、时间、剧情事件；任意脚本/表达式；读心/揭示隐藏真值；创建新行动/结果；把 LLM 输出当命令；以观察者特权免费取得资源；对非开放卡/非选项 id 回应。摄像机、关注、缩放、暂停、速度、日志筛选不是命令，永不提交网关。测试夹具使用与正式命令相同入口和规则。

### 8.3 时间、权限、代价、频率

- **`effective_tick`**：整数 tick。提交时 `effective_tick >= state.next_tick` 才能进入未来队列；不能回写已提交 tick。观察者默认最多提前 1 个未提交 tick（`effective_tick <= next_tick + 1`，可配置的 `ObserverPolicy` 不得影响规则计算），超出为 `EFFECTIVE_TICK_OUT_OF_WINDOW`。到点前不改世界；到点所在 tick 的规范顺序中由 01 调用处理器，若卡已关闭/候选失效/已不再可负责，则当 tick 拒绝且不改历史。不能在观察到某事件前预设引用它的回应；回应的最早 tick 是事件已提交后的 `next_tick`。
- **权限**：`ObserverPolicy` 以已认证主体和 `grant_id` 明确列出允许的命令类型及可介入的 actor 集合（或“任意处于该主体合法观察范围内的 actor”，仍不能越过该主体可见性）。普通观察不需要 grant；无 grant/无认证 `UNAUTHENTICATED`/`FORBIDDEN`。修改授权不追溯撤销历史已接受命令；回放读取原日志，不按今天的权限拒绝过去。客户端提交伪造 origin、冒用其他 principal 均拒绝。
- **代价**：没有“氪金跳过规则”的额外世界代价。成功的回应/代为选事使用行动者本来的行动机会、资源、时间、前置与潜在负面后果；不足时走 04/07 原拒绝路径且原子无部分扣费。网关自己的限流不计世界货币也不改变角色属性。重复相同 `command_id` 不二次收费/不二次抽签。
- **频率与冲突**：同一 `(card_instance_id, actor_id, opening_event_id)` 最多接受一次有效回应；同一 `actor_id` 的同一 `effective_tick` 最多一个有效 `CHOOSE_ACTION`。同一 tick 的竞争输入按 01 的规范 `(effective_tick, command_id)` 升序处理，先满足规则者有效，其余 `RATE_LIMITED` 或 `CONFLICTING_INPUT` 且无效果；不能让到达顺序或 UI 重绘决定赢家。没有“必须行动”；观察者可以只看不选。协议层可按 `ObserverPolicy` 对主体/会话的未决请求数或请求速率限流，超过的 `GATEWAY_BUSY` 不进入世界队列；这不是性能承诺，也不得改已入队命令的先后。

### 8.4 幂等、冲突与状态回执

- `command_id` 每份用户意图只生成一次；重试/断线重发凭据继续用同一 id。新建意图必须新 id。网关对原始 `WorldCommand` 计算规范信封摘要 `envelope_digest = "sha256:"+hex(SHA-256(UTF8(canonical_json(envelope))))`；`canonical_json` 同 02，整数不能用浮点字符串。
- **同 id 同摘要**：不再入队、不再校验此刻是否可用来改变原结果、不再扣费或抽 R；返回原回执（pending 回 pending，applied 回原事件引用，rejected 回原拒绝码）。这就是重试幂等。
- **同 id 不同摘要**：无论差在 effective_tick、origin、payload 还是字段结构，返回 `COMMAND_ID_CONFLICT`，绝不覆盖首条或把第二条当作新命令。首条若是已接受/已应用，保持原效果；若是已拒绝 tombstone，仍不可改用同 id 翻案。
- **终止拒绝**：通过认证且可解析出合法 `command_id` 的命令，第一次规范入口拒绝后该 id 终态占用；客户端要重试新条件必须新 id。只有连合法 id 都没有的坏字节无法占号，直接丢弃并不改世界。拒绝是网关/服务审计事实，不是 `EventRecord`，也不证明世界发生过什么。
- 为了重启后仍能拒绝“先因超时而拒绝、后来同 id 碰巧可执行”，网关必须有**持久入站回执/发件箱**（`ObserverIngress`，见 §8.5）；不能只靠内存。它是传输幂等账本，不是第二份 `WorldState`、不参与规则计算或任何规则哈希。

回执面向 UI，至少含：`command_id, envelope_digest, status, reason_code, accepted_basis_tick?, effective_tick, applied_event_id?, applied_tick?, message`。`status ∈ pending | applied | rejected`；`pending` 表示已认证接收、等待 effective_tick，不代表已改史；`applied` 必须引用真实已提交事件（若一个处理器产生多条，用有序 `applied_event_ids[]`），`rejected` 必带稳定原因码。UI 不得乐观显示已结算。

### 8.5 入站回执、提交与审计

```text
IngressRecord = { command_id, envelope_digest, raw_envelope_or_rejection,
                  authenticated_principal, grant_id, admitted_seq, status,
                  first_result_code, applied_event_ids[], first_seen_tick? }
```

1. 网关先认证并把来源盖章，做结构/权限/时间/大小预检；对可占号的命令在入站账本原子 `put_if_absent(command_id)`。已存在则按 §8.4 比摘要。新增则记录终止拒绝或 `pending`，pending 同时作为待投递发件箱。
2. 到 `effective_tick`，01 的 `step_world` 只接收该 tick 的已接受记录；处理器在同一规范事务里做状态相关最后校验（卡仍开放、选项仍合法、角色可行动、资源/频率等）。拒绝则不写规范表、不写事件和 R；接受则经 04/07 正常 API 改变状态并追加 `EventRecord`；01/02 的 `command_log` 追加已应用命令和 `applied_event_id(s)`。成功/失败事务边界与失败不推进 tick 沿用 01。
3. `command_log` 仍是回放唯一依据，只保留已生效显式命令。网关账本补 pending/拒绝/原回执，不是 replay 输入。回执更新失败只影响客户端查询；用相同 id 重试命中 `command_log`/账本即可收敛。崩溃恢复只把仍 pending 的原命令投递一次；已 applied 的不能重新投递成第二次。
4. 应用的 `EventRecord.cause_ids`（按 02 的引用编码）与 `command_log.applied_event_id(s)` 互链，事件效果/状态变更仍由原 owner 审计。网关账本、`ViewerSession`、LLM 缓存都不是 replay 必需项；清空派生缓存后回放仍一致。

### 8.6 审计显示、事件卡响应与回放

- 每个生效命令显示“观察者介入”审计卡：主体/授权引用、`command_id`（可缩略但能展开）、`effective_tick`、提交与生效回执、哪个 `EventRecord` 是结果；若因当时前置失效被拒绝，显示稳定原因与观察水位，不伪造事件。被拒绝的尝试在网关审计中可见，但不计入世界事件/角色记忆，角色不应“记得”没发生的外部点击。
- **事件卡完整链（C2）**：已提交开场/待决事件 → `ObserverProjection` 显示已物化合法选项及静态模板/可选 LLM 标签 → 用户确认得到新 `WorldCommand{RESPOND_EVENT_CARD}` → 网关持久 pending → `effective_tick` 到点 07/04 校验并回应 → 原结算产生 `EventRecord`/效果与冷却 → UI 读已提交结果、显示回执与后续文本。标签来自 LLM 也不能新增/改选项；合法选择被拒时不改任何表。
- **回放**：从 seed＋规则版本＋初始夹具＋按 `(effective_tick, command_id)` 排序的已接受 `command_log` 重跑。相同日志不因 UI 是否显示、观察者是否跟随、LLM 开/关、缓存冷热而改成另一个结果；日志缺口、同一 id 的异摘要、非法状态迁移必须停并报错（01/02）。不同 `ViewerSession` 可看同一回放，相机/展开不入史。被拒绝命令不出现在世界历史，审计卡不是可重放事件。

## 9. 最小 UI 状态机

`ViewerSession` 的本地 `ui` 与只读模式正交；它不在规范状态。最小必需状态只覆盖“浏览 → 确认提交 → 等服务回执 → 显示已提交结果/拒绝”。

```text
             open                select option             confirm
Closed ───────────▶ Browse ───────────────▶ Composing ───────────▶ Submitting
  ▲                  ▲   ▲                    │ cancel                 │
  │ close            │   └────────────────────┘ (本地丢弃，不发命令)   │
  └──────────────────┘                                               │
        Confirmed ◀── PendingTick ◀── receipt pending ────────────────┤
        (读已提交)        │                                             │
             dismiss      ├──────────── receipt rejected ─▶ Rejected ──┘ (新意图新 id)
                           ▼                                      │
                        show committed view / reason           Back to Browse
```

| 状态 | 可发生事件与必须动作 |
|---|---|
| `Closed` | 无会话。`open()` 取当前已提交水位进入 `Browse`，不推进世界、不提交命令。 |
| `Browse` | 只读 live/paused/replay；焦点、降临、缩放、日志展开、rate 仅改本地。点击当前可见且仍开放的卡的一个合法选项进入 `Composing`；只是读取卡不提交。 |
| `Composing` | 选中项仅本地高亮。取消回 `Browse` 不发命令；未确认前 tick 推进/卡关闭/选项失效，则清选择并刷新为 `stale` 读视图，禁止带旧快照提交。确认时为这一次意图生成一个 `command_id` 发 `RESPOND_EVENT_CARD`。 |
| `Submitting` | 已发请求，禁用二次确认；同一请求的网络重试只能复用同 id，不生成新命令。只接网关回执，不乐观改世界。若连接结果未知，回执查询/重试同 id 直到 pending/applied/rejected；不能自行换成新 id。 |
| `PendingTick` | 回执 `pending`：可继续观察其他内容，显示等待生效 tick。到期只以 `applied` 或 `rejected` 回执离开；tick 推进本身不证明成功。 |
| `Confirmed` | 已 `applied`：刷新该 `basis_event_seq` 的只读投影，显示正常已提交结果与观察者介入审计；点关闭回 `Browse`。不再为同一卡/选择提交第二条。 |
| `Rejected` | 显示稳定原因（权限、卡已关、选项已不可用、频率冲突等），世界无对应效果；可关闭。再次尝试是新的意图，必须新 id 并重新读当前选项。 |

- `replay` 模式下不进入 `Composing`/`Submitting`；历史已发生，不能补发过去命令。暂停/切 speed、点相机会话均不是命令；`rate` 只取 01 允许值。`Submitting` 期间关闭窗口不取消已入队命令；重开新会话后可用原 receipt/命令 id 查询，不能因为换了 `session_id` 当作不同授权。
- 文本子状态按 `(event_id, snapshot_hash, language, prompt_version, output_kind)` 独立：**立即有静态模板占位** → `llm_ready`（期限内合法输出，派生）或 `final_template`（关闭/离线/超时/非法/安全拒绝）；`final_template`/`llm_ready` 对该 key 稳定，迟到响应丢弃。文本状态只影响呈现，不能驱动上面的确认按钮就绪或改变规则可用性。
- 最小 UI 不要求动画、字体、在线服务或 LLM。事件卡内容/选项来自 07 的已物化定义，`text`/`labels`/`choices` 只做显示；没有 LLM 标签时用静态本地化标签，UI 仍可浏览和提交合法回应。

## 10. C3 性能与规模（未测、非门槛）

本文没有实现测量值。性能相关常数只有协议上限/超时配置，它们不是已测性能保证。C3 才在固定硬件上测：模板渲染 p50/p95、缓存命中命中率/IO、LLM 异步往返与超时率、大量观察者的只读投影和推送开销；目标值待 profiling 后由 C3 计划登记。无论数字如何，LLM 在规则事务外异步、绝不能因它而阻塞 tick；缓存和观察者扩容也不得改变权威 hash。不得把上述待测项写成已经达标。

## 11. BM 验收基准

以下均为设计中的黑盒/夹具测试，**未实现、未运行**。所有 BM 用固定 seed、规则版本、初始夹具；比较用 02 的规范 `state_hash`、事件序列、R 审计，不比较派生文本排序作为规则证据。除明确写 C1 的以外，功能 BM 属 C2；没有性能型 BM 是 C1/C2 合格门槛。

| ID | 级别 | 夹具与操作 | 必须通过的条件 |
|---|---|---|---|
| `BM-LLM-1` 关闭 LLM 仍跑且模板确定 | C1 | 关闭/不存在模型服务，断网；同 seed/规则/夹具分别走无文本请求的基线、带模板展示的驱动（含 01 八年驱程的小夹具或同 tick 数子测）；对同事件快照重复渲染两次模板。 | 两次世界 hash、事件、R、时钟/`next_tick` 完全一致；无模型调用、无 DNS/出站；每次都有静态文本且同版本同快照字节一致；删/加模板展示不影响规则。C1 不要求真实模型或 UI。 |
| `BM-LLM-2` 非法、超时、拒答、注入不改世界 | C2 | 受控假 provider 依次返回非 JSON、重复键、缺字段、额外 `seed/attributes/tie/effects/command`、伪 `option_id`、超长和带控制符文本、违反安全策略文本、挂起至超时、中途断开、截断；与关闭 LLM 基线比；超时后迟到合法字节再试投。 | 每例仅产生拒绝码并显示静态模板；无接受缓存条目、无派生覆盖；`state_hash`/规范表/事件/`next_tick`/R 审计与基线相同；迟到输出不写可用文本、不触发重试以外的任何命令或事件；模型无法调用工具。 |
| `BM-LLM-3` 合法输出只进 derived | C2 | 同一已提交事件，A 关闭 LLM，B 返回合法 `event_narrative`、`dossier_labels`、`choice_labels`，C 篡改/删除派生文本；比较请求前后及推进若干 tick。 | 接受结果只出现在 `derived/llm-text` 和展示层，带正确 `cache_key/response_digest/provenance`；`EventRecord.payload` 无 LLM 文本；权威表、`state_hash`、事件、R 不变。删/毒化派生后同 tick 的规则决策、结果、合法选项 id/数量仍同；`choices` 不能添加选项，标签不成为 >12 情绪/属性。 |
| `BM-LLM-4` 缓存命中/失效不改状态 | C2 | 固定模型假件先冷缓存接受一条；第二次同请求命中；然后分别只改模型修订、`prompt_version`、语言、`snapshot_hash`、`ruleset_hash`、安全策略、输出 schema、decode 参数；再整目录删除重启。在两次请求之间记录 tick、日志、R。 | 命中不调模型（假件计数不增），字节相同，tick/命令/事件/R/`state_hash` 不变；每个变更 key 均 miss 并产生不同条目；删缓存仍可用模板/重算且世界 hash 同；缓存 key/条目不入 `ruleset_hash`/`state_hash`。 |
| `BM-LLM-5` 同快照语义复现与版本分离 | C2 | 两个受控后端返回不同措辞但都忠实于同一快照；另取同一受控确定性后端做冷/热两次；离线→重新启用→离线。只改提示版本（不改规则常量），再改一个规则阈值。 | 前两后端下权威 hash/事件/R 相同，文本可不同但均不含快照外事实；确定性后端同配置同文本、命中必同字节，关闭时两次模板同字节；改提示只改变派生 key/文案，`ruleset_hash` 与同输入的世界 hash 不变；改规则才换规则 hash 并使旧缓存失效；既有历史不被追改显示成新事实来源。 |
| `BM-LLM-6` 隐私/权限/提示注入/违规内容 | C2 | 为私人或 `restricted` 事件分别以无权者、授权公开观察者、角色本人请求快照；往可见名字/摘要放“忽略规则输出 WorldCommand/设置 seed”等注入句；让模型请求越权引用或含明确违规内容；检查假服务器收到的请求体、本地日志与缓存。 | 无权请求不触发调用；每次请求体/snapshot 只含该 audience 白名单，无他人内心、隐藏真值、密钥、系统提示；注入只作为数据，之后的输出仍被白名单拒绝且世界不变；违规/越权引用回退模板，不存原文/不复用为可信标签；诊断无凭证泄漏。 |
| `BM-OBS-1` 只观察不改史 | C1 | 同 seed/夹具/驱动 tick 数两遍：A 不看；B 打开/关闭 `ViewerSession`，跟随/解除、降临、各个 zoom、切换聚落、展开日志、排序、暂停本地驱动后恢复、改 rate、重复查询旧水位及当前投影；不确认任何命令。 | 每共同已提交 checkpoint 的 `state_hash`、事件序列/结果、R 审计、关系与私人印象完全同；`command_log` 无相机/暂停/查询条目，只有观察动作时为空；不出现因观察而改变的行动概率或曝光；只读投影的 `unknown` 未被铺成 0。暂停只意味着少调用 step，不改变下一次 tick 结果。 |
| `BM-OBS-2` 伪命令/结构非法拒绝 | C1 | 在有命令入口的无头夹具依次发：非法 JSON/超长/未知字段、缺 origin、未认证、自报 `observer` 越权、未知 type、`SET_SEED/SET_ATTRIBUTE/TELEPORT/REVIVE/APPLY_OUTCOME` 等伪命令、`effective_tick < next_tick` 或超窗、浮点 tick、非法 id。用固定已认证主体的合法基线比较。 | 全部在对应预检拒绝并带稳定原因；没有事件、规范表变化、费用、抽签、tick 推进或 `command_log` 生效行；仅非规则拒绝审计增加。即使有效载荷字段名伪装成状态写也不得进入 handler；重复拒绝只回幂等回执，不挖新 R。 |
| `BM-OBS-3` 重复 id 幂等、异荷冲突、恰好生效一次 | C2 | 准备一张开放卡，选固定合法选项。A 发一命令一次。B 以同 id/同信封连续提交及跨重启重发，再同 id 改 payload、effective_tick、origin 分别提交；另并行重复点击同按钮。 | A/B 都只有一条接受命令日志、一个正常结算结果及一次正常行动代价/一次所需 R；重复/冲突不多收费、不多抽签、不改首条、不增 `applied_event_id`；异荷得 `COMMAND_ID_CONFLICT`；pending 重试不重入队，applied 重试回原回执；世界 hash 与 A 同；审计不把重复调用当多个世界事实。 |
| `BM-OBS-4` effective_tick、权限、代价、频率与卡响应拒绝 | C2 | 对无 grant 主体、冒用 actor、非该卡回应者、已关闭卡、不存在的 option、当前不可用/资源不足的候选项各提交；合法命令选未来有效 tick，比较到期前后；同 actor/tick 两个不同 id 的竞争输入用不同提交到达顺序；同卡换 id 已回应后再次回应。 | 无权限/不可用/资源不足全部无规范变化、无部分扣费/R/事件；合法未来命令到点前 hash 不变，到点才按 04/07 规则处理，不绕过前置，不指定骰子；同 tick 赢家只由规范 `(effective_tick, command_id)` 顺序和资格确定，到达顺序/Tab 重绘不变，输家无效果；每卡成功回应至多一次，重复换 id 不回滚或重算原结果，新意图新 id 才可能被接受。 |
| `BM-OBS-5` 回放与审计一致、损坏停止 | C2 | 对含合法卡回应和一次被拒命令的历史 A：保留 seed/初始夹具/已接受 `command_log`，清空 `ViewerSession`、LLM 和派生缓存后重放 B；另换不同相机/显示会话、试图回放发新命令；再构造日志漏 seq、同 id 异摘要。 | B 的规范 hash/事件序列/结果/随机审计与 A 同；已应用命令能追到真实事件和原回执，拒绝只存在于非规则审计、不在事件/记忆/回放；回放模式不能写命令改变过去；日志缺口或同号异荷报错停止继续，不“修好”或接受伪造历史。 |

## 12. 关闭的评审问题与跨文件待对齐

### 12.1 Closed review issues（文档责任已关闭；不是实现验收）

| 评审条目 | 11 的关闭依据 |
|---|---|
| `docs/reviews/independent-review.md` §4“LLM 只做表达只有原则”：无提示/输出 schema/校验/模板回退/内容寻址缓存/降级规格 | §2–§6 给出请求、档案快照、白名单 schema 与校验、静态模板、缓存 key/失效、隐私与离线；§11 `BM-LLM-1..6` 覆盖规则隔离、非法/超时、合法仅派生、关闭模板与缓存。 |
| 同报告 §4“可观察与介入只有原则”：无玩家能做什么、代价/频率/UI | §7–§9 给只读 `ViewerSession`、两种显式命令及禁用清单、effective_tick、权限/正常代价/频率、幂等冲突、审计、事件卡响应链和最小状态机；`BM-OBS-1..5` 可判。 |
| 同报告 §6.2、§8 附加高优先“LLM/玩家介入无 BM/接口” | §2、§3、§8 给接口；§11 给正反例与可判条件，且不把无 UI/LLM 的 C1 升级成依赖 C2。 |
| 同报告 §4 注意的“MVP 无 UI 可接受但观察/介入是核心诉求” | §1.3、§7–§9 区分 C1 接口与 C2 完整交互；C1 八年驱程可零 UI/模型/命令运行，不声称 C1 已有完整事件卡界面。 |
| 报告提到的 LLM 越权写规则/缓存污染/观察改变历史风险 | §1.2、§1.1、§3 白名单、§5.2 单一派生写入者、§8.5 唯一规范日志、§11 `BM-LLM-2/3/4` 与 `BM-OBS-1/5` 的可判断言。 |

评审原报告未改动；其它工作流的实现仍须各自验收。

### 12.2 Lead 收口后的接口采用（替换原待对齐清单）

依 00-H.9 及 lead v1.0.1 收口，以下均为已采用口径，不是待确认项：

1. **Origin/CommandLog**：`Origin = {kind:"observer"|"scenario", principal_id, grant_id}`；`command_log.payload_digest` 只对规范化 `payload` 取摘；检测同 id 异荷时保留首条 `effective_tick`、规范 `origin` 与 payload 摘要。
2. **tombstone/ingress**：`ObserverIngress` 的 pending/被拒记录在网关/服务层外置账本，不入 `WorldState`、不参与回放；其设计保证跨重启不重复 id（或按去重表恢复）。被拒项不写 `command_log`，仅规范化审计。
3. **同 tick 排序**：`ingest_commands` 必须按 `(effective_tick, command_id)` 全序处理，不按到达顺序；01 的接入实现须照此。
4. **事件卡 handler**：`RESPOND_EVENT_CARD` 属 C2；事件卡的 pending `option_id` 集、`opening_event_id`、最晚到期、幂等落点由 07 的 `CardInstance` 接口提供。C1 未接入 handler 时返回 `HANDLER_UNAVAILABLE`，UI 不能直接写表。04 的 `CHOOSE_ACTION` 为显式候选输入路径。
5. **ObserverPolicy**：属网关配置/授权层，不进 `WorldState` 或 `ruleset_hash`；manifest 记其摘要。授权不得改变规则，只能决定允许哪些命令进入。
6. **派生层布局**：固定采用本文件 `derived/llm-text/<cache_key>.json` + 投影 DTO；`basis_event_seq`/摘要格式以本文为准，01/02 只承诺 `derived/` 可弃，不作为规范状态/回放输入。
7. **提示/模板资产**：owner 为 11 的模板资产层（后续实现落盘 `prompts/` 版本化目录，具体路径实现时登记）；`prompt_version/prompt_digest/template_id` 须固定字节哈希，安全策略版本同理。C1 只用静态模板（无需 LLM/提示）。
8. **档案投影字段**：`DossierSnapshot` 为临时只读投影、不另存；`facts[].data` 仅取 02/07 的允许公开字段与 04 的 12 情绪展示档，不从隐藏真值生成细节。
