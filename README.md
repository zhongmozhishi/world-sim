# 未名河谷 · World Observatory（文明模拟）

> 浏览器里的本地文明模拟实验：512×512 的种子世界里，5,000 个各有禀赋、情绪、技能与亲属的人从觅食和定居开始，种田、借粮、受寒、生养、分工、做工具，留下一条条可查的账本。可旋转的体素地形、逐小时天气、等高线与人口图景，加上人物档案里的「此刻」、家户、伤痛录、生息与生活史，让这个小小文明怎么走到今天变得可以观察。

这是阶段性可运行切片，不是完整游戏，也不做科学预测。当前快照收口于 2026-12-27 第 63 轮（v0.7.1）。

## 课堂展示（给助教）

如果只是要在课堂或集体展示里打开，不需要装 Node 或开发环境：按 [课堂展示-使用说明.md](课堂展示-使用说明.md) 走，完整解压课堂包后双击启动器即可；新版也支持直接在压缩包预览里双击 `2-启动课堂展示.cmd`，它会自动把整包解到本机后继续。包内自带 Windows x64 的便携 Node.js、三个双击入口（自检 / 演示 / 全新开始）、预置 300 日课堂快照与离线可用的构建产物。

想给老师看「我们最开始是怎么设计这个世界的」：打开[课堂展示-设计文献 · 展示导读](课堂展示-设计文献/00_展示导读.md)。原始协议、著作目录和独立评审已按中文名称整理成副本放在 `课堂展示-设计文献/`，原文仍留在 `docs/` 未改。

## 开启方式（本地运行）

> 只做课堂展示？直接用[课堂展示使用说明](课堂展示-使用说明.md)里的免安装课堂包，无需安装 Node 或执行 `npm install`。

这是一个本地运行的网页观察台：Node 后端负责推演和存档，浏览器打开前端观察画面。**不需要账号、在线服务或 API Key**；第一次启动会自动生成默认世界与存档。项目没有部署在线演示站，需要在自己的电脑上启动。

