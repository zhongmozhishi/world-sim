# 第 61 轮：工具全套、随身负重与捕鱼（设计）

日期：2026-12-27。依据：用户 m15445 质疑工具只覆盖农耕；m15458「全部都补，多开子代理」；m15481「携带工具和篓等会导致一些基础负重和额外负载能力」。
上一轮（第 60 轮，commit 902543a）只有石斧、石锄、石矛三件；采集（F01）没有工具，模拟里也没有捕鱼。这一轮把工具补到每个吃饭的手艺都有家伙，并给随身物品加重量与容量。

## 1. 范围

做：工具目录 3 → 10 件；随身负重（工具占重量、背篓加容量）；新行当「渔户」与新活动「捕鱼」；骨针、石凿改已有流程的成本；「此刻」页与契约展示负重和工具。
不做：行当倾向评分与师徒（另轮）；渔业以外的产业链（养鱼、晒鱼、鱼市）；工具交易。

## 2. 工具总表

`ToolKind`（`src/core/livelihood.ts`）扩为：
`'stoneAxe' | 'stoneHoe' | 'spear' | 'bow' | 'diggingStick' | 'basket' | 'fishHook' | 'fishingNet' | 'boneNeedle' | 'adze'`。

`TOOL_SPECS`（`src/core/items.ts`）的每条加 `weight: number` 与可选 `capacityBonus?: number`。材料仍只来自户仓四材（fiber/wood/stone/clay）。

| kind | 名 | 料 | 耐久 | 重 | 效果 |
|---|---|---|---|---:|---|
| stoneAxe | 石斧 | 木 2 石 1 | 24 | 2 | 采木料 +2 份（原效果），采到耗 1 |
| stoneHoe | 石锄 | 木 1 石 2 | 30 | 2 | 下种时这块田估产 +1（原效果），耗 1 |
| spear | 石矛 | 木 1 石 1 | 24 | 1 | 狩猎检定 +1，成功多 1 张皮，成功耗 1（原效果） |
| bow | 弓 | 木 2 纤维 2 | 30 | 1 | 狩猎检定 +2，成功多 1 张皮；**每次出猎**（成败）耗 1 |
| diggingStick | 挖掘棒 | 木 2 | 30 | 1 | 采集 F01 检定成功时多带 1 份口粮，成功耗 1 |
| basket | 背篓 | 纤维 5 木 1 | 40 | 1 | 携带上限 +6；不因使用掉耐久 |
| fishHook | 鱼钩 | 石 1 纤维 1 | 30 | 0 | 捕鱼检定 +1，成功多 1 条鱼，成功耗 1 |
| fishingNet | 渔网 | 纤维 5 木 1 | 20 | 2 | 捕鱼检定 +2，成功多 2 条鱼，成功耗 1 |
| boneNeedle | 骨针 | 石 1 纤维 1 | 24 | 0 | 做雨蓑 4→3 纤维、皮裘 3→2 张兽皮；每做一件耗 1 |
| adze | 石凿 | 石 2 木 1 | 24 | 1 | 做任何工具时木料少扣 1 份（原本木料 >0 的才省）；每做一件耗 1 |

- 弓与石矛都由猎户带；出猎时若持弓就 **只用弓**（不吃矛的加成也不耗矛），否则用矛，都没有就是裸手。
- 渔网与鱼钩都有时只用网（+2 检定、+2 条），不再叠钩。
- 全部工具仍经 `grantTool` 发、`useTool` 磨；坏的账仍是 `broken`。

## 3. 随身负重

- `BASE_CARRY_CAPACITY = 18`（与原先采集上限 18 相同，不另起炉灶）。
- `capacity(person, state) = 18 + Σ 自带工具的 capacityBonus`（只看 `livelihood.tools[personId]` 里存在的工具）。
- `toolWeight(person, state) = Σ weight(工具)`。
- `load = carryingFood + toolWeight`；`foodRoom = max(0, capacity − toolWeight)`，即还能装多少份口粮。
- 采集 `tryForage`：入口判 `carryingFood >= foodRoom` 就停；成功后 `carryingFood = min(before + take, foodRoom)`。超出的留在原地（同原先到 18 份封顶的口径）。
- 捕鱼成功后入账同样只进到 `foodRoom` 封顶（见 §5）。
- 工具重量一直算：拿石锄少装 2 份口粮；背篓 +6 容量、自占 1 重，净 +5。
- 负重是派生的，**不加存档字段**；旧档只有 carryingFood，按手里的工具现算。旧档若已超重（例如 17 份还拿着石锄），只是不能再采，吃粮不受影响。
- 常量与纯函数放 `src/core/items.ts`：`BASE_CARRY_CAPACITY`、`toolWeight(sim, personId)`、`carryCapacity(sim, personId)`、`foodRoom(sim, personId)`。

