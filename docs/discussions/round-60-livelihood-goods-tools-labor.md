# 第 60 轮：生计——衣有皮裘、手上有工具、成年人有主业

- 日期：2026-12-27
- 状态：已实现并通过验收。规格：[2026-12-27-livelihood-goods-tools-labor-design.md](../superpowers/specs/2026-12-27-livelihood-goods-tools-labor-design.md)
- 边界：本轮只做「衣 → 工具 → 分工」三段。集市/交换、器物与衣着的 3D 外观、比例尺与环境痕迹没有做。

## 用户原话

> 为什么我没有发现任何人穿着衣服？你是不是没有把一些工具逻辑写进个体代码里面？还有就是除了蓑衣还有皮草之类的啊，还有为什么自始至终没有出现贸易和分工行为

> 开始吧，分子代理一起开工

上一轮助手的排期是：先衣着补来源 → 分工 → 交换 → 小人。本轮把前两段做完，并让工具真的进入个人。

## 做了什么

### 1. 衣的第二个来源：狩猎 → 兽皮 → 皮裘

- 新模块 `src/core/occupation.ts` 给每个合格成年人一个主业；`src/core/items.ts` 里 `huntHour` 让 `hunter` 在主行动时隙掷猎：检定失败无获，成功带回 1 张兽皮（持石矛 +1 并扣 1 点耐久），F02 成功 +3、失败 +1 经验。
- 兽皮记在家户名下（`livelihood.pelts[householdId]`），不是个人背包。家户攒到 3 张皮，由会制裘的成员（`L02`/`L04`/`L05`/`L06` 任一 ≥1 级，或 `artisan`）在行动时隙做成一件皮裘。
- 皮裘 60% 防寒（蓑衣仍是 30%），受寒时磨损 1/12960 每小时。优先给同户没穿外衣的最冷成员；已经有外衣的人不换新的。
- 「此刻」页随身一栏显示 `蓑衣`/`皮裘`/`没有外衣`，生活史家当显示同一名称；文明志「材料与适应」分列两种外衣的人数。

### 2. 个人石工具

- `livelihood.tools[personId]` 是个人拥有的工具清单：`stoneAxe` 石斧（木 2 石 1，耐久 24）、`stoneHoe` 石锄（木 1 石 2，耐久 30）、`spear` 石矛（木 1 石 1，耐久 24）。
- 有手艺的人（`artisan` 或 `L06 ≥ 1`）用行动时隙做工具，面向**整个聚落**找最缺的人：猎户缺矛 → 有田户的农人缺锄 → 匠人/杂工缺斧。缺哪样料，就地采一份（石斧、石锄、石矛的硬料可到聚落 8 格内河边卵石地捡）；采不到就停手，不改状态、不赊账。
- 工具真的参与判定：石矛让狩猎检定 +1；石锄在播种时让本次预估收成 +1；石斧采木一次得 2 份（原本 1 份）。用一次扣一点耐久，扣到 0 就消失并记一条「用坏」账。
- 造工具/狩猎/分工/学艺/用坏都进 `livelihood.ledger`，下一片的交换可以直接复用这里（已预留 `trade` 类目）。

### 3. 分工

- 只有活着的、已定居的、16 岁及以上、无在役债劳的成年人才有主业；孩子、散居者、债劳者不分工。
- 每天黎明（`dawn`）确定性分配：先清掉不再合格的条目；有田户没有农人就指定第一位合格成年人当农人；其余没主业的人按技能优先序 `匠人 → 猎户 → 农人 → 采食者 → 杂工` 给职业；已有专门职业不改。
- 旧规则下开局几乎人人靠 F01 采食，分工只给一次就永不变，实测 T+1440 仍是 0 猎户 0 匠人。现在改成：`forager`/`laborer` 在学艺账里学会专门手艺后，次日黎明改行并记一条 `job` 账。`tests/occupation.test.ts` 有这条回归。
- 主业改变行为而不是只换标签：非采食者只在随身粮少于 8 份时才顺手采野菜（把时隙让给主业）；猎户在主时隙之间射猎；农人照旧由户内第一个合格出工人负责田；匠人/杂工在既有的适应工程时隙里制衣、做工具、采料。
- `PersonNowView.occupation` 与 `PersonDetail.occupation` 是只读投影；「此刻」档案显示「主业 农人/匠人/…」一行，已故者不显示活人数值。

## 改了哪些文件

- 新增：`src/core/livelihood.ts`（状态、归一化、账本）、`src/core/items.ts`（工具、狩猎、制作）、`src/core/occupation.ts`（分工、兜底采集）、`tests/occupation.test.ts`、`tests/items.test.ts`、本规格与本文、`docs/screenshots/51-round60-livelihood-now-1440.png`、`52-round60-livelihood-now-390.png`。
- 修改：`src/core/adaptation.ts`（皮裘、兽皮、制作、卵石、石锄）、`src/core/civ.ts`（石锄 +1、狩猎顺序）、`src/core/simulation.ts`（黎明分工、行动顺序 `tryForage → huntHour（仅猎户）→ civilizationHour → adaptationHour`）、`src/core/contracts.ts`、`src/core/life.ts`、`src/core/present.ts`（只读投影）、`web/App.tsx`、`web/LifeDossier.tsx`、`web/PersonNowDossier.tsx`、`web/CivicDossier.tsx`、`tests/adaptation.test.ts`、`tests/civ-climate.test.ts`。

## 验收

- `npm test`：**39 个测试文件、422 项全部通过**（新增 `tests/occupation.test.ts` 与 `tests/items.test.ts`；旧的蓑衣/旧快照哈希断言按新行为更新，原因写在测试注释里）。
- `npm run typecheck`、`npm run build` 通过（产物 `dist/web/assets/index-ChihclAB.js`）。
- `npm run verify:civic`（seed 20261224，5,000 人，512²）：T+24 S0 → T+816 S2 → T+888 S4，T+1440 仍 S4、evidence all met=true；alive=4470、deaths=530、coldDeaths=432、droughtFailures=42、foodCarried=42516；hash `8a0963703ac9fc0d842a1457fda5b25c0f1ad9375864fee57f912267b507d5a4`（新字段改变快照）。
- 自然推演实测（同 seed，5,000 人，512²，T+1440，`.superpowers/sdd/tmp/livelihood-probe.ts`）：
  - 主业：农人 1168 / 采食者 37 / 猎户 128 / 匠人 1319 / 杂工 0；
  - 工具 1508 件：石斧 1282 + 石锄 72 + 石矛 154；
  - 外衣：蓑衣 1627 件 + 皮裘 4 件（皮裘只有 4 件是因为规则先给「最冷的无衣成员」，不是制作失败）；
  - 兽皮 59277 张，180 户有皮；F02 学会 279 人，L06 学会 1575 人；
  - 生计账：分工 4414 / 狩猎 32037 / 学艺 6501 / 制作 2571 / 用坏 1059。
- 浏览器实测（Playwright，把新构建起在临时端口 8789、读临时拷贝的旧存档 world.sqlite；用 `POST /api/step` 推进到 T+2593 让黎明分工先跑一轮）：此刻页显示主业「农人」，P000001 小山；1440×900 docW=1440、390×844 docW=390，无横溢，控制台 0 error。

## 已知边界

- 3D 小人现在仍是同一个方块外观，不显示衣着或手持工具；工具/外衣目前只在人物「此刻」与生活史面板里看得到。
- 没有集市、以物易物或价钱；「trade」账类目只是预留。
- 旧存档可以直接打开：缺 `livelihood` 的档案在下一个黎明自动补分工，不补造过去的账。
