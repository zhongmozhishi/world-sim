# 文明模拟项目（世界模拟）

- 状态：**观察台 + 气候进入生存、收成与适应 v0.6.0**（2026-12-26；`SIM_VERSION=0.6.0`，`package.json` 仍为 0.5.0）。默认 512×512 的种子方块世界里，5,000 个有禀赋、情绪、技能与亲属的人从觅食、定居开始；家户领田、播种收成、余粮借老带账、逾期债劳、裁断者与公仓征收在浏览器观察台里以证据和账本呈现，默认种子此刻最高走到 S4「早期公权雏形」，但不再保证任何种子到 S4 或人口不暴死。种子低地与多流域河湖之上抬出了山系和雪峰，并给出逐格海拔（湖面 0 米，1 层按 100 米竖向夸张）、年均温、年降水和热量带；年均温与年降水现已接入生存、植被再生、选田与收成，并新增草纤维/木料/石料/黏土材料账、蓑衣与需实料实工的水井/水渠/蓄水池。观察台屏幕中心有随相机落点变化的生境 HUD 与人物「此刻所在格」读数。水系是多种子多流域；开局人物用采集阶段短个人名与亲子称呼，并可从文明志查看共居的母系亲缘观察组。右栏第三页「世界进度」只读回答：此刻哪座聚落在最前、各阶段有多少聚落与人口、下一道门槛缺什么证据、账本里已经留下哪些第一次。定居者不再钉在住地：有田户的成年人白天走到最近田格，其他人有住地附近的白天活动点，夜里走回住地；人物实例也缩小到接近 4 米层高下的人体比例。
- 最近更新：2026-12-26（第 43 轮：气候进入生存、收成与适应——受寒/耗粮/耗水/植被再生、S 进选田与产量、水井/水渠/蓄水池、蓑衣、材料账、视角落点 HUD、人物此刻读数）

## 现在可以运行

需要 Node.js 24+（使用内置 `node:sqlite`）。

```powershell
npm install
npm run dev        # 打开 http://127.0.0.1:5173；API 在 127.0.0.1:8788
npm test
npm run typecheck
npm run build
npm start          # 生产模式同进程托管页面与 API：http://127.0.0.1:8788
```

可选环境变量：`WORLD_SIM_PORT`、`WORLD_SIM_DB`、`WORLD_SIM_SEED`。默认存档是 `data/saves/world.sqlite`，打开时会接续最近快照。

这是本地单机实验，不是完整游戏：没有 3D 人物模型与动画、没有 LLM 文本。母系亲缘观察组只是从现成亲属、居所和户仓账本汇总出的事实层，不等于模拟了氏族/宗族组织——共同财产、成员权、长老会议、外婚规则、收养、固定姓氏继承和跨时代改名都还没做；取名只改了开局的错位。完整生态演替、全量物件与工具链、代际继承、世袭身份与成文制度也没做。没有做 8 年、100k 人的长程验收。

## 现在能观察到什么

