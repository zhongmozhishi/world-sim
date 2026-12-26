# 第 51 轮：第三阶段落地——此刻、伤痛与词条、世系树

- 日期：2026-12-26
- 状态：已实现并通过验收。规格见 [第 50 轮设计](round-50-third-phase-living-observation-design.md)（commit `a7cb924`，用户已批准）。
- 边界：仍是只读观察台。`SIM_VERSION` 保持 `0.7.0`，`package.json` 保持 `0.5.0`；没有改变生存、伤害、RandomSource 或既有结算顺序。新增的持久记录只有 `Person.afflictions` 与 `CivicField.claimedTick`，均为可选字段，旧快照可缺。

## 用户原话与落地顺序

> 除了生活史还有实时物品栏之类的。继续向第三阶段开发吧，再划十块钱额度

> 通过

范围按用户确认的「第 44 轮剩余整包」拆成三片，路线是真实分层落地，预算上限 ¥10（zju-course / quota3 看护）。用户逐片确认后按内联执行落地，每片 TDD、验证、提交后再进入下一片：

1. **此刻**：人物档案新增第五页签，只读显示此刻所在格与天气、身体、随身、归属、家户共用。
2. **伤痛、词条、史册补记**：记录真实健康损耗，派生观察者词条，把真实记录补进生活史。
3. **世系树**：保留生活史五列在册名单，新增可展开的列式树。

## 已实现

### 此刻

- 新纯函数 `buildPersonNowView(sim, person)`（`src/core/present.ts`）与 `buildPersonAfflictionViews`、`buildPersonTags`；`PersonDetail` 增加可选 `now`、`afflictions`、`tags`。`getPersonDetail` 直接使用现有状态，不另写历史。
- 「此刻」展示粒所在地块、群系、海拔、年均温、年降水、当前天气因子、饱食/水分/健康与每小时损血；干粮、蓑衣记在个人名下，户仓、四材、田块记在家户名下。没有把户仓叫成个人背包，也没有捏造背包格、物品流转或可拖拽库存。
- 已故者不返回活人体征；旧档没有气候数组或新字段时显示空态，不造数据。查看不改 tick、revision、状态哈希或随机。

### 伤痛、词条、史册补记

- 记录只在既有规则真的扣了健康的 tick 写入：饱食 ≤ 8 的 0.42、缺水 ≤ 8 的 0.5、以及小时受寒推导的损血。连续受损累加；连续 12 个完整 tick 未再受伤关闭，结束时刻为最后受损 +12；再伤开新记录；死亡关闭当前记录。没有新增疾病、伤势、医疗或新死因。
- 观察者词条按固定顺序取最多 3 条：在役债劳、受寒、饥饿、缺水、低健康、披蓑衣等处境 → 户主/有田/负债等家户身份 → 最高禀赋 ≥15、最高真实技能等级。词条由当前状态派生，不写回人物。
- `AfflictionRecord` 是持久记录；界面「伤痛录」列出全部记录（含已结束）。史册新增 `affliction` 来源（如「受寒所伤」）、田块真实 `claimedTick` 的 `field` 开垦（户册记家户分地，不记谁举锄头），以及初始 `partner` 关系的 `derived` 转记「开局已有伴侣」（不编造运行时婚配）。`LifeChronicleSource` 与 `SOURCE_LABELS` 同步。
- 人物档案仍保留旧生活史；此前「没有来源的伤痛不补写」的边界现在改为：有真实 `AfflictionRecord` 才写，旧档缺记录仍不补。

### 世系树

- 新纯函数 `buildLineageLayout(lineage)`（`src/core/lineageLayout.ts`）排五列：祖辈、父辈、同辈（本人与伴侣）、子女辈、孙辈。节点顺序稳定，不重不漏；只使用 `lineage.nodes`/`lineage.edges` 中已有关系，不补祖先或配偶。
- 新组件 `web/LineageTree.tsx` 在旧在世名单下提供可折叠树；亲子为实线，伴侣为虚线，边只画已有关系。卡片用短名、关系、约年龄、在世/已故，悬停与读屏文字保留全名；点节点切换聚焦并留在「生活史」，时间线位置保留。展开状态在相同人物档案切页/切人重载时记住。
- 只有本人或没有关系时显示空态且禁用展开；五列画布固定宽度只在树容器内部横向滚动，页面本身不横向溢出（`life-pane` 用 `minmax(0,1fr)` + `min-width:0` 约束 grid）。

## 提交记录

| commit | 内容 |
|---|---|
| `220dadb` | 第三阶段实施计划 |
| `6c3183c` | `feat: project a person's present from live state` |
| `c6f6a95` | `feat: add person now dossier tab` |
| `45e77cf` | `feat: record real exposure episodes` |
| `fb693c9` | `feat: expose afflictions and tags from real records` |
| `2741bb2` | `feat: show afflictions and observer tags in dossiers` |
| `2abaea8` | `feat: lay out lineage as five generation columns` |
| `f1d58b2` | `feat: add interactive five-generation lineage tree` |

规格提交为 `a7cb924`。本次实现相对该规格没有新增范围。

## 验证

### 自动化

