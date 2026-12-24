# 文明模拟项目（世界模拟）

- 状态：**设计基线 v1.0.2（集成修订，对应契约 v1.0.2）**。第 9 轮建成历史知识基线（567 个技术—工具、139 本书、88 项技能）；第 14 轮建成资源基线（156 项）、物件/合成/工艺（各 260 条）；独立评审后已由 13 份工作流规格按 00 集成契约完成冲突修复。第 16 轮裁定方案 B：C1 物件创新只到喂食槽粗原型，验证配方→组织采用→stable 与 E2E-2 整条归 C2。**仍是设计，尚未开始编码，也未做实测标定。**
- 最近更新：2026-12-24
- 本目录保存每轮讨论与当前生效的设计决策；与旧讨论冲突时以最新 `docs/design-state.md` 和 `docs/design-workstreams/00-integration-contract.md` 为准。

## 先读

- [当前设计现状 v1.0.2](docs/design-state.md)：一页看完全部已定设计、修复后的唯一口径与开放标定项。
- [00 集成契约 v1.0.2](docs/design-workstreams/00-integration-contract.md)：最高权威的跨文件裁决（时基、随机、状态、两阶段创新、MVP-0、所有权；§I 为 C1/C2 阶段口径裁定）。
- [01–13 设计工作流](docs/design-workstreams/)：主循环与调度、状态数据模型、生态生产、决策情绪、组织产权法律、知识技能创新、事件网络声誉、世界生成、健康人口、CheckResolver 与动作、LLM/观察者、RecipeCompiler/单位、校准登记。
- [首次独立评审（原件，不改）](docs/reviews/independent-review.md)、[复评 v2](docs/reviews/independent-review-v2.md)。
- [讨论存档索引](docs/discussions/README.md)，最新第 30 轮：玩家看每个人的禀赋、经历、技能、关系而非长相；世界以方块/体素为最小单位，区块负责生成/存储/渲染；准备全栈开发，技术栈待定。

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
3. 设计定案后同步更新 `docs/design-state.md`，并写变更记录。
4. 评审原件不改；复评另写新文件。