- **世界**：种子确定的 512×512 表面方块，8×8 一区块；含高度、群系、海拔、水距、年均温、年降水、热量带与可采集量。种子低地与抬升后的地形经 D8 地表径流汇成 **5 个主流域**：汇水线形成河道，主洼地蓄成湖，多源 BFS 给出到所有水体的水距。玩家视角是可旋转、平移、缩放的 Three.js 场景，显示远处简化地形、近处方块、植被与人物实例。左键拖动旋转，右键或 Shift+左键拖动平移，滚轮缩放；WASD/方向键移动，Q/E 转视角，R 回正。
- **地形与气候**：种子山系在原有盆地之外叠出脊状抬升，默认 seed 20261224 的 512² 世界高度格 2–33（水面仍为 2），最高海拔 3,100 米、雪线 1,800 米、年均温 -8.3℃ 到 19.9℃、年降水 288–1334 mm。六类群系为水域 8,355 / 草甸 96,776 / 林地 113,302 / 灌丛 10,391 / 岩地 24,559 / 雪峰 8,761。非水且年均温 ≤ 0℃ 才划为雪峰；热量带分水域/高山冰雪带/高寒草甸带/冷温带/暖温带/亚热带。左上角显示海拔范围与雪线；悬停普通地块显示坐标、群系、海拔、年均温、年降水与热量带（旧快照缺气候数组时显示「旧版地形无气候数据」）。年均温与年降水仍是**静态年度量**，不是季节、逐日天气、土壤水、雨影或环流模拟；它们现在已接入下列生存、再生、选田与收成规则，旧快照缺气候数组时走中性值。详见[第 41 轮](docs/discussions/round-41-terrain-climate-2.md)与[第 43 轮](docs/discussions/round-43-climate-survival-adaptation.md)。
- **气候与生存**：每小时耗粮乘 `f(T)=clamp(1+(12−T)×0.025, 1, 1.35)`，耗水乘 `w(T)=clamp(1+(T−12)×0.04, 1, 1.35)`；受寒强度 `k(T)=clamp((4−T)/12, 0, 1)`，每小时按当前格损血 `0.12×k×(1−防护)`。只有受寒损血让原本活着的人跨过 0 才记 `coldDeaths` 并写受寒死因；没有「不能暴死」的保底。黎明植被再生乘 `gT(T)×gP(P)`，`gT` 从 2℃ 起、`gP` 以 800 mm 为 1（下限 0.35）。详见[第 43 轮](docs/discussions/round-43-climate-survival-adaptation.md)。
- **气候进田块与定居**：`S=min(1, clamp((T−4)/8,0,1)×clamp(P/800,0.35,1.10))`。`S≥0.20` **只用于选田**，定居不设 S 门槛、评分只加 `+4S`；选田在 5 格内按 `6S−0.05d²` 挑合格地，估产与实际收成用实际干活的 F04 等级算 `max(1, round((7+floor(F04.grade/12))×S))`；播种成本 1、生长期 720 tick 未改。旱歉风险 `clamp(0.08+(800−P)×0.0002, 0.02, 0.25)`，仍消费原来那一次旱歉掷骰，没有新增 RNG。旧快照无气候数组时保留中性旧规则。
- **材料、蓑衣与水利**：新增按户记的草纤维/木料/石料/黏土库存与材料账。成人可在行动时隙采聚落中心 8 格内真实地类的材料；4 份草纤维由 L02 或 L06 ≥1 级的手艺人做成一件蓑衣，未穿有效蓑衣的受寒成员优先；蓑衣防护 30%，按受寒时数磨损 1/8640。聚落有田且偏干/旱歉风险偏高/田离水超过 5 格时，分别发起水渠（1木2石4黏土、18工时）、蓄水池（2石4黏土、15工时）、水井（2木3石1黏土、12工时），每种至多一项且只有活跃聚落可发起；完工水渠把同聚落田的 `cropMoisture` 下限抬到 0.90，完工蓄水池把旱歉率乘 0.5，完工水井只解除在册定居者取水的 `waterDist≤5` 限制（不改善全谷取水、不改定居门槛）。默认 seed 到 T+1440 有 124 项工程（8 完工、116 施工中），自然蓑衣 0 件；受控 fixture 仅用于演示界面，不能当作默认自然发生。
- **此刻与视角落点**：人物档案的「此刻所在格」显示当前格年均温/年降水与口渴、耗粮、植被再生乘数，受寒时附「受寒损血 x/时」；有蓑衣时显示剩余百分比与「防护 30%」。观察台屏幕中心有「视角落点 · 生境读数」HUD，随相机落点变而不随鼠标悬停变，落在水域/天空显示空态。右栏「文明志」的「材料与适应」列出蓑衣人数、施工中/已完工工程（已投料、已投工、是否生效）、家户材料与最近材料账，默认各展示前 8 项并注明还有多少未列出。
- **时间与掷骰**：1 tick = 1 游戏小时；24 tick/日、720 tick/月、8640 tick/年。检定走 `d20 + floor((属性-10)/2) + floor(技能等级/10) + 状态/处境修正`，天然 1 大失败、天然 20 大成功；随机只来自 `R(domain,tick,人物,动作,stepNo,attempt,drawTag)` 的 SHA-256 派生。
- **人与生存**：5,000 人，24 项禀赋、12 项情绪、稀疏技能、初始亲属关系。饥饿、口渴、健康随时间变化；在所在地块用 F01 野生采集尝试获得食物，失败不产出，采集消耗地块存量。关系列除了父母、子女、伴侣，还列出所有共育者及共同子女人数；点击关系会保留关系页签，能沿原路点回。开局用短个人名（如阿石、小鱼），带父母的只显示“小麦之女”这类亲子称呼，不是可继承的固定姓氏；初代伴侣候选会避开近亲。
- **从觅食到定居**：成年人携带足够食物、经过观察期后，用 WIS + F04 农耕与土壤管理检定尝试留下；他会在当前位置附近 6 格内选择近水、可采集且受已有住地吸引的可居点。先有个人固定居所；每日黎明把相邻住地的人连通成组，达到 8 人才记为聚落。没有预置部落、氏族、聚落 ID。
- **定居者的昼夜走动**：住地是锚点，不是坐标钉。06:00–18:59 活动，其余时间目标为住地；有田户的成年人走向住地最近的田格，其余定居者有住地附近 1.4–4 格内的白天活动点。每小时最多走 0.72 格，直线行走，过窄水格是涉水，不做寻路。人只是缩小后的实例方块（0.22×0.46×0.22，按 4 米层高约 1.84 米），没有走路动画；田的归属与收成仍由家户账本决定，不靠位置重新计算。
- **家户、田与粮仓**：定居的成年人按伴侣关系与先后成户，每户有户主、户册和独立粮仓；在聚落附近领田，播种扣自有人力食物，成熟后由户内成员收成，余粮归户仓，不平均分给全村。结算走家户之间的转移账本，不出现负数余额。
- **借粮、债劳与公权雏形**：缺粮户向同聚落富余粮户借粮并留下有到期日的借据；到期归还或转逾期。首次逾期时该聚落从户主中产生裁断者，并让逾期户一名成年人进入有来源债据、剩余工时和起止时刻的 `bonded` 限时债劳；每四小时供役把工时报给债权户粮仓，工时还清恢复自由。有裁断者与真实收成的聚落，收获时抽 10% 进 `public:<聚落ID>` 公仓并记账。
- **文明志与证据口径**：右栏可在人物与文明志间切换。S0 游居采集 → S1 定居村社 → S2 剩余粮仓 → S3 依附劳役 → S4 早期公权雏形，每一步由账本、家户、田、债据、债劳、裁断者和公仓事实逐条判定；没有升级按钮，也不按年份自动跳阶段。这是经济—公权的证据阶梯，不是完整史前社会阶段；不设必经的“氏族公社”阶段。并行的亲缘观察层按同聚落、同一活母系根、住地相邻把两户以上共居的人列为“母系亲缘组”，可看母系世代、同根未成年人与实际供粮记录。它能说明亲缘已经怎样聚在一起，但没有成员权、共同田产、议事会或外婚禁令，不把它叫氏族公社。可在聚落列表点「文明志」看单个聚落的家户排行、借据、劳役簿与最近账本。阈值是演示校准值。
- **档案与时间线**：点人物看禀赋、情绪、技能、亲属、出现与安家记录；死亡会留下死因与「†」档案。左侧有聚落列表、最近事件与世界统计；公共事件流可点回当事人。
- **存档**：SQLite 最新完整快照（v2，含文明状态；仍能读取 v1），自动在日界落盘并支持手动保存；恢复后可以接着逐小时推演。旧快照没有海拔/气候数组也能打开，界面不伪造读数。种子重置、单步、推进一日/七日、暂停/继续都在界面里。
- **世界进度**：右栏第三页是只读观察，不提供百分比、ETA 或升级按钮。它点名此刻最靠前的一个聚落（不等于全谷统一阶段），并列展示五个阶段分别有多少聚落与人；下一道门槛只列该聚落当前阶段的下一阶硬证据，逐条标已有/尚缺。全谷截面区分“有定居记录”（`settledTick !== null`）与现役在册聚落人口，不把已脱离活跃聚落的人都算作游居；里程碑只列已有账本、借据、债劳和裁断者记录里的第一次，并给最近 7 日的流水。可从这里直接打开领先聚落的文明志。
- **只读 API**：`/api/civic` 返回全局阶段、聚合摘要、聚落阶段与最近账本；`/api/civic/:settlementId` 返回该聚落详情；`/api/progress` 返回同 revision 下的世界进度投影，`/api/state` 也含 `progress`。观察不写入状态。
- **验证**：`npm test` 23 个测试文件、190 项通过（第 43 轮新增 6 个测试文件、净增 118 项；`tests/civ.test.ts` 原有 S4 保底用例改为「does not promise S4 or a fixed population for any seed — reports honestly」）；`npm run typecheck` 与 `npm run build` 通过。`npm run verify:civic`（seed=20261224，5,000 人，512²）已改成探索报告、不再因没到 S4 或人口变化非零退出；本机最近一次：初始化 2.144s、全程 41.876s，T+24 到 S0、T+816 到 S2、T+888 到 S4，T+1440 仍为 S4；`alive=4977`、`deaths=23`、`coldDeaths=0`、`settled=3110`、2,743 户、2,526 块田（全播过种）、2,317 次收成 / 13,465 份粮、`droughtFailures=168`、`food=71775`；124 项工程（8 完工 / 116 施工中）、自然蓑衣 0 件、材料库存 1,069 户（草纤维 76 / 木料 534 / 石料 36 / 黏土 807）；`hash=cd605c11ed63a4c738031cde9d79820db779adb9f965acd2c0e37906eeaea5e0`。阶段分布（在册聚落）：S0 5/140、S1 11/232、S2 50/1,343、S3 9/209、S4 23/833。浏览器在 T+1440 的 1440×900 与 390×844 验收：无横向溢出（文档宽 1440；窄屏 385≤390），人物「此刻」、相机 HUD 水陆切换、文明志材料/工程（building 与 complete）可读；重启窗口有 6 条 502 资源请求，稳定后 console 0 error / 0 warning。模型无图像输入，只做 DOM 几何、API/测试与像素统计，未人工读图。以上是本机演示切片的测量，不是长期保证；未做 8 年 / 100k 人验收，不能声称人口不会暴死或默认种子自然产出了蓑衣。

