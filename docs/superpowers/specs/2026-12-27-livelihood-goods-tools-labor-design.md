# 生计：衣、工具与分工 —— 设计（第 60 轮，2026-12-27）

## 缘起

用户第 59 轮把「让世界更丰富」展开成四件事：就业 / 技能 / 衣物、工具 / 交换，并要求「继续向成熟方向发展」。
随后补充：比例尺/环境两片往后放，先做「衣着补来源 → 分工 → 交换 → 小人」。用户看到前一片方案后说「开始吧，分子代理一起开工」。

本片是第一片+第二片的地基：**让衣物有第二个来源（狩猎→毛皮→皮裘）、让成年人有明确的主业、让手上的工具真的影响产出**。交换和小人外观在后续片里接上本片的数据。

## 铁律（沿用前几轮）

- 一切只从真实的模拟状态出发，不编造事实。旧快照缺 `livelihood` 时补空状态，不报错。
- 不改既有规则阈值：饱食、水分、受寒、健康损耗的公式与常数一律不动；新东西只能**减少**损耗（更好的衣物）或**增加**产出/经验，不能偷偷加新死法。
- 不改 `RandomSource` 的使用方式：新行为要么确定性，要么用自己的 action id 取骰；不得改变旧流程的随机序列（旧测试以固定种子比对）。
- 旧测试的公开常量（`RAINCOAT_*`、`MATERIAL_IDS`、`MATERIAL_LABELS`、`WORK_SPECS`、`emptyStock()`）保持原值/原形状。
- 每个新字段用可选或带 `normalize` 的方式进入状态，旧存档可读。

## 一、衣（在既有 `adaptation.outfits` 上长）

`AdaptationOutfit.item` 扩成 `OutfitKind = 'raincoat' | 'furcoat'`。每人一件外衣，仍放在 `sim.civ.adaptation.outfits[personId]`。

| 衣物 | 防护 | 每受寒小时磨损 | 用料 | 说明 |
| --- | --- | --- | --- | --- |
| 蓑衣 raincoat | 0.30 | 1/8640 | 草纤维 4（户材料） | 既有，不变 |
| 皮裘 furcoat | 0.60 | 1/12960 | 兽皮 3（户兽皮） | 新增 |

- `OUTFIT_SPECS: Record<OutfitKind, {label, protection, wearPerColdHour}>`，`outfitProtection` 与 `wearOutfitsForColdHour` 都改成查表；`RAINCOAT_*` 常量保留并等于表中对应值。
- **兽皮（pelts）**：新户级材料，放在 `livelihood.pelts[householdId]`（数量，整数）。不从 `MATERIAL_IDS` 里加，旧断言不受影响。
- **狩猎**：主业为 `hunter`（猎户）的成年人，每个行动时隙做一次 `huntHour(sim, person, T)`：
  - 用 `resolveCheck`（新 `actionId: 'ACT-HUNT'`），属性取体力相关项，技能取 `F02`（狩猎）的等级；出手一次则该时隙结束（返回 true 表示「这人这隙在打猎」）。
  - 成功：该户兽皮 +1；带石矛（见下）再 +1。每次都让 `F02` 得少量经验（成功多、失败少）。
  - 失败：该时隙也过去了（返回 true），不产生东西。
  - 只有猎户才打猎；不新增动物个体，这是和野生采集同级的粗粒度产出。
- **制裘**：`adaptationHour` 里受寒缺衣的户，先看兽皮：>=
  `FURCOAT_PELTS` 且有会做的人（`L04`/`L05`/`L06`/`L02` 任一 grade≥1）→ 扣兽皮做皮裘给最冷的无衣成员；否则走原有蓑衣路径（采纤维 4 → 有 L02/L06 者缝）。
- **学手艺（不让户卡死）**：无手艺的成年人在该户草纤维已够 4 份、又受寒缺衣时，可以「边做边学」：`L06` 加 25 经验（grade 0 时），满 100 升 grade 1；这次只是学，不产衣、不扣料、返回 false。达到 1 级后下一隙就能缝。经验规则沿用技能既有语义：`grade>=1` 才算会。这个「学」只在真有受寒缺衣成员时才发生。
- `PersonDetail.outfit` / `AdaptationOverview.outfits` / `PresentView`/`LifeDossier` 里的 `item: 'raincoat'` 字面量随 `OutfitKind` 放宽；label 取 `OUTFIT_SPECS[item].label`。

## 二、工具（个人所有，放在 `livelihood.tools[personId]`）

