# 第三阶段「此刻、伤痛与史册、世系图」实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 把第三阶段三片规格落成只读、可测试、可浏览的观察界面，并在实现后完成全量验收、文档与提交。

**架构：** 核心观测全部是新纯函数或纯读辅助，不消耗 RNG、不改伤害和结算顺序；模拟只增加可选的 `Person.afflictions` 与 `CivicField.claimedTick` 记录。UI 继续使用现有 `App` 右栏页签模型，第三片新增独立布局模块，不引入图库。

**技术栈：** TypeScript、React、Vite、vitest、node:sqlite；浏览器验收用本机 Chromium/Playwright 驱动 5173。

**规格：** `docs/superpowers/specs/2026-12-26-third-phase-living-observation-design.md`（commit `a7cb924`，用户已批准）。

**执行方式：** 用户已通过规格并授权继续；本次采用 **内联执行（executing-plans）**，先完成第一片并验证，再第二片、第三片。

---

## 文件结构与职责

| 文件 | 职责 |
|---|---|
| `src/core/present.ts`（新） | `buildPersonNowView`、`buildPersonTags` 等只读投影，不推进模拟 |
| `src/core/contracts.ts` | 可选的 now/affliction/tag/field 字段；旧快照可缺 |
| `src/core/simulation.ts` | 在真实健康损失后记伤痛；`getPersonDetail` 接 `now` |
| `src/core/civ.ts` | 申请田块时写入真实 `claimedTick` |
| `src/core/life.ts` | 史册补入伤痛、开垦、开局伴侣转记；来源标签 |
| `src/core/lineageLayout.ts`（新） | 把 `LifeLineageView` 排为五列布局，纯函数、节点不重、空态不造人 |
| `web/PersonNowDossier.tsx`（新） | 此刻页签（随身、家户共用、气候、身体状况、词条） |
| `web/LineageTree.tsx`（新） | 可折叠世系树，SVG 连线 + 可访问按钮节点 |
| `web/LifeDossier.tsx` | 显示伤痛史与转记，接入树与布局 |
| `web/App.tsx` | `DossierTab` 增加 `'now'`，第五个页签，切换人物时保持页签 |
| `web/styles.css` | 此刻、词条、伤痛、树、390 横向滚动和内边距 |
| `tests/present.test.ts`、`tests/affliction.test.ts`、`tests/lineageLayout.test.ts`（新） | 对应纯逻辑与模拟不变量测试 |
| `docs/discussions/round-51-third-phase-implementation.md`（新） | 实现记录、验收命令、真实数字、截图清单 |

---

### 任务 1：此刻纯读取与类型

**文件：** 创建 `src/core/present.ts`、`tests/present.test.ts`；修改 `src/core/contracts.ts`、`src/core/simulation.ts:1019-1100`。

- [ ] **步骤 1：写失败测试** `tests/present.test.ts`：`buildPersonNowView(sim, person)` 返回气候、坐标、个人（`carryingFood`、蓑衣）、户仓/四材/田块、satiety 等；对旧快照 `typeof p.afflictions === 'undefined'` 不崩；`toSnapshot()` 先记 `civ.tick` 与 `civ.people` 不变，证明只读；已故 `alive=false` 不返回可误读的存活体征（字段 `vitals: null`）。
- [ ] **步骤 2：运行验证失败** `npx vitest run tests/present.test.ts`，预期 `Failed to resolve import "../src/core/present.js"`。
- [ ] **步骤 3：实现最小投影**：
  ```ts
  export interface PersonNowView {
    tick: number; alive: boolean;
    cell: { index: number; x: number; z: number };
    biome: string | null; climate: ClimateFieldsLike;
    vitals: { satiety: number; thirst: number; health: number } | null;
    personal: { carryingFood: number; outfit: { item: string; condition: number; protection: number } | null };
    household: { id: string; headName: string; isHead: boolean; granary: number; members: number; materials: {id: string; label: string; amount: number}[]; fields: { id: string; cell: number; statusLabel: string; grainProduced: number }[] } | null;
    shelter: { label: string } | null;
  }
  export function buildPersonNowView(sim: WorldSimulation, person: Person): PersonNowView;
  ```
  在 `PersonDetail` 增加 `now?: PersonNowView`；`getPersonDetail` 末尾加 `now: buildPersonNowView(this, p)`。`present.ts` 仅读 `sim.world`、`sim.weather`、`sim.civ`，不调用 `advance`/`step`，不改任何对象。
- [ ] **步骤 4：通过并提交** `npx vitest run tests/present.test.ts tests/life.test.ts`、`npm run typecheck`，提交 `feat: project a person's present from live state`。

