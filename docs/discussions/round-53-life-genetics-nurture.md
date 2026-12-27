# 第 53 轮：第五阶段「遗传、婚育与照护」

- 日期：2026-12-26 提出，2026-12-27 完成验收
- 状态：已实现并通过验收。按用户「把这些都做上」直接落代码，没有单独的规格与实施计划文档。
- 边界：把上一轮列出的遗传、婚育与照护缺口补成可推演、可存档、可观察的规则；不是完整医学遗传学，也不是婚姻制度或童年生活模拟。`SIM_VERSION` 保持 `0.7.0`，`package.json` 保持 `0.5.0`。

## 用户原话

> 边界 没有显式基因位点，遗传病，不孕和多胎、婚礼仪式、育儿、母婴死亡规则，把这些都做上

> 继续

> 继续

> 继续

## 实现内容

### 显式基因位点与遗传

- 新增 `src/core/genetics.ts`（纯函数，不持有状态、不调用 `Math.random`）。7 个常染色体位点，每个位点两份 0/1 等位，按位点顺序平铺为长度 14 的 `Person.genome`：
  - `cold` 寒脉症、`blood` 虚血症、`breath` 喘促症是隐性遗传病：杂合携带不发病，纯合才生效。寒脉症使受寒损血 ×1.8；虚血症使自然回血 ×0.25；喘促症使耗粮 ×1.12、耗水 ×1.08。
  - `hardy` 耐寒、`thrift` 省耗、`fecund` 多育、`twin` 双生是加性数量性状：每份变异等位分别使受寒损血 ×0.92、耗粮和耗水 ×0.97、受孕概率 ×1.10、多胎加成 +0.018。
- 初始人口按位点建群变异率 `[0.04, 0.035, 0.03, 0.32, 0.25, 0.3, 0.14]` 生成 `founderGenome`（随机域名 `genome`）。孩子出生时 `childGenome` 每个位点从母亲、父亲各抽一个等位，每个等位再以 0.002 概率发生新生突变；缺父亲或父母缺基因组时该侧按建群基线补，不抛错。
- `geneticModifiers` 汇总六项效应：`coldLossMultiplier`、`foodLossMultiplier`、`thirstLossMultiplier`、`recoveryMultiplier`、`conceptionMultiplier`、`multipleBirthBonus`。它们在 `stepPerson` 的耗粮、耗水、受寒和回血，以及 `buildPersonNowView` / 观察词条的受寒损耗和 `attemptConceptions` 的受孕门槛中生效。
- 旧档或旧人物没有合法 `genome` 时，`ensureGenetics` 以 `world-sim:genome:<id>` 的 SHA-256 作种子确定性地补一份建群基因组，并补 `pregnancy: null`、`infertility: null`、`wedding: null`；不入 RNG 流，不改变别人。

### 先天与产后不孕

- `Person.infertility: { sinceTick, cause: '先天' | '产后' } | null`。先天概率随生育力降低而升，随 `fecund` / `twin` 等位略降，夹在 0.012–0.16；初始人口与每个新生儿各掷一次。先天记录 `sinceTick` 为该人的 `birthTick`，初始人口为负值。
- 受孕判定检查夫妻双方：任一方有 `infertility` 就不再受孕。产后概率随低体质与多胎升高，夹在 0–0.1；只在母亲挺过分娩并存活后判定。
- 读模型 `PersonGeneticsView.infertility` 与「家与新生」的不孕行共用同一个 `formatInfertilitySince`：非负用 `formatTick`，负 tick 显示「开局前约 … 年」。修复了初始人口先天不孕者在浏览器取详情时把负 tick 交给 `formatTick` 导致 500 的问题（`tests/genetics.test.ts` 与 `tests/simulation.test.ts` 各有回归）。

### 单胎、双胎、三胎

- 受孕成功时用 `rollFetalCount` 只掷一次胎数：基础 0.012，双生等位每份 +0.018，20–38 岁 +0.004，高生育力 +0.0015/点，上限 0.25。命中后另掷 0.06 决定三胎，否则双胎；单胎不写 `fetalCount`，多胎才写进 `PregnancyRecord.fetalCount` 与妊娠史册。
- 到期由 `deliverDueBirths` 连续生 2/3 个孩子：连续 P 编号、同一 `multipleBirth.groupId`、各自 `count` 与 `index`；每个孩子各自走继承属性/情绪、基因组、亲子关系、家户落籍与出生史册。分娩按妊娠胎数计，不重复触发；每次出生都把 `lifecycle.births` 加一，`multipleBirths` 统计按 `groupId` 去重。