| 工具 | 用料（户材料） | 耐久（次） | 效果 |
| --- | --- | --- | --- |
| 石斧 stoneAxe | 木料 2 + 石料 1 | 24 | 本人采集木料时多 +1 木料 |
| 石锄 stoneHoe | 木料 1 + 石料 2 | 30 | 本人下种的那块田基础产量 +1 |
| 石矛 spear | 木料 1 + 石料 1 | 24 | 打猎：检定 +1，成功时兽皮再 +1 |

- 数据：`PersonalTool { id: 'TL1'…, kind, durability, maxDurability, madeTick, madeBy }`，id 来自 `livelihood.seq`（与 `ledger` 的 `LL1` 号码分开计数，见 `livelihood.ts`）。
- **制作**：`adaptationHour` 在既有的「受寒制衣」流程之后、公共工程流程之前走 `craftToolsHour`：自由成年人且（主业为匠人 `job === 'artisan'`，或 `L06` grade≥1）→ 给**同聚落**缺工具的人做：
  - 需求按主次（本户排第一，其余同聚落家户按 `civ.households` 顺序）：猎户缺矛 → 有田户（`ownsField`）的农人缺锄 → 匠人/杂工缺斧。工具是给「那个需要的人」做的；每人每类只做一件（`tools[personId]` 里同 kind 只留一件）。
  - 只给本户做不行：真实 5000 人档里猎户和匠人几乎从不在同一户（T+216：161 户有猎户、1151 户有匠人，兼有的只有 1 户），矛和锄永远做不出来。所以扫描范围是整座聚落（本户先看）。
  - 只认 artisan 主业也不行：真实档里有田的 35 个聚落一个制作者都没有（有田户的唯一成人被分工顶上 farmer），石锄永远做不出来。所以资格照本条写为「artisan 或 L06 grade≥1」。
  - 工料出自制作者自己的户仓（`adaptation.materials[householdId]`）。够料就扣料、给需要的人追加工具、记 `craft` 账。
  - 缺料时：没有传 gatherer（纯规则/单测）→ 返回 false，不采料、不赊账、不改状态；真实模拟传 gatherer → 这一隙就地在可采地类里采缺的那一份材料（能采就 +1 并占掉这一隙，不硬造库存）；采不到就返回 false。
  - 石料除了原有可采地类，制工具时可拾河边卵石：`gatherOneMaterial(sim, householdId, material, actor?, allowRiverStone?)` 第 5 参只在工具制作传 `true`——聚落半径 8 格内有陆地格且 `waterDist` 在 1..2 时视为有卵石（`riverStoneAvailable`）。只有工具制作能用卵石，其它采集路径照旧。
- **耐久**：工具被使用一次（生效一次）`durability -= 1`；到 0 从记录中删除并记一条 `broken` 事件（ledger）。
- **效果接入点**（由 lead 在共享文件里接线，items.ts 提供纯函数）：
  - `gatherOneMaterial(sim, householdId, material, actor?)`（可选第 4 参）：`actor` 持石斧且 `material === 'wood'` → 本次 +2；用一次石斧扣 1 耐久。
  - 下种：`sowField` 里用种田人的石锄 → 那块田 `yieldEstimate +1`；用一次扣 1 耐久。
  - 打猎：`huntHour` 内取矛加成；用一次扣 1 耐久。

## 三、分工（`src/core/occupation.ts`，lead 接线）

`OccupationKind = 'farmer' | 'forager' | 'hunter' | 'artisan' | 'laborer'`，中文名：农人 / 采食者 / 猎户 / 匠人 / 杂工。

- **谁能有主业**：活着的、已定居的、16 岁及以上、无在役债劳的成年人。孩子、散居者、债劳者不分工。
- **分配规则**（确定性，不用骰）：每 24 小时（`dawn`）扫一遍：先清掉死的、离户的、不再合格的条目；再逐户补：
  1. 有田的户若没有任何 `farmer` 主业成员，把户内第一个合格自由成人（`eligible[0]`，与 `chosenFieldWorker` 同序）定为 `farmer`（原先分了别的也改过来）；已有农人的户不动。
  2. 其余还没有主业的成年人按技能（越专门越先）：`L02/L06/L04/L05` 任一 grade≥1 → `artisan`；`F02` grade≥1 → `hunter`；`F04` grade≥1 → `farmer`；`F01` grade≥1 → `forager`；都没有 → `laborer`。
  3. 已有专门主业（`farmer`/`hunter`/`artisan`）且仍合格的人不改行；已有 `forager`/`laborer` 的人后来学会了专门手艺（`chooseOccupation` 给出 `artisan`/`hunter`/`farmer`）时，当日 dawn 改行并记一条 `job` 账。没有这条例，开局几乎人人 F01 的旧分工永不变——T+1440 实测仍是 0 猎户、0 匠人。
  4. 每次真正新增/改职追加一条 `job` 生计账；清理条目不记账。无田的户不强制 farmer。