1. 安装 **Node.js 24 或更新版本**（本项目使用它内置的 `node:sqlite`，不需要另装数据库）。
2. 下载 [v0.7.1 源码包](https://github.com/zhongmozhishi/world-sim/releases/download/v0.7.1/world-sim-v0.7.1-source.zip)并解压，或克隆本仓库。
3. 在解压后的 `world-sim-v0.7.1`（或仓库）目录打开终端，依次执行：

   ```powershell
   npm install
   npm run dev
   ```

4. 看到终端出现 `VITE` 就绪提示后，在浏览器打开 **http://127.0.0.1:5173**。出现「未名河谷」和 5,000 个正在活着的人，就是已经开启了。
5. 点左栏「▶ 让世界继续走」或「+1 日」让时间开始流动；顶部「保存」可随时存档。按 `Ctrl+C` 结束；下次再执行 `npm run dev` 会从 `data/saves/world.sqlite` 接续最近快照。

`npm run dev` 会同时启动观察页面（5173）与 API（8788）。如果只想跑一个服务，用生产模式：

```powershell
npm install
npm run build
npm start
```

然后打开 **http://127.0.0.1:8788**。默认端口被占用时，可用 `WORLD_SIM_PORT` 改生产模式端口；还可用 `WORLD_SIM_DB` 改存档路径、`WORLD_SIM_SEED` 改世界种子。完整的安装、测试与验收命令见下面「现在可以运行」。

- 状态：**观察台 + 四季逐小时天气与地图预览 + 人居可见性 + 人物生活史与第三阶段观察 + 第四阶段生息 + 第五阶段遗传、婚育与照护 v0.7.1**（2026-12-27；`SIM_VERSION=0.7.1`，`package.json` 0.7.1）。默认 512×512 的种子方块世界里，5,000 个有禀赋、情绪、技能与亲属的人从觅食、定居开始；家户领田、播种收成、余粮借老带账、逾期债劳、裁断者与公仓征收在浏览器观察台里以证据和账本呈现，默认种子此刻最高走到 S4「早期公权雏形」，但不再保证任何种子到 S4 或人口不暴死。种子低地与多流域河湖之上抬出了山系和雪峰，并给出逐格海拔（湖面 0 米，1 层按 100 米竖向夸张）、年均温、年降水和热量带；年均温与年降水现已接入生存、植被再生、选田与收成，并新增草纤维/木料/石料/黏土材料账、蓑衣与需实料实工的水井/水渠/蓄水池。观察台屏幕中心有随相机落点变化的生境 HUD 与人物「此刻所在格」读数。水系是多种子多流域；开局人物用采集阶段短个人名与亲子称呼，并可从文明志查看共居的母系亲缘观察组。右栏第三页「世界进度」只读回答：此刻哪座聚落在最前、各阶段有多少聚落与人口、下一道门槛缺什么证据、账本里已经留下哪些第一次。定居者不再钉在住地：有田户的成年人白天走到最近田格，其他人有住地附近的白天活动点，夜里走回住地；人物实例也缩小到接近 4 米层高下的人体比例。第 47 轮又加入同相四季与昼夜、32×32 逐小时确定性天气场（温/湿/云/降水/风/30 日水记忆），天气接回既有生存与田块因子；近景有此刻天气 HUD 与雨雪，高空可切地形、等高线、气象云图、人口分布。第 48 轮新增只读「人居」层：地形上的 3×3 房舍、住户与家具、四态田块可以点选；点房舍进人居档案、点住户回人物档案；`/api/habitation` 与 `/api/state` 同 revision，不改模拟。第 49 轮人物档案新增只读「生活史」第四页：把人物、家户、田、借据、劳役、蓑衣与大事记编成一生所历、可点击世系和家当与负担，不改模拟、存档或随机。第 50–51 轮补上第三阶段：人物档案第五页「此刻」显示当前格气候、身体、随身与家户共用；只记真实饥饿/缺水/受寒损耗的伤痛录与最多三条观察者词条；史册补入真实伤痛、田块开垦与开局伴侣来源；生活史下新增可折叠的五列世系树（亲子实线、伴侣虚线）。第 52 轮把「生息」接进模拟：同聚落的人每 7 日可能结为伴侣，每 30 日可能受孕，270 日后在黎明出生；新生儿随母入家户、落籍与命名，继承父母禀赋和情绪并留下亲子关系与史册；人物档案「此刻」页新增「家与新生」，顶部有「新生 / 妊娠 / 伴侣」统计，世界进度新增第一对伴侣与第一个新生儿里程碑。第 53 轮补齐第五阶段：七个二倍体基因位点、三类隐性遗传病与四类加性性状、新生突变，先天与产后不孕、单/双/三胎、婚礼记录、六岁以下照护、无人照护损耗、难产与婴儿夭折进入同一套确定性推演；人物档案「此刻」新增「遗传与生育」，「家与新生」补婚礼/不孕/多胎/照护人，顶部新增「婚礼/难产/幼殇/多胎/不孕」统计。第三阶段观察投影仍是只读，也不把户仓说成个人背包。第 60 轮把「生计」落地：成年人有主业（农人/采食者/猎户/匠人/杂工），猎户用石矛狩猎带回兽皮、家户攒 3 张皮做 60% 防寒的皮裘；石斧/石锄/石矛记在个人名下，分别让采木得 2 份、播种预估收成 +1、狩猎检定 +1；「此刻」显示主业与外衣。第 61 轮把工具从 3 件补到 10 件（弓、渔网、鱼钩、挖掘棒、背篓、骨针、石凿加上石斧/石锄/石矛），给随身物品加了负重与背篓容量，并新增渔户与有回补的鱼量：捕鱼得鱼直接进随身口粮，狩猎、采集、农事、制衣与做工具接入各自工具；「此刻」显示主业、外衣、负重与每件工具的耐久。第 63 轮给推演控制新增「+1 月」：固定 30 个模拟日（720 tick），复用 +7 日的 168-tick 步进拆成 4×7 日 + 2 日，中间只推演不存档，最后一刻才存一次；中途显示已走 / 30 日，按钮全程禁用，完成后回到普通界面。
- 最近更新：2026-12-27（第 63 轮：推演控制「+1 月」复用 +7 日步进、中间不存档、只落一次档；第 62 轮：课堂展示包；第 61 轮：工具全套；43 测试文件 480 项通过）

## 现在可以运行

需要 Node.js 24+（使用内置 `node:sqlite`）。

```powershell
npm install
npm run dev        # 打开 http://127.0.0.1:5173；API 在 127.0.0.1:8788
npm test
npm run typecheck
npm run build
npm start          # 生产模式同进程托管页面与 API：http://127.0.0.1:8788
```

可选环境变量：`WORLD_SIM_PORT`、`WORLD_SIM_DB`、`WORLD_SIM_SEED`。默认存档是 `data/saves/world.sqlite`，打开时会接续最近快照。

这是本地单机实验，不是完整游戏：没有 3D 人物模型与动画、没有 LLM 文本。母系亲缘观察组只是从现成亲属、居所和户仓账本汇总出的事实层，不等于模拟了氏族/宗族组织——共同财产、成员权、长老会议、外婚规则、收养、固定姓氏继承和跨时代改名都还没做；取名只改了开局的错位。完整生态演替、全量物件与工具链、财产与身份的代际继承、世袭身份与成文制度也没做。没有做 8 年、100k 人的长程验收。

## 现在能观察到什么

- **世界**：种子确定的 512×512 表面方块，8×8 一区块；含高度、群系、海拔、水距、年均温、年降水、热量带与可采集量。种子低地与抬升后的地形经 D8 地表径流汇成 **5 个主流域**：汇水线形成河道，主洼地蓄成湖，多源 BFS 给出到所有水体的水距。玩家视角是可旋转、平移、缩放的 Three.js 场景，显示远处简化地形、近处方块、植被与人物实例。左键拖动旋转，右键或 Shift+左键拖动平移，滚轮缩放；WASD/方向键移动，Q/E 转视角，R 回正。
- **地形与气候**：种子山系在原有盆地之外叠出脊状抬升，默认 seed 20261224 的 512² 世界高度格 2–33（水面仍为 2），最高海拔 3,100 米、雪线 1,800 米、年均温 -8.3℃ 到 19.9℃、年降水 288–1334 mm。六类群系为水域 8,355 / 草甸 96,776 / 林地 113,302 / 灌丛 10,391 / 岩地 24,559 / 雪峰 8,761。非水且年均温 ≤ 0℃ 才划为雪峰；热量带分水域/高山冰雪带/高寒草甸带/冷温带/暖温带/亚热带。左上角显示海拔范围与雪线；悬停普通地块显示坐标、群系、海拔、年均温、年降水与热量带（旧快照缺气候数组时显示「旧版地形无气候数据」）。年均温与年降水仍是**静态年度量**；季节和逐小时天气另由下面的天气场提供。年均温是年循环的中心，动态温度与 30 日有效降水经同一个气候因子出口进入下列生存、再生、选田与收成规则；缺气候数组的旧快照仍走中性值。详见[第 41 轮](docs/discussions/round-41-terrain-climate-2.md)与[第 43 轮](docs/discussions/round-43-climate-survival-adaptation.md)。
- **气候与生存**：每小时耗粮乘 `f(T)=clamp(1+(12−T)×0.025, 1, 1.35)`，耗水乘 `w(T)=clamp(1+(T−12)×0.04, 1, 1.35)`；受寒强度 `k(T)=clamp((4−T)/12, 0, 1)`，每小时按当前格损血 `0.12×k×(1−防护)`。只有受寒损血让原本活着的人跨过 0 才记 `coldDeaths` 并写受寒死因；没有「不能暴死」的保底。黎明植被再生乘 `gT(T)×gP(P)`，`gT` 从 2℃ 起、`gP` 以 800 mm 为 1（下限 0.35）。详见[第 43 轮](docs/discussions/round-43-climate-survival-adaptation.md)。
- **气候进田块与定居**：`S=min(1, clamp((T−4)/8,0,1)×clamp(P/800,0.35,1.10))`。`S≥0.20` **只用于选田**，定居不设 S 门槛、评分只加 `+4S`；选田在 5 格内按 `6S−0.05d²` 挑合格地，估产与实际收成用实际干活的 F04 等级算 `max(1, round((7+floor(F04.grade/12))×S))`；播种成本 1、生长期 720 tick 未改。旱歉风险 `clamp(0.08+(800−P)×0.0002, 0.02, 0.25)`，仍消费原来那一次旱歉掷骰，没有新增 RNG。旧快照无气候数组时保留中性旧规则。
- **材料、蓑衣与水利**：新增按户记的草纤维/木料/石料/黏土库存与材料账。成人可在行动时隙采聚落中心 8 格内真实地类的材料；4 份草纤维由 L02 或 L06 ≥1 级的手艺人做成一件蓑衣，未穿有效蓑衣的受寒成员优先；蓑衣防护 30%，按受寒时数磨损 1/8640。聚落有田且偏干/旱歉风险偏高/田离水超过 5 格时，分别发起水渠（1木2石4黏土、18工时）、蓄水池（2石4黏土、15工时）、水井（2木3石1黏土、12工时），每种至多一项且只有活跃聚落可发起；完工水渠把同聚落田的 `cropMoisture` 下限抬到 0.90，完工蓄水池把旱歉率乘 0.5，完工水井只解除在册定居者取水的 `waterDist≤5` 限制（不改善全谷取水、不改定居门槛）。默认 seed 到 T+1440 有 124 项工程（8 完工、116 施工中），自然蓑衣 0 件；受控 fixture 仅用于演示界面，不能当作默认自然发生。
- **此刻与视角落点**：人物档案的「此刻所在格」显示当前格年均温/年降水与口渴、耗粮、植被再生乘数，受寒时附「受寒损血 x/时」；有蓑衣时显示剩余百分比与「防护 30%」。观察台屏幕中心有「视角落点 · 生境读数」HUD，随相机落点变而不随鼠标悬停变，落在水域/天空显示空态。右栏「文明志」的「材料与适应」列出蓑衣人数、施工中/已完工工程（已投料、已投工、是否生效）、家户材料与最近材料账，默认各展示前 8 项并注明还有多少未列出。
- **四季与逐小时天气**：一年 360 日、24 小时，春 1–3 月、夏 4–6 月、秋 7–9 月、冬 10–12 月。全图季节同相，南暖北冷且北端年较差更大；30 日水记忆让短期旱涝留下来。天气是独立的 32×32 粗网格（默认 512² 世界），每 tick 小时一步：平流与扩散、回到季候目标并考虑地形抬升、地表蒸散、凝结放热、云转雨雪、水记忆与诊断风。初态由种子小扰动确定，运行时不掷天气骰子，不是真实大气的混沌式预报，也不是 GCM。气温 ≤0℃ 的降水记雪，雨雪同以水当量进入记忆；`sampleWeather`/`sampleWeatherClimate` 把此刻气温与有效降水接给 `climateFactors`、`fieldClimate`、`coldLossPerHour`，所以吃喝、受寒、植被再生、选田与收成随季节、天气和地点变。没有做风霜雪单独伤害、感冒、积雪融雪、积温、物候、播种日历或海气耦合。旧 v1/v2 快照按当时 tick 用气候初始场补天气；快照版本为 3，`GET /api/weather` 只读返回完整天气场。
- **近景此刻天气与高空地图预览**：顶栏显示季名和昼夜；相机拉近（距离 < 世界跨度 ×0.25）进入本地天气并自动回地形，屏幕中心 HUD 读 `/api/weather` 的此刻气温、晴/多云/阴/雨/雪、降水 mm/h、云水、湿度与风，视角落在水面或天空则空态；天气还没同步到当前 tick 时显示「天气场同步中…」，不会拿旧 tick 的天气冒充此刻。雨雪粒子只在落点附近真实降水 >0.02 mm/h 时激活，雨滴/雪花只是前端插值，不参与模拟或点击。高空「地图预览」四选：地形（原渲染）、等高线（100 米线、500 米粗线，来自 `elevationMeters`）、气象云图（当前天气场的云水/降水/温度与单位图例）、人口分布（按活人实际 `x,z` 的真实密度，隐藏地形、人物与聚落名）。切地图模式只改显示，不动 tick、revision、事件或快照；无天气数据时云图不造场。
- **时间与掷骰**：1 tick = 1 游戏小时；24 tick/日、720 tick/月、8640 tick/年。检定走 `d20 + floor((属性-10)/2) + floor(技能等级/10) + 状态/处境修正`，天然 1 大失败、天然 20 大成功；随机只来自 `R(domain,tick,人物,动作,stepNo,attempt,drawTag)` 的 SHA-256 派生。
- **人与生存**：5,000 人，24 项禀赋、12 项情绪、稀疏技能、初始亲属关系。饥饿、口渴、健康随时间变化；在所在地块用 F01 野生采集尝试获得食物，失败不产出，采集消耗地块存量。关系列除了父母、子女、伴侣，还列出所有共育者及共同子女人数；点击关系会保留关系页签，能沿原路点回。开局用短个人名（如阿石、小鱼），带父母的只显示“小麦之女”这类亲子称呼，不是可继承的固定姓氏；初代伴侣候选会避开近亲。
- **从觅食到定居**：成年人携带足够食物、经过观察期后，用 WIS + F04 农耕与土壤管理检定尝试留下；他会在当前位置附近 6 格内选择近水、可采集且受已有住地吸引的可居点。先有个人固定居所；每日黎明把相邻住地的人连通成组，达到 8 人才记为聚落。没有预置部落、氏族、聚落 ID。
- **定居者的昼夜走动**：住地是锚点，不是坐标钉。06:00–18:59 活动，其余时间目标为住地；有田户的成年人走向住地最近的田格，其余定居者有住地附近 1.4–4 格内的白天活动点。每小时最多走 0.72 格，直线行走，过窄水格是涉水，不做寻路。人只是缩小后的实例方块（0.22×0.46×0.22，按 4 米层高约 1.84 米），没有走路动画；田的归属与收成仍由家户账本决定，不靠位置重新计算。
- **家户、田与粮仓**：定居的成年人按伴侣关系与先后成户，每户有户主、户册和独立粮仓；在聚落附近领田，播种扣自有人力食物，成熟后由户内成员收成，余粮归户仓，不平均分给全村。结算走家户之间的转移账本，不出现负数余额。
- **借粮、债劳与公权雏形**：缺粮户向同聚落富余粮户借粮并留下有到期日的借据；到期归还或转逾期。首次逾期时该聚落从户主中产生裁断者，并让逾期户一名成年人进入有来源债据、剩余工时和起止时刻的 `bonded` 限时债劳；每四小时供役把工时报给债权户粮仓，工时还清恢复自由。有裁断者与真实收成的聚落，收获时抽 10% 进 `public:<聚落ID>` 公仓并记账。
- **文明志与证据口径**：右栏可在人物与文明志间切换。S0 游居采集 → S1 定居村社 → S2 剩余粮仓 → S3 依附劳役 → S4 早期公权雏形，每一步由账本、家户、田、债据、债劳、裁断者和公仓事实逐条判定；没有升级按钮，也不按年份自动跳阶段。这是经济—公权的证据阶梯，不是完整史前社会阶段；不设必经的“氏族公社”阶段。并行的亲缘观察层按同聚落、同一活母系根、住地相邻把两户以上共居的人列为“母系亲缘组”，可看母系世代、同根未成年人与实际供粮记录。它能说明亲缘已经怎样聚在一起，但没有成员权、共同田产、议事会或外婚禁令，不把它叫氏族公社。可在聚落列表点「文明志」看单个聚落的家户排行、借据、劳役簿与最近账本。阈值是演示校准值。
- **档案与时间线**：点人物看禀赋、情绪、技能、亲属、出现与安家记录；死亡会留下死因与「†」档案。左侧有聚落列表、最近事件与世界统计；公共事件流可点回当事人。
- **存档**：SQLite 最新完整快照（v2，含文明状态；仍能读取 v1），自动在日界落盘并支持手动保存；恢复后可以接着逐小时推演。旧快照没有海拔/气候数组也能打开，界面不伪造读数。种子重置、单步、推进一日/七日、暂停/继续都在界面里。
- **世界进度**：右栏第三页是只读观察，不提供百分比、ETA 或升级按钮。它点名此刻最靠前的一个聚落（不等于全谷统一阶段），并列展示五个阶段分别有多少聚落与人；下一道门槛只列该聚落当前阶段的下一阶硬证据，逐条标已有/尚缺。全谷截面区分“有定居记录”（`settledTick !== null`）与现役在册聚落人口，不把已脱离活跃聚落的人都算作游居；里程碑只列已有账本、借据、债劳和裁断者记录里的第一次，并给最近 7 日的流水。可从这里直接打开领先聚落的文明志。
- **人居可见性**：右栏第四页「人居」与只读 `GET /api/habitation`。有活人且有安身地块的家户在真实地形上占 3×3 房舍；同一聚落屋顶同色，每户可看住户、家具（铺位/火塘/谷仓/料架/蓑衣）与田块。四态耕地按账本里的真实作物状态着色，悬停显示编号、户名与宜耕读数。点房舍自动切到人居档案，点住户回到人物档案；房舍/田块只在“地形”模式显示，切换不写状态。T+0168 默认种子实测 2,222 有房家户、2,232 在册住户、751 田块；24 户因缺 3×3 干地如实标为未安置。本层是只读投影，不是新增库存或室内模拟。
- **人物生活史**：右栏人物档案第四页「生活史」与 `GET /api/person/:id` 的 `life` 字段（可选，保留旧版兼容）。「一生所历」把 `history`、家户成形、田块播种/收割、借据、债劳、蓑衣与 `actorIds` 命中的大事记按 tick 倒序列出，标 `recorded` 直录或 `derived` 转记；「世系在册的人」从亲子/伴侣/共育关系排开祖辈到孙辈，可点击换人并留在生活史；「家当与负担」显示随身干粮/蓑衣（个人）与户主、户仓、四材、户下田块、累计产粮、按 `consumerId` 汇总的户仓取食、家户借据、本人债劳（家户/个人分别标明）。没有来源的出生、婚配、伤痛、纠纷不补写，旧快照缺记录显示空态；只读投影不改 tick、revision、状态哈希或随机。T+0168 的 P002526（小日）实测 4 条编年、7 人世系、1 块生长中田 F00641；点世系「小日」从 P003386 跳转后仍在生活史页。
- **第三阶段「此刻」与伤痛词条**：人物档案第五页「此刻」+ `PersonDetail.now` 读取实时位置所在格气候/天气、饱食/水分/健康与每小时损血、随身干粮/蓑衣，以及归属与家户共用（户仓、四材、田块），并明确「家户共用，不是个人背包」。`PersonDetail.afflictions` 只在既有饥饿（0.42/时）、缺水（0.5/时）、受寒规则真的扣血时记 `AfflictionRecord`；连续受损累加，12 小时不再受伤关闭，再伤另起，死亡关闭当前；`tags` 是最多 3 条按固定顺序派生的观察者注记（处境→家户→最高禀赋 ≥15/真实技能等级），不写回人物。「伤痛录」含已结束记录；生活史加入伤痛、户册真实开垦时刻、开局伴侣来源。没有新增伤病因果、婚配、诉讼或完整背包/物品流转。
- **世系树**：生活史中保留在世名单，新增可折叠五列树（祖辈/父辈/同辈/子女辈/孙辈），`buildLineageLayout` 仅用 `life.lineage.nodes/edges` 排布，不补不存在的祖先或配偶；亲子实线、伴侣虚线。点节点切换聚焦并留在生活史；展开状态跨相同档案切换保持；只有本人时禁用展开并显示空态；树容器可横滚，页面不横溢。此页仍只读，不改模拟、存档或随机。
- **第四阶段「生息」**：`src/core/lifecycle.ts` 是纯规则模块，`WorldSimulation.dawn()` 接入它。每 7 日黎明（tick 168 的倍数）为 16–60 岁、已入聚落且没有活着伴侣的人掷婚配：意愿 0.16、接受 0.38（约 62% 成），对象须异性、同聚落、年龄差 ≤13 且非近亲；成对写双方 `partner` 关系（带 `sinceTick`）、`partnership` 史册与 `pair` 事件。每 30 日黎明（tick 720 的倍数）为 16–45 岁、有活着伴侣且未怀孕的女性掷 0.16 的受孕，写入 `Person.pregnancy = { conceivedTick, dueTick, otherParentId }`（6480 小时＝270 日）；到预产黎明由 `deliverDueBirths` 生产：新 P 编号、短名加亲子称呼、禀赋/情绪取父母均值加确定性噪声、基础体征 82–98、随母入家户与落籍、双向亲子关系与 `birth` 史册、`birth` 事件与 `lifecycle.births` 计数。母亲死亡清妊娠；已故父亲仍入亲子关系但不新增个人史册。快照多带 `lifecycle: { nextPersonNumber, marriages, births }`，旧档缺省时从 people 反推，不补造历史。上述为第四阶段完成时的边界；第 53 轮已补上显式基因位点、遗传病、不孕/多胎、婚礼记录、照护与母婴死亡规则，见下条。
- **家与新生**：`PersonDetail.lifecycle`（`PersonLifecycleView`）是只读投影：伴侣（含 `pairedTick`，开局旧关系为 null）、本人妊娠（预产、剩余小时、另一亲本）、子女（约年龄、出生文本）、父母。人物档案第五页「此刻」中在「家户共用」与「伤痛录」之间显示「家与新生」，点亲属姓名可切人并保留页签；缺 `lifecycle` 的旧档只显示空态。`Overview.stats` 新增 `births` / `pregnancies` / `pairs`，顶部只读统计条显示「新生 / 妊娠 / 伴侣」，缺字段显示 `—` 或整行不渲染。观察标签最前加「正在妊娠」；`partnership`/`pregnancy`/`birth` 史册进生活史，旧「开局已有伴侣」派生不再倒填运行时伴侣。`buildWorldProgress` 增 `partnership` 与 `birth` 两个里程碑。开局前出生的孩子用「开局前约 … 年」显示，负 tick 不再交给 `formatTick`。
- **第五阶段「遗传、婚育与照护」**：`src/core/genetics.ts` 提供 7 个二倍体位点、3 类隐性遗传病（寒脉症/虚血症/喘促症）、4 类加性性状（耐寒/省耗/多育/双生）与新生突变；`genome` 传给子代，旧档按 id 确定性补种。`Person.infertility` 分先天与产后；`rollFetalCount` 在受孕时定单/双/三胎，多胎写 `multipleBirth`；婚配新人写 `Person.wedding`（2–6 名见证，主动方户仓有粮才扣 1 份喜粮）。`src/core/nurture.ts` 现算 6 岁以下照护人（母亲→父亲→成年兄姐→户主），无人照护每小时额外损血 0.35，未满 1 岁每个黎明掷夭折风险；分娩后掷难产与产后不孕风险。`PersonDetail.genetics` 与「此刻」的「遗传与生育」只读显示七个位点、疾病/性状、效应倍率与不孕；「家与新生」加婚礼、不孕、多胎、照护人。顶部加「婚礼/难产/幼殇/多胎/不孕」五项统计。`SIM_VERSION` 从 v0.7.1 起为 0.7.1；旧快照缺的字段读出空态，不写回。详见[第 53 轮](docs/discussions/round-53-life-genetics-nurture.md)。
- **生计：职业、工具与皮裘**：`src/core/livelihood.ts` 记主业、个人工具、家户兽皮与生计账；`occupation.ts` 每天黎明按技能确定性地分工（有田户无农人先指定农人，其余按 匠人→猎户→农人→采食者→杂工；`forager`/`laborer` 学会专门手艺后次日改行），非采食者只在随身粮 <8 份时顺手采集。`items.ts` 让猎户在行动时隙射猎：成功带回 1 张兽皮（持石矛 +1 并扣 1 点耐久），F02 成功 +3/失败 +1 经验；`artisan` 或 `L06`≥1 的人用石斧（木2石1，耐久24）、石锄（木1石2，耐久30）、石矛（木1石1，耐久24），面向全聚落先补猎户的矛、有田户农人的锄、匠人/杂工的斧，缺料就地采一份（硬料可捡河边卵石）。家户攒 3 张兽皮，会制裘的人（`L02`/`L04`/`L05`/`L06` 任一 ≥1 级或 `artisan`）做成 60% 防寒的皮裘，先给没穿外衣的最冷成员。工具用一次扣一点耐久，到 0 消失并记「用坏」账。`PersonDetail.occupation`/`PersonNowView.occupation` 与「此刻」页显示主业和随身外衣。自然推演 T+1440：农人 1168 / 采食者 37 / 猎户 128 / 匠人 1319；石斧 1282、石锄 72、石矛 154；蓑衣 1627、皮裘 4；兽皮 59277 张。详见[第 60 轮](docs/discussions/round-60-livelihood-goods-tools-labor.md)。 第 61 轮实现记录见 [docs/discussions/round-61-full-tools-and-encumbrance.md](docs/discussions/round-61-full-tools-and-encumbrance.md)，规格见 [2026-12-27-full-tools-and-encumbrance-design.md](docs/superpowers/specs/2026-12-27-full-tools-and-encumbrance-design.md)，计划见 [2026-12-27-full-tools-and-encumbrance.md](docs/superpowers/plans/2026-12-27-full-tools-and-encumbrance.md)。
- **工具全套、随身负重与捕鱼**：工具扩到十种——石斧、石锄、石矛、弓、挖掘棒、背篓、鱼钩、渔网、骨针、石凿。弓与渔网优先于石矛与鱼钩，不叠加；匠人按需求补制。采集/狩猎/农事/制衣/做工具接对应加成或省料。随身容量=18+背篓6，工具占重量；口粮只装到容量封顶，地块存量仍按原 take 扣。新增渔户（F03≥1 转行）：到水格捕鱼，DEX+F03 对 DC 11，暴击 +1 条，渔网 +2 条/鱼钩 +1 条；每格鱼量默认 12，捕过的水格每日黎明回补 1 条封顶 12。人物「此刻」新增负重组和工具耐久。实测 T+1440 十种工具全出现（存活 5743 件）、渔户 125、捕鱼账 1100 条；42 测试文件 476 项通过。详见[第 61 轮](docs/discussions/round-61-full-tools-and-encumbrance.md)。
- **只读 API**：`/api/civic` 返回全局阶段、聚合摘要、聚落阶段与最近账本；`/api/civic/:settlementId` 返回该聚落详情；`/api/progress` 返回同 revision 下的世界进度投影，`/api/state` 也含 `progress`；`/api/habitation` 返回同 revision 的房舍、住户、家具与田块只读投影。观察不写入状态。
- **验证**：第 60 轮验收：`npm test` **39 个测试文件、422 项全部通过**（新增 `tests/occupation.test.ts`、`tests/items.test.ts`）；`npm run typecheck`、`npm run build` 通过；`npm run verify:civic`（seed 20261224）T+888 达 S4、T+1440 仍 S4，alive=4470、deaths=530、coldDeaths=432、droughtFailures=42、foodCarried=42516，hash `8a0963703ac9fc0d842a1457fda5b25c0f1ad9375864fee57f912267b507d5a4`；自然推演 T+1440 主业 农人 1168/采食者 37/猎户 128/匠人 1319，工具 1508 件（石斧 1282/石锄 72/石矛 154），外衣 蓑衣 1627+皮裘 4，兽皮 59277 张；浏览器实测临时端口 8789（临时库、推进到 T+2593）此刻页显示主业「农人」，1440×900 docW=1440、390×844 docW=390，控制台 0 error。第 53 轮验收：`npm test` **37 个测试文件、370 项全部通过**（新增 `tests/genetics.test.ts` 12 项、`tests/genetics-lifecycle.test.ts` 9 项；`lifecycleUi` 8→12、`present` 6→7）；`npm run typecheck`、`npm run build` 通过；`npm run verify:civic`（seed 20261224）T+24 S0 → T+816 S2 → T+888 S4、T+1440 仍 S4，evidence all met=true；alive=4173、deaths=827、coldDeaths=731、droughtFailures=42、foodCarried=47138，hash `ceafe8279b781ab3e7c4c68990d6d389ba3114f1c98f163412e841b1a9234961`（基因组、婚育与照护字段改变快照）；浏览器实测（临时服务/临时库，T+840）：顶部「新生 0 · 妊娠 143 · 伴侣 1,321」与「婚礼 38 · 难产 0 · 幼殇 5 · 多胎 0 · 不孕 190」，4,976 人全量 `/api/person` 无 500（190 名先天不孕）；P000003 已举行婚礼（见证 5 人、喜粮 0 份）、P000114 虚血症患病、P000972 双胎妊娠剩 6360 小时、P000004 照护人为母亲、P000006 先天不孕「开局前约 9.6 年 起」；1440×900 docW=1440，390×844 docW=390，控制台 0 error。第 52 轮验收：`npm test` **35 个测试文件、344 项全部通过**（新增 `tests/lifecycle.test.ts` 48 项、`tests/lifecycle-sim.test.ts` 2 项、`tests/lifecycleUi.test.ts` 8 项；`present`/`life` 测试补妊娠标签、新史册标题与运行时伴侣不倒填用例）；`npm run typecheck`、`npm run build` 通过；`npm run verify:civic`（seed 20261224）仍 T+1008 达 S4、T+1440 仍 S4，alive=4045、deaths=955、coldDeaths=869、droughtFailures=44，hash `273677ec19c704a7e32bfe6dad9d8b535a20d07dda613402013a4e26e051f3e5`（`pregnancy: null` 归一与 `lifecycle` 计数进入快照）；`tests/civ-climate.test.ts` 的旧档 600 人基线相应更新为 `d5fb1e73…`，定居 195 人与 8 个聚落不变。浏览器实测（临时服务与临时库，T+720）：顶部「新生 0 · 妊娠 146 · 伴侣 1,321」，P000007 风儿有开局伴侣阿叶与正在妊娠（预产 第1年 11月1日，剩 6480 小时），P000074 果生为运行时婚配且男性无妊娠行；1440×900 文档宽 1440，390×844 文档宽 385 无右溢，控制台 0 error。截图：[生息总览 1440](docs/screenshots/40-fourth-phase-family-1440.png)、[此刻与生息统计 390](docs/screenshots/41-fourth-phase-now-390.png)、[生息统计条 390](docs/screenshots/42-fourth-phase-stats-390.png)、[家与新生 390](docs/screenshots/43-fourth-phase-family-390.png)、[家与新生面板 1440](docs/screenshots/44-fourth-phase-family-panel-1440.png)。默认 `verify:civic` 只到第 60 日（最早受孕 T+720、最早生产 T+7200），报告里还看不到新生儿；生产由 200 人集成测试（168 成婚、720 受孕、6480 tick 后出生）覆盖。第 51 轮验收：`npm test` **32 个测试文件、284 项通过**（`tests/affliction.test.ts` 6 项、`tests/present.test.ts` 6 项、`tests/lineageLayout.test.ts` 7 项、`tests/life.test.ts` 扩 3 项）；`npm run typecheck`、`npm run build` 通过；`npm run verify:civic`（seed 20261224）T+1008 达 S4、T+1440 仍 S4，alive=4045、deaths=955、coldDeaths=869、droughtFailures=44，hash `b013c3eedac6eb4af21e9028a1bef37f06262fe63fcebe0bff23c928738c4aa6`（新增伤痛/开垦记录进入状态，哈希与旧版不同）。浏览器 T+0336 实测：P002064 有 7 条伤痛（6 已结束、1 进行中）与词条「正在受寒/户主/韧性突出」；P000001 世系树五列 0/0/3/2/0 共 5 节点 4 边，点子女 P002513 后留在生活史且树保持展开；只有本人的 P000012 禁用展开；1440×900 无横溢，390×844 页宽 390、树容器 352/652 可横滚，控制台 0 error。第 49 轮时为 `npm test` 29 个测试文件、262 项通过；`npm run typecheck` 与 `npm run build` 通过。第 49 轮新增 `tests/life.test.ts` 4 项（真实模拟/受控 fixture：户、田、债、债劳、蓑衣、按 `consumerId` 汇总取食、死者与缺失父母、旧快照空态、重复读取不写状态与哈希）；浏览器验收 T+0168 的 P002526 有 4 条编年、7 人世系与田 F00641，点世系跳转保留生活史，1440×900 docW=1440、390×844 docW=385<390，控制台 0 error。`npm run verify:civic`（seed=20261224，5,000 人，512²）是探索报告，不是必须到 S4 的硬门槛；第 47 轮实测：初始化 2,173 ms、全程 35,345 ms，T+24 → S0、T+816 → S2、T+936 → S3、T+1008 → S4，T+1440 仍为 S4（`evidence all met=true`）；`alive=4045`、`deaths=955`、`coldDeaths=869`、`droughtFailures=44`、`foodCarried=45694`、`households=2304`、`fields=1048`、`harvestedFields=867`、`harvestedGrain=5720`、借据未还/已还/逾期 42/192/52、在役债劳 13、已释放 39、公仓 17；旧哈希 `a2a8dce84af2450b5a68495511081a6c3ede6c00ebf488d235bb998cde91613e`。同一默认种子在第 43 轮静态年气候下是 `alive=4977`、`deaths=23`、`coldDeaths=0`；动态天气后的死亡与受寒死亡显著增加，这是「允许暴死」的预期结果，不是长期保证。浏览器验收在 1440×900 与 390×844：四个地图模式无横向溢出，切换前后 tick/revision 不变，控制台 0 error；云图/等高线/人口图按真场像素与图例核对，近景雪 HUD/粒子与雨 HUD 正常，无天气时云图不造场。第 48 轮人居验收：T+0168 有房/在册住户/田块 2,222/2,232/751；点 D02176 后右栏切「人居」，点住户 P003058 回人物档案并清空选中房；F00479 悬停显示生长状态与宜耕 91%；390×844 的四个 tab 修复横向溢出后 docW 385 < 390。以上是本机演示切片的测量，不是长期保证；未做 8 年 / 100k 人验收。 第 61 轮：npm test 42 个文件 476 项通过；typecheck 与 build 通过（index-BIB3tYGx.js 934.21 kB）；verify:civic（seed 20261224）T+24 S0→T+816 S2→T+888 S4→T+1440 仍 S4，evidence all met=true，alive=4470、deaths=530、coldDeaths=432、droughtFailures=42、foodCarried=43781，hash c09450778dd9e49d15dc3f18a36461921aa2b83d2a05b27ee0420364a63c476e；旧 hash 079c131e88ed96f148440466265232cfbd9606b9aa222e61a16975a05b34d9d9 改为 df2008ff53ee6597d997c2f10eef2142e009792da3d3ce189824df17f2aeb541 只是快照多出空 fishStock:{}，删去空对象仍回旧值，settled=198/8 聚落没变。

截图在 [docs/screenshots/](docs/screenshots/)：初态、24 个聚落出现时、人物档案、生产服务从存档恢复后、[S4 文明志](docs/screenshots/05-civilization-s4.png)、[多流域水系初态](docs/screenshots/06-multibasin-water.png)、[早期取名与亲缘摘要](docs/screenshots/kin-naming-overview-1440.png)、[文明志亲缘组](docs/screenshots/kin-naming-civic-1440.png)、[世界进度上半页](docs/screenshots/07-world-progress-top-1440.png)、[门槛、截面与流水](docs/screenshots/08-world-progress-ledger-1440.png)、[定居者白天活动时的 1440×900 页面](docs/screenshots/09-settled-daytime-1440.png)、[新地形的 1440×900 初态](docs/screenshots/10-terrain-climate-2-1440.png)、[悬停地块的海拔与气候读数](docs/screenshots/11-terrain-climate-hover-1440.png)；第 43 轮默认 seed T+1440：[陆地 HUD](docs/screenshots/12-climate-hud-land-1440.png)、[人物此刻：寒地无蓑衣](docs/screenshots/13-climate-person-cold-1440.png)、[相机移到水域后的 HUD 空态](docs/screenshots/14-climate-hud-water-1440.png)、[文明志材料与适应](docs/screenshots/15-climate-civic-materials-1440.png)、[完工工程（施工中 0）](docs/screenshots/16-climate-complete-works-1440.png)、[施工中工程](docs/screenshots/17-climate-civic-works-building-1440.png)、[390×844 人物](docs/screenshots/18-climate-person-390.png)、[390×844 HUD](docs/screenshots/19-climate-hud-water-390.png)、[390×844 文明志](docs/screenshots/20-climate-civic-390.png)；**受控 fixture（只补 P003877 的 L02 一级，不是默认自然发生）**：[蓑衣与防护读数](docs/screenshots/21-climate-raincoat-fixture-1440.png)、[文明志 1 人已穿蓑衣](docs/screenshots/22-climate-raincoat-civic-fixture-1440.png)、[制作账](docs/screenshots/23-climate-raincoat-ledger-fixture-1440.png)。第 47 轮天气与地图截图 13 张在 `docs/screenshots/09-weather-*.png`（地形/等高线/云图/人口分布四模式各 1440×900 与 390×844 两版，近景雪/雨各两版，近景无降水 1440×900 一张）。第 48 轮人居截图：[地形上的房舍与田块](docs/screenshots/24-habitation-fields-1440.png)、[选中 D02176 的人居档案](docs/screenshots/25-habitation-selected-1440.png)、[390×844 人居面板](docs/screenshots/26-habitation-panel-390.png)、[390×844 地图](docs/screenshots/27-habitation-map-390.png)。第 49 轮生活史截图：[一生所历与世系](docs/screenshots/28-life-history-timeline-1440.png)、[世系、家当与田块](docs/screenshots/29-life-history-lineage-fields-1440.png)、[390×844 生活史](docs/screenshots/30-life-history-mobile-390.png)。第 51 轮第三阶段截图：[此刻](docs/screenshots/31-third-phase-now-1440.png)、[此刻下半：随身/家户](docs/screenshots/32-third-phase-now-household-1440.png)、[390×844 此刻](docs/screenshots/33-third-phase-now-390.png)、[伤痛录与词条](docs/screenshots/34-third-phase-afflictions-tags-1440.png)、[史册里的伤痛](docs/screenshots/35-third-phase-affliction-chronicle-1440.png)、[无伤痛空态](docs/screenshots/36-third-phase-empty-now-tags-1440.png)、[五列世系树](docs/screenshots/37-third-phase-lineage-tree-1440.png)、[390×844 世系树](docs/screenshots/38-third-phase-lineage-tree-390.png)、[只有本人的世系空态](docs/screenshots/39-third-phase-lineage-single-1440.png)。 第 53 轮第五阶段截图：[婚礼与生息统计 1440](docs/screenshots/45-fifth-phase-wedding-1440.png)、[遗传与生育 1440](docs/screenshots/46-fifth-phase-genetics-condition-1440.png)、[双胎妊娠 1440](docs/screenshots/47-fifth-phase-twin-pregnancy-1440.png)、[照护人 1440](docs/screenshots/48-fifth-phase-caregiver-1440.png)、[先天不孕 1440](docs/screenshots/49-fifth-phase-infertility-1440.png)、[先天不孕 390](docs/screenshots/50-fifth-phase-infertility-390.png)。 第 61 轮截图：[带工具此刻 1440](docs/screenshots/53-round61-tools-now-1440.png)、[带工具此刻 390](docs/screenshots/54-round61-tools-now-390.png)、[无工具空态 1440](docs/screenshots/55-round61-tools-empty-1440.png)。

实现记录：[第 31 轮](docs/discussions/round-31-first-playable-world.md)、[第 32 轮](docs/discussions/round-32-observer-camera-navigation.md)、[第 33 轮](docs/discussions/round-33-partner-and-coparent-relations.md)、[第 35 轮（文明阶段实现）](docs/discussions/round-35-civilization-stage-slice-implementation.md)、[第 36 轮（水系反馈）](docs/discussions/round-36-water-system-feedback.md)、[第 37 轮（多流域水系）](docs/discussions/round-37-multibasin-water-system.md)、[第 38 轮（亲缘观察与早期取名）](docs/discussions/round-38-kinship-observation-and-era-names.md)、[第 39 轮（世界进度只读观察台）](docs/discussions/round-39-world-progress-observation.md)、[第 40 轮（地形边界、人物尺度与定居者走动）](docs/discussions/round-40-terrain-limits-and-settled-daytime.md)、[第 41 轮（地形气候 2.0）](docs/discussions/round-41-terrain-climate-2.md)、[第 43 轮（气候进入生存、收成与适应）](docs/discussions/round-43-climate-survival-adaptation.md)、[第 47 轮（四季、逐小时天气与观察地图）](docs/discussions/round-47-seasons-weather-observation.md)、[第 48 轮（人居可见性）](docs/discussions/round-48-habitation-visibility.md)、[第 49 轮（人物生活史）](docs/discussions/round-49-life-history.md)；实现计划与验收记录在 [docs/superpowers/plans/2026-12-24-first-civilization-slice.md](docs/superpowers/plans/2026-12-24-first-civilization-slice.md)、[docs/superpowers/plans/2026-12-24-civilization-stage-slice.md](docs/superpowers/plans/2026-12-24-civilization-stage-slice.md)、[docs/superpowers/plans/2026-12-25-climate-survival-adaptation.md](docs/superpowers/plans/2026-12-25-climate-survival-adaptation.md) 与 [docs/superpowers/plans/2026-12-26-seasons-weather-observation.md](docs/superpowers/plans/2026-12-26-seasons-weather-observation.md) 与 [docs/superpowers/plans/2026-12-26-third-phase-living-observation.md](docs/superpowers/plans/2026-12-26-third-phase-living-observation.md) 等；第 52 轮实现记录见 [docs/discussions/round-52-lifecycle-birth-stage.md](docs/discussions/round-52-lifecycle-birth-stage.md)，第 51 轮实现记录见 [docs/discussions/round-51-third-phase-implementation.md](docs/discussions/round-51-third-phase-implementation.md)，第 50 轮规格见 [2026-12-26-third-phase-living-observation-design.md](docs/superpowers/specs/2026-12-26-third-phase-living-observation-design.md)。 第 53 轮实现记录见 [docs/discussions/round-53-life-genetics-nurture.md](docs/discussions/round-53-life-genetics-nurture.md)。第 60 轮实现记录见 [docs/discussions/round-60-livelihood-goods-tools-labor.md](docs/discussions/round-60-livelihood-goods-tools-labor.md)，规格见 [2026-12-27-livelihood-goods-tools-labor-design.md](docs/superpowers/specs/2026-12-27-livelihood-goods-tools-labor-design.md)。

## 仓库结构

- `src/core/`：纯模拟内核——世界生成、气候与天气、人口与生命周期、遗传与照护、职业/工具/渔猎、家户账本、文明阶段与只读投影。核心推演不依赖浏览器或数据库。
- `src/server/index.ts`：本地 HTTP 服务；同时托管 `dist/web`、存档（`node:sqlite`）与推演 API。
- `web/`：React + Three.js 观察台，包括三维世界地图、地图图层、人物档案、文明志、世界进度与人居抽屉。
- `tests/`：42 个 Vitest 测试文件、476 项测试，覆盖规则、契约、存档兼容与回归基线。
- `docs/`：每轮讨论记录（`discussions/`）、设计规格（`superpowers/specs/`）、实施计划（`superpowers/plans/`）、长期设计工作流与验收截图（`screenshots/`）。从[讨论存档索引](docs/discussions/README.md)或[第 63 轮「+1 月」记录](docs/discussions/round-63-one-month-step.md)读起；第 62 轮是课堂包记录。
- `data/`：知识、资源、物件等设计基线数据；运行存档在 `data/saves/`（不入库，首次运行自动生成）。
- `scripts/`：`verify:civic` 文明验收脚本与设计数据校验器。

最快的验收命令：`npm test`、`npm run typecheck`、`npm run build`、`npm run verify:civic`。浏览器内可看三栏观察台与右栏「人物档案 / 文明志 / 世界进度 / 人居」；人物档案含「此刻」「生息」「生活史」「世系树」等页签。

## 长期设计基线（先读）

下列文档是系统级长期蓝图，口径截至第 16 轮；玩法范围后被第 17–31 轮收窄并进入实现，若涉及首片范围以新的讨论记录和实现计划为准。

- [当前设计现状 v1.0.2](docs/design-state.md)：一页看完已定设计、唯一口径与开放标定项。
- [00 集成契约 v1.0.2](docs/design-workstreams/00-integration-contract.md)：跨文件裁决（时基、随机、状态、两阶段创新、MVP-0、所有权）。
- [01–13 设计工作流](docs/design-workstreams/)：主循环与调度、状态数据模型、生态生产、决策情绪、组织产权法律、知识技能创新、事件网络声誉、世界生成、健康人口、CheckResolver 与动作、LLM/观察者、RecipeCompiler/单位、校准登记。
- [首次独立评审（原件，不改）](docs/reviews/independent-review.md)、[复评 v2](docs/reviews/independent-review-v2.md)。
- [讨论存档索引](docs/discussions/README.md)，最新第 63 轮：推演控制「+1 月」——固定 30 日、复用 +7 日步进、中间不存档、走完一次落档；第 62 轮是课堂展示包——自检/启动入口、预置 300 日课堂快照与离线可运行构建；第 61 轮是工具全套（十种工具、随身负重与捕鱼）；第 60 轮是生计——职业分工、个人石工具、狩猎得兽皮与皮裘；第 53 轮：第五阶段「遗传、婚育与照护」——显式基因位点、隐性病与加性性状、不孕/多胎、婚礼、育儿与母婴死亡规则；第 52 轮是第四阶段「生息」——运行时婚配、妊娠与出生，人物档案「家与新生」与顶部生息统计；第 51 轮是第三阶段落地——人物档案「此刻」、真实损耗的伤痛录与词条、五列世系树；第 50 轮是设计规格，第 49 轮是人物生活史——只读编年史、可点击世系与家当负担，人物档案新增「生活史」第四页；第 48 轮是人居可见性——只读房舍、住户、家具与四态田块投影，地图点选与右栏「人居」页；第 47 轮是四季、逐小时确定性天气与观察地图，第 46 轮是设计规格，第 43 轮是气候进入生存与适应（含视角落点 HUD 与人物此刻读数），第 42 轮是设计规格（方案一、A+B、允许暴死），第 41 轮是地形气候 2.0，第 40 轮是地形边界、人物缩小与定居者昼夜走动，第 39 轮「世界进度」，第 38 轮母系亲缘与早期取名，第 37 轮多流域水系，第 35 轮 S0–S4 第一段实现记录。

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
3. 设计定案后同步更新 `docs/design-state.md`，并写变更记录（长期设计口径；v0.1.0 实现状态以本页和计划为准）。
4. 评审原件不改；复评另写新文件。
