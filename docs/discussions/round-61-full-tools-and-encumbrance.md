# 第 61 轮：工具全套、随身负重与捕鱼

- 日期：2026-12-27
- 状态：已实现并通过验收。规格：[2026-12-27-full-tools-and-encumbrance-design.md](../superpowers/specs/2026-12-27-full-tools-and-encumbrance-design.md)；计划：[2026-12-27-full-tools-and-encumbrance.md](../superpowers/plans/2026-12-27-full-tools-and-encumbrance.md)
- 边界：本轮补的是工具/渔具在规则里的覆盖、随身负重与捕鱼，不是器物外观或交换。行当倾向、专精回看和师徒仍留待下一轮。

## 用户原话

> 我突然想起不仅是农耕用具，渔猎什么的都需要工具啊？工具你是不是都没有做

> 全部都补，多开子代理

> 携带工具和篓等会导致一些基础负重和额外负载能力，你应该能想象‘

> 继续

上一轮只有石斧、石锄、石矛三件。采集（F01）没有工具，模拟里也没有捕鱼。本轮把工具补到 10 件，并给随身物品加重量与容量。

## 做了什么

### 1. 工具目录从 3 件扩到 10 件

| 工具 | 材料 | 耐久 | 重 | 效果 |
|---|---|---:|---:|---|
| 石斧 `stoneAxe` | 木 2 石 1 | 24 | 2 | 采木料得 2 份（原效果），采到耗 1 |
| 石锄 `stoneHoe` | 木 1 石 2 | 30 | 2 | 下种时该田估产 +1（原效果），耗 1 |
| 石矛 `spear` | 木 1 石 1 | 24 | 1 | 狩猎检定 +1，成功多 1 张皮；成功耗 1 |
| 弓 `bow` | 木 2 纤维 2 | 30 | 1 | 狩猎检定 +2，成功多 1 张皮；每次出猎（成败）耗 1 |
| 挖掘棒 `diggingStick` | 木 2 | 30 | 1 | 采集 F01 成功时多带 1 份口粮；成功耗 1 |
| 背篓 `basket` | 纤维 5 木 1 | 40 | 1 | 携带上限 +6，不因使用掉耐久 |
| 鱼钩 `fishHook` | 石 1 纤维 1 | 30 | 0 | 捕鱼检定 +1，成功多 1 条鱼；成功耗 1 |
| 渔网 `fishingNet` | 纤维 5 木 1 | 20 | 2 | 捕鱼检定 +2，成功多 2 条鱼；成功耗 1 |
| 骨针 `boneNeedle` | 石 1 纤维 1 | 24 | 0 | 做蓑衣纤维 4→3、皮裘兽皮 3→2；每做一件耗 1 |
| 石凿 `adze` | 石 2 木 1 | 24 | 1 | 做任何工具时木料少扣 1 份（原木料 >0 才省）；每做一件耗 1 |

- 弓与石矛都在手时，猎户出猎只用弓，不叠矛的加成也不耗矛；都没有就是徒手。渔网与鱼钩都在手时，只用渔网（+2 检定、+2 条），不叠钩。
- `huntHour` 在狩猎检定、兽皮产出和耐久上接新工具；`adaptationHour` 接骨针省料；`craftToolsHour` 接石凿省料；`tryForage` 接挖掘棒。
- `craftToolsHour` 仍是聚落里先补最缺的人，按 弓 → 矛 → 渔网 → 鱼钩 → 石锄（有田户农人）→ 挖掘棒 → 背篓 → 骨针 → 石凿 → 石斧 的次序找需求；缺料就地采一份，采不到就停手。

### 2. 随身负重