### 婚礼

- 每对通过婚配的新人写一场 `Person.wedding = { tick, witnesses, feastGrain, spouseId }`：见证者 2–6 人由 `rng.unit('mate', …, 'witnesses')` 决定；若主动方有家户且户仓 ≥1，扣 1 份做喜粮，记 `feastGrain: 1`，否则 0、无粮也成礼，不凭空加粮。只办一次，不再新增婚配事件类型。
- 「家与新生」显示「婚礼」行：已举行、时刻、见证人数与喜粮份数；缺省历史显示空态，不替旧人补婚礼。

### 育儿、难产、幼殇

- 新增 `src/core/nurture.ts`。未满 6 岁的孩子按「活着母亲 → 活着父亲 → 最年长的成年活着兄姐 → 同户成年户主 → 无」现算照护人，不落盘、不依赖缓存；成年人不算需要照护。
- 无人照护的 6 岁以下孩子每小时额外损血 0.35，并记 `AfflictionKind: 'neglect'`（史册标题「无人照护所伤」、此刻词条「无人照护」），无数据不编。三名死者/缺父缺母/孤儿都可落入这条。
- 分娩后对每位母亲掷一次难产风险：基础 0.0035，低体质/低生育力/高龄递增，双胎 +0.008、三胎及以上 +0.02，夹在 0.001–0.25。命中即 `kill(…, '难产')`，自写死因与史册文字「母亲在分娩时难产离世，留下了刚出生的孩子。」
- 未满 1 周岁的婴儿在每个黎明掷一次夭折风险：基础 0.00045/日，双胎 +0.0004、三胎 +0.0009、无人照护 +0.01、健康 <60 +0.003；命中 `kill(…, '幼殇')`，史册文字「孩子没能度过幼年，在襁褓中夭折。」
- 未到预产母亲死亡仍清掉 `pregnancy`，不会幽灵生产；出生后先记所有孩子再处理母亲风险，孩子不因母亲难产而撤销出生。

### 存档、统计与观察台

- 持久字段都是可选追加：`Person.genome?`、`wedding?`、`infertility?`、`multipleBirth?`、`PregnancyRecord.fetalCount?`。旧快照由 `ensureGenetics` 补种/归一，旧 API 字段缺省仍能读；`state hash` 因此与第五阶段前不同。
- `Overview.stats` 新增可选 `weddings`（已举行婚礼数，沿用 `lifecycle.marriages`）、`maternalDeaths`（死因为「难产」）、`infantDeaths`（死因为「幼殇」）、`multipleBirths`（多胎组数）、`infertile`（当前带不孕记录的人数，含男女）。左上统计第二行显示「婚礼 / 难产 / 幼殇 / 多胎 / 不孕」五项；旧快照缺字段时仍隐藏该行。
- `PersonDetail.genetics` 是只读 `PersonGeneticsView`：七个位点的等位组成 `genotypeLabel`、状态（未携带/携带/患病；未携带/一份或两份变异等位）、说明、疾病与性状摘要、六项效应倍率与不孕记录。人物第五页「此刻」新增「遗传与生育」区，位于「家与新生」下方；缺失字段只显示空态，不反写人物。
- 「家与新生」补上婚礼、不孕、多胎来源（子女/妊娠）与照护人。妊娠多胎显示「双胎（2 胎）」；子女行显示「双胎/三胎第 N 个」；未满 6 岁显示当前照护人「母亲/父亲/兄姐/户主」，不把预测或死亡亲人说成今日照护人。
- 已阅新截图（1440×900 全页和 390×844 手机）：[婚礼与顶部五项统计](../screenshots/45-fifth-phase-wedding-1440.png)、[遗传与生育·患病与性状](../screenshots/46-fifth-phase-genetics-condition-1440.png)、[双胎妊娠](../screenshots/47-fifth-phase-twin-pregnancy-1440.png)、[照护人](../screenshots/48-fifth-phase-caregiver-1440.png)、[先天不孕 1440](../screenshots/49-fifth-phase-infertility-1440.png)、[先天不孕 390](../screenshots/50-fifth-phase-infertility-390.png)。

