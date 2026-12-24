# 河谷文明进程第一轮 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 让 5,000 人的河谷从采集定居继续长出田、粮仓、借粮、逾期劳役与公仓征收，并在观察台只读显示由证据得出的 S0–S4 阶段。

**架构：** 保留现有 `WorldSimulation` 的人物生理/采集/定居；新增独立 `src/core/civ.ts`，持有家户、田、债据、劳役、裁断者、公仓与账本，由 `WorldSimulation.step()` 日结/时结调用。所有转移走账本；所有阶段由 `deriveCivicStage()` 的纯函数从状态推导。前端在右栏加「文明志」视图读取新只读 API。

**技术栈：** TypeScript、Vitest、Node HTTP、React 19、Three.js。

**规格：** `docs/superpowers/specs/2026-12-24-civilization-stage-slice-design.md`。

## 全局约束

- 新世界默认 512×512；旧快照（version 1）必须仍能载入且不损坏；新快照 version 2。
- 不写 `stage = ...` 推进按钮；阶段是观察结果。新 API 只有 GET。
- 同一 seed 必须逐 hash 可复现；`R(...)` 是唯一随机来源（civ 的确定排序占位，不能依赖遍历时随机的 Map 次序）。
- 所有账本转移用 `transfer` 守卫不得负数；允许的公有账户名形如 `public:ST0001`；家户账户用 `householdId`。
- 不修改原有数据/文档集中的过去轮次。
- 每任务先写失败测试、再实现、再跑测试与 typecheck；每个任务单独 commit（若时间不够在同一次运行内完成也保留过测试输出）。

---

### 任务 1：文明状态契约 + 账本 + 阶段判定

**文件：**
- 创建：`src/core/civ.ts`
- 修改：`src/core/contracts.ts`
- 测试：`tests/civ.test.ts`

- [ ] 在 `contracts.ts` 增加 `CivicStageId='S0'|'S1'|'S2'|'S3'|'S4'`、`CivicEvidence { key, label, met, detail }`、`CivicStageReport { stage,label,evidence[] }`、`CivicSummary`、`CivicApproval/Global`、`CivicSettlementDetail`、`CivicLedgerView` 等只读类型，并让 `Overview.civic` 必填。
- [ ] 写 `tests/civ.test.ts`：`transfer(state,'A','B',3,'loan')` 后余额正确且追加一行；余额不足抛错且不追加；`stageReport` 空状态为 S0；满足播种+收成 → S1；余粮≥5 → S2；在役 bond 且已供役 → S3；再有裁断者+公仓>0 → S4；只有公仓没有债劳时不得越过 S3。
- [ ] 在 `civ.ts` 定义 `HOUSEHOLD_SURPLUS=5`、`FIELD_GROW_TICKS=720`、`LOAN_AMOUNT=3`、`LOAN_TERM_TICKS=48`、`BOND_HOURS=120`、`TITHE_RATE=0.10`、`FieldState` 等；实现 `ledgerBalances`、`stageForSettlement`。
- [ ] 跑 `npm test -- tests/civ.test.ts` 通过；`npm run typecheck`。
- [ ] Commit：`feat: define civic ledger and evidence-based stage model`

### 任务 2：家户、田与收成

**文件：**
- 继续修改：`src/core/civ.ts`
- 修改：`src/core/simulation.ts`、`src/core/population.ts`、`src/core/contracts.ts`
- 测试：`tests/civ.test.ts`、`tests/simulation.test.ts`

- [ ] `Person` 加 `householdId: string | null`、`bondId: string | null`（旧快照缺省当 null）。
- [ ] 在 `civ.ts` 写 `syncHouseholds(state, simTick, people)`：只让已定居且属于聚落、或与这些人是伴侣的成年人成户；每户 `headId` 最早定居者；新户 `granary=0`、`foundedTick`。
- [ ] 写 `tickCiv(state, sim)` 的日结入口：对每户首次发放田（距离聚落中心 ≤5、非水、未占用），成熟收获；`simulateCivicHour(state, sim, T)` 每4小时由一个成年人尝试播种/照料/收获。
- [ ] 在 `WorldSimulation`：
  - 构造时创建 `this.civ = createCivilization(seed)`；
  - `act()` 中调用文明小时逻辑；
  - `dawn()` 中调用文明日结；
  - `getOverview()` 填 `civic: this.getCivicOverview()`；
  - 有粮的家户优先：`tryFeed` 若自己无粮且户仓≥1，该户仓→个人，吃饭。 
  - 保留既有采集、怀孕（暂不做出生）和阶段无关逻辑。
