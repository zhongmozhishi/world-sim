# 文明模拟项目（世界模拟）

- 状态：**观察台 + 定居者昼夜走动 v0.4.1**（2026-12-25）。默认 512×512 的种子方块世界里，5,000 个有禀赋、情绪、技能与亲属的人从觅食、定居开始；家户领田、播种收成、余粮借老带账、逾期债劳、裁断者与公仓征收在浏览器观察台里以证据和账本呈现，最高走到 S4「早期公权雏形」。水系是多种子多流域；开局人物用采集阶段短个人名与亲子称呼，并可从文明志查看共居的母系亲缘观察组。右栏第三页「世界进度」只读回答：此刻哪座聚落在最前、各阶段有多少聚落与人口、下一道门槛缺什么证据、账本里已经留下哪些第一次。定居者不再钉在住地：有田户的成年人白天走到最近田格，其他人有住地附近的白天活动点，夜里走回住地；人物实例也缩小到接近 4 米层高下的人体比例。
- 最近更新：2026-12-25（第 40 轮：地形能力边界、人物缩小与定居者昼夜走动）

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

- **世界**：种子确定的 512×512 表面方块，8×8 一区块；含高度、生物群系、水距、可采集量。种子低地经地表径流汇成 **5 个主流域**：汇水线形成河道，主洼地蓄成湖，多源 BFS 给出到所有水体的水距。玩家视角是可旋转、平移、缩放的 Three.js 场景，显示远处简化地形、近处方块、植被与人物实例。左键拖动旋转，右键或 Shift+左键拖动平移，滚轮缩放；WASD/方向键移动，Q/E 转视角，R 回正。
- **地形的边界**：当前只有 fBm 高度（默认种子干地高度格 4–11）、多流域河道与湖、五类生物群系（水面/草甸/疏林/灌丛/裸岩；默认种子没有裸岩格）和静态湿度噪声。没有雪山、雪线、温度、降水、季节、雨影、地质或逐格以米计的海拔读数；界面「层高 4 米」是固定标尺。详见[第 40 轮](docs/discussions/round-40-terrain-limits-and-settled-daytime.md)。
- **时间与掷骰**：1 tick = 1 游戏小时；24 tick/日、720 tick/月、8640 tick/年。检定走 `d20 + floor((属性-10)/2) + floor(技能等级/10) + 状态/处境修正`，天然 1 大失败、天然 20 大成功；随机只来自 `R(domain,tick,人物,动作,stepNo,attempt,drawTag)` 的 SHA-256 派生。
- **人与生存**：5,000 人，24 项禀赋、12 项情绪、稀疏技能、初始亲属关系。饥饿、口渴、健康随时间变化；在所在地块用 F01 野生采集尝试获得食物，失败不产出，采集消耗地块存量。关系列除了父母、子女、伴侣，还列出所有共育者及共同子女人数；点击关系会保留关系页签，能沿原路点回。开局用短个人名（如阿石、小鱼），带父母的只显示“小麦之女”这类亲子称呼，不是可继承的固定姓氏；初代伴侣候选会避开近亲。
- **从觅食到定居**：成年人携带足够食物、经过观察期后，用 WIS + F04 农耕与土壤管理检定尝试留下；他会在当前位置附近 6 格内选择近水、可采集且受已有住地吸引的可居点。先有个人固定居所；每日黎明把相邻住地的人连通成组，达到 8 人才记为聚落。没有预置部落、氏族、聚落 ID。
- **定居者的昼夜走动**：住地是锚点，不是坐标钉。06:00–18:59 活动，其余时间目标为住地；有田户的成年人走向住地最近的田格，其余定居者有住地附近 1.4–4 格内的白天活动点。每小时最多走 0.72 格，直线行走，过窄水格是涉水，不做寻路。人只是缩小后的实例方块（0.22×0.46×0.22，按 4 米层高约 1.84 米），没有走路动画；田的归属与收成仍由家户账本决定，不靠位置重新计算。
- **家户、田与粮仓**：定居的成年人按伴侣关系与先后成户，每户有户主、户册和独立粮仓；在聚落附近领田，播种扣自有人力食物，成熟后由户内成员收成，余粮归户仓，不平均分给全村。结算走家户之间的转移账本，不出现负数余额。
- **借粮、债劳与公权雏形**：缺粮户向同聚落富余粮户借粮并留下有到期日的借据；到期归还或转逾期。首次逾期时该聚落从户主中产生裁断者，并让逾期户一名成年人进入有来源债据、剩余工时和起止时刻的 `bonded` 限时债劳；每四小时供役把工时报给债权户粮仓，工时还清恢复自由。有裁断者与真实收成的聚落，收获时抽 10% 进 `public:<聚落ID>` 公仓并记账。
- **文明志与证据口径**：右栏可在人物与文明志间切换。S0 游居采集 → S1 定居村社 → S2 剩余粮仓 → S3 依附劳役 → S4 早期公权雏形，每一步由账本、家户、田、债据、债劳、裁断者和公仓事实逐条判定；没有升级按钮，也不按年份自动跳阶段。这是经济—公权的证据阶梯，不是完整史前社会阶段；不设必经的“氏族公社”阶段。并行的亲缘观察层按同聚落、同一活母系根、住地相邻把两户以上共居的人列为“母系亲缘组”，可看母系世代、同根未成年人与实际供粮记录。它能说明亲缘已经怎样聚在一起，但没有成员权、共同田产、议事会或外婚禁令，不把它叫氏族公社。可在聚落列表点「文明志」看单个聚落的家户排行、借据、劳役簿与最近账本。阈值是演示校准值。
- **档案与时间线**：点人物看禀赋、情绪、技能、亲属、出现与安家记录；死亡会留下死因与「†」档案。左侧有聚落列表、最近事件与世界统计；公共事件流可点回当事人。
- **存档**：SQLite 最新完整快照（v2，含文明状态；仍能读取 v1），自动在日界落盘并支持手动保存；恢复后可以接着逐小时推演。种子重置、单步、推进一日/七日、暂停/继续都在界面里。
- **世界进度**：右栏第三页是只读观察，不提供百分比、ETA 或升级按钮。它点名此刻最靠前的一个聚落（不等于全谷统一阶段），并列展示五个阶段分别有多少聚落与人；下一道门槛只列该聚落当前阶段的下一阶硬证据，逐条标已有/尚缺。全谷截面区分“有定居记录”（`settledTick !== null`）与现役在册聚落人口，不把已脱离活跃聚落的人都算作游居；里程碑只列已有账本、借据、债劳和裁断者记录里的第一次，并给最近 7 日的流水。可从这里直接打开领先聚落的文明志。
- **只读 API**：`/api/civic` 返回全局阶段、聚合摘要、聚落阶段与最近账本；`/api/civic/:settlementId` 返回该聚落详情；`/api/progress` 返回同 revision 下的世界进度投影，`/api/state` 也含 `progress`。观察不写入状态。
- **验证**：`npm test` 15 个测试文件、65 项通过（新增 `tests/settledMobility.test.ts` 2 项）；`npm run typecheck` 与 `npm run build` 通过。`npm run verify:civic`（seed=20261224，5,000 人，512²）在 888 tick 走到 S4，最近一次本机测量初始化约 2.1s、全程约 9.2s。另在浏览器接续到 tick 1200 验证：4,980 人存活、87 个在册聚落（2,772 人）；另有 334 人有定居记录但不在任何在册聚落、1,874 人尚无定居记录。继续推到 tick 1231 的实测里，定居者白天离开住地、夜间走回，1440×900 无横向溢出、控制台 0 error。这是本机演示切片的测量，不是长期保证。

