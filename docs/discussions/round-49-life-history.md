# 第 49 轮：人物生活史——把散在各册子里的一生收进人物档案

- 日期：2026-12-26
- 状态：已实现。只读观察投影；`SIM_VERSION` 仍为 `0.7.0`，`package.json` 仍为 `0.5.0`，不改模拟规则、随机、快照或事件写入。

## 用户原话

> 人物档案里加入他的生活史……一生所遇、家当、关系、史册记载等

> 人的一生经历了什么

## 本轮确定事项

- 人物档案新增第四个页签「生活史」，只把已经记在人物、家户、田、粮账、劳役、衣物与全球事件里的事实重新编排；没有来源的出生、婚配、伤痛、纠纷不补写。它不改 tick、revision、状态哈希或随机，不是新的人生模拟层。
- 三块内容：**一生所历**（按时间倒序的编年，标清来源与直接记录/转记）、**世系在册的人**（从亲子/伴侣/共育关系展开祖辈、父辈、同辈、子女辈、孙辈，可点人跳转并留在生活史）、**家当与负担**（随身干粮、蓑衣余量/防护、户主、户仓、四材、户下田块与累计产粮、以本人 `consumerId` 记的户仓取食、家户借据、本人债劳）。
- 个人与家户分开：随身干粮/蓑衣是个人名下，户仓、田、四材、借据记在家户名下；不把户仓说成个人背包。查不到或无记录时留空，不伪造。
- 旧快照仍可读；`PersonDetail.life` 在契约上可选，旧版 API capture 兼容。点世系卡片或同户名册换人时保留「生活史」当前页签。

## 实现要点

- 契约 `src/core/contracts.ts`：`LifeChronicleEntry`（`id/tick/timeLabel/kind/title/text/source/certainty`）、`LifeLineageView`、`LifeLineageNode`（含 `generation/relation/focus/ageYears/alive` 与死因）、`LifeLineageEdge`、`LifeBelongingsView`（个人、家户、田块、借据、劳役、取食次数）、`PersonLifeView`；`PersonDetail.life?: PersonLifeView`。
- 新增 `src/core/life.ts` 的 `buildPersonLifeView(sim, person)`；数据源：`person.history`、`household.foundedTick`、田块 `sownTick/lastHarvestTick`、`civ.debts`、`civ.bonds`、现存蓑衣、`sim.events`（`actorIds` 命中且按 tick/kind/text 去重）。
- `src/core/simulation.ts` 的 `getPersonDetail` 接上 `life`，不另写历史。`world-sim` 测试 `tests/life.test.ts` 覆盖真实模拟与受控 fixture：户/田/债/劳役/蓑衣记录、按 `consumerId` 汇总取食、死者与缺失父母、旧快照空态、重复读取不写状态、状态哈希不变。
- `web/LifeDossier.tsx` 是新的第四页组件；`web/App.tsx` 的 `DossierTab` 扩为四项并沿用保留页签的跳转逻辑；`web/styles.css` 增加 `.life-*` 家族与窄屏规则。世系卡片用短名显示，完整称呼在提示与节点数据里，避免窄栏文字撑开。

## 浏览器实测

- 隔离验证库 `.superpowers/sdd/habitation-verify.sqlite`，默认 seed 20261224，T+0168，1440×900 与 390×844 运行。
- 随机落到有户有人者 P003386（犬土）：生活史显示 3 条编年、9 人世系、1 位同户成员；点世系「小日」跳到 P002526 并仍在生活史；P002526 的页面显示 4 条编年、7 人世系、户下田块 F00641「生长中」、四材与 1 位住户。
- 生活史内容来自只读投影，切换/点人不改 tick 与 revision。1440×900：`docW=1440`；390×844：`docW=385 < innerW=390`，无横向溢出。控制台 0 error。
- 详见截图：`docs/screenshots/28-life-history-timeline-1440.png`、`docs/screenshots/29-life-history-lineage-fields-1440.png`、`docs/screenshots/30-life-history-mobile-390.png`。

## 验证

- `npm run typecheck` 通过。
- `npm test`：29 个测试文件、262 项全部通过（`tests/life.test.ts` 新增 4 项）。
- `npm run build` 通过。
- 本轮是只读投影，不改模拟层，因此没有重跑 8 年 / 100k 人验收。

## 未做与边界

- 没有新增出生、婚配、伤病、纠纷、建房等事件日志，也没有改出生/死亡/伴侣/债劳/分配规则。人物「一生」目前取决于已有记录能支持的证据。
- 没有完整物品转移、背包格或可拖拽库存；户仓、田和借据只展示家户级事实，不能拿走。
- 未做 LLM 传记、家谱导出、头像生成或跨代继承制度。