- 基础携带上限 `BASE_CARRY_CAPACITY = 18`（沿用原来的采集封顶，不另起炉灶）。
- 容量 = 18 + 自带工具的 `capacityBonus`（背篓 +6）；工具重量 = 自带工具 `weight` 之和。`load = carryingFood + toolWeight`，还能装的口粮 `foodRoom = max(0, capacity − toolWeight)`。背篓加 6 容量、自占 1 重，净 +5 份口粮位；石锄占 2 份位置。
- 采集入口先判 `carryingFood >= foodRoom` 就停；成功后 `carryingFood = min(before + take, foodRoom)`。**地块的存量仍按原先的 take 扣**，负重只封顶人物携带，不改变采集消耗存量；捕鱼入账也只到 `foodRoom` 封顶。
- 负重是派生值，不加存档字段。旧档没有工具的按无工具算；旧档已超重的只是不能再采，吃粮与分粮不受影响。制作工具可能让持有者超重（工具到账后食物位变少），不强行丢弃或倒扣口粮。

### 3. 新行当「渔户」与捕鱼

- `OccupationKind` 加 `fisher`（渔户）。分工顺序：手艺（L02/L06/L04/L05 ≥1）→ 匠人；F02 ≥1 → 猎户；**F03 ≥1 → 渔户**；F04 ≥1 → 农人；F01 ≥1 → 采食者；否则杂工。`forager`/`laborer` 学会或抽到 F03 的，次日黎明改行并记 `job` 账。
- 新 `src/core/fishing.ts`：已定居、有家户、无在役债劳、16 岁以上的渔户在主行动时隙捕鱼。家在 5×5 范围内找有水（`heights < waterLevel`）的格，取当前鱼量最多的一格；每格鱼量 `FISH_CAP = 12`，新水格默认为 12，只有捕过的格才入 `livelihood.fishStock` 并在每天黎明回补 1 条（封顶 12）。
- 鱼篓位置不够、找不到水格或最高鱼量不足 1 条时就停手，不耗骰、不记账。检定是 `DEX + F03`，DC 11，渔网 +2 / 鱼钩 +1；徒手也可尝试（无加成）。成功得 1 + 1d2 条（暴击再 +1），再用网 +2 / 钩 +1，受 `floor(鱼量)` 与剩余食物位截断；F03 经验 += 实得条数，失败 +1。成功才耗渔具 1 点耐久。
- 捕鱼记 `fish` 账（例：`木儿 用渔网捕到 1 条鱼`）；鱼直接进 `carryingFood`，与谷粮共用同一份随身口粮，不另开食物类型。旧行为里非采食者只在粮少于 8 份时兜底采集的规则不变。

### 4. 契约与界面

- `PersonNowView` 加可选字段 `carry`（`food/foodRoom/toolWeight/capacity/load`）与 `tools`（`kind/label/durability/maxDurability/weight`）。仅由工具与 `carryingFood` 派生，不改模拟、存档或随机；旧快照缺字段时 UI 不渲染这两行。
- 人物「此刻」页的「随身」块新增：
  - `负重 14 / 18（工具占 2 份）` 与 `还能再带 4 份`；
  - `工具：石矛（24/24）· 弓（7/30）`，没有工具时显示 `身上没有工具`。
- 顶部统计条的渔户数与职业投影包含新职业；`OccupationRecord`、`OCCUPATION_LABELS` 与 `PersonNowView` 的联合类型同步扩展。

## 改了哪些文件

- 新增：`src/core/fishing.ts`、`tests/fishing.test.ts`、`tests/tools-coverage.test.ts`、`tests/present-carry.test.ts`、本记录与三张截图。
- 修改：`src/core/adaptation.ts`（骨针省料、旧工具链衔接）、`src/core/contracts.ts`（职业/负重/工具投影）、`src/core/items.ts`（10 件工具、需求优先级、负重函数）、`src/core/occupation.ts`（渔户与改行）、`src/core/present.ts`（此刻页负重/工具投影）、`src/core/simulation.ts`（捕鱼时隙、黎明鱼量回补、采集入口负重与挖掘棒）、`tests/civ-climate.test.ts`、`tests/items.test.ts`、`tests/occupation.test.ts`、`web/PersonNowDossier.tsx`、`web/styles.css`。
- 旧的 `tests/civ-climate.test.ts` 基线快照 hash 从 `079c…` 更新为 `df20…`，原因仅是 `livelihood.fishStock` 的空对象进入快照；删去该空对象重新哈希仍回到旧值，定居 198 人与 8 个聚落不变。该轮 `verify:civic` 最终 hash 为 `c0945077…`。

