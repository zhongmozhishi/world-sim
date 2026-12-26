# 第 43 轮：气候进入生存、收成与适应——实现

- 日期：2026-12-26
- 状态：A 生存生理、B1 气候进田块与定居、B2 最小材料/蓑衣/水利已实现并提交。`SIM_VERSION` 升到 `0.6.0`；`package.json`/`package-lock.json` 本轮未改，仍是 `0.5.0`。默认 seed 20261224 到 T+1440 有 124 项工程（8 项完工），但自然产生了 0 件蓑衣；带蓑衣的截图来自下面明确标注的受控 fixture，不是默认种子自然发生。

## 用户原话

本文件没有新的可引用用户发言；实现范围与授权沿用第 42 轮已确认的原话：

> 方案一

> 继续

> 去吧

> 生境读数也要在观察者视角里做一份，让观察者知道自己视角所在的实际位置有怎样的生境读数。人口可以暴死啊，我们要模拟真实的适者生存。响应的，人类也有制作御寒物品、修建水利工程的逻辑

第 42 轮的「方案一」是：只把已有逐格年均温、年降水接入规则，不做季节、逐日天气、土壤水；A、B1、B2 一次设计，按 A → B1 → B2 实现。规格见 [第 42 轮](round-42-climate-survival-adaptation-design.md) 与 [设计规格](../superpowers/specs/2026-12-25-climate-survival-adaptation-design.md)，实施计划在 [2026-12-25-climate-survival-adaptation.md](../superpowers/plans/2026-12-25-climate-survival-adaptation.md)。

## 实现要点

### A：气候进入生存生理与植被再生

- 新增 `src/core/climate.ts` 作为唯一气候系数入口；`src/core/simulation.ts` 每小时耗粮、耗水、受寒、黎明再生与死亡归因都调用它。旧快照缺气候数组时走中性值（温湿乘数、S、cropThermal、cropMoisture 均为 1，coldIntensity 为 0，droughtRisk 为 0.08）。
- 口渴乘数 `w(T) = clamp(1 + (T−12)×0.04, 1, 1.35)`；耗粮乘数 `f(T) = clamp(1 + (12−T)×0.025, 1, 1.35)`；受寒强度 `k(T) = clamp((4−T)/12, 0, 1)`。
- 每 tick 耗粮 `0.22 × (14 岁以下 ? 0.62 : 1) × f(T)`；耗水 `0.35 × (14 岁以下 ? 0.72 : 1) × w(T)`。未成年的比例是既有年龄修正，本轮没有另外改生育、取水半径、检定或日程。
- 每小时受寒损血按**当前所在格**计算：`0.12 × k(T) × (1 − protection)`；蓑衣未破损时 `protection = 0.30`，所以全护时每小时损血从 0.12 降到 0.084。行动时隙里挑「谁最缺蓑衣」时另取住地与当前格的受寒强度较高者来排序，那是需求判断，不改变每小时按当前格损血的口径。
- 只有受寒损血让一个原本还活着的人跨过 0 才记 `coldDeaths` 并把死因记为受寒；若损血前已无生命，或之后仍存活，不算受寒死。死亡记录与 `stats.coldDeaths` 都走这套归因；测试覆盖「cold damage makes an alive person cross zero」。
- 黎明植被再生乘 `gT(T) × gP(P)`：`gT = clamp((T−2)/8, 0, 1)`、`gP = clamp(P/800, 0.35, 1.10)`；再生量不超过地块 `forageCap`。默认种子的具体计数只属该种子。
- 蓑衣穿戴时按受寒时数磨损 `1/8640`（只有 `T < 4℃` 的时数计），到 0 即删除；继续用同一时数槽，不叠加多件蓑衣。受寒防护与磨损在 `src/core/adaptation.ts`，穿戴状态随快照保存，旧快照没有 `adaptation`/`outfit` 时正常加载。

### B1：S 进入选田、产量与旱歉，定居只加 +4S

