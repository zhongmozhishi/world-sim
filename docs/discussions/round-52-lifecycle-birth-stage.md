# 第 52 轮：第四阶段「生息」——运行时婚配、妊娠与出生

- 日期：2026-12-26
- 状态：已实现并通过验收。本轮没有单独的规格文档：用户说「直接开发游戏文件」，开发据此前第三阶段留下的「运行时没有新生」缺口直接落代码。
- 边界：给模拟补上真实的人口生息闭环，不是完整遗传学、婚姻制度或育儿模拟。`SIM_VERSION` 保持 `0.7.0`，`package.json` 保持 `0.5.0`。新增持久字段 `Person.pregnancy`、`Relationship.sinceTick` 与快照顶层 `lifecycle`；旧快照缺省时归一为 `pregnancy: null`、`lifecycle` 由现有 people 反推，不补造历史。

## 用户原话

> 继续，我换回zju-course的api了

> 子代理拉满，继续开发

> 直接开发游戏文件

## 为什么是生息

第三阶段结束时，伴侣、子女与世系都来自初始人口；运行时只有死亡，没有新生，亲缘网只会收缩。本轮补上婚配 → 妊娠 → 出生，让既有伴侣关系、家户、子女称呼、世系树与生活史在时间里继续生长。并行分给两个子代理：一个写 `src/core/lifecycle.ts` 纯规则与单测，一个接只读展示；主线把规则接进 `WorldSimulation` 并做集成验证。

## 已实现

### 婚配（每 7 日黎明，tick 168 的倍数）

- 资格：活着、已入聚落（`settlementId !== null`）、年龄 16–60、当前没有活着伴侣、本轮没被配走；对象须异性、同聚落、年龄差不超过 13 岁，并用既有 `areCloseKin` 回避近亲。
- 按 `people` 顺序，每人独立掷意愿（`rng.unit('mate', tick, id, 'seek', 0, 0, 'wish')`，超过 0.16 放弃）；候选池按 `people` 顺序并服从 `rng.die` 选人；接受度 `unit(..., 'accept')` 超过 0.38 才成（约 62% 接受）。新成的一对在当轮后续遍历里都不再参选，所以一对只记一次。
- 成对写双方 `partner` relation（带 `sinceTick` 与强度 40–90）、双方 `history` 的 `partnership` 条目、`state.marriages += 1`，并发出 `pair` 事件。已有同一 `otherId` 的 partner 关系时就地更新强度与 `sinceTick`，不重复追加。

### 妊娠（每 30 日黎明，tick 720 的倍数）与出生

- 受孕：活着、16–45 岁、当前无妊娠、有活着伴侣的女性；每人每检查日掷一次 `rng.unit('birth', tick, id, 'conceive', 0, 0, 'try')`，小于 0.16 则写入 `Person.pregnancy = { conceivedTick, dueTick: tick + 6480, otherParentId }`（270 日妊娠），同时记一条 `pregnancy` 史册。一次只有一胎。
- 生产：每个黎明（`dawn`）先跑生息、再刷新聚落。到了 `dueTick` 仍活着的母亲生产；孩子追加在 `people` 末尾、注册进 `byId`，`nextPersonNumber` 从现有最大 P 编号 +1 起递增，不重号。
- 新生儿：短名沿用既有取名表（由孩子 id 派生），显示名按 `givenName（父或母的 givenName之女/子）`，优先父亲，父名缺失才用母亲。24 项禀赋与 12 项情绪取父母均值加确定性噪声；初始饱食 82–90、水分 84–92、健康 92–98；位置在母亲 ±0.2 并夹进世界边界；母亲已定居则随母落籍，母亲有户则随母入同一家户并登记 `memberIds`；技能为空、不自动生成兄弟姐妹关系。
- 关系：孩子↔母亲（`mother`/`child`）、父亲存在时孩子↔父亲（`father`/`child`）；已故父亲仍写入亲子关系与孩子的出生史册，但不再给已故者追加个人史册；`otherParentId` 不在册时父亲记 null、史册写「不详」。活着的父母各记一条 `birth` 史册。`state.births += 1`，并发出 `birth` 事件。
- 母亲死亡时 `kill()` 清掉 `pregnancy`，不会幽灵生产；同一妊娠重复调用 `deliverDueBirths` 是幂等的（先清妊娠再记账）。

### 持久化、统计与进度

- `Person.pregnancy?: PregnancyRecord | null`、`Relationship.sinceTick?: number`；快照顶层 `lifecycle: { nextPersonNumber, marriages, births }`。`fromSnapshot` 时会归一旧档：所有人缺 `pregnancy` 的补 `null`；缺 `lifecycle` 或数值不合法时，`nextPersonNumber = 最大 P 编号 + 1`，`births = birthTick >= 0 的人数`，`marriages` 从 0 起。`SIM_VERSION` 与快照版本号不变。
- `Overview.stats` 新增可选的 `births`（这一局里出生）、`pregnancies`（此刻怀着孩子的活人）、`pairs`（此刻在世且互认的伴侣对）。旧 API 快照没有这三个字段时界面显示 `—` 或整行不渲染，不把缺数据读成 0。
- `buildWorldProgress` 里程碑新增两项：`partnership`「第一对伴侣结成」（最早一条 `partnership` 史册的 tick，detail 为该 tick 的伴侣姓名）、`birth`「第一个新生孩子出生」（最早 `birthTick >= 0` 的孩子）。旧快照没有这类史册时自然不出现，空世界的里程碑仍为空。