## 验收

- `npm test`：**42 个测试文件、476 项全部通过**（新增 `tests/fishing.test.ts` 21 项、`tests/tools-coverage.test.ts` 20 项、`tests/present-carry.test.ts` 11 项；旧 `tests/items.test.ts`、`tests/occupation.test.ts` 的合法期望按新规则更新）。
- `npm run typecheck` 通过（核心与 web 两个 tsconfig 均无错）、`npm run build` 成功（`dist/web/assets/index-BIB3tYGx.js` 934.21 kB）。
- `npm run verify:civic`（seed 20261224，5,000 人，512²）：T+24 S0 → T+816 S2 → T+888 S4，T+1440 仍 S4、evidence all met=true；alive=4470、deaths=530、coldDeaths=432、droughtFailures=42、foodCarried=43781，hash `c09450778dd9e49d15dc3f18a36461921aa2b83d2a05b27ee0420364a63c476e`。
- 自然推演实测（同 seed，5,000 人，512²，T+1440，`.superpowers/sdd/tmp/r61-probe.ts`）：
  - 主业：农人 1158 / 采食者 36 / 猎户 128 / 匠人 1205 / 渔户 125 / 杂工 0；
  - 十种工具全部出现，存活共 5743 件：石斧 1171、石锄 72、石矛 154、弓 151、渔网 120、鱼钩 120、骨针 1430、石凿 1403、挖掘棒 610、背篓 512；
  - 捕鱼账 1100 条，已捕过水格 109 个，鱼量合计 1307 条；渔网在 T+480 已出现（账 187 条）；
  - 蓑衣 1627 件 + 皮裘 4 件；生计账：分工 4294 / 狩猎 34462 / 捕鱼 1100 / 学艺 6500 / 制作 7194 / 用坏 1447。
  - 对照 T+240：渔户 126、捕鱼账 130、鱼量 872；石锄要等到后期才出现，十种工具都在 T+1440 前出现。
- 浏览器实测（Playwright，用新构建起临时服务 8790、临时库 fresh world 到 T+336，没有动用户存档）：P000003 风儿（小麦之女）背包显示 `负重 14 / 18（工具占 2 份）还能再带 4 份` 和 `工具：石矛（24/24）· 弓（7/30）`；P000001 小山（无工具）显示 `身上没有工具`；`docW=innerW=1440`、`docW=innerW=390`，无横向溢出，控制台 0 error。截图：[带工具此刻 1440](../screenshots/53-round61-tools-now-1440.png)、[带工具此刻 390](../screenshots/54-round61-tools-now-390.png)、[无工具空态 1440](../screenshots/55-round61-tools-empty-1440.png)。
- 兼容性：用户原有旧存档（T+2568，之前没有 `livelihood`）在新服务下可直接打开，人物的 `now.tools=[]`；`carry` 按无工具回退为 15/18，不报错。它是旧档，不补造第 61 轮以前的工具。

## 已知边界

- 没有器物外观/手持模型，工具只在「此刻」文字与生活史/账本中可见；没有工具交易、修理、渔获保存或鱼市。
- 鱼与谷共用 `carryingFood`，不演出口粮品质、腐败或料理；鱼量回补只覆盖捕过的水格，未捕过的水格仍按默认 12 条（不写表）。
- 工具占负重后可能让旧持工具者超过容量，只能暂停采集；没有自动丢弃或强制调剂。背篓不会因使用掉耐久。
- 行当倾向 + 专精回看 + 师徒（此前已批准的下一块）尚未实现，排在本轮之后；`trade` 账类目仍是预留。