### 任务 2：此刻页签

**文件：** 创建 `web/PersonNowDossier.tsx`；修改 `web/App.tsx`（导入、`DossierTab`、`PersonDossier` 页签与内容）、`web/styles.css`。

- [ ] **步骤 1：组件** `export function PersonNowDossier({ now }: { now: PersonNowView | undefined })`：`now` 缺失时显示「这份档案来自没有此刻投影的旧版快照」；有内容时依次显示当前格/群系/气温/降水/风、三项体征与每小时风险、个人随身、家户共用（明确标注「户仓与四材记在家户名下，不是个人背包」）、田块、屋舍；已故只显示地点/户属与「已故，不再记录存活体征」。所有数字用现有格式化；无数据用 `—`。
- [ ] **步骤 2：接页签** `DossierTab = 'traits' | 'skills' | 'timeline' | 'life' | 'now'`；在生活史页签后加「此刻」（可选显示 `· 活` 不必要）；`tab === 'now'` 渲染 `<PersonNowDossier now={detail.now} />`；`preserveTabFor` 对 thru now 保持。
- [ ] **步骤 3：样式与验证** 新建 `.now-pane` 网格在 390 改单列，继承 dossier 内边距；运行 `npm run typecheck`、`npm run build`、`npx vitest run tests/present.test.ts`。浏览器打开 5173：点「此刻」，确认页签高亮、随身/家户/气候可见；1440 与 390 截图无横向溢出；切人后保持「此刻」。
- [ ] **步骤 4：Commit** `feat: add person now dossier tab`。

### 任务 3：伤痛记录只记现有三类健康损失

**文件：** 修改 `src/core/contracts.ts`（`AfflictionKind`、`AfflictionRecord`、`Person.afflictions?`）、`src/core/simulation.ts:284-311`；创建 `tests/affliction.test.ts`。

- [ ] **步骤 1：失败测试** `tests/affliction.test.ts`：用 `climate-simulation.test.ts` 的单成人/孤立户 fixture，分别制造 `satiety=7, thirst=100, health=90, T=1`（饥饿 −0.42）、`thirst=7, satiety=100`（干渴 −0.5）、寒冷（`temperatureC=-10` 等得到 coldLoss>0）三类；断言 `p.afflictions` 有对应 `kind`，`startedTick === T`、`lastDamagedTick === T`、`hours===1`、`totalLoss` ≈ 该小时损失、`minHealth` ≤ 当小时末 health。再让健康恢复并跑 12 个无伤 tick，断言 `endedTick === lastDamagedTick + 12`；再次受伤时钟同人同类出现新条。多类同 tick 各一条。伤害/死亡/RNG 与基准完全一致。
- [ ] **步骤 2：运行失败** `npx vitest run tests/affliction.test.ts`（字段不存在/断言失败）。
- [ ] **步骤 3：实现** 类型：
  ```ts
  export type AfflictionKind = 'cold' | 'hunger' | 'thirst';
  export interface AfflictionRecord { id: string; kind: AfflictionKind; startedTick: number; lastDamagedTick: number; endedTick: number | null; hours: number; totalLoss: number; minHealth: number; }
  ```
  在 `stepPerson` 原顺序计算：记录 `healthBefore = p.health`；饥饿 `loss=0.42` 若 `satiety<=8`，干渴 `loss=0.5` 若 `thirst<=8`，寒冷 `loss=coldLoss` 若 `coldLoss>0`。每次实际扣血后调用 `recordAffliction(p, kind, T, loss, p.health)`：同人同 kind 若存在 `endedTick===null` 且 `lastDamagedTick === T-1` 则累加，否则新建（`id = ${p.id}:${kind}:${T}`，`hours:1,totalLoss:loss,minHealth:p.health`，`lastDamagedTick=T`）。`stepPerson` 结束（未死）调用 `closeGaps(p, T)`：对 opened 且 `lastDamagedTick < T-12` 设 `endedTick=lastDamagedTick+12`。死亡在 `kill` 前对 opened 设 `endedTick=T`。只记录数值；旧存档无 afflictions 则下次受伤惰性创建。
- [ ] **步骤 4：全量相关测试 + commit** `npx vitest run tests/affliction.test.ts tests/climate-simulation.test.ts tests/climate.test.ts tests/simulation.test.ts`；提交 `feat: record real exposure episodes`.

### 任务 4：伤痛/词条的只读视图与史册补记