- **定居不设 `S≥0.20` 硬门槛**：`S≥0.20` 只约束选田；定居评分加 `+4S`。因此严寒、`S=0` 的地点仍可能成为住地；旧世界无气候数组时 `S=1` 只是让 `+4S` 对各地相同，不改变旧世界的相对排序。
- 选田半径仍为 5 格；可选的田必须 `S≥0.20`，评分 `6S − 0.05×d²`（`d²` 是户主 `homeCell` 到田格的距离平方，不是聚落中心）；同分取 `d²` 更小、再取格索引更小。没有合格地就退回既有的不选/低分行为，不会为了有田而强选低 S 地，也不保证每次尝试都选到田。
- 作物热量 `cropThermal = clamp((T−4)/8, 0, 1)`、水分 `cropMoisture = clamp(P/800, 0.35, 1.10)`、`S = min(1, cropThermal × cropMoisture)`。播种食物的成本仍是 1，生长期仍是 720 tick，均未改。
- 估产与实际收成都用实际干活的 F04 等级：`max(1, round((7 + floor(F04.grade/12)) × S))`；`S=0` 时保留保底 1 份。灌溉/蓄水池只改 `fieldClimate` 后的 `S_eff` 与旱歉率，不改这个公式形状。
- 旱歉风险 `droughtRisk = clamp(0.08 + (800−P)×0.0002, 0.02, 0.25)`；仍只消费原来那一次 `rng.unit('civic', T, field.id, 'harvest', 0, 0, 'drought')`，没有新增 RNG。`u < droughtRisk` 时记一次 `droughtFailures`，无谷、无税、不改户仓；旧世界与默认的 0.08 风险保留。
- 已完工的同一聚落水渠把田的 `cropMoisture` 下限抬到 0.90（进而抬 `S`），已完工蓄水池把该田 `droughtRisk` 乘 0.5；施工中的工程不生效，别聚落的工程不生效。两者都由 `tests/civ-climate.test.ts` 分别覆盖，并检查没有多掷骰。

### B2：最小材料账、蓑衣与三种公共工程

- 四种实际库存：草纤维、木料、石料、黏土（`fiber/wood/stone/clay`），按家户记库存，另记材料账本 `civ.adaptation.ledger`，不混入粮/工时账本。采料只认聚落中心 8 格内的真实地类：草纤维来自群系 1–3、木料来自林地（群系 2）、石料来自岩地（群系 4）、黏土来自水距 1–2 的陆地格；没有对应地类就采不到，不凭空生成。
- 每个行动时隙（每 4 小时，且该时隙没有田活）里一个合格成年人只做一件事：优先替户内受寒且没穿有效蓑衣的人采草纤维（每次 1 份，存到 4 份）；有 L02 或 L06 任一 ≥1 级的手艺人可用 4 份草纤维编一件蓑衣给最冷的缺衣成员，扣料并记制作账；否则给聚落最早的施工中工程投 1 份已有的短缺材料，或去采 1 份可采的短缺材料；料齐后每时隙投 1 工时，达到要求工时即完工。只允许已定居、非债劳、16 岁以上的成年人做，无纤维来源的户不会凭空有布。
- 工程规格：水井 木 2 / 石 3 / 黏土 1，需 12 工时；水渠 木 1 / 石 2 / 黏土 4，需 18 工时；蓄水池 石 2 / 黏土 4，需 15 工时。只有活跃聚落可发起，每种至多一项（施工中或已完工都不再重复）：聚落有田 `cropMoisture < 0.90` 才需水渠，有田 `droughtRisk > 0.08` 才需蓄水池，有田 `waterDist > 5` 才需水井；旧世界没有气候数组时不因气候发起水渠/蓄水池，水井仍按水距判断。
- **水井效果只说有限的那一条**：该聚落在册定居者取水时不再受「当前格 `waterDist ≤ 5` 才可饮」的限制。现有定居本来就要求 `waterDist ≤ 2`，所以井不改善全谷取水，主要作用于远水边缘的田块做工者；不改定居门槛，不改水距计算。
- 观察台：新增 `web/viewpoint.ts` 计算相机视线中心落点，`web/WorldView.tsx` 渲染屏幕中心「视角落点 · 生境读数」HUD（固定占位，不随鼠标飘）；落在水域/天空显示空态「水域 · 无陆地生境读数」/「未落在陆地」。`web/terrainHover.ts` 的 `describeClimateLine` 同时供人物此刻读数、HUD 与测试使用，包含年均温、年降水、口渴/耗粮/植被再生乘数和受寒损血（有防护时附「防护 30%」）。
- `web/App.tsx` 人物档案的「此刻所在格」读当前格气候（不是住地），并显示蓑衣是否穿戴与剩余百分比；`web/CivicDossier.tsx` 增加「材料与适应」：已穿蓑衣人数、施工中/已完工工程数、蓑衣与工程卡片（施工中/已完工，已投料/需要、已投工/所需工时、是否生效）、按户材料卡与最近材料账。默认展示前 8 项/8 户/8 条并明示「另有 N 项未列出」；材料库存按聚落归属，但当前材料账投影是全谷最近流水。
- `scripts/verify-civic-seed.ts` 改成探索报告：不再因没到 S4 或人口变化通过 `process.exitCode = 1` 判失败；仍打印阶段到达、家户/田/收成/债据/裁缝账等观察值，以及 `REPORT: seed ... alive=... deaths=... coldDeaths=... droughtFailures=... foodCarried=...`。`verify:civic` 的退出 0 只表示脚本跑完，不是「S4 或人口变化仍被保证」。