截图在 [docs/screenshots/](docs/screenshots/)：初态、24 个聚落出现时、人物档案、生产服务从存档恢复后、[S4 文明志](docs/screenshots/05-civilization-s4.png)、[多流域水系初态](docs/screenshots/06-multibasin-water.png)、[早期取名与亲缘摘要](docs/screenshots/kin-naming-overview-1440.png)、[文明志亲缘组](docs/screenshots/kin-naming-civic-1440.png)、[世界进度上半页](docs/screenshots/07-world-progress-top-1440.png)、[门槛、截面与流水](docs/screenshots/08-world-progress-ledger-1440.png)、[定居者白天活动时的 1440×900 页面](docs/screenshots/09-settled-daytime-1440.png)、[新地形的 1440×900 初态](docs/screenshots/10-terrain-climate-2-1440.png)、[悬停地块的海拔与气候读数](docs/screenshots/11-terrain-climate-hover-1440.png)；第 43 轮默认 seed T+1440：[陆地 HUD](docs/screenshots/12-climate-hud-land-1440.png)、[人物此刻：寒地无蓑衣](docs/screenshots/13-climate-person-cold-1440.png)、[相机移到水域后的 HUD 空态](docs/screenshots/14-climate-hud-water-1440.png)、[文明志材料与适应](docs/screenshots/15-climate-civic-materials-1440.png)、[完工工程（施工中 0）](docs/screenshots/16-climate-complete-works-1440.png)、[施工中工程](docs/screenshots/17-climate-civic-works-building-1440.png)、[390×844 人物](docs/screenshots/18-climate-person-390.png)、[390×844 HUD](docs/screenshots/19-climate-hud-water-390.png)、[390×844 文明志](docs/screenshots/20-climate-civic-390.png)；**受控 fixture（只补 P003877 的 L02 一级，不是默认自然发生）**：[蓑衣与防护读数](docs/screenshots/21-climate-raincoat-fixture-1440.png)、[文明志 1 人已穿蓑衣](docs/screenshots/22-climate-raincoat-civic-fixture-1440.png)、[制作账](docs/screenshots/23-climate-raincoat-ledger-fixture-1440.png)。

