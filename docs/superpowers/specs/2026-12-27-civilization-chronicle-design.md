# 《文明史》与耕地可读性 — 设计规格

日期：2026-12-27
状态：**已按本规格实施并验收**（2026-12-28）。用户选定 A：新开《文明史》页签，不动《文明志》和《世界进度》现有职责；实施记录见[第 64 轮讨论](../../discussions/round-64-civilization-chronicle.md)。
对应版本：0.8.0（基线 0.7.1 / commit 64ce972；本轮实施完成并升版）。

## 一、这次要解决什么

用户要的是“文明的发展史”：不是只讲当前的制度成绩，而是把河谷里已经记下来的事，按时间连起来，能查、能翻年、能顺着名字回到人或地方。同时，文明志里的裁断者名字要能点，地图里的耕地要真的看得出来。

本片只读**已经留下的记录**。不推算“历史上应该发生过什么”，不补写旧档缺失的出生、欠债、收成，不改模拟状态、RNG、数值和存档结构。

## 二、信息架构

右栏页签从左到右为：人物档案、文明志、**文明史**、世界进度、人居。

- `railView` 增加 `'chronicle'`，页签 `role="tab"`，`id="rail-tab-chronicle"`，`aria-controls="rail-panel"`。页签栏在窄屏允许换行/横向滚动，不能把最后两个页签裁掉。
- 进入《文明史》后默认停在 **概要**。二级页签：
  - **概要**：现在的河谷、本年记事、文明大势与查看全史的入口。
  - **全史**：按年浏览的编年记录，带分卷筛选、搜索、分页。
- 《文明志》仍只负责公田、公仓、债据、劳役、裁断者等制度视角；《世界进度》仍负责阶段、门槛、最近变化。新页不复制它们的整块 UI，而是补全“从头到尾发生了什么”。
- 页签只在真正激活时请求数据。切换年份/分卷/搜索词、点击分页和世界推进后，旧请求的晚到响应不能盖过新状态。

## 三、只读编年：核心模型

新增纯函数模块 `src/core/chronicle.ts`；共享类型放在 `src/core/contracts.ts`。数据入口建议为：

```ts
buildCivilizationChronicle(sim: WorldSimulation, query?: CivilizationChronicleQuery): WorldChronicle
```

它只读取现存快照，不调用推进函数、不抽随机数、**不修改 sim、civ、世界、人物、账本**。函数内部可以拆成 `buildChronicleIndex(sim)`、`queryChronicle(index, query)`、`buildChronicleSummary(sim, index)` 等小步骤。

### 3.1 从哪里记账

“全部”指**现存可读的全量记录**，不是 `getOverview()` 的最近若干条，也不是会被覆盖的滚动事件窗。索引原料：

| 原料 | 卷 | 说明 |
|---|---|---|
| `person.history` | 按 kind | 除 `observed`；`birth` 只取孩子本人那条，双方共享的伴侣/出生抄本合并成一条事实；逐人重复的 `settlement` 抄本并入该聚落的成形条目。保留原文，不改写 |
| `sim.civ.ledger` 全部 | 按 reason | `seed`/`harvest` → field；`consumption` → daily；其余公仓收支、债、劳役与裁断账 → exchange；未知 reason 落 other |
| `civic.adaptation.ledger` 全部 | craft | 采料、入库、用料等材料账；保留原 `note` 及可确定的户、聚落 |
| `civic.livelihood.ledger` 全部 | craft | 做工、狩猎、捕鱼、转行、学艺、断器、交易等生计账 |
| 有日期但没单独写成史册/账页的结构化事实 | 派生，见右列 | 聚落成立于 `foundedTick`（settlement）；田块认领 `field.claimedTick`（field）；公共工程在 `work.completedTick` 的落成（craft）；`person.wedding` 的婚礼（life）。标 `certainty:'derived'` |

补充口径：