- **主业的影响**（要真的影响行为，不只是标签）：
  - `forager`：`tryForage` 的携带上限 18 照旧；**其他有主业的人只在自存不足 `SUBSISTENCE_FORAGE_AT = 8` 份时才顺手采**（不挨饿，但把时间让给主业）。未定居者、没主业的未成年人照旧采。
  - `farmer`：`chosenFieldWorker` 仍从户内按原顺序选第一个合格成人（不改旧规则）；但若该户有持石锄的 `farmer`，就用石锄加成（上面二）。
  - `hunter`：`act` 里在 `tryForage` 之后、`civilizationHour` 之前调用 `huntHour`；回来 true 就占掉这个行动时隙（不再下田/做工，但 fieldWork 之后？见下）。**顺序**：`tryForage` → `huntHour`（仅 hunter）→ `civilizationHour` → `adaptationHour`。
  - `artisan`：`adaptationHour` 里能制衣/制工具（沿用既有技能门槛，artisan 身份可替代 `L06` 的 grade≥1 判定去制工具）。
  - `laborer`：公共工程（井/渠/池）的采料、投料、施工照旧由 `adaptationHour` 做——他们是最没有专门手艺的人，空时隙自然是他们。
- **可见**：`PersonNowView` / `PersonDetail` 加 `occupation?: {job, label, sinceTick} | null`；「此刻」页显示一行。已故者保留死前主业不显示数值。
- **测试**：`ensureOccupations` 的纯逻辑、确定性、清理、有田户必有一农；`tryForage` 的非采食者阈值；hunter 的狩猎产出/经验/耐久。行为改变导致旧断言变化时，改测试要说明原因。

## 四、先不做（下一片）

- 集市/交换、器物在 3D 里的外观（小人与衣着颜色）、比例尺——本轮不做，不让它们拖住前两片。
- 数据与视图保持可扩展：`livelihood.ledger` 预留 `trade` 类目，后续交换直接复用。

## 实装记录（2026-12-27）

以上正文已按实装口径改写（制作范围＝整聚落、资格＝artisan 或 L06≥1、缺料就地采一份、工具制作可拾河边卵石、分工允许 forager/laborer 学会专门手艺后改行）。

- 新模块：`src/core/livelihood.ts`（状态、常量、记账、`normalizeLivelihood`）、`src/core/items.ts`（工具/狩猎/制作）、`src/core/occupation.ts`（分工、兜底采集）。
- 接入：`src/core/adaptation.ts`（皮裘、兽皮、制裘、制作、卵石、石锄加成）、`src/core/civ.ts`（`sowField` 石锄 +1、`huntHour` 顺序）、`src/core/simulation.ts`（dawn 分工、act 顺序）、`src/core/life.ts`/`present.ts`/`contracts.ts`（只读投影：外衣 label、主业、工具）。
- 界面：人物「此刻」显示主业与随身外衣（蓑衣/皮裘/没有）；生活史外衣名称随 item；文明志「材料与适应」分列蓑衣/皮裘人数。
- 测试：`tests/items.test.ts`、`tests/occupation.test.ts` 新增；`tests/adaptation.test.ts`/`tests/civ-climate.test.ts` 更新了旧断言（原来是「只能做蓑衣」与旧快照哈希）。`npm test` 39 个文件 422 项通过，`npm run typecheck`、`npm run build`、`npm run verify:civic` 通过。
- 实测（seed 20261224，5000 人，512²，T+1440）：主业 农人 1168 / 采食者 37 / 猎户 128 / 匠人 1319 / 杂工 0；工具 1508 件＝石斧 1282 + 石锄 72 + 石矛 154；外衣 蓑衣 1627 + 皮裘 4；兽皮 59277 张（180 户）；生计账 分工 4414 / 狩猎 32037 / 学艺 6501 / 制作 2571 / 用坏 1059。皮裘只有 4 件是规格里「先给最冷的无衣成员」的口径所致，不是制作失败。
- 仍未做（下一片）：集市/交换、器物与衣着的 3D 外观、比例尺与环境痕迹。