### 关键常数（首片默认，均可标定）

- 温湿响应：`w`、`f` 上限 1.35；`k` 在 4℃ 起算、16℃ 温区归零；`gT` 2℃ 起、10℃ 封顶；`gP` 0.35–1.10（800 mm 为 1）；`cropThermal` 4℃ 起、12℃ 封顶；`droughtRisk` 0.02–0.25（800 mm 为 0.08）。
- 生理：受寒基础损血 0.12/时；蓑衣防护 0.30、耗 4 份草纤维、需 L02 或 L06 ≥1 级、磨损 1/8640 每受寒时；`S≥0.20` 只选田；定居 `+4S`；选田评分 `6S−0.05d²`、半径 5；估产 `max(1, round((7+floor(F04.grade/12))×S))`；播种成本 1；生长期 720 tick。
- 工程：水井 12 工时（木 2/石 3/黏土 1）、水渠 18 工时（木 1/石 2/黏土 4）、蓄水池 15 工时（石 2/黏土 4）；水渠把作物水分下限抬到 0.90；蓄水池旱歉率 ×0.5；水井只免在册定居者取水的 `waterDist≤5` 限制。

## 默认种子实测（seed 20261224，5,000 人，512²）

`npm run verify:civic`（2026-12-26 本机）：初始化 2,144 ms，T+24 到 S0「游居采集」、T+816 到 S2「剩余粮仓」、T+888 到 S4「早期公权雏形」，T+1440 仍为 S4，全程 41,876 ms；旧规则的证据清单仍全部满足（`evidence all met=true`），`hash=cd605c11ed63a4c738031cde9d79820db779adb9f965acd2c0e37906eeaea5e0`。这是探索报告，不是拿 S4 当硬验收；旧 `verify:civic` 的「固定种子必须到 S4」判定已撤掉。

从同一 T+1440 存档读出的实际值：

- 人口与生存：`alive=4977`、`deaths=23`、`coldDeaths=0`、`settled=3110`、`adults=3111`、`children=1866`、`settlements=98`、`satietyAvg=81.3`、`food=71775`、`forage=1842060`。
- 阶段分布（在册聚落）：S0 游居采集 5 聚落 / 140 人；S1 定居村社 11 / 232；S2 剩余粮仓 50 / 1,343；S3 依附劳役 9 / 209；S4 早期公权雏形 23 / 833。在册人口合计 2,757，另有 353 人有定居记录但不在任何在册聚落，不把他们误称为游居（与第 39 轮口径一致）。
- 家户、田、收成：2,743 户、2,526 块田（全部播过种）、2,317 次收成、累计 13,465 份粮归入户仓；`droughtFailures=168`；`surplusHouseholds=103`、`maxGranary=3472`、`totalGranary=24709`；借据未还/已还/逾期 90/496/210，在役债约 59 人、已释放 151 人；裁断者 32、公仓 122、账本 22,906 行。
- 材料：1,069 户有材料库存条目（其中 923 户至少一种 >0）；全谷库存草纤维 76、木料 534、石料 36、黏土 807；材料账本 2,041 条。
- 蓑衣：**0 人已穿蓑衣**。另查，98/98 个在册聚落 8 格内都有草纤维来源；有 19 户存在住地受寒成员且其聚落可采纤维，但这些户里在 T+1440 没有 L02 或 L06 ≥1 级的成年人，所以默认模拟到此刻没有自然产出蓑衣。这只是该种子该时刻的结果，不是「永远不会做蓑衣」的规则结论。
- 工程：**124 项 = 8 项完工 + 116 项施工中**；按种类：水渠 3 完工 / 29 施工中，蓄水池 4 完工 / 48 施工中，水井 1 完工 / 39 施工中。116 项施工中工程在 T+1440 的已投工均为 0 工时；最早的 8 项在 T+96–T+153 完工。因此默认种子已能看到 building 与 complete 两种工程，也能看到完工生效的实例；但绝大多数工程仍是施工中，不能据此说水利已普及或已改变全谷产量。施工中工程为何停在 0 工时本轮未单独归因。

## 受控 fixture（不是默认 seed 的自然发生）