**文件：** 修改 `src/core/contracts.ts`（`PersonAfflictionView`、`PersonTagView`、`PersonDetail.afflictions?`、`LifeChronicleSource` 加 `affliction|partner`、`LifeChronicleEntry.title` 不变）、`src/core/present.ts`（`afflictionViews`/`buildPersonTags`）、`src/core/simulation.ts`（detail 填 `afflictions`、`tags`）、`src/core/civ.ts`（`CivicField.claimedTick?`、`claimField` 写 `sim.tick`）、`src/core/life.ts`；扩展 `tests/present.test.ts`、`tests/affliction.test.ts`、`tests/life.test.ts`。

- [ ] **步骤 1：失败测试** `present.test.ts`：旧 person 无 afflictions → `[]`；带 active+ended → 视图按发生顺序并含中文 `kindLabel`、`severity`（minHealth≥50 `'轻'`、20..49 `'中'`、<20 `'重'`）、`ongoing`、`timeLabel`。词条 `buildPersonTags(sim,p)` 最多3条且固定顺序：在役债劳→受寒→satiety≤8→thirst≤8→health<50→披蓑衣；家户：户主→有田→负债；长期：最高 attr≥15→最高技能阈值（用实际技能等级阈值，不编造）。纯读 snapshot 前后 JSON 相等。`life.test.ts`：构造 `p.afflictions` 后 `buildPersonLifeView` 有 source `'affliction'` 条目；真跑 `syncHouseholds` 开田有 `field_claimed` 条目且 tick ≤ sownTick（由 field.claimedTick）；有 partner 的开局人物有一条 `partner` derived「开局已有伴侣」，不重复、不新增运行时婚配；无记录时不造条目。
- [ ] **步骤 2：实现** `src/core/present.ts` 导出 `buildPersonAfflictionViews(p)` 与 `buildPersonTags(sim,p)`；`getPersonDetail` 填 `afflictions: buildPersonAfflictionViews(p)`, `tags: buildPersonTags(this,p)`；`claimField` 返回对象加 `claimedTick: sim.tick`（`CivicField` 可选为了旧档）；`life.ts` 为每条 affliction 增加 `kind:'affliction'`、`source:'affliction'`、title `受寒/饥饿/干渴所伤`、text 带起止/小时/累计损耗/最低健康（recorded）；为每个 `claimedTick !== undefined` 的家户田加 field 条目（在 sown 前按 tick 排序自然出现）；为每位 partner relation（仅直接关系）加一份 `source:'partner'` derived tick0 条目。`LifeDossier.tsx` `SOURCE_LABELS` 加 `affliction:'伤痛录', partner:'伴侣簿'`。
- [ ] **步骤 3：验证并提交** `npx vitest run tests/present.test.ts tests/affliction.test.ts tests/life.test.ts tests/civ.test.ts tests/civ-climate.test.ts`；`npm run typecheck`；提交 `feat: expose afflictions and tags from real records`。若同种子比较：只允许新增可选项/派生条目变化，既有字段、people 顺序、RNG 消耗一致。

### 任务 5：伤痛、词条与史册界面

**文件：** 修改 `web/PersonNowDossier.tsx`、`web/LifeDossier.tsx`、`web/styles.css`。

- [ ] **步骤 1：UI** 此刻页签加「观察词条」chips（来自 `detail.tags`，每枚 `title` 解释来源；空数组显示「没有足够记录生出词条」）；加「伤痛录」section 展示 `detail.afflictions`（kindLabel、轻/中/重、持续小时、累计损耗、进行中/已结束，时间用 `formatTick`；空态「还没有记下由受寒、饥饿或干渴造成的伤痛」）。旧快照字段缺省渲染空态不崩。生活史新增来源配色/标签（`source-affliction` 等）已在上任务补 SOURCE_LABELS。
- [ ] **步骤 2：验证** `npm run typecheck && npm run build`；通过 API 或浏览器在 T+168/更长时间看带伤者/长史册有伤痛与词条，旧人物无数据时有空态；1440/390 无溢出，控制台无错。截图存 `.superpowers/sdd/`（或证据目录）。
- [ ] **步骤 3：Commit** `feat: show afflictions and observer tags in dossiers`。

### 任务 6：世系布局纯函数

**文件：** 创建 `src/core/lineageLayout.ts`、`tests/lineageLayout.test.ts`；修改 `web/LifeDossier.tsx` 或新增 `web/LineageTree.tsx`。