- `npm test`：**32 个测试文件、284 项全部通过**（25s；基线为 29 文件 262 项）。新增 `tests/affliction.test.ts` 6 项、`tests/present.test.ts` 6 项、`tests/lineageLayout.test.ts` 7 项，并在 `tests/life.test.ts` 补 3 项。覆盖真实损耗阈值与小数直录、同时多类、跨小时累积、12 小时关闭与再伤、死亡关闭、此刻投影与旧档回退、已故、不写状态、词条排序与上限、真实属性/技能、五列布局、空态/未连边/切人聚焦。
- `npm run typecheck`：通过（应用与 web 两个 tsconfig）。
- `npm run build`：通过（37 modules，`dist/web/assets/index-CXjJLkeT.css` 84.86 kB、`index-CI43yXly.js` 921.07 kB）。
- `git diff --check`：无空白错误。
- `npm run verify:civic`（seed 20261224，5,000 人，512²）：初始化 2,794 ms，总耗时 48,039 ms；T+24 S0；T+816 S2；T+936 S3；T+1008 S4；T+1440 仍 S4，`evidence all met=true`。households=2304、fields=1048、harvestedFields=867、harvestedGrain=5720、借据 42/192/52、activeBonds=13、freedBonds=39、treasury=17；alive=4045、deaths=955、coldDeaths=869、droughtFailures=44、foodCarried=45694。`hash=b013c3eedac6eb4af21e9028a1bef37f06262fe63fcebe0bff23c928738c4aa6`。阶段时点与核心聚合数与上一轮实测一致；状态哈希变化是因为可选新记录进入快照，不是规则改道（本次未单独保存旧版完整快照逐字段 diff）。

### 浏览器实测

- 独立验证库 `.superpowers/sdd/habitation-verify.sqlite`，默认 seed 20261224；用 Playwright 驱动本机 Chrome 验收 1440×900 与 390×844。临时脚本在 `.superpowers/sdd/tmp/`，不入库。
- **此刻**：T+0168 点第五页签，P004842（小木）显示活着、格 209811、坐标 403.5/409.5、当前格海拔 200 m、此刻 11.2 °C、降水 1089.4 mm/h、口渴/耗粮/受寒因子、饱食 80.4/水分 97.6/健康 97.3、干粮 18 份、无蓑衣；户仓/四材/田块列在家户共用下（见截图 31–33）。
- **受伤与词条（T+0336 实时存档）**：P002064（水儿，60.5 岁）`afflictions` 7 条（6 已结束、1 进行中），`tags` 为「正在受寒」「户主」「韧性突出」；此刻页「伤痛录」逐条显示轻重、共损血、最低健康与起止/最近受损时刻。生活史 11 条编年含 7 条 `source-affliction`，与来源 `source-household`、`source-history` 并列；390×844 页面无横向溢出、`docW=390`（说明：此时游戏世界因推进到第 15 日已长到 4,984 活人，这是只读验收存档的状态，不是默认 T+0 的 5,000）。旧档剥离新增字段后回退不崩溃、控制台 0 error。
- **空态与旧字段**：P003718（牛儿）无伤痛、无家户、无词条，此刻页显示真实空态；旧字段剥离后 API/界面不造伤痛或词条。
- **世系树**：T+0336 的 P000001（小山）五列节点数 0/0/3/2/0（5 人、4 边），展开后树视口 313/652、页面 1440/1440；焦点列居中 `scrollLeft=162`。点「小山」子节点 P002513 后焦点变为 P002513、仍停留「生活史」且树保持展开；再点回 P000001 同样保持；折叠可恢复。P000100（阿雷）展示真实伴侣 P002680 的虚线括号与亲子实线，五列计数 0/0/3/1/0。只有本人的 P000012 显示禁用展开按钮与「只有本人，尚无世系可画；还没有可展开的世系记录。」，不画空图。
- 390×844 展开世系：`docW=innerW=bodyW=390`，树视口 352/652，可横滚至最大 `scrollLeft=300`（此时看到子女辈与孙辈列），页面不横溢；控制台 0 error。

## 截图

[31 此刻（P004842）](../screenshots/31-third-phase-now-1440.png) · [32 此刻下半：随身、户仓、田块](../screenshots/32-third-phase-now-household-1440.png) · [33 此刻 390×844](../screenshots/33-third-phase-now-390.png) · [34 伤痛录与观察者词条（P002064，T+0336）](../screenshots/34-third-phase-afflictions-tags-1440.png) · [35 史册里的伤痛线索](../screenshots/35-third-phase-affliction-chronicle-1440.png) · [36 无伤痛无家户的空态](../screenshots/36-third-phase-empty-now-tags-1440.png) · [37 五代世系树（P000001）](../screenshots/37-third-phase-lineage-tree-1440.png) · [38 世系树 390×844（横滚到子女/孙辈）](../screenshots/38-third-phase-lineage-tree-390.png) · [39 只有本人的世系空态](../screenshots/39-third-phase-lineage-single-1440.png)

## 未做与边界

- 没有新增背包格、物品转移、拖拽、穿戴/赠送/交易；「随身」仍是 `carryingFood` 与蓑衣，户仓/四材/田块是家户共用，不是个人物品。
- 没有新增伤病因果（只记既有饥饿、缺水、受寒），没有医疗、康复、慢性病或新死因；旧快照不会倒推往事。
- 没有运行时婚配、诉讼或新事件日志；世界里的伴侣/共育关系仍按现有规则产生，史册只如实转记来源。
- 没有新增家谱导出、第三方图库或 LLM 传记；没有做 8 年 / 100k 人验收。