### 只读展示

- `PersonDetail.lifecycle`（`PersonLifecycleView`）：现任伴侣（id、姓名、在世、成对 tick 与显示文本；开局旧关系 `pairedTick` 为 null）、本人妊娠（起止 tick/显示文本、剩余小时、另一亲本姓名）、子女列表（约年龄、`birthLabel`、在世与否）与父母列表。开局前出生的孩子 `birthTick < 0` 用「开局前约 … 年」显示，不会再把负 tick 交给 `formatTick` 抛错。
- 人物档案第五页「此刻」在「家户共用」与「伤痛录」之间新增「家与新生」：伴侣、妊娠（只对在世女性或确有妊娠者显示该行）、子女、父母；姓名可点，切人后保留当前页签。缺 `lifecycle` 的旧档案只显示一行空态说明，不补写亲属。
- 观察标签 `buildPersonTags` 把「正在妊娠」放在处境类最前（细节含预产时刻）；死者不产生标签。生活史把 `partnership`、`pregnancy`、`birth` 史册译成「结为伴侣」「怀有身孕」「孩子出生」。旧「开局已有伴侣」派生条目现在只认没有 `sinceTick` 的初始伴侣，不会把运行时新成的伴侣倒填到 tick 0。
- 右栏「此刻的河谷」顶部新增「新生 / 妊娠 / 伴侣」三格只读统计条。样式只追加在 `web/styles.css` 末尾；1440 与 390 宽均无页面横溢。

## 测试与验证

- 新增 `tests/lifecycle.test.ts` 48 项（常量和检查日、婚配、受孕、生产、确定性与全流程）、`tests/lifecycle-sim.test.ts` 2 项（真实 `WorldSimulation` 里 168 成婚、720 受孕、预产黎明生产，读模型/事件/快照恢复/旧档归一/进度里程碑）、`tests/lifecycleUi.test.ts` 8 项（统计行旧档隐藏、伴侣/妊娠/子女/父母的渲染与空态、点亲属回调）。`tests/present.test.ts` 增加妊娠标签用例，`tests/life.test.ts` 增加新史册标题与运行时伴侣不倒填的用例。
- `npm test`：**35 个测试文件、344 项全部通过**；`npm run typecheck`、`npm run build` 通过。
- `npm run verify:civic`（seed 20261224，5,000 人，512²）仍 T+1008 首次达 S4、T+1440 保持 S4，alive=4045、deaths=955、coldDeaths=869、droughtFailures=44；state hash 因新增 `pregnancy: null` 归一与 `lifecycle` 计数变为 `273677ec19c704a7e32bfe6dad9d8b535a20d07dda613402013a4e26e051f3e5`。同一 600 人旧档基线（`tests/civ-climate.test.ts`）的哈希随之更新，定居 195 人与 8 个聚落不变（tick 72 尚未到首次婚配检查）。
- 浏览器实测（临时服务 + 临时库，seed 20261224，推进到 tick 720）：顶部显示「新生 0 · 妊娠 146 · 伴侣 1,321」；P000007 风儿显示开局伴侣阿叶与正在妊娠（预产 第1年 11月1日 00:00，剩 6480 小时）；P000074 果生（运行时婚配）显示「自 第1年 1月29日 00:00 起为伴侣」且男性无妊娠行；1440×900 文档宽 1440，390×844 文档宽 385 无右溢，控制台 0 error。截图存于 `docs/screenshots/40`–`44`。
- 默认 `verify:civic` 只跑到 T+1440（第 60 日），最早受孕在 T+720、最早生产在 T+7200，所以该报告里还看不到新生儿；生产由集成测试与更长的探索验证覆盖。

## 已知边界与后续

- 只做了运行时人口循环。禀赋和情绪虽是父母均值加噪声，但没有显式基因位点、遗传病、多胎、不孕或死亡分娩风险；没有婚礼/彩礼/一夫多妻/离婚/再婚规则（仅伴侣已故后可再成婚，因为资格要求「没有活着伴侣」）；没有照料、哺乳、育儿或儿童行动差异；新生儿直接随母入家户并沿用既有家户规则。
- 婚配与受孕使用同一个 `RandomSource` 但独立 domain（`mate`/`birth`），只在新增的黎明检查时刻掷骰，既有生存/生产/结算顺序未改。
- 更长时序（数千日以上）的人口曲线、性别比与聚落规模影响尚未做长程验收；未做 8 年/100k 人测试。

## 提交记录

| commit | 内容 |
|---|---|
| `aa5b0f4` | `feat(core): add runtime lifecycle with partnership, pregnancy and birth` |

本次实现没有另写实施计划文档，按用户「子代理拉满，继续开发」「直接开发游戏文件」直接落到代码与测试；文档与截图随后单独提交。