- **不把 `sim.events` 当全史的主账**：它只保留最近 800 条，旧事件已被滚掉；直接拿它当“全部”会让头几年凭空消失。同一条记录已在上述原料里的，不从 `events` 再抄一遍。它的存在不能用来断言“以前没发生过”。
- 同一事实的系统性重复（父母双方史册都写同一个孩子的出生、双方都写结为伴侣）只记一条：出生以孩子的 `birthTick`/本人史册为锚并带父母双方 refs；伴侣以两人 id 排序后的组合为事实键。**不靠文本相似度**乱合并，同一个 tick 两个不同的人离世仍是两条。
- 一本账里没有 note 的，只能把结构化字段写成客观摘要（谁、何时、多少、何地），不得编造动机、天气、对话。有原文就保留原文。
- 旧档里缺 `wedding`、`civic.livelihood`、`claimedTick` 等可选字段时跳过该条来源，不崩，不伪造。未知的新 kind/reason 要归入 `other`，带原标题和来源，不能静默丢。

### 3.2 一条记事的形状

```ts
export type ChronicleVolume =
  | 'life' | 'settlement' | 'field' | 'exchange' | 'craft' | 'daily' | 'other';

export type ChronicleRefKind = 'person' | 'settlement' | 'household' | 'field';

export interface ChronicleRef {
  kind: ChronicleRefKind;
  id: string;
  label: string;
  /** 人、聚落、田格的概览坐标；没有则省略，用于只读地图定位。 */
  x?: number;
  z?: number;
}

export interface CivilizationChronicleEntry {
  id: string;              // 稳定、与筛选/页码无关
  tick: number;
  year: number;
  timeLabel: string;       // 与现有时钟格式一致
  volume: ChronicleVolume;
  kind: string;            // 原始 kind/reason，供调试与筛选映射
  title: string;           // 短标题，例如「第一个孩子出生」
  text: string;            // 原文或客观结构化摘要
  certainty: 'recorded' | 'derived';
  sourceLabel: string;     // 例如「人物史册」「公仓总账」「人居册」
  refs: ChronicleRef[];    // 本记录涉及且 id 确实存在的目标；可为空
}
```

- `id` 对普通记录取「来源 + 原始记录 id」；没有独立 id 的史册条目用「来源 + 人物 id + tick + kind + 同键出现序号」，这些字段只由记录本身决定。合并重复记录时取排序后的第一个来源 id。不能使用分页序号、查询结果的切片下标或随机数。
- 每条只在它发生的那一年出现一次。排序：`tick` 升序，`id` 字典序兜底。全史不是按卷拆成七份后再拼，而是同一时间线上带卷标记。
- `refs` 的 id 是原始实体 id：人 `P…`、聚落 `S…`、户 `H…`、田 `F…`。`label` 是记录当时的称呼加必要的同名区分（如「阿月 · P00123」）。人可能已故；聚落可能已不活跃；引用不因“现在不活跃”而删除。

### 3.3 分卷和原文标题

六个实卷 + 兜底 other；前端另有伪选项「全部」。各卷中文名与含义：

| 卷 | 中文 | 典型记录 |
|---|---|---|
| life | 生老 | 结为伴侣、婚礼、有孕、出生、离世 |
| settlement | 聚落 | 新聚落成形、有人在此定居 |
| field | 田事 | 认领田块、播种、收成、歉收 |
| exchange | 公廪与债役 | 借粮、还粮、逾期、劳役抵债、裁断、征收、酬工 |
| craft | 百工与生计 | 采料、入库、做工、狩猎、捕鱼、学艺、转行、工程落成 |
| daily | 日用 | 公仓日常消耗 |
| other | 其他记录 | 未识别的 kind/reason，原样保留 |

`title` 用短标题让人能扫读，例如“公仓借出”“劳役抵满”“收成入库”“成为裁断者”；`text` 保留原始叙述，必要处由结构化字段补全人名/地点。按钮后缀的来源（「公仓账」「人物史册」）帮助读者知道这份记载是从哪里来的，不用把来源当作事实作者。

## 四、年、卷、搜索、分页

### 4.1 年界与排序

- 沿用世界日历：`TICKS_PER_YEAR = 360 × 24 = 8640`；年份 `year = Math.floor(tick / 8640) + 1`。边界：`tick 8639` 属第 1 年，`tick 8640` 属第 2 年。
- 年份由 tick 直接算，绝不按 365/366 天公历或“现在过了多少天”的下标切。
- `years` 从第 1 年到当前年**连续**列出（没有任何记事的早年也要有，`total:0`），每项 `{ year, label:'第 N 年', total }`；`total` 是该年未筛选的记录数。
- 默认打开当前年；若当前年没有记事，显示安静的空状态且仍可切往其他年。