实现记录：[第 31 轮](docs/discussions/round-31-first-playable-world.md)、[第 32 轮](docs/discussions/round-32-observer-camera-navigation.md)、[第 33 轮](docs/discussions/round-33-partner-and-coparent-relations.md)、[第 35 轮（文明阶段实现）](docs/discussions/round-35-civilization-stage-slice-implementation.md)、[第 36 轮（水系反馈）](docs/discussions/round-36-water-system-feedback.md)、[第 37 轮（多流域水系）](docs/discussions/round-37-multibasin-water-system.md)、[第 38 轮（亲缘观察与早期取名）](docs/discussions/round-38-kinship-observation-and-era-names.md)、[第 39 轮（世界进度只读观察台）](docs/discussions/round-39-world-progress-observation.md)、[第 40 轮（地形边界、人物尺度与定居者走动）](docs/discussions/round-40-terrain-limits-and-settled-daytime.md)、[第 41 轮（地形气候 2.0）](docs/discussions/round-41-terrain-climate-2.md)、[第 43 轮（气候进入生存、收成与适应）](docs/discussions/round-43-climate-survival-adaptation.md)；实现计划与验收记录在 [docs/superpowers/plans/2026-12-24-first-civilization-slice.md](docs/superpowers/plans/2026-12-24-first-civilization-slice.md)、[docs/superpowers/plans/2026-12-24-civilization-stage-slice.md](docs/superpowers/plans/2026-12-24-civilization-stage-slice.md) 与 [docs/superpowers/plans/2026-12-25-climate-survival-adaptation.md](docs/superpowers/plans/2026-12-25-climate-survival-adaptation.md) 等。