默认种子到 T+1440 没有自然蓑衣，为了验收「蓑衣—受寒防护—材料账—文明志」的界面闭环，用了一个**只改一项人物技能、其余沿用默认 T+1440 存档**的受控 fixture：

1. 取默认 seed T+1440 存档的副本（不动原始存档），找到 ST0052 的户主 P003877「叶儿」（H01162，约 63.8 岁，住地 2.6℃，原本没有 L02/L06）。H01162 在 T+1440 的库存里已经有 4 份草纤维，是默认规则此前采来的，不是脚本送的。
2. 只替 P003877 补 `skills.L02 = { grade: 1, xp: 0 }`；不补材料、不补工时、不直接写 outfit。然后调用真实的 `sim.advance(1)`（T+1440 → 1441），让既有行动时隙按规则完成制作：扣 H01162 草纤维 4、生成 `outfits["P003877"]`（雨衣 `condition=1`、`madeBy=P003877`）、新增一条制作账「叶儿 用 4 份草纤维编成蓑衣给 叶儿 / 草纤维 ×4 · H01162 · T+1440」。该 tick 完成后工程仍为 124 项，未改工程数。
3. 把该 fixture 另存为单独 SQLite，并用单独的 dev 实例（`WORLD_SIM_DB` 指向 fixture）打开；验收后已停掉。复现脚本留在 `.superpowers/sdd/task-12-fixture-repro.ts`（该目录被 `.gitignore` 忽略，不进提交）。

fixture 上观察到的界面：人物「此刻所在格」受寒损血从 0.014/时降到 **0.010/时（防护 30%）**；蓑衣行显示「蓑衣 · 剩余 100%（受寒防护 30%）」；文明志显示「1 人已穿蓑衣」，制作账第一条为上述账目。**这些截图只证明受控 fixture 下的展示，不能当作默认种子已发生。**

## 浏览器验收

dev 在 `127.0.0.1:5173` / API `127.0.0.1:8788`，默认 seed 20261224 推进到 T+1440 后验收；fixture 另起实例再验。模型没有图像输入，以下都是 DOM 文本、几何与 console 的实测，不声称人工看过截图审美。

- 1440×900（默认 seed）：初态 HUD 落在陆地「地块 (261, 262) · 灌丛 / 海拔 1000 米 · 年均温 9.0℃ / 年降水 495 mm · 冷温带 / 年均温 9.0℃ · 年降水 495 mm · 口渴 ×1.00 · 耗粮 ×1.07 · 植被再生 ×0.54」。点 ST0052 的户主「叶儿」后，「此刻所在格」显示 `年均温 2.6℃ · 年降水 886 mm · 口渴 ×1.00 · 耗粮 ×1.24 · 植被再生 ×0.08 · 受寒损血 0.014/时` 与「无蓑衣」；改看随机人物「小水」则显示 9.3℃ / 755 mm 的暖地读数、没有受寒损血，说明读数随所选人物变。见 [12-climate-hud-land-1440.png](../screenshots/12-climate-hud-land-1440.png)、[13-climate-person-cold-1440.png](../screenshots/13-climate-person-cold-1440.png)。
- 同 1440×900：按 W+D 移动相机后，屏幕中心 HUD 变成空态「水域 · 无陆地生境读数」；把鼠标移到 (520, 420) 时悬停 tooltip 显示另一格「地块 (155, 75) · 林地 / 年均温 6.1℃ / 年降水 865 mm」，HUD 不随鼠标变；按 R 回正后 HUD 回到陆地读数。见 [14-climate-hud-water-1440.png](../screenshots/14-climate-hud-water-1440.png)。
- 同 1440×900 文明志（默认 T+1440）：总览显示「0 人蓑衣 · 124 项工程 · 1069 户材料」与「0 人已穿蓑衣 / 116 项工程在施工 / 8 项工程已完工」，前 8 户材料各 4 份草纤维并写「另有 1061 户材料未列出」；切到 ST0001 河湾聚落·01 显示「0 人已穿蓑衣 / 0 项工程在施工 / 2 项工程已完工」、水渠与蓄水池卡片为「已完工，生效」；全谷工程列表能看到 W10 水渠、W11 蓄水池等「施工中」与「另有 116 项工程未列出」。见 [15-climate-civic-materials-1440.png](../screenshots/15-climate-civic-materials-1440.png)、[16-climate-complete-works-1440.png](../screenshots/16-climate-complete-works-1440.png)、[17-climate-civic-works-building-1440.png](../screenshots/17-climate-civic-works-building-1440.png)。
- 390×844（默认 seed）：人物冷地读数在卡片内换行，无横向溢出；HUD 水域空态可见；文明志「材料与适应」摘要与材料卡可读。窄屏 `.civic-scroll` 不是实际滚动容器，正文由窗口滚动，用窗口滚动定位到材料与适应区。每个检查点 `document.documentElement.scrollWidth` 为 385 ≤ 390。见 [18-climate-person-390.png](../screenshots/18-climate-person-390.png)、[19-climate-hud-water-390.png](../screenshots/19-climate-hud-water-390.png)、[20-climate-civic-390.png](../screenshots/20-climate-civic-390.png)。
- fixture（1440×900）：人物冷地读数为 0.010/时（防护 30%）与蓑衣 100% 剩余；文明志显示 1 人已穿蓑衣、制作账可读。见 [21-climate-raincoat-fixture-1440.png](../screenshots/21-climate-raincoat-fixture-1440.png)、[22-climate-raincoat-civic-fixture-1440.png](../screenshots/22-climate-raincoat-civic-fixture-1440.png)、[23-climate-raincoat-ledger-fixture-1440.png](../screenshots/23-climate-raincoat-ledger-fixture-1440.png)。
- console：页面在 dev 重启窗口期间记录到 6 条 `502 (Bad Gateway)`（`/api/health`、`/api/state`、`/api/world`），是旧 dev 被停/新 dev 尚未起来时的资源请求，不是应用脚本报错；重启完成、重新加载并等待稳定后，`browser_console_messages(level:"error")` 为 0 条 error、0 条 warning。没有把重启窗口的 502 当成应用错误隐藏，也不声称整个 session 从未有过 console error。