### 4.2 查询参数

```ts
export type ChronicleVolumeFilter = ChronicleVolume | 'all';

export interface CivilizationChronicleQuery {
  year?: number;
  volume?: ChronicleVolumeFilter;
  q?: string;
  page?: number;
}

export interface ChroniclePageQuery {
  year: number;
  volume: ChronicleVolumeFilter;
  q: string;
  page: number;
  pageSize: number;
}
```

- 默认：`year = 当前年`，`volume = 'all'`，`q = ''`，`page = 1`，`pageSize = CHRONICLE_PAGE_SIZE`（建议 60）。
- 年先筛，再筛卷，再匹配搜索词，最后排序分页。搜索 `q` 去首尾空白、最长 80 字符、大小写不敏感，匹配 `title`、`text`、`sourceLabel` 与 `refs[].label` 的拼接文本；空白不筛。命中高亮可选，不能把原文改掉。
- `volumes`（`{volume,label,count}[]`）的 count 口径：**当前年 + 当前 q** 下，各卷的命中条数（不受当前选中的卷影响），前端因此能显示“田事 12”等；`total` 是年+卷+q 之后的最终条数。
- `years[].total` 不受卷和 q 影响。是否给搜索后的整年小计可另加字段，不混用两个口径。
- 参数校验在服务器：未知卷、非正整数页、非整数/越界年、超长 q 返回 400 和可读的 `error`；空 `year/q/page` 用默认值。合法但超过 `totalPages` 的 page 夹到最后一页并在回显 query 里给实际页码。`total=0` 时 `totalPages=0`、`page` 回显 1、entries 为空。
- API 一次只传当前页 entries，加总条数/页数/年份/卷计数/概要数据，**不能**把十万条内容塞到前端再切页。

### 4.3 只读响应

```ts
export interface WorldChronicle {
  tick: number;
  revision: number;
  currentYear: number;
  query: ChroniclePageQuery;
  years: Array<{ year: number; label: string; total: number }>;
  volumes: Array<{ volume: ChronicleVolume; label: string; count: number }>;
  total: number;
  totalPages: number;
  entries: CivilizationChronicleEntry[];
  summary: ChronicleSummary;
  progress: WorldProgress;
}
```

`ChronicleSummary` 只做现成事实的汇总，例如：当前年、世界时刻；`WorldStats` 已有的活着/成人/儿童/累计死亡；从人物的 `birthTick`、`deathTick` 落在本年算出的本年出生、本年离世；田块数、活跃聚落数、记录总数、本年记录数。没有的新“文明分值/幸福指数”不加。`progress` 直接复用 `buildWorldProgress` 的 leader、阶段分布、next、milestones、recent，不发明第二套阶段规则。出生/死亡若旧档缺 tick 则不计入本年数字；说明它来自现存计数。

缓存可以用 `WeakMap<WorldSimulation, { revision, tick, index }>` 之类以模拟对象实例+revision 为键，避免每页重扫；世界推进（revision 变）必须失效。缓存仅加速，不得改变输出或触碰 sim。

### 4.4 HTTP 与前端请求

- `GET /api/chronicle?year=&volume=&q=&page=` → 200 JSON `WorldChronicle`。新路由在 `src/server/index.ts`，读取 `new URL(req.url,'http://127.0.0.1')` 查询参数，交给 `buildCivilizationChronicle(sim, query)`；错误 400 用 `{ error }`，不要拖垮世界进程。
- `web/api.ts` 增加带类型的 `getChronicle(query)`（URLSearchParams 编码中文与符号）；测试里也可直接调纯函数。
- 前端状态：`activeSub='summary'|'history'`、`year`、`volume`、搜索框当前值与应用后的 q、`page`。切年/切卷/提交搜索都回第 1 页；只有点击页签且世界 revision 变化时才重拉。loading 时保留旧内容并设 `aria-busy`，请求失败给可重试的明确错误，不冒充空历史。

## 五、界面

### 5.1 概要