截图在 [docs/screenshots/](docs/screenshots/)：初态、24 个聚落出现时、人物档案、生产服务从存档恢复后、[S4 文明志](docs/screenshots/05-civilization-s4.png)、[多流域水系初态](docs/screenshots/06-multibasin-water.png)、[早期取名与亲缘摘要](docs/screenshots/kin-naming-overview-1440.png)、[文明志亲缘组](docs/screenshots/kin-naming-civic-1440.png)、[世界进度上半页](docs/screenshots/07-world-progress-top-1440.png)、[门槛、截面与流水](docs/screenshots/08-world-progress-ledger-1440.png)、[定居者白天活动时的 1440×900 页面](docs/screenshots/09-settled-daytime-1440.png)。

实现记录：[第 31 轮](docs/discussions/round-31-first-playable-world.md)、[第 32 轮](docs/discussions/round-32-observer-camera-navigation.md)、[第 33 轮](docs/discussions/round-33-partner-and-coparent-relations.md)、[第 35 轮（文明阶段实现）](docs/discussions/round-35-civilization-stage-slice-implementation.md)、[第 36 轮（水系反馈）](docs/discussions/round-36-water-system-feedback.md)、[第 37 轮（多流域水系）](docs/discussions/round-37-multibasin-water-system.md)、[第 38 轮（亲缘观察与早期取名）](docs/discussions/round-38-kinship-observation-and-era-names.md)、[第 39 轮（世界进度只读观察台）](docs/discussions/round-39-world-progress-observation.md)、[第 40 轮（地形边界、人物尺度与定居者走动）](docs/discussions/round-40-terrain-limits-and-settled-daytime.md)；实现计划与验收记录在 [docs/superpowers/plans/2026-12-24-first-civilization-slice.md](docs/superpowers/plans/2026-12-24-first-civilization-slice.md) 与 [docs/superpowers/plans/2026-12-24-civilization-stage-slice.md](docs/superpowers/plans/2026-12-24-civilization-stage-slice.md) 等。

## 长期设计基线（先读）

下列文档是系统级长期蓝图，口径截至第 16 轮；玩法范围后被第 17–31 轮收窄并进入实现，若涉及首片范围以新的讨论记录和实现计划为准。

- [当前设计现状 v1.0.2](docs/design-state.md)：一页看完已定设计、唯一口径与开放标定项。
- [00 集成契约 v1.0.2](docs/design-workstreams/00-integration-contract.md)：跨文件裁决（时基、随机、状态、两阶段创新、MVP-0、所有权）。
- [01–13 设计工作流](docs/design-workstreams/)：主循环与调度、状态数据模型、生态生产、决策情绪、组织产权法律、知识技能创新、事件网络声誉、世界生成、健康人口、CheckResolver 与动作、LLM/观察者、RecipeCompiler/单位、校准登记。
- [首次独立评审（原件，不改）](docs/reviews/independent-review.md)、[复评 v2](docs/reviews/independent-review-v2.md)。
- [讨论存档索引](docs/discussions/README.md)，最新第 40 轮：核对当前地形的真实边界（无雪山/温度/降水/逐格海拔读数）、人物实例缩小、定居者白天出工/游走夜里回家；第 39 轮右栏第三页「世界进度」只读展示此刻领先聚落、阶段分布、下一门槛的缺项与账本里程碑；第 38 轮不设必经氏族公社阶段，补母系亲缘观察组与早期取名；第 37 轮是多流域水系，第 35 轮是 S0–S4 第一段实现记录。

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