## 验证

- `npm test`：**23 个测试文件、190 项全部通过**（约 16.1s）。新增 6 个测试文件：`tests/climate.test.ts`（6）、`tests/climate-simulation.test.ts`（5）、`tests/adaptation.test.ts`（46）、`tests/adaptation-survival.test.ts`（10）、`tests/civ-climate.test.ts`（34）、`tests/viewpoint.test.ts`（15）；`tests/civ.test.ts` 增 2 项并改写了原有的 S4 保底测试——旧用例「reaches the documented S4 evidence ladder with one fixed demo seed」改为「does not promise S4 or a fixed population for any seed — reports honestly」。净增 118 项。
- `npm run typecheck`、`npm run build` 通过（29 个模块；Vite 报告主 chunk 约 861 kB，指数只作工程提示，未处理代码拆分）。
- `npm run verify:civic`：退出 0，探索结果见上（T+888 S4、T+1440 S4、alive 4,977、coldDeaths 0、droughtFailures 168）；`verify:civic` 的退出码不再被当作 S4/人口保底。
- `git diff --check` 无输出；文档、截图与本轮源码改动一起提交，未 amend 旧提交、未改 `data/*.json`。`package.json` 与 lock 未动，所以模拟版本 `SIM_VERSION=0.6.0`、包版本 `0.5.0` 暂时不一致，已在 README 与 handoff 中如实写明。
- 临时 `*.tmp.ts`、`.tmp-task12-*.ts` 与 `.tmp-*` 已删；旧 dev 已停；只保留 `.superpowers/sdd/` 下的既有报告与本轮新增报告/复现脚本（gitignored）和 `docs/screenshots/` 的新截图。

## 还没做 / 不要声称

- 没有做 8 年、10 万人的长程验收；默认种子只在 T+1440 实测。不能因为此刻 `coldDeaths=0` 就说「人口不会暴死」——规则允许受寒把活人打死，单测覆盖了受寒归因与死亡；也不能说每个种子都会到 S4 或维持人口。
- 默认种子到此刻自然蓑衣为 0；蓑衣的浏览器截图只来自受控 fixture（仅补了 P003877 的 L02 一级）。不能写成「默认种子自然产生了蓑衣」。
- 默认种子有 124 项工程、8 项完工，但 116 项施工中且 0 工时；水渠/蓄水池/水井的效果由 `tests/civ-climate.test.ts` 的受控测试验证，本轮没有对默认种子的产量变化做自然归因。也不能说「全谷都喝上了井水」——井的规则效果仅限解除在册定居者取水的 `waterDist≤5` 限制。
- 气候仍是静态年度诊断（逐格年均温、年降水），不是季节、逐日天气、土壤水、蒸发、环流或雨影模拟；没有改生育、检定、取水半径或日程，也没有新增人物模型/动画。默认统计只属 seed 20261224。
