# 第 64 轮：《文明史》、可跳转的观察台与耕地可读性

日期：2026-12-27（跨至 12-28 凌晨）
版本：v0.8.0
规格：[2026-12-27-civilization-chronicle-design.md](../superpowers/specs/2026-12-27-civilization-chronicle-design.md)
计划：[2026-12-27-civilization-chronicle-plan.md](../superpowers/plans/2026-12-27-civilization-chronicle-plan.md)

## 这轮补了什么

用户要的是完整经历，不是只看此刻的截面：

- 《文明史》新页签，下分「概要 / 全史」。概要说清此刻河谷、本年记事、七类卷帙、领跑聚落和关键第一次；全史把已有记录的账按真实年份逐条列出。
- 《文明志》《世界进度》里提到的人名、聚落、裁断者、家户、田、借据与债劳都能点。点击活人或死人都选中并打开人物档案；点击聚落或田块会移镜头、开高亮并切到合适档案。两点之间的文字里出现的实体也带同样跳转。
- 《世界进度》原来只展示最领先的聚落；现在列出全部在册聚落及人口，每条都有裁断者和「志 →」入口，也能直接打开裁断者本人。门槛与里程碑补上「从哪一刻起已经达成」，不再只有「已有」的标签。
- 地图新增「耕地」模式：压暗底图、抬高田埂、换高对比四态色并画上田间十字标。点田直接把它设为焦点，切换到耕地模式并把所属的现存家户开在人居侧栏。近景自动回地形时会跳过耕地模式。

## 实现

### 1. 记录本身先带上时刻与引用

- `src/core/civ.ts`：从已有记录的 tick 与所属主体取证据，不另造时间；`CivicEvidence` 增加 `metTick`、`refs`，并计算条件最早达成的时刻。聚落名称、户、田、债据、债劳、裁断者、公仓账各用现有的稳定 id。
- `src/core/progress.ts`：`WorldProgressGate.metTick`、`WorldProgressMilestone.metTick`、`refs`；`buildWorldProgress` 接受现有 `sim`、`civ` 和 `habitation` 数据，用同一次快照给出全谷参考。里程碑的当事人仍是同一份记录，不把 `getOverview().events` 的 800 条窗口当作全史底稿。

### 2. `src/core/chronicle.ts` 的只读索引

`buildChronicleIndex(sim)` 只从现有快照拼条目，返回 `ChronicleIndex { entries, byYear }`。来源包括：

- 每个人的 `history`：出生、婚配、受孕、死亡、安家（`settled`）、聚落成立、真实伤痛、开田、照护等。`observed` 不进史册（它是观察者当下的注脚）。
- `civ.ledger`：种子粮、收成、借出、偿还、公仓征收、债劳折粮、吃粮等，按 `LedgerLine` 的 tick、对象与来源形成条目。`seed/harvest` 是两个同时落在账上的真实动作，不合并成一个。
- `adaptation.ledger`、工作与家当；`livelihood.ledger` 的职业、狩猎、捕鱼、工具、坏工具、学会手艺。
- 聚落、家户、田、债据、债劳、裁断者、公仓、工事、实际伤痛与观察词条等公开投影；不把当前状态倒填到过去。
- 民间滚动 `sim.events` 只留最近 800 条，不能充当全史。第 1 年早期 seed/harvest 与开局聚落仍在独立记录里。

稳定 id 用条目内容前缀加 sha1 前 16 位；同 revision 反复构建 id/顺序完全相同，不调用模拟 RNG，也不写存档。双方史册/父母共写的同一出生或同一伴侣只归并成一条，两个当事人都在 `refs`；同一 tick 的两桩死亡不合并。对作过旧版聚落成立逐人长文的 `settlement` 做了聚落级归并（一条聚落成立，带全部当事人引用），历史 `settled` 则逐人作为「安家落户」保留。标题里原来出现的 `settled` 等原始 type 改为中文标题与中文卷标。

分卷固定为：

| id | 卷名 |
|----|------|
| life | 生老 |
| settlement | 聚落 |
| field | 田事 |
| exchange | 公廪与债役 |
| craft | 百工与生计 |
| daily | 日用 |
| other | 其他记录 |

对外函数 `buildCivilizationChronicle(sim, query)` 返回 `WorldChronicle`：可选 `year`（1 基，可一直到当前年，空年也接受）、`volume`（`all` 或七卷之一）、`q`（最多 80 字，搜标题、正文、来源与名字）、`page`（1 基）。页面固定 60 条，返回 `entries`、`total`、`totalPages`、`years`（含每年 total）、`volumes`。分卷筛选后，时间范围仍是所选年份。除当前页外不构造分页数据，搜索只在该年份的已索引条目上做。非法年份/分卷/页码/过长搜索词由 HTTP 400 拒绝，越界年份/页码会被夹到可用范围，空结果不是 NaN。