## 测试与验证

- 新增 `tests/genetics.test.ts` 12 项（建群、验证与坏输入、隐性病纯合、数量性状剂量、孟德尔传递、突变、真实随机杂合传递比例、旧档补种、胎数阈值、难产/产后风险、负 tick 标签）；`tests/genetics-lifecycle.test.ts` 9 项（婚礼一次与户仓扣粮、不孕阻断、多育阈值、胎数、双/三胎连续编号与同组、照护优先级、婴儿风险加成）。
- `tests/lifecycleUi.test.ts` 8→12 项，`tests/present.test.ts` 6→7 项，补婚礼/不孕/照护/多胎行与遗传面板、静默空态；既有生存/气候/文明/寿命测试按新遗传修正与新快照哈希更新基线。
- `npm test`：**37 个测试文件、370 项全部通过**（较上轮 +2 文件、+26 项）；`npm run typecheck`、`npm run build` 通过。
- `npm run verify:civic`（seed 20261224，5,000 人，512²）仍达 S4：T+24 S0 → T+816 S2 → T+888 S4，T+1440 仍 S4，`evidence all met=true`。现存 alive=4173、deaths=827、coldDeaths=731、droughtFailures=42、foodCarried=47138、households=2377、fields=1056、harvestedFields=874、harvestedGrain=5793、借据未还/已还/逾期 48/260/67、在役债劳 26、已释放 41、公仓 24。状态哈希 `ceafe8279b781ab3e7c4c68990d6d389ba3114f1c98f163412e841b1a9234961`（此前 `273677ec…`，因基因组、婚育与照护字段和死亡变化）。
- 浏览器实测（临时开发服务、临时数据库，seed 20261224，推进到 tick 840，即第 1 年 2 月 6 日）：顶部「新生 0 · 妊娠 143 · 伴侣 1,321」与第二行「婚礼 38 · 难产 0 · 幼殇 5 · 多胎 0 · 不孕 190」；`/api/person` 全量 4,976 人无 500（其中 190 名先天不孕，阴性、先天与产后标签正常）。
  - P000003 风儿：婚礼「已举行 · 第1年 1月8日 00:00 · 见证 5 人 · 喜粮 0 份」；
  - P000114 风儿：「虚血症 · 患病」，耐寒一份等位；
  - P000972 果生：双胎妊娠，预产 第1年 11月1日，剩 6360 小时；
  - P000004 鸟谷（阿犬之子）：照护人「母亲」；
  - P000006：先天不孕「开局前约 9.6 年 起」，遗传面板同样显示不孕。
- 浏览器 1440×900 文档宽 1440，390×844 文档宽 390，无右溢；控制台 0 error。截图在上节 45–50。
- 默认 `verify:civic` 只到第 60 日，最早受孕 T+720、最早生产 T+7200，所以默认报告仍看不到出生；生产、多胎、难产、产后不孕与婴儿风险由受控的单元/集成测试覆盖。

## 已知边界与后续

- 遗传只覆盖 7 个位点；没有显性病、X 连锁、多基因评分、携带者筛查或咨询；新生儿「多育/双生」效应只接在受孕率/多胎率上，其他性状也没有行为或文化选择。
- 婚礼是一对新人一条记录（时刻、见证人数、是否从主动方户仓扣 1 份喜粮），没有真实观礼人、彩礼、嫁妆、婚宴对象、离婚、再婚仪式或性取向规则；不孕是显式记录，但没有治疗或收养。
- 育儿只做 6 岁以下「有没有一个活着照护人」和每小时 0.35 的无人照护损耗；不模拟哺乳、喂养、陪护时间、幼童行为、教育、遗产；成年人是 16 岁，照护人候选同此口径。
- 难产只在分娩后结算一次，产后并发症以永久不孕简化；未做孕产期长期健康、残疾、双亲产假、父方死亡风险；没有长程人口曲线、8 年或 100k 人验收。

## 提交记录

| commit | 内容 |
|---|---|
| `7f48c1a` | `feat: add heritable traits, weddings, fertility and care`（实现与测试） |

文档、截图与索引随本轮记录一并提交；本轮未单独写规格/计划文档。