## 4. 捕鱼：新行当「渔户」

- `OccupationKind` 加 `'fisher'`，`OCCUPATION_LABELS.fisher = '渔户'`。`OCCUPATION_KINDS` 同加。
- `chooseOccupation` 顺序：手艺（L02/L06/L04/L05 任一 ≥1）→ artisan；F02 ≥1 → hunter；**F03 ≥1 → fisher**；F04 ≥1 → farmer；F01 ≥1 → forager；否则 laborer。
- `ensureOccupations` 的改行条件加 fisher（forager/laborer 学会 F03 或抽到 F03 的人 → 渔户）。
- `shouldForage` 不另写分支：fisher 与其它专门行当一样，只有 carryingFood < SUBSISTENCE_FORAGE_AT（8）才兜底采集。
- 新文件 `src/core/fishing.ts`：
  - `FISH_CAP = 12`（每格上限）、`FISH_REGEN_PER_DAY = 1`。
  - `fishHour(sim, person, T): boolean` 资格：活着、已定居、有 household（h.id === person.householdId 且 memberIds 含本人）、bondId === null、周岁 ≥16、`getOccupation(state, person.id)?.job === 'fisher'`、homeCell 非 null。任一不满足返回 false。
  - 找水格：在 homeCell 周围半径 2（±2 的 5×5，越界跳过）里挑 `world.heights[idx] < world.waterLevel` 的格；取当前鱼量最多的一格（当前鱼量 = `state.fishStock[String(idx)] ?? FISH_CAP`）。没有水格或最高鱼量 < 1 → false（不耗骰、不记账）。
  - 鱼篓装不下（`foodRoom − carryingFood <= 0`）→ false。
  - 检定：`resolveCheck(rng, { tick:T, actorId:person.id, actionId:'ACT-FISH', attribute: person.attr[DEX 索引], skillGrade: person.skills.F03?.grade ?? 0, contextMod: 网?2:钩?1:0, dc: 11 })`。
  - 成功：`take = 1 + rng.die('yield', T, person.id, 'ACT-FISH', 0, 0, 'quantity', 2)`；`critical_success` 再 +1；有网 +2（并 `useTool(... 'fishingNet')`），否则有钩 +1（并 useTool 'fishHook'）。`take = min(take, Math.floor(stock), 剩余食物位)`；扣除鱼量（保留两位小数）。`carryingFood += take`。F03 经验 += take，满 100 升 1 级（与采集同）。不论成败，只要本轮合法尝试就返回 true（一个行动时隙）。
  - 写一条账：`kind: 'fish'`，`note: '${person.name} 捕到 ${take} 条鱼'`（用网时可为 `用渔网捕到 …`）。鱼就是口粮，`carryingFood` 的「份」不区分鱼或谷。
- `LivelihoodLedgerKind` 加 `'fish'`。
- 状态 `LivelihoodState.fishStock: Record<string, number>`（键为格子字符串），`createLivelihoodState` 给 `{}`，`normalizeLivelihoodState` 缺失/脏值时回 `{}`。
- `fishDawn(sim)`（放 fishing.ts）：对 fishStock 里已有键 `value = min(FISH_CAP, round((value + FISH_REGEN_PER_DAY)*100)/100)`。未捕过的水格不入表、不回补。`dawn()` 在 forage 回补之后、lifecycleDawn 之前调用它。
- `simulation.ts` 的 `act()`：`if (p.settledTick !== null && (huntHour(...) || fishHour(...))) return;`（两者按 job 互斥）。

## 5. 工具需求与制作优先级（craftToolsHour）

`craftToolsHour` 的资格不变（自由成年定居者，且 job==='artisan' 或 L06 ≥1）。需求从「同聚落逐户（本户第一）」挑第一个缺的人，按下列顺序一类类找；命中即做那一件：

