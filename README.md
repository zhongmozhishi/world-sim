# 文明模拟项目（世界模拟）

- 状态：**第一片可运行垂切 v0.1.0**（2026-12-24）。种子生成的 256×256 方块河谷里，5,000 个有禀赋、情绪、技能与亲属的人，从觅食开始，逐日尝试在河畔留下。浏览器里能观察一个聚落如何从个人的固定居所中形成。
- 最近更新：2026-12-24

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

首片是本地单机实验，不是完整游戏：没有 3D 人物模型与动画，没有 LLM 文本；生育、伤病、法律、知识传播、物件创新、农耕循环都仍是后续工作。没有做 8 年、100k 人的长程验收。

## 首片做了什么

- **世界**：种子确定的 256×256 表面方块，8×8 一区块；含高度、生物群系、水距、可采集量。玩家视角是可旋转、平移、缩放的 Three.js 场景，显示远处简化地形、近处方块、植被与人物实例。左键拖动旋转，右键或 Shift+左键拖动平移，滚轮缩放；WASD/方向键移动，Q/E 转视角，R 回正。
- **时间与掷骰**：1 tick = 1 游戏小时；24 tick/日、720 tick/月、8640 tick/年。检定走 `d20 + floor((属性-10)/2) + floor(技能等级/10) + 状态/处境修正`，天然 1 大失败、天然 20 大成功；随机只来自 `R(domain,tick,人物,动作,stepNo,attempt,drawTag)` 的 SHA-256 派生。
- **人与生存**：5,000 人，24 项禀赋、12 项情绪、稀疏技能、初始亲属关系。饥饿、口渴、健康随时间变化；在所在地块用 F01 野生采集尝试获得食物，失败不产出，采集消耗地块存量。关系列除了父母、子女、伴侣，还列出所有共育者及共同子女人数；点击关系会保留关系页签，能沿原路点回。
- **从觅食到定居**：成年人携带足够食物、在水边的合适陆地经过观察期后，用 WIS + F04 农耕与土壤管理检定尝试留下。先有个人固定居所；每日黎明把相邻住地的人连通成组，达到 8 人才记为聚落。没有预置部落、氏族、聚落 ID。
- **档案与时间线**：点人物看禀赋、情绪、技能、亲属、出现与安家记录；死亡会留下死因与「†」档案。左侧有聚落列表、最近事件与世界统计；公共事件流可点回当事人。
- **存档**：SQLite 最新完整快照，自动在日界落盘并支持手动保存；恢复后可以接着逐小时推演。种子重置、单步、推进一日/七日、暂停/继续都在界面里。
- **验证**：`npm test` 42 项通过，`npm run typecheck` 与 `npm run build` 通过。同机 5,000 人 bench 实测：初始化 1.9s；推进第 1–10 日单日 205–511ms；生产模式 1 tick 630ms、7 日 2.09s。这些只是本机该切片的测量，不是长期保证。

截图在 [docs/screenshots/](docs/screenshots/)：初态、24 个聚落出现时、人物档案、生产服务从存档恢复后。

实现记录：[第 31 轮](docs/discussions/round-31-first-playable-world.md)、[第 32 轮](docs/discussions/round-32-observer-camera-navigation.md)、[第 33 轮](docs/discussions/round-33-partner-and-coparent-relations.md)；实现计划与验收记录在 [docs/superpowers/plans/2026-12-24-first-civilization-slice.md](docs/superpowers/plans/2026-12-24-first-civilization-slice.md)。

## 长期设计基线（先读）

下列文档是系统级长期蓝图，口径截至第 16 轮；玩法范围后被第 17–31 轮收窄并进入实现，若涉及首片范围以新的讨论记录和实现计划为准。

- [当前设计现状 v1.0.2](docs/design-state.md)：一页看完已定设计、唯一口径与开放标定项。
- [00 集成契约 v1.0.2](docs/design-workstreams/00-integration-contract.md)：跨文件裁决（时基、随机、状态、两阶段创新、MVP-0、所有权）。
- [01–13 设计工作流](docs/design-workstreams/)：主循环与调度、状态数据模型、生态生产、决策情绪、组织产权法律、知识技能创新、事件网络声誉、世界生成、健康人口、CheckResolver 与动作、LLM/观察者、RecipeCompiler/单位、校准登记。
- [首次独立评审（原件，不改）](docs/reviews/independent-review.md)、[复评 v2](docs/reviews/independent-review-v2.md)。
- [讨论存档索引](docs/discussions/README.md)，最新第 34 轮：选丙做“原始人群→奴隶社会早期雏形”的大垂切设计论证；尚未批准实现。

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