## 长期设计基线（先读）

下列文档是系统级长期蓝图，口径截至第 16 轮；玩法范围后被第 17–31 轮收窄并进入实现，若涉及首片范围以新的讨论记录和实现计划为准。

- [当前设计现状 v1.0.2](docs/design-state.md)：一页看完已定设计、唯一口径与开放标定项。
- [00 集成契约 v1.0.2](docs/design-workstreams/00-integration-contract.md)：跨文件裁决（时基、随机、状态、两阶段创新、MVP-0、所有权）。
- [01–13 设计工作流](docs/design-workstreams/)：主循环与调度、状态数据模型、生态生产、决策情绪、组织产权法律、知识技能创新、事件网络声誉、世界生成、健康人口、CheckResolver 与动作、LLM/观察者、RecipeCompiler/单位、校准登记。
- [首次独立评审（原件，不改）](docs/reviews/independent-review.md)、[复评 v2](docs/reviews/independent-review-v2.md)。
- [讨论存档索引](docs/discussions/README.md)，最新第 43 轮：气候进入生存、收成与适应，逐格年均温/年降水接入每小时耗粮耗水与受寒、植被再生、S 选田与产量、旱歉率，并新增材料账、蓑衣与水井/水渠/蓄水池；观察台加视角落点 HUD 与人物此刻读数。第 42 轮是设计规格（方案一、A+B、允许暴死）；第 41 轮是地形气候 2.0；第 40 轮是地形边界、人物缩小与定居者昼夜走动；第 39 轮右栏第三页「世界进度」只读展示此刻领先聚落、阶段分布、下一门槛的缺项与账本里程碑；第 38 轮不设必经氏族公社阶段，补母系亲缘观察组与早期取名；第 37 轮是多流域水系，第 35 轮是 S0–S4 第一段实现记录。

## 数据与基线

- [历史技术—工具—书籍—技能知识基线](docs/knowledge-graph.md)：567 个技术—工具、139 本书、88 项技能、硬前置 DAG 与 94 条书籍知识链接；数据与校验在 [data/knowledge/](data/knowledge/)。
- [重要书籍目录](docs/books-catalog.md)。
- [资源基线](docs/resources-baseline.md)：156 项资源、567 条技术输入行 / 2860 条材料引用（覆盖 145/156 项资源）；数据与只读校验器在 [data/resources/](data/resources/)。
- [物件目录](docs/objects-catalog.md)、[技术→物件覆盖附录](docs/objects-tech-coverage.md)、[物件创新与试制规则](docs/object-innovation-rules.md)：260 物件、260 配方、260 工艺；数据与校验在 [data/objects/](data/objects/)。
- [野生动植物驯化规则](docs/domestication-rules.md)：五轴统一性状、四阶段、三个手算样例与防偏颇说明。
- [遗传病与母婴传播参考表](docs/references/genetics-and-vertical-transmission.md)。

## 存档约定

1. 每一轮（用户发言 + 助手回复）写入 `docs/discussions/` 下独立文件，编号连续；旧轮存档不回改。
2. 「用户原话」逐条保存；助手回复保存结构化要点；每轮文首标日期。
3. 设计定案后同步更新 `docs/design-state.md`，并写变更记录（长期设计口径；v0.1.0 实现状态以本页和计划为准）。
4. 评审原件不改；复评另写新文件。