1. 猎户没有弓 → 弓
2. 猎户没有石矛 → 石矛
3. 渔户没有渔网 → 渔网
4. 渔户没有鱼钩 → 鱼钩
5. 有田户的农人没有石锄 → 石锄（原规则）
6. 采食者没有挖掘棒 → 挖掘棒
7. 采食者没有背篓 → 背篓
8. 会制衣的人（L02 或 L06 ≥1）没有骨针 → 骨针
9. 会制衣的人（job==='artisan' 或 L06 ≥1）没有石凿 → 石凿
10. 匠人/杂工没有石斧 → 石斧（原规则）

- 每类每人只做一件（有就不算缺）。石凿的省木料：算有效成本时 `effective.wood = max(0, spec.cost.wood − 1)`（仅当原木料 >0 且此人有石凿），之后检查、扣料、采料一步都用 effective；做完成那一件 `useTool(adze)`。账上的「用…给…做了…」写的是 effective 成本。

## 6. 骨针：改制衣成本（adaptation.ts 的 adaptationHour）

- 常量 `RAINCOAT_FIBER = 4`、`FURCOAT_PELTS = 3` 不动；持骨针者当次 `needFiber = 3`、`needPelts = 2`。
- 皮裘分支：`householdPelts >= needPelts && canMakeFurcoat` → 扣 needPelts、做衣、`useTool(boneNeedle)`、账 note 写实际张数。
- 蓑衣分支：补纤维到 `needFiber` 为止；够且 `canSewRaincoat` → 扣 needFiber、做衣、`useTool(boneNeedle)`、账 note 写实际份数。
- 没有针时每条行为与旧版逐字一致（老测试的账文案不许改）。
- 学习分支（L06 边看边学）不变。

## 7. 契约与界面

`PersonNowView`（`src/core/contracts.ts`）加可选字段（旧快照可缺）：
```ts
carry?: { food: number; foodRoom: number; toolWeight: number; capacity: number; load: number };
tools?: { kind: ToolKind; label: string; durability: number; maxDurability: number; weight: number }[];
```
`buildPersonNowView`（present.ts）给活人/死人都填（死人也保留遗物读数：food 取 carryingFood；tools 取 livelihood.tools）。
「此刻」页的「随身」块（`web/PersonNowDossier.tsx`）加：
- 一行负重：`负重 {load} / {capacity}（工具占 {toolWeight} 份）`；
- 一行工具：有则 `石斧（24/24）· 背篓（40/40）`（label · 耐久/上限，中文顿号），没有则 `身上没有工具`；
- 空态（旧快照没有 carry/tools 字段）不显示两行，不用 `undefined` 文案。
1440 与 390 不许横向溢出。

## 8. 测试与验收

- `tests/fishing.test.ts`：资格（非渔户/未成年/债劳/无户/离家死亡都不动）、找不到水格、检定成功鱼量扣减与入账、鱼量下限（stock < 1 不试）、net/hook 加成与耗耐久、F03 经验升级、食物位封顶、fishDawn 回补封顶、normalize 兼容。
- `tests/items.test.ts` 或新 `tests/tools-coverage.test.ts`：弓/矛优先关系与耗耐久、挖掘棒多带 1、负重（石锄 −2 份位置、背篓 +6 净 +5、foodRoom 不为负）、骨针省料两种、石凿省料、新需求优先级（猎户先弓后矛、渔户网钩、采食者棒篓）、旧工具行为回归。
- `tests/occupation.test.ts` 更新：F03 → fisher、改行、应采兜底。
- 全量 `npm test`、`npm run typecheck`、`npm run build`、`npm run verify:civic`。
- 真实 5000 人探针 T+1440：十种工具都至少出现 1 件（或记账有 craft），渔户 > 0、捕鱼账 > 0、鱼量在变化；若某类真实档从不出现，要查根因（需求优先级/料源/资格），不许假造。
- 浏览器 1440/390 截图：带工具的人「此刻」页显示负重与工具；旧快照空态正常。

## 9. 兼容与风险

- 旧存档：新 ToolKind 可直接读；fishStock 缺省 {}；`normalizeLivelihoodState` 的 tool.kind 仍不校验枚举（旧行为），读回新种类不影响。
- 性能：`fishHour` 只扫 5×5；`fishDawn` 只过已捕过的键；负重每次查 tools 数组（每人 ≤10 件）。
- 随机：新 `ACT-FISH` 域与已有动作的 rng domain 区分；不改已有动作取骰次序（hunt 的矛、forage 的取骰路径只在持新工具时多取/多耗，不影响未持者的同种子结果）。