从上到下：

1. **此刻** 年号/季节式时间与一句「截至今天，账册上留下了 N 条记录，其中今年 M 条」。
2. **数字卡片**：目前活着、本年新生、本年离世、已有田块、活跃聚落。卡片用现有墨绿/黄铜色体系，不出现模拟里不存在的预测。
3. **文明大势**：沿用 `WorldProgress`：当前主导阶段/文明领跑人（若有）、各阶段聚落分布、下一步门槛（可沿用已有紧凑样式）。再从 `milestones` 展示已有首批大事；有 `tick` 时点可跳到全史对应年份。
4. **卷帙**：横向/换行列出各卷的名称和条数；点某卷进入全史，设好 volume 与 year=currentYear/page=1。点“查看全部编年”进入全史。
5. **口径说明**：小字写「只读现存账册；旧日已滚掉的事件无法补写，本页不猜」。若 `events` 的窗口起点晚于当前年也可提示“滚动事件只覆盖最近一段”，但不影响全史主账。

概要的画面要像观察台的史书扉页，而不是又一份制度表格。关键信息不超过首屏，更多里程碑可在卡内滚/折叠。所有能点击的名字仍是下文 5.3 的实体链接。

### 5.2 全史

顺序：年份条/下拉 → 分卷 chips（全部 + 有记录的卷，带条数）→ 搜索表单 → 编年列表 → 翻页。

- **年份**：用户能直接选任意连续年份（下拉或可横向滚的 chips）；显示当前年 `第 N 年 · X 条`。切年清空 page 回 1，保留卷和 q。
- **卷**：`button aria-pressed` 或等价可访问状态；当前选中卷高亮。卷计数为 0 的实卷可隐藏，但 "全部" 保留。
- **搜索**：输入框（maxLength 80）与「搜索」、有内容时「清除」。提交才发请求（Enter 可提交），清空回全部。无结果说明搜索词与范围，不显示假的空卷。
- **列表**：每条是一张紧凑的时间线卡：左侧/上方 `timeLabel`、卷徽、短标题；正文原文；必要的小字来源。左侧有细竖线/节点呼应时间。`recorded` 和 `derived` 不一定要不同颜色，但「据…册」要诚实；无 note 的客观摘要不能伪装成当事人原话。
- **分页**：`上一页`、`第 page / totalPages 页`、`下一页`；首末页禁用。`total=0` 显示空状态不显示 NaN。滚动容器/整页在换页后把列表头带回视野，避免新人还在屏底。
- **空/异常/加载**：见 4.4。旧档 `years` 只有第 1 年时正常显示。
- 1440×900 下使用右栏（约 360–400px）信息不能挤爆，正文可换行；390×844 单栏可读，控件能换行或横向滚，无横向溢出。

### 5.3 所有能点的都真的到得了

用真实的 `<button>`/`<a>`，键盘可聚焦，焦点环保留，不只是 hover 变色。映射：

| ref | 点击后 | 选中/定位 |
|---|---|---|
| `person` | `railView='person'`，加载该人的现有档案 | `selectedId=id`；活人和已故者都走现有 `getPersonDetail`；若死者的旧接口不返回则从现存人物表提供同样只读详情，不造经历。若选了不同人，地图现有金环跟随之 |
| `settlement` | `railView='civic'`，`civicFocusId=id` | 文明志聚焦报告滚到视野内（现有聚落选择函数），地图不强制跳 |
| `household` | 用 `field.householdId`/居住户找 `habitation.houses` 的 `householdId`，调 `selectHouse(house.id)` | `railView='habitation'`，`selectedHouseId=house.id`，地图现有金环；旧账中户已不存的，该名字显示为纯文本并说明“今已无户”，不能死链 |
| `field` | 切到耕地模式，镜头到该田格，选其仍现存的一位户（若有），打开人居 | 地图金色焦点框圈出该田；该户选中（无户也保留田的焦点，不假装有户） |

重要交互原则：**用户从史册点了人，即使当前正停在这个页面、或右栏已有同一个人，也绝不能因为没有变化而吃掉事件**。App 的 `selectPerson` 早退条件要改成“已在人物页且同 id 才可不动”；从史册进入时如 `railView` 不是 person 必须切。其余链接同理，一次点击至少改变右栏到正确目标并更新选中。

