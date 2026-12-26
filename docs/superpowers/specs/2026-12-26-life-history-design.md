# 人物生活史 1.0：可追溯的个人编年史、世系与家当

日期：2026-12-26

## 要解决的问题

人物档案目前只有禀赋、情绪、技能、关系和一个很短的「生平」。个人历史只写进过定居、聚落、受寒/债劳、死亡等几种事件；家户、田、债、衣物、口粮与账本彼此分散，玩家无法在一个人身上读到他这一生做过什么、他的家当从哪里来、他与谁有血缘。

## 本切片

做一个只读的 **人物生活史** 投影，把已有记录装配进 `PersonDetail.life`，并在人物档案里新增「生活史」页：

- **编年史**：合并 `Person.history`、其所在家户的 `foundedTick`、田块的 `sowedTick/lastHarvestTick`、家户借据的借出/还清/逾期、该人的债劳起止、该人现存的蓑衣制成、以及 actor 命中的 GlobalEvent。每条有 `tick/timeLabel/kind/title/text/source`，按时间倒序；同一事实只出现一次。只记已有证据：不虚构婚配、出生、纠纷、伤病等模拟里还没有的事件。派生条目标 `derived`，原 `history` 条目标 `recorded`。家户成立不能写成“该人加入的年份”；田块缺 claimedTick 时不假造开垦日，只呈现有日期／累计数的记录。
- **世系**：从存盘的 mother/father/child/partner 关系向上向下走，限制在中心人物上下两代、去环、带生卒信息，形成可点击的人员节点和亲子边；父母缺失、孤儿、死者都如实显示。点击节点能跳到那个人，仍留在「生活史」页。
- **家当与负担**：随身干粮、蓑衣（余量/防护）、户主与同住成员、当前户仓、四种材料库存、所在田块与累计产粮、由 `consumerId` 真实账本汇总的“从户仓吃了多少次/多少粮”、未结债务、在役债劳。户级与个人级分开标注，不把户仓说成个人背包。旧档没有这些记录时返回空态，不伪造。
- 本切片不新增模拟机制、不写 `Person.history`、不改存档、不改哈希、不加随机。不改造婚配/出生/伤病/特殊词条/物品转移；这些后续再立项。原有三页人物档案保持原样，只加第四页。

## 契约与文件

- 新增 `src/core/life.ts`：纯函数 `buildPersonLifeView(sim, person)`（及必要的纯辅助函数），只读当前 `people/byId/civ/events`。
- `src/core/contracts.ts` 新增 `PersonLifeView`、`LifeChronicleEntry`、`LifeLineageView`、`LifeLineageNode`、`LifeLineageEdge`、`LifeBelongingsView` 等；`PersonDetail.life?: PersonLifeView`（可选以保持旧 API capture 兼容）。
- `src/core/simulation.ts` 的 `getPersonDetail` 调用 builder；每次返回稳定结果，不改变 tick、revision、状态哈希或随机。
- UI 新增 `web/LifeDossier.tsx`（或等价独立组件）与样式，`web/App.tsx` 的 `DossierTab` 扩为四项；关系保留 tab 的行为同样适用于生活史。手机 390×844 不横向溢出。

## 验收

- 新测试 `tests/life.test.ts` 用真实模拟/受控 fixture 覆盖：在世有户者的时间线有 settled + 户/田记录；债劳起止与债据、田块 sowings/harvests/grainProduced 一致；consumption 汇总只计 `consumerId === p.id`；死者/无户/无父母者不崩溃；重复读取不写状态；`getStateHash()` 不变；旧快照没有新字段仍能生成空态。
- 原有测试、typecheck、build 通过；`/api/person/:id` 的响应带 life 且与 `getPersonDetail` 一致。
- Playwright 在 1440×900 和 390×844 打开一个定居者，可切换「生活史」，时间线/家当/世系出现，点世系节点能换人并留在生活史；无横向溢出控制台无错误；截图写入 docs/screenshots。
- 文档：`docs/discussions/round-49-life-history.md`，README 与 discussions 索引更新；保留真实数据，不用宏大叙事。

## 不做

- 不新写出生/婚配/伤病/纠纷/建屋日志（无数据源的字段不伪造；后续可另立模拟层切片）。
- 不做 LLM 传记、完整物品转移、家谱导出、人物头像生成。