- [ ] 测试：`tests/civ.test.ts` 用 100 人小世界验证播种扣1、成熟收成入家户仓、未成熟不能收、收获后余粮事实、个人不再直接花家户粮（消费由户仓支付）。
- [ ] 测试旧 42 项全通过；若默认值/新增字段导致更新测试，必须明示新增断言。
- [ ] Commit：`feat: grow household fields and granaries on settled land`

### 任务 3：借粮 → 逾期 → 裁断者 → 限时债劳 → 公仓征收

**文件：**
- 继续修改：`src/core/civ.ts`
- 修改：`src/core/simulation.ts`
- 测试：`tests/civ.test.ts`、`tests/api.test.ts`

- [ ] 写 `processDailyEconomy(state, simTick, people, settlements)`：同日序、同聚落；缺粮户 `granary<1`、有清醒成年人、无在役债劳、无开放债；富户粮仓 ≥8、不同户：借 3 份（富户仓-3，缺粮户仓+3，记 loan），产生 dueTick=T+48 的 debt。
- [ ] 到期结算：能还 3 → 户仓-3，还给债权户，debt `repaid`；不能还 → debt `defaulted`，选债务人户未在役成年人（最大年龄→id）建 bond: remainingHours=120, reason=债据ID，status bond，person.bondId。第一笔逾期时若此聚落无 authority，选择户主中年龄最大者为裁断者 `{settlementId, mediatorId, sinceTick}` 并发一条 `authority` 事件。
- [ ] 有裁断者的聚落每次收获：扣 `floor(收成*0.10)` 至少1（收成≥4时）入 `public:<settlementId>`，ledger `tithe`。每收到公仓的账本记 settlementId。
- [ ] 有在役 bond 时，每个工作时段（每 4h）：`remainingHours-=4`，从无到有记 `bond_labor`；债权人户仓 +1（同额记 `reward` 从对方劳动产出/系统收益，需账本守恒：把 reward 记成来源是债务人家户仓会负；改用`from:'labour:<bondId>', to:creditorHousehold` 的虚拟产出账户，不参与守恒的 household total，或直接定义 bond 工时账作为非负来源，文档说明）。工时归零：bond endedTick，person.bondId=null，debt 保持 defaulted，写一条 `released` 事件。
- [ ] 阶段判定 S3 需 `bond.rewardedHours>0` 且存在仍自由成年户员；S4 需 S3 + authority + public>0。
- [ ] 测试：借粮守恒、到期偿还、到期违约→bond、工时循环后自由、债劳产出进入债权人仓、公仓 tithe 金额、S4 不提前。必须能通过固定 seed 在 ≤ 6 模拟年发现到 S4 的 seed（用脚本 `scripts/find-civ-seed.ts` 搜索，写入测试常量）。
- [ ] Commit：`feat: add debt bondage, mediation and public granary levy`

### 任务 4：快照 v2、512 默认、旧档迁移

**文件：**
- 修改：`src/core/simulation.ts`、`src/core/contracts.ts`、`src/server/index.ts`、`src/server/archive.ts`
- 测试：`tests/simulation.test.ts`、`tests/archive.test.ts`

- [ ] `SIM_VERSION='0.2.0'`；`SimSnapshot.version=2`，新增 `civic`、`personSeq` 等。`fromSnapshot` 接受 v1/v2；缺 civic 则 `createCivilization(seed)` 并把 person.householdId/bondId null。
- [ ] `WorldApplication` 默认 `worldSize ?? 512`；`WorldSimulation` 构造默认仍可按选项（默认 512）。
- [ ] 改任何存档读取不丢旧世界；`tests/archive.test.ts` 加一条手工构造 v1 小快照载入后 tick/hash 可继续的测试。
- [ ] `npm test` 全通过（旧测试保留）、`npm run typecheck`。
- [ ] Commit：`feat: version civic state in snapshots and keep v1 saves readable`

### 任务 5：只读文明 API