### 5.4 文明志里的裁断者

`CivicDossier.tsx` 里裁断者名字（现有约 609–621 行的 `authority.mediatorName`）从 `<strong>`/普通文本改成可点击按钮，传回调到 App 的选人函数。点击后右栏切到人物档案并 `selectedId=mediatorId`，焦点环跟随；无 `mediatorId` 的旧视图退回纯文本，不拼假 id。不是只在名字旁边再加一个相同文字的按钮，名字本身可操作且语义清楚（如 `aria-label="查看裁断者 某人的档案"`）。

## 六、耕地看得见

现况问题不是“田不存在”（当前存档 2524 块、全部有 claimedTick），而是田在默认远景里是一堆 0.08 高的小方块，绿底与绿苗、颜色相近，几乎糊在地形里；一放大又自动退出 terrain 模式，田层直接被藏掉。

### 6.1 新增「耕地」地图模式

`MapMode` 增 `'farmland'`，`MAP_MODE_LABELS` 对应「耕地」，切换条在地形/等高线/气象云图/人口分布旁。此模式：

- 底图仍显示地形明暗/海拔的低温暗化版本（不遮没河谷形状），人口/房舍人物点仍按现有规则显示或仅保留少量以免盖住田；优先保证田块是画面主角，天气层可以关闭或淡出。
- 显示**全部** `habitation.fields`（不按近景才显示），四态用更醒目、够区分的颜色：生长中偏亮黄绿/麦金、成熟亮金、收割后暖褐、撂荒/未耕灰紫（具体色以对比度实测为准）；不能再和底图绿地同一明度。加陆地边界/轻微抬升/描边，让每块田可辨。
- 图例固定列四态色标和名称；读取状态名由现有 `field.status` 映射，别自己发明新状态。
- 该模式下 `animate` 的 `if (isNear && mapModeRef.current !== 'terrain')` 自动退回必须**排除 farmland**；用户手动切换模式、重置视角仍按现有行为。`habitationGroup` 可见条件要从 `mapMode==='terrain'` 扩为 `mapMode==='terrain' || mapMode==='farmland'`，但只有耕地模式用高亮配色；其他模式该藏仍藏。
- 在当前世界（有 2524 块田）默认地形远景里，田地也要比现在一眼能看出：可在非耕地模式给田块加一层不抢地形的高亮/较明显的边沿或适度增加田块高度；不能靠把地图默认拉近、改模拟或伪造田块。人口模式仍隐藏田，别抢人口分布语义。
- 地图切换条在 1440 和 390 都不能溢出；模式按钮要有 `aria-pressed` 和可读名称。

### 6.2 地图定位请求

WorldView 接受新的请求型 prop（名字可定，语义如下）：

```ts
interface MapFocusRequest {
  nonce: number;                   // 每次点击新值，保证同目标再点也触发
  x: number; z: number;            // 概览格坐标
  kind?: 'person' | 'settlement' | 'household' | 'field';
  fieldId?: string;
  mapMode?: 'terrain' | 'farmland';
}
```

- 新 nonce 到来：把 `controls.target` 移到对应 x/z 的地表高度（按现有地形高度插值），相机移到其斜上方，距离约 `world.size * 0.18` 并夹在现有最小/最大距离内；不要动模拟。对应的地形/耕地模式按请求设置并**不被后续帧自动退回覆盖**。
- 焦点提示：field 请求时用一圈金色临时边框/光环圈住那格（只视觉，不改变田状态），household/person 仍用现有选中金环。用户离开该模式或选别人，环自然消失/跟随，不残留。
- 用户从全史点田：App 同步设 `selectedHouseId`（如户存在）并设置 focus 请求；若正在人口/气象模式，自动进耕地模式；若已经在该处再次点击，也要因 nonce 更新重新聚焦。
- 当用户按「重置视角」或点另一模式，不强行拉回旧焦点。相机控制的渲染循环不能因为这个 prop 每帧重建场景。

## 七、边界与非目标