### 3. 只读接口与前端

- `src/server/index.ts` 新增 `GET /api/chronicle`，参数见上。没有新表、没有 schema 改动；后端仍以同一个 snapshot/revision 读。
- `web/api.ts` 增加 `getChronicle(query, signal)`；`src/core/simulation.ts` 增加 `getChronicleOverview()` / `getChronicle(query)` 供单测与 API 复用。
- `web/CivilizationChronicle.tsx` 是自足页签：页内两种视图。概要顶部「此刻的河谷 / 本年新生·离世 / 在册田块·活跃聚落」直接来自本轮快照；阶段条与领跑聚落取自世界进度；关键第一次带日期与主体链接；下方还有七卷分布与看全史入口。
- 全史有年份下拉、七个分卷的计数徽标（点一个切筛选）、搜索框、清除、逐页 60 条、上一页/下一页、首页/末页与「跳到 N 页」；切换年份或搜索后会回到第一页并把结果滚到视野里。加载有状态、失败有重试、空年/无结果/旧档缺失有可读空态。新请求发出时旧请求的 `AbortController` 被中止，晚到的旧响应不会覆盖新选择。所有按钮、下拉和输入都可原样用键盘 Tab/Enter 操作。
- `web/App.tsx`：右栏第五个 tab `railView` 增加 `'chronicle'`，顺序为「人物档案 / 文明志 / 文明史 / 世界进度 / 人居」。`rail-tab` 在窄屏仍保留五个完整名称（390 实测无横溢）。在任意页点同一个已选人物仍能进入人物档案，不会因早退忽略换页。
- 读取引用并点击时支持 `person`（活的选人物，下的保留死亡档案）、`settlement`（聚焦聚落）、`household`（人居档案与聚焦）、`field`（耕地模式加田格焦点与所属户）、`ledger`/`bond`/`authority`/`work`（跳到文明志的对应聚落或人物）。缺坐标、缺对应记录的引用保留为不可点的文字，不伪造目的地。
- `WorldProgress.tsx` 增完整的在册聚落列表、每行裁断者按钮与「志 →」；原来的阶段条、门槛、里程碑不删，只是补上时刻和链接。`CivicDossier.tsx` 的裁断者成为可点的选人按钮。
- `WorldView.tsx`：`MapMode` 增 `farmland`；新增命令式 focus 请求（按 tick/seq 触发）避免父组件每次重渲重建场景。`focusRequest` 支持聚落框、单个田格、人或户；自动回退地形只对 contour/weather/population 生效，farmland 保留。耕地模式把底图压成中性灰/白、田块高度乘 5.5、采用 `FARMLAND_FIELD_COLORS` 并叠十字；图例独立标四态。点田仍在侧栏开 `habitation` 档案。世界视图保持 render 与状态分离，焦点动画只移动相机/高亮 ring，不产生模拟写入。

## 验收与数据

### 测试与构建（v0.8.0）

- `npm test`：**45 个测试文件、488 项全部通过**（42.49 s）。新增 `tests/chronicle.test.ts` 6 项与 `tests/chronicle-api.test.ts` 2 项；扩展 `tests/civ.test.ts` 的证据时刻/引用（72 项）、`tests/weather-integration.test.ts` 与 `tests/mapLayers.test.ts`（25 项）。覆盖只读/同 revision 稳定 id、去重、旧 events 窗口、年界 tick 8639/8640、空年/最后年、筛选计数、分页全量不遗漏、夹页与非法参数 400、旧存档不补造，以及 API 形状。
- `npm run typecheck`、`npm run build` 通过。
- `npm run verify:civic` 通过（seed 20261224，101.6 s）：init 5000 人 / 512² 2849 ms；daily samples S0→S2→S4；T+24 S0、T+816 S2、T+888 S4，tick1440 stage=S4。households=2665 fields=1080 harvestedFields=874 harvestedGrain=5793 loans(open/repaid/defaulted)=48/260/66 activeBonds=25 freedBonds=41 treasury=24；evidence all met=true。hash `c09450778dd9e49d15dc3f18a36461921aa2b83d2a05b27ee0420364a63c476e`，elapsedMs=101645；alive=4470、deaths=530、coldDeaths=432、droughtFailures=42、foodCarried=43781。与只读改造前相比快照 hash 未变，说明没有改模拟结果。

### 浏览器实跑

临时生产服务 `http://127.0.0.1:8799` 使用复制出的临时存档（没有动默认 `data/saves/world.sqlite`），推进到 tick **8784**（第 2 年），人口 3603；全程 Edge headless 1440×900 与 390×844。真实点击与等待接口后验证了：