- [ ] **步骤 1：失败测试** 五列固定顺序 `-2,-1,0,1,2`，所有节点恰好一次，focus 在 0 列并排首位；列内按现有 nodes 顺序稳定；空/孤人布局只有 0 列且无伪造边；`edges` 仅保留两端都在 nodes 的边，parent 归 parent 槽、partner 归 partner 槽，重复边去重；节点超宽时不截断数据只返回布局列，UI 横滚。
- [ ] **步骤 2：实现** `export interface LineageColumn { generation: number; label: string; nodes: LifeLineageNode[] }`、`export function buildLineageLayout(lineage: LifeLineageView, visibleGenerations?: number[]): { columns: LineageColumn[]; edges: LifeLineageEdge[] }`。常量 `LINEAGE_GENERATIONS=[-2,-1,0,1,2]`、标签 `祖辈/父辈/同辈/子女辈/孙辈`；排序不改变节点相对顺序，focus 在 generation 0 最前（其余按 nodes 原序）。
- [ ] **步骤 3：测试并提交** `npx vitest run tests/lineageLayout.test.ts`；提交 `feat: lay out lineage as five generation columns`。

### 任务 7：可折叠世系树与接入生活史

**文件：** 创建 `web/LineageTree.tsx`；修改 `web/LifeDossier.tsx`、`web/App.tsx`（仅当要传 props）、`web/styles.css`。

- [ ] **步骤 1：组件** `export function LineageTree({ lineage, onSelectPerson }: { lineage: LifeLineageView; onSelectPerson: (id: string)=>void })`：`<details>` 默认展开或使用 button `aria-expanded` 折叠；五列横向排列；每列标题为 `第几代/祖辈…` 及人数；节点短名（`node.name.split('（')[0]`）+ 关系 + 约年龄 + 已故 + sex 标记；focus 节点 `aria-current="true"` disabled；不同人物用 title 全名；点击非 focus 调 `onSelectPerson`。SVG `aria-hidden` 覆盖节点绝对布局画 parent 实线、partner 虚线（用 refs/offset 或固定卡片尺寸）；不画不存在的边。无孩子/祖辈的列显示「无记录」；`lineage.nodes.length <=1` 显示「只有本人，尚无世系可画」。折叠不影响名单（生活史原「世系在册的人」保留）。
- [ ] **步骤 2：样式** `.lineage-tree-scroll { overflow-x: auto; max-width:100% }` 只在树容器横滚，页面不横溢；卡片宽 78–96px，390 可滚；按钮有可见 focus；`prefers-reduced-motion` 无动画。
- [ ] **步骤 3：验证** `npm run typecheck && npm run build`；`npx vitest run tests/lineageLayout.test.ts tests/life.test.ts`；浏览器点开「生活史」→ 展开/折叠树 → 点一个亲属 → 聚焦新人物且仍停留生活史；点回本人不出错；390 树可横滚、页面 `scrollWidth <= clientWidth`；给截图。commit `feat: add interactive five-generation lineage tree`。

### 任务 8：全量验收、文档与交付

**文件：** 新建 `docs/discussions/round-51-third-phase-implementation.md`；更新 `docs/discussions/README.md`；必要时 `README.md` 版本/功能说明。

- [ ] **步骤 1：全量验证** `npm test`（全部测试通过，记录文件/用例数）、`npm run typecheck`、`npm run build`、`npm run verify:civic`；为不变量保存同种子快照/核心 JSON 差异证据（如做对比）；`git diff --check`。
- [ ] **步骤 2：浏览器验收** 起 dev（5173 与 8788），1440 和 390 截图：此刻页签、伤痛/词条、折叠世系树、切人后保持、已故/旧快照空态；读取 console 无 error；核对无横向溢出。可写一个临时 Playwright 脚本在 `.superpowers/sdd/`（不入库），不要修改被忽略外的东西。
- [ ] **步骤 3：文档** Round 51 记录：用户三片批准与内联执行、每个 commit、实际测试数、真实数据示例（具体人物 id/取值）、已知限制（不新增伤病因果、不编成婚/诉讼、旧档缺可选字段）、未做项若严格按规格；更新 README 索引。不夸大「实时物品栏」——只显示真实随身与家户共用记录。
- [ ] **步骤 4：最终提交与状态** `git add` 相关文件，提交 `docs: record third phase verification`；确认 `git status --short` clean；向用户简要报告实现了什么、测试/截图证据、commit 与仍待注意的边界。

---

## 自检记录

- 规格章节：范围/通用约束/此刻/伤痛词条史册/世系图/纪律 → 任务 1–2、3–5、6–7、8 全覆盖。
- 占位符：无 TBD/TODO；每个代码步骤给出确定接口/文件/命令。
- 类型一致性：`PersonNowView`、`AfflictionRecord`、`PersonAfflictionView`、`PersonTagView`、`LineageColumn`、`LineageTreeProps` 在任务 1/3/4/6/7 命名一致；`LifeChronicleSource` 的两个新键与 `SOURCE_LABELS` 一致。