- 不做 LLM 生成的历史文学、不新增编年“演化规则”、不把历史写入模拟世界造成反馈；本片是观察层。
- 不给旧快照补造记录；缺源就显示少，不因年份空缺崩。
- 不重写《文明志》的既有制度账本 UI，不删《世界进度》的阶段门槛；只共享/嵌入其成熟概览。
- 本轮不动师承/收徒（先前批准但顺延，另轮），不改结婚/生育/职业/工价等数值。
- 不新增数据库表或修改 SQLite schema；不引入外部依赖；不联网。

## 八、实施顺序（批准后才做）

1. 先在 `contracts.ts` 定类型＋写 `tests/chronicle.test.ts`（TDD）固定只读、年界、去重、搜索、分页、缺旧字段、旧事件窗口不影响全史。
2. 实现 `chronicle.ts`，确认所有现有测试及新增通过；再服务器路由和接口测试。
3. 做《文明史》组件：概要、全史、参数状态、加载/空/错、实体链接；接 App 新 railView 与修早退。
4. 给 `CivicDossier` 裁断者加真实选人按钮。
5. 地图：耕地模式＋显眼配色＋图例＋near 自动退回豁免＋地图焦点请求；田 ref 的定位与选户。
6. 分层验证：单测/类型检查/build/verify；1440＋390 Playwright 实际操作＋截图；查旧档、空年、最后/非法页、搜索无结果、同人再点；验证前后模拟快照/revision 除推进外无异常变更。
7. 版本统一 0.8.0（package/lock/SIM_VERSION/相关测试/README 与规格引用；以项目现行脚本为准），最后再提交/发布所需构建。若某项与此规格冲突，先停下来说明证据，不静默改口径。

## 九、验收清单

- [x] 新页签在 5 个页签中完整可见；《文明志》《世界进度》的对外职责不变；390 不溢出（实测 summary/history 页面宽度 390）。
- [x] `buildCivilizationChronicle` 纯只读；对同一状态多次调用得到相同 id/顺序；快照/ revisions 前后一致（`tests/chronicle.test.ts`）。
- [x] 当前 3984 tick 样本：全史里确有播种、收成、消费、借还、劳役、裁断、婚孕生死、聚落/分田等来源；记录数 115,310 远大于滚动 `events` 800 条，最老的 seed/harvest 仍在；不是 getOverview 的切片。
- [x] 双亲的同一出生、双方的同一伴侣只出现一次且两边 refs 都在；同一 tick 两个不同人的死亡不被误并；`settlement` 逐人抄本聚为聚落成立一条并带当事人引用；历史 `settled` 作为个人「安家落户」直录。
- [x] 第 1 年 tick8639/第 2 年 tick8640 分界正确；years 连续到当前；`sum(years.total)` 等于索引总数。
- [x] 分卷和 q 的筛选计数、total、totalPages 一致；越界夹页、非法 400；空结果无 NaN；每页只返回当前 60 条，页码表单可从第 1 页跳到第 25 页再回首页。
- [x] 概要数字直接来自现存数据；旧档缺的数据读为零/空态，不造记录。WorldProgress 的阶段/门槛/领跑/里程碑与旧版一致并新增引用与达成时刻。
- [x] 点击人名（活/死）→人物档案选中；聚落/裁断者→地图定位；人物里程碑中的户、田、借据/债劳→对应档案或地图；从文明志点裁断者→人物档案选中本人（阿谷实测）；点击同一人两次仍进入档案。
- [x] 点击田→耕地模式、镜头定位且金色焦点圈住该格，所属户在侧栏被选中；焦点请求只移相机/选中与高亮，不重建场景；耕地模式不被 near 退回地形。
- [x] 耕地模式在 1440/390 都可切，四态图例/色块可辨，田数非零；压暗底图、抬高田埂、高对比色和十字标记，近景/点击后清晰可辨。切天气/人口/等高线仍遵守各自隐藏规则。
- [x] 加载/网络错/空年/无搜索结果/旧档缺字段有可读 UI，旧请求以序号丢弃晚到响应；按钮/输入框均为原生可聚焦控件，无禁用键盘陷阱；浏览器控制台无 error。
- [x] `npm test`（45 个文件 488 项）、typecheck、build、verify:civic、1440/390 Playwright 与截图均通过；版本 0.8.0 与文档同步。