- 顶部五页签完整；文明史默认概要，年份下拉 `第1年 · 294,564 条`→第2年 `9,644 条`，返回第1年时全史筛选计数=294,564，与索引总数一致。第1年细分 `生老 2,673 / 聚落 93 / 田事 1,225 / 公廪与债役 24,156 / 百工与生计 2,858 / 日用 4,281 / 其他记录 0`（第2年页面截图见记录图与当前快照）。
- 搜索「河湾聚落·34」命中 32,613 张卡，卡片仍能读、名字不重复；清除回全量。第 1 年搜「zzzz无此人」是空态无报错；年份下拉只列目前真实存在的 1–2 年，没有把旧档未记录的年份伪造成有事件。
- 翻页按钮与跳页输入：第 1 / 4910 页跳 25 页，再回第 1 页；首页/末页按钮可用；移动端滚到底能看见分页与脚注，无横向溢出。底部说明写明「这里按自然年分页，不按页面的滚动窗口截断」。
- 概要的关键第一次、卷名、聚落和领跑裁断者都是真按钮；里程碑最多先展示 6 个代表性主体（防 20+ 个伴侣名铺满），不会把不存在的人补出来。
- 世界进度列出 82 个在册聚落，点第一条把镜头带到聚落中心、金色方框高亮同时选中聚落；裁断者「阿谷」点开本人档案（P002353），且从文明史/文明志点裁断者同样可以到。截图中人工能看到文明志面板里「裁断者 阿谷」是按钮。
- 耕地模式可从顶栏切换，默认远景比地形模式更亮/更易辨，压暗后四态图例清楚；点`田 F02701` 自动进入耕地模式、镜头转到格子并显示金色圈，侧栏开所属户的「人居·屋舍、住户与耕地」面板，左侧聚落名旁显示 S4 等标记。旧版地形/等高线/天气/人口模式切换没被改坏。
- 键盘：聚焦「文明史」回车可进，Tab 跨过 18 个不同控件仍无键盘陷阱，聚焦「全史」回车可加载历史；无 console error。

### 旧档边界

- `world.sqlite` 里的旧观测记录没有 `lifecycle.births` 等新计数时，概要不显示伪造的“今年出生 0 是真实数据”，只是空态/不宣称。已有 history、ledger 与 field 记录仍照常编年。
- 旧档缺 `life.kind` 的未识别条目落「其他记录」并保留原句；不给已故者临时编 x/z，缺坐标的引用不变成假地图点。旧史册里聚落成立的逐人长文已归并为一条聚落条目并附人物引用，防止一屏 20 多条「河湾聚落·34 开始被观测为一个聚落…」刷屏。
- `events` 是近 800 条的环形窗口；任何概要与分页都从独立来源建索引，测试用一份只有最近事件的旧存档证明旧事件不会让全史归零。
- 此轮不改外衣/职业/生育/丧葬数值；师承/收徒仍留待别轮。

## 新截图

61–73 共 13 张在 `docs/screenshots/`：

- [概要与此刻 1440](../screenshots/61-chronicle-summary-1440.png)、[概况里程碑 1440](../screenshots/62-chronicle-summary-milestones-1440.png)
- [全史首屏 1440](../screenshots/63-chronicle-history-1440.png)、[按聚落搜索 1440](../screenshots/64-chronicle-search-1440.png)、[全史切回第一年 1440](../screenshots/65-chronicle-history-year1-1440.png)
- [进度全部聚落与裁断者 1440](../screenshots/66-progress-settlements-1440.png)、[进度点聚落定位 1440](../screenshots/67-progress-settlement-focus-1440.png)、[进度点裁断者到人物 1440](../screenshots/68-progress-official-open-1440.png)
- [耕地模式全览 1440](../screenshots/69-farmland-mode-1440.png)、[文明史田块引用跳转与人居 1440](../screenshots/70-chronicle-field-jump-1440.png)
- [概要 390](../screenshots/71-chronicle-summary-390.png)、[全史 390](../screenshots/72-chronicle-history-390.png)、[全史移动端分页底部 390](../screenshots/73-chronicle-history-mobile-bottom-390.png)

## 改动位置

`src/core/contracts.ts`、`src/core/civ.ts`、`src/core/progress.ts`、`src/core/chronicle.ts`（新）、`src/core/simulation.ts`、`src/server/index.ts`；`web/CivilizationChronicle.tsx`（新）、`web/WorldProgress.tsx`、`web/WorldView.tsx`、`web/App.tsx`、`web/CivicDossier.tsx`、`web/api.ts`、`web/mapLayers.ts`、`web/habitationLayer.ts`、`web/styles.css`；`tests/chronicle.test.ts`（新）、`tests/chronicle-api.test.ts`（新）、`tests/civ.test.ts`、`tests/mapLayers.test.ts`、`tests/weather-integration.test.ts`；版本文件与 `README.md`。所有改动在同一个工作树中，由 `npm test` / 构建 / 验证命令复核。