**文件：**
- 修改：`src/server/index.ts`
- 修改：`web/api.ts`
- 测试：`tests/api.test.ts`

- [ ] `getOverview()` 已带 `civic`（任务2）；`GET /api/civic` 返回 `{ ok:true, ...overviewCivic, settlements:CivicSettlementSummary[] }`。
- [ ] `GET /api/civic/:id` id 校验 `^ST\d{4}$`，不存在 404；返回 `CivicSettlementDetail`：`stage, evidence, households(top by granary 最多8), fields count, debts, bonds, authority, publicGranary, recentLedger(last 30 reversed)`。
- [ ] 新接口只支持 GET；POST 掉到 404（与现有 unsupported 风格一致）或405，测试明确。
- [ ] `web/api.ts` 增加 `civic()`、`civicDetail(id)` 与类型；不改现有 health/state/step。
- [ ] 测试：API 初始 civic S0/无 household；手动推进到有田后 GET 详情有 household/field；bad id 400、不存在 404；没有写接口。
- [ ] Commit：`feat: expose civic stages, evidence and ledger over read-only API`

### 任务 6：观察台文明志

**文件：**
- 修改：`web/App.tsx`、`web/styles.css`
- 新建（如需要）：`web/CivicDossier.tsx`
- 测试：浏览器脚本 + `tests/api.test.ts`，不新增依赖
- 参考：现有右栏 `PersonDossier` 的开关/tab 样式、§视觉变量。

- [ ] 在 App 增 `railView: 'person'|'civic'`；右栏顶部两个按钮；「文明志」激活时读取 `api.civic()`（或复用 `state.civic`），聚落列表每行增加「文明志」小按钮，点击选中聚落打开其 detail。
- [ ] CivicDossier 显示：阶段徽章 S0–S4（中文短名）、横向阶段条（S0..S4，当前之前的可标已过，不得允许点击推进）、每阶段证据卡（满足/未满足，等宽数字）；摘要：户数/有田户/余粮户/最高户仓/在役债劳/裁断者/公仓；选中的聚落详情：房屋排行 top5，最近账本（时间/从→到/份数/缘由）；事件可只显示标题。
- [ ] 样式复用 `--ink`/`--gold`/`--sage`/`--rose`、`.panel`、`.eyebrow`、`.badge`；在 1440×900 下无横向溢出，右栏可滚动；不遮挡顶部时间与控制；按钮 aria-label。
- [ ] 用 dev server + Playwright 验证文明志 tab、S0 阶段、切回人物后旧 tab 不重置的回归、1440×900 截图；控制台无 error。
- [ ] Commit：`feat: add evidence-led civilization dossier to the observatory`

### 任务 7：验收、脚本、文档

**文件：**
- 新建：`scripts/verify-civic-seed.ts`（固定 seed 运行并打印从 S0→S4 的首次到达 tick/存在证据）
- 修改：`README.md`、`docs/discussions/README.md`、新 `docs/discussions/round-35-civic-slice-implementation.md`

- [ ] `scripts/verify-civic-seed.ts` 固定 seed，默认人5000/512/8，可 `--ticks=...`，打印 stages reached、households、fields harvested、loans/repaid/defaults、bonded、treasury、elapsedMs，并以 exit code 1 如果没到 S4（用于验收）。
- [ ] 新建世界（seed 20261224?）跑一遍至 S4；若失败，按 systematic-debugging 先找机制缺口，不得改阈值硬推。
- [ ] `npm test`、`npm run typecheck`、`npm run build`；如果 dev server 正在跑，重启它并验证新页面。
- [ ] 写本轮文档（做了什么、没做什么、演示seed与结果），保持第34轮原文不改。
- [ ] 最终 review diff（spawn 审查子代理或亲自用 `git diff --stat` + 单元测试），commit：`docs: record civilization slice implementation and verification`。

## 子代理分工（若使用）

1. `civ-core`：任务 1–3 的状态机与测试（需读本计划全文、spec、现有 `contracts.ts`/`simulation.ts`）。
2. `civ-server-ui`：等 core 的导出类型稳定后再做任务 5–6；只改 server/web 与 tests/api。
3. `civ-verifier`：独立读实现并跑验收，找「阶段不是证据」「账本不守恒」「旧测试静默改变」问题。

控制者负责集成、跑全套验证、解决冲突和最终文档。
