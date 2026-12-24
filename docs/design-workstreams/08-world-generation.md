# 08 世界生成、通行与初始人口分布

**集成修订 v1.0（2026-12-23）**

> 状态：正式规格（设计阶段，尚无实现/实测数据）。本文是 **Worldgen** 的唯一设计权威；所有数值都是可调的**设计默认**，不是史实、考古结论或实测结果。
> 对齐：[00 集成契约](00-integration-contract.md) 的 A（整数 tick 时基）、B（唯一随机服务 `R`）、C（全员状态与量纲）、E（C0–C3）；数据落表服从 [02 状态数据模型](02-state-data-model.md)；资源消费、再生与库存账服从 [03 生态、生产与消费](03-ecology-production-consumption.md)；生命周期服从 [09 健康与人口](09-health-population.md)；灾害/事件卡服从 [07 事件、网络与声誉](07-events-network-reputation.md)。本文不重定义这些模块的规则。

## 0. 职责、边界与唯一真源

- **本文件拥有**：`WorldgenInput/Output`；网格坐标、邻接、地形/海拔/坡度；手编 MVP-0 小河谷夹具；流域、汇水、河段、初始 `WaterNode`；气候带与月正常值、季节/雨季标签；土壤/地力初值到 `PlotState` 的映射；生态斑块与不可再生矿床的几何/初值；通行时间与聚落选址评分；初始 5,000 人的人口分配。
- **本文件不拥有**：库存、采集、日再生计算与 `stock_ledger`（03）；实体的持久化行布局、ID 分配器和通用量纲（02）；个人生命周期、营养/伤病/死亡（09）；事件曝光、传播、关系、声誉（07）；`CheckResolver`（10）；科技/物件配方与资源标签解析（12）；动作排队、租约、 tick 循环（01）。
- 生成结果只是**初值**：03 可改 `standing_stock_q / forest_cover / fertility / soil_water_mm / WaterNode.inflow...`；09 可在生老病死中消费 `NutritionRequirement`；07 可用地形/水文做暴露与灾害修正，但不得回写本文件的静态种子（除非通过正式的再生/更新接口）。
- “**必须 / 禁止**”是验收约束；“建议”是可按证据调参的默认。

## 1. 输入、输出与确定性

### 1.1 `WorldgenInput`

```text
WorldgenInput {
  world_id: string,                       // 02 的稳定世界 ID
  seed: u64,                              // JSON 整数，0..2^64-1，十进制
  generator_version: "RG-WORLD-1",        // 算法版本；变更则 content_hash 必然变
  profile: "C1_RIVER_VALLEY" | "PROCEDURAL",
  grid: { w: 64, h: 40, tile_side_m: 200, projection: "north-up square" },
  resource_catalog_version: string,       // data/resources + data/knowledge 的冻结版本
  recipe_label_resolution_version?: string, // 12 RecipeCompiler 的冻结版本，只读
  resolved_resources?: {label:string, resource_ids:string[]}[] // 12 resolve_label 的已解析输出；不得猜
}
```

- `C1_RIVER_VALLEY` 是手编夹具，**不消耗 seed 的随机性**；同一 profile 下 `world_id/version/catalog` 决定唯一输出。`PROCEDURAL` 用 seed 走整数噪声（§3.2）。
- 资源 label 的解析（例如 `wild_herb → R0032`）只由 **12 RecipeCompiler 的 `resolve_label`** 负责：`WorldgenInput` 接受它输出的 `resolved_resource_ids`（若输入里有）或调用已经解析的 `resource_ids`；08 不在本文件中硬编码同义词表。某个 label 未解析时，该斑块不生成并记录缺口，绝不猜一个 `R####`。

### 1.2 `WorldgenOutput`

```text
WorldgenOutput {
  world_map: WorldMap,
  map_tiles: MapTileSeed[],           // 64×40=2,560 行，按 tile_index 升序
  climate_zones: ClimateZone[],
  watersheds: Watershed[],
  river_reaches: RiverReach[],
  water_nodes: WaterNodeSeed[],       // 字段名按 03 的 WaterNode，见 §6
  resource_patches: ResourcePatch[],
  stock_seeds: StockSeed[],           // 只是 02 resource_stocks 的初始镜像建议，03 建账后为权威
  plot_seeds: PlotSeed[],
  site_scores: SiteScore[],
  population_seed: PopulationSeed,
  content_hash: string                // sha256(canonical_json(全部确定性输出))
}
```

- `canonical_json`：对象键按 Unicode 码点升序，数组按各表规定主键排序，无 NaN/浮点误差，整数不加 `.0`；文本按原语言保存，不通过 locale 排序。`content_hash = SHA256(UTF-8(canonical_json(output 不含 content_hash)))`。同 seed 同输入两次必须同 hash。
- 表中数组排序：`map_tiles` 按 `tile_index`；`resource_patches/stock_seeds` 按 `patch_id/stock_id`；`plot_seeds/site_scores` 按 `plot_ordinal/tile_index`；`population_slots` 按 §8.3 的枚举顺序。
- 所有 ID 属于 02/各自模块命名空间：worldgen 的稳定 key 是 `tile_key/world_id/patch_id/stock_id/population_slot`，不冒充人/物/配方 ID。

### 1.3 无随机回退：整数原语

本规格只用标准库即可实现，无外部库/在线数据。以下伪代码里的位宽固定为 64；`MASK64=2^64-1`。`q16` 为 `0..65536` 的定点数（`65536≡1.0`），仅用于生成器内部计算；写进 02/03 的 0–1 字段时按 §5 转回 03 约定的 0–1 十进制（四舍五入到小数 6 位），不把 q16 误写成 03 的 0–1。

```text
fnv1a64(text):
  h = 14695981039346656037
  for b in UTF8(text): h = ((h XOR b) * 1099511628211) MOD 2^64
  return h

splitmix64(x):
  x = (x + 0x9E3779B97F4A7C15) MOD 2^64
  z = x
  z = ((z XOR (z >> 30)) * 0xBF58476D1CE4E5B9) MOD 2^64
  z = ((z XOR (z >> 27)) * 0x94D049BB133111EB) MOD 2^64
  return z XOR (z >> 31)

H64(*parts):
  return splitmix64(fnv1a64("|".join(str(p) for p in parts)))

mul_q16(a,b): return (a*b + 32768) >> 16       // a,b∈[0,65536]
lerp_q16(a,b,t): return a + ((b-a)*t + 32768)//65536   // 有符号按向零/下取整固定一种并锁进测试
vnoise_q16(xq,yq,salt):                       // 双线性值噪声；xq,yq 为 q16 格坐标
  ix=xq>>16; iy=yq>>16; fx=xq&65535; fy=yq&65535
  n00=H64("noise",salt,ix,iy)   & 65535
  n10=H64("noise",salt,ix+1,iy) & 65535
  n01=H64("noise",salt,ix,iy+1) & 65535
  n11=H64("noise",salt,ix+1,iy+1) & 65535
  return lerp_q16(lerp_q16(n00,n10,fx), lerp_q16(n01,n11,fx), fy)

fbm_q16(xq,yq,salt,octaves=4):
  sum=0; weight=0
  for o in 0..octaves-1:
    w=1<<(octaves-1-o); sum += w*vnoise_q16(xq<<o,yq<<o,salt+str(o)); weight+=w
  return sum//weight

clamp(x,lo,hi): lo if x<lo else hi if x>hi else x
floor_div(a,b): floor(a/b)                     // 负数向负无穷，不能依赖 C 的截断除法
```

- 标量四舍五入一律 `round_half_away(x) = floor(x+0.5)`（非负），与 02/03 一致。
- 若某处需要随机服务，用契约 B 的 `R("worldgen",...)`；`worldgen` 与 `weather` 已由 lead 在 00 §B.2 合入域白名单（2026-12-23 修订）。C1 夹具完全不依赖这两个域；PROCEDURAL 可先用 `H64` 的纯函数噪声（同一版本是确定服务，不是可变 RNG 流）。

## 2. 网格、坐标、邻接

| 项 | 规定 |
|---|---|
| 尺寸 | `W=64,H=40`，`tile_side_m=200`，每格 `area_m2=40,000`、`area_ha=4`；全图 `2,560 格 = 102.4 km²` |
| 坐标 | `x=0..63` 向东递增（列），`y=0..39` 向南递增（行）；原点在西北角；`center_east_m=x*200+100`，`center_north_m=(39-y)*200+100` 仅用于展示，不参与整数运算 |
| 键/索引 | `tile_index = y*W + x`（0..2559）；`tile_key = "tile/{world_id}/{x}/{y}"`；`plot_ordinal=tile_index`；02 `plot_id` 由分配器按稳定键映射，不假定前缀 |
| 4 邻接（通行/坡向） | 固定顺序 `N,D,S,W` 即 `(0,-1),(1,0),(0,1),(-1,0)`；越界丢弃。距离按边数步数×200 m；**不允许斜走** |
| 8 邻接（汇水） | 固定顺序 `E,SE,S,SW,W,NW,N,NE = (1,0),(1,1),(0,1),(-1,1),(-1,0),(-1,-1),(0,-1),(1,-1)`；越界丢弃；高程相同/更低时取**方向序最小**（决定确定流向） |
| 边界 | 水/流域/坡向计算均丢弃越界邻居，不环绕，不把图外当海洋；流域出口须在网格边界或明确水域 |

**Tile 静态字段（`MapTileSeed`，供生成与审计；`PlotSeed` 才写 02 的 `PlotState`）**

```text
MapTileSeed {
  tile_key, tile_index, x, y, area_ha=4, area_m2=40000,
  elevation_mm:int32, terrain_code: string, terrain_name: string,
  slope_permille:int16, aspect_deg:int16,          // -1 平坡
  climate_zone_id, watershed_id, river_reach_id?, water_node_id?,
  ford:boolean,                                     // 仅水域可 true；默认 false
  soil: SoilSeed,                                   // §5 的一行
  resource_patch_ids: string[],
  pool_ids: string[]                                 // 生态池 stock_id 列表；见 §6/§7
}
```

`terrain_code` 九类（地形类型）与 ASCII/名称：

| code | ASCII | name | 说明（仅分类，不代替 §5 的数值） |
|---|---|---|---|
| `water` | `~` | 水域 | 河/湖水面，不是陆地 `PlotState` 可耕地 |
| `wetland` | `w` | 湿地 | 季节性水湿，浅土，耕作很差 |
| `floodplain` | `f` | 冲积平原 | 近河带，高肥力、易淹 |
| `valley_floor` | `v` | 河谷 | 谷底平缓地，可居住/耕作 |
| `terrace` | `t` | 阶地 | 谷侧高位地，较薄土，可旱作 |
| `hills` | `h` | 丘陵 | 中坡，林/牧，不宜大规模耕作 |
| `mountain` | `^` | 山地 | 陡坡，高海拔，少土壤 |
| `plateau` | `H` | 高原 | 高海拔平地，冷而坡缓 |
| `basin` | `b` | 盆地 | 低洼、盐渍化偏重，冲刷/积盐 |

**海拔与坡度**：`elevation_mm` 取 §5 表的地形基准（夹具手编，不再加随机扰动）；PROCEDURAL 用连续高程。`slope_permille = max_{4邻 n}|E_mm(t)−E_mm(n)|*1000/200000 = floor(Δmm/200)`（‰；无邻则0）。`aspect_deg`：取高差最大的 4  neighb 下坡方向，0=N、90=E、180=S、270=W；平坡 `-1`；并列按方向序 `N,E,S,W`。夹具里 `terrace→hills` 边缘的坡度会很大并在 §7 的 `arable_suitability` 中被自动惩罚——这是有意保留的真实代价，不允许为美观而抹平。

## 3. 地形生成

### 3.1 MVP-0 手编小河谷夹具（`C1_RIVER_VALLEY`）

`W=64,H=40`，每格 200m。先用 `yr(x)=9+floor(max(4,min(63,x))*20/63)`（x=4..63）；x<4 仍用于高程带，但没有河面：

```text
t0(x,y) = "~" if (x>=4 and y==yr(x))
          else "f" if |y-yr(x)|<=2
          else "v" if |y-yr(x)|<=4
          else "t" if |y-yr(x)|<=6
          else "h" if |y-yr(x)|<=9
          else "^"
# 以下依次覆盖，每个条件只判一次，后写的优先（按 ①→⑥）：
① 0<=x<=9  and 0<=y<=4   -> "H"      // 西北高原
② 0<=x<=7  and 32<=y<=38 -> "b"      // 西南盆地
③ 22<=x<=25 and 17<=y<=18 -> "~"     // 河畔小湖 8 格
④ 20<=x<=27 and 15<=y<=20 and t0 NOT IN {"~","^"} -> "w"
⑤ 12<=x<=19 and y==yr(x)+1 and t0 NOT IN {"~","^"} -> "w"
⑥ 52<=x<=57 and y==yr(x)+1 and t0 NOT IN {"~","^"} -> "w"
其余取 t0；结果**不随 seed 改变**。
```

唯一合法的 64×40 ASCII（`y` 行号；x 从 0 到 63，列头只作刻度）：

```text
00 HHHHHHHHHH^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
01 HHHHHHHHHH^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
02 HHHHHHHHHH^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
03 HHHHHHHHHHhhh^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
04 HHHHHHHHHHhhhhhh^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
05 tttttttttthhhhhhhhh^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
06 vvvvvvvtttttthhhhhhhhhh^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
07 vvvvvvvvvvtttttthhhhhhhhhh^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
08 fffffffvvvvvvtttttthhhhhhhhhh^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
09 ffffffffffvvvvvvttttttthhhhhhhhh^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
10 ffff~~~ffffffvvvvvvttttttthhhhhhhhh^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
11 fffffff~~~ffffffvvvvvvvtttttthhhhhhhhh^^^^^^^^^^^^^^^^^^^^^^^^^^
12 ffffffffff~~~ffffffvvvvvvvtttttthhhhhhhhh^^^^^^^^^^^^^^^^^^^^^^^
13 vvvvvvvfffffw~~~fffffffvvvvvvtttttthhhhhhhhhh^^^^^^^^^^^^^^^^^^^
14 vvvvvvvvvvfffwww~~~fffffffvvvvvvtttttthhhhhhhhhh^^^^^^^^^^^^^^^^
15 tttttttvvvvvvfffwww~~~~wwwwwfvvvvvvtttttthhhhhhhhhh^^^^^^^^^^^^^
16 ttttttttttvvvvvvfffwwww~~~wwffffvvvvvvttttttthhhhhhhhh^^^^^^^^^^
17 hhhhhhhttttttvvvvvvfww~~~~~~~ffffffvvvvvvttttttthhhhhhhhh^^^^^^^
18 hhhhhhhhhhttttttvvvvww~~~~wwf~~~ffffffvvvvvvvtttttthhhhhhhhh^^^^
19 hhhhhhhhhhhhhttttttvwwwwwwwwffff~~~ffffffvvvvvvvtttttthhhhhhhhh^
20 ^^^^^^^hhhhhhhhhttttwwwwwwwwvffffff~~~fffffffvvvvvvtttttthhhhhhh
21 ^^^^^^^^^^hhhhhhhhhtttttttvvvvvvffffff~~~fffffffvvvvvvtttttthhhh
22 ^^^^^^^^^^^^^hhhhhhhhhhttttttvvvvvvffffff~~~~ffffffvvvvvvtttttth
23 ^^^^^^^^^^^^^^^^hhhhhhhhhhttttttvvvvvvfffffff~~~ffffffvvvvvvtttt
24 ^^^^^^^^^^^^^^^^^^^hhhhhhhhhhttttttvvvvvvfffffff~~~ffffffvvvvvvt
25 ^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhhttttttvvvvvvvffffff~~~ffffffvvvv
26 ^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhhttttttvvvvvvvffffww~~~ffffffv
27 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhhtttttttvvvvvvfffwww~~~ffff
28 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhhtttttttvvvvvvfffwff~~~f
29 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhhhttttttvvvvvvffffff~
30 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhhhttttttvvvvvvffff
31 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhhhttttttvvvvvvf
32 bbbbbbbb^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhhttttttvvvv
33 bbbbbbbb^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhhttttttv
34 bbbbbbbb^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhhtttt
35 bbbbbbbb^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhhhht
36 bbbbbbbb^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhhhhh
37 bbbbbbbb^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^hhhh
38 bbbbbbbb^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^h
39 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
```

**计数验收**（由上述规则生成；`sum=2,560`）：`^=1,275`，`h=354`，`t=246`，`v=242`，`f=223`，`~=68`（河60+湖8），`b=56`，`H=50`，`w=46`。如果实现的计数不是这组，先查覆盖顺序/`yr`/x<4 的河面条件，不要改本表数字凑数。

**三个固定聚落（手编，不受评分重排）**

| settlement_key | 名称 | center tile | terrain | 初始人口 | 初始户数（05壳） | 水源节点 |
|---|---|---|---|---:|---:|---|
| `SET-A` | 上湾 | (12,15) | valley_floor | 1,600 | 320 | `WN-R01` |
| `SET-B` | 中滩 | (30,22) | valley_floor | 1,900 | 380 | `WN-R02` |
| `SET-C` | 下渡 | (48,27) | valley_floor | 1,500 | 300 | `WN-R03` |
| 合计 | | | | **5,000** | **1,000** | |

三个中心的坡度分别为 15、50、15‰；到最近水面的曼哈顿格距 3、4、3；邻域评分见 §7.2（A=7850、B=7100、C=7450，只作审计；C1 不因评分重排这三个固定中心）。水源可达：A 用上游 WN-R01，B 用中游 WN-R02，C 用下游 WN-R03。过河浅滩 `ford=true` 三个：(12,12)、(30,18)、(48,24)；水上其他格不可通行。

### 3.2 `PROCEDURAL`（非 C1 门槛；同一整数算法的最小可运行版本）

```text
generate_procedural(input):
  for each tile (x,y):
    xq=(x*65536)//(W-1); yq=(y*65536)//(H-1)
    e = 60000 + (fbm_q16(xq,yq,"elev",5)*240000)//65536    // 60..300 m
    raw_elevation[y][x]=e
  fill_depressions(raw_elevation, outlet=(W-1,H-1))       // priority-flood：从最低边界起，不产生内流盆地
  for each tile: elevation_mm=flooded_e        // 仍用整数 mm
  classify_terrain(elevation_mm, slope_permille)               // 见下；再覆盖水/湿/河
  flow_dir = D8_steepest_down(elevation_mm)                   // 见 §6；平/相等按 E,SE,... 顺序
  flow_accum = 1 + sum(accum of all tiles that flow into t)     // 由高到低累加，D8 必须无环
  RIVER = tiles with flow_accum >= river_threshold (default 120)
  water mask = river ∪ (elevation below 30000) ∪ closed depressions
  climate_zone = CZ-VALLEY if elevation<80000 else CZ-HIGHLAND
  soil = interpolate soils by slope/depth/fertility rules (same §5 table as bins)
```

- 地形阈值（分箱，纯整数）：`<30m` 水域/湿；`30–45m` 且坡度≤30‰为 `valley_floor`，否则 `hills`；`45–80m` 为 `terrace` 或 `hills`；`80–120m` 为 `hills`；`120–200m` 为 `mountain`；`≥200m` 为 `plateau`。这是设计初始分箱，不是实测。C1 只验收夹具，不要求 PROCEDURAL 的生态质量。
- `priority-flood` 最小实现：把边界最低格入最小堆（键 `(elev, tile_index)`），每次 pop 当前格，对未处理邻居的 `e = max(raw_e, popped_e+1)`，记录父指针；用整数 `e+1` 避免平水死锁。D8 用 8 邻的 `(Δelev_mm)/distance_m` 比较交叉相乘整数，不用浮点；`distance` 对对角用 `283`（或统一 200 的整数平方比较；固定一种并写入测试向量）。
- 流路必须无环；若有内流洼地，按 priority-flood 的父指针引到最近边界或填平后重算，不得静默留下 D8 cycle。

## 4. 气候与季节（tick-based）

- 机械换算只引用 00 契约 A：`24 tick/日`、`30 日/月`、`360 日/年=8,640 tick`。定义：`day_index = floor_div(T,24)`；`doy = day_index mod 360 + 1`（1..360）；`month = (doy-1)//30 + 1`（1..12）；`season = (doy-1)//90 ∈ {0:春,1:夏,2:秋,3:冬}`。**不得用 /365，不用公历月份长度，不用真实年份作开关**。
- `ClimateZone`：

```text
ClimateZone {
  climate_zone_id, name,
  monthly_temp_c_q10: int[12],   // 月平均气温 ×10，下标 1..12
  monthly_precip_mm: int[12],    // 月降水，设计正常值
  monthly_et0_mm: int[12],       // 参考蒸散，设计正常值
  wet_months: int[], dry_months: int[], shoulder_months: int[],
  growing_season_days: int,
  daily_temp_sd_q10: int, daily_precip_sd_mm: int,   // 仅用于可选天气距平，默认 C1 不抽
  rule_version: "CLIMATE-RG-1"
}
```

| z | zone_id | 适用的地形 code | 1–12 月 `temp_c_q10` | 1–12 月 `precip_mm` | 1–12 月 `et0_mm` | wet / dry | growing days |
|---|---|---|---|---|---|---|---:|
| 谷地 | `CZ-VALLEY` | `~,w,f,v,t,b` | 20,40,80,130,180,220,250,240,200,140,80,30 | 35,45,70,90,120,160,190,170,110,75,45,30 | 25,30,50,75,105,130,150,135,95,60,35,20 | [5,6,7,8,9] / [11,12,1,2] | 180 |
| 高地 | `CZ-HIGHLAND` | `h,^,H`（高海拔平地） | 0,20,60,110,160,200,230,220,180,120,60,10 | 45,55,85,110,140,185,215,195,130,90,60,40 | 20,25,40,60,85,105,120,110,80,50,30,15 | [5,6,7,8,9] / [11,12,1,2] | 150 |

`shoulder_months = [3,4,10]`；`daily_temp_sd_q10=15`（1.5℃设计默认），`daily_precip_sd_mm=8`；`growing_season_days`=5–10月共180（低地），高地150。月值全部是**设计默认**（温带季风样、非实测）。

- **给 03 的接口**：`climate_normal(zone_id, day_index)` 返回该日 `day_start_tick=day_index*24` 的 `temp_c_q10/precip_mm/et0_mm`（月表中取该月值；C1 不用日内插值）；03 可用它算 `K` 的 `h_climate` 与 `soil_water`。08 **只发布正常值**，不存每天全世界的天气序列。
- 若启用逐日距平：只能经 00 契约 B 的 `R`；键 `R("weather", day_index*24, 0, "ACT_WEATHER", 0, 1, "temp|"+zone_id+"|"+str(day_index))` 与 `"precip|..."`，用整数分位映射成对称距平；`weather` 域已由 lead 在 00 §B.2 合入白名单（2026-12-23 修订）。C1 用正常值，无随机距平。夹具的日序列可由正常值+0距平显式给出。

## 5. 土壤、肥力、地块初值（对齐 03 `PlotState`）

下表 `*_q` 是生成用 q16；映射到 03 的 0–1 字段时 `v = round_half_away(q * 1_000_000 / 65536)/1_000_000`（十进制 6 位，JS/Python 可表示同一 JSON 数字；不把这些字段存成 q16）。

| terrain | elevation_mm | soil_depth_cm | fertility_q | salinity_q | erosion_q | arable_base_q | pasture_q | forest_q | wet_frac_q | drainage | build_q |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|
| `water` `~` | 30000 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 65536 | na | 0 |
| `wetland` `w` | 31000 | 60 | 50000 | 5000 | 1000 | 0 | 15000 | 0 | 65536 | poor | 0 |
| `floodplain` `f` | 32000 | 120 | 60000 | 2000 | 5000 | 50000 | 40000 | 0 | 1000 | moderate | 30000 |
| `valley_floor` `v` | 35000 | 100 | 52000 | 1000 | 3000 | 48000 | 30000 | 5000 | 0 | good | 42000 |
| `terrace` `t` | 45000 | 70 | 40000 | 1500 | 4000 | 36000 | 25000 | 12000 | 0 | good | 35000 |
| `hills` `h` | 80000 | 35 | 22000 | 1000 | 12000 | 9000 | 32000 | 42000 | 0 | good | 8000 |
| `mountain` `^` | 150000 | 12 | 8000 | 500 | 22000 | 1000 | 9000 | 35000 | 0 | good | 0 |
| `plateau` `H` | 120000 | 50 | 18000 | 1000 | 7000 | 8000 | 34000 | 10000 | 0 | moderate | 15000 |
| `basin` `b` | 38000 | 55 | 14000 | 38000 | 6000 | 4000 | 12000 | 2000 | 0 | poor | 2000 |

- `soil_water_mm = 0`（water）否则 `min(140, soil_depth_cm)`（初值，03 可改）。
- `arable_suitability_q = mul_q16(arable_base_q, clamp(65536 − slope_permille*300, 0, 65536))`；`arable_suitability = q/65536`；`arable_area_ha = 4 * q / 65536`（每格4ha）。坡度惩罚在夹具里使陡坡几乎自动退出耕作，不为 A/B/C 手工抹掉。
- `pasture_suitability = pasture_q/65536`；`build_suitability = build_q/65536`；`forest_cover=forest_q/65536`；`pasture_cover=pasture_q/65536`；`wetland_frac=wet_frac_q/65536`；`fertility=fertility_q/65536`；`salinity=salinity_q/65536`；`erosion=erosion_q/65536`。
- `fishery_productivity`（R0008）：仅 `water` 格非零；湖 8 格（22..25×17..18）为 `30000/65536`，其余水域为 `22000/65536`；其余地类0。R0008 是场地条件，不是库存。
- 初始 `asset_ids=[]`；`pool_ids` 来自 §6 的 `StockSeed.location_ref` 内含该格的生态池 `stock_id`（只列 `ecological_pool` 且 `resource_id ∈ {R0018,R0019,R0020,R0032,R0022}` 的池）；矿床 `nonrenewable` 是否进 `pool_ids` 按 03 约定，默认不进，以避免 `pool_ids` 同时被想作“生态恢复池”。
- **给 02 的 `PlotSeed`**：字段 `{plot_key,tile_key,plot_ordinal,plot_state_seed:{plot_id,area_ha,terrain,slope,soil_depth,climate_zone,fertility,salinity,erosion,soil_water_mm,forest_cover,pasture_cover,wetland_frac,pool_ids,asset_ids,arable_suitability,arable_area_ha,pasture_suitability,build_suitability,fishery_productivity}}`。`plot_id` 由 02 分配器给；`terrain` 用本文件 `terrain_name` 或 `terrain_code` 之一（统一用 `terrain_code` 字符串并建同值表，避免中英混用）；`slope` 直接写 `slope_permille` 整数（单位‰，world_map 里声明）。`climate_zone` 写 `CZ-VALLEY/CZ-HIGHLAND`。`pool_ids` 排序按 id。`soil_depth` 可写 `soil_depth_cm` 的整数 cm。
- **给 03 的交界**：03 的 `PlotState` 初值即上述 `plot_state_seed`；03 只读/改这些既有字段。08 不生成 `fertility` 的日变化、不维护 `forest_cover` 的演替；03 的 F/自愈/造林等按 03 规则改。

## 6. 流域、河段、WaterNode

### 6.1 夹具水文（手编边界，单一示意流域）

- `WSH-RV-01`：`outlet_tile=(63,29)`，`area_m2=102,400,000`（整个 64×40 示意流域；这是夹具范围声明，不是程序 D8 计算结果）；`receives_from=[]`。
- 河段（中心线 `(x,yr(x))`, x=4..63，共60格；`RCH-01` 上游→`RCH-03` 下游）：

| reach_id | x范围 | tile_count | area_m2 | upstream | downstream | water_node_id |
|---|---|---:|---:|---|---|---|
| `RCH-01` | 4..20 | 17 | 680,000 | null | `RCH-02` | `WN-R01` |
| `RCH-02` | 21..41 | 21 | 840,000 | `RCH-01` | `RCH-03` | `WN-R02` |
| `RCH-03` | 42..63 | 22 | 880,000 | `RCH-02` | null | `WN-R03` |
| `LAKE-01` | 22..25×17..18 | 8 | 320,000 | null（滨岸，接 `RCH-02` 岸带/湿地） | null | `WN-LAKE` |

`area_m2 = tile_count*40,000`；`LAKE-01` 不计入河段60格；河流水面 60×4ha=240ha。`water_node_id` 的 `area` 字段用 m²（与上面一致；按 12 的 UnitRegistry 面积基准取 m²，与 `area_m2` 同基准）。`RiverReach` 记录 `reach_id, water_node_id, tile_keys[], tile_count, area_m2, upstream, downstream, basin_id, mouth_tile`；河段边界`start`取x最小，`mouth`取x最大。`ford_tile_keys = ["tile/.../12/12",".../30/18",".../48/24"]`，每个 water_node 的相邻浅滩取对应坐标。

### 6.2 `WaterNodeSeed`（字段严格贴 03 的 9 个字段 + 扩展）

03 `WaterNode` 的字段名为 `node_id, area, inflow_m3_day, storage_m3, accessible_m3, environmental_flow_m3_day, salinity, aquifer_storage_m3, recharge_m3_day`；本表的 `area_m2` 列就是写入 `area` 的 m² 数值，`tile_count` 是 08 的扩展（不替换 `area`）。

| node_id | kind | tile_count / area_m2 | inflow_m3_day | storage_m3 | accessible_m3 | environmental_flow_m3_day | salinity | aquifer_storage_m3 | recharge_m3_day |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `WN-R01` | river | 17 / 680000 | 48000 | 240000 | 240000 | 7200 | 0.2 | 900000 | 12000 |
| `WN-R02` | river | 21 / 840000 | 72000 | 320000 | 320000 | 10800 | 0.2 | 1600000 | 14000 |
| `WN-R03` | river | 22 / 880000 | 96000 | 480000 | 480000 | 14400 | 0.3 | 2400000 | 18000 |
| `WN-LAKE` | lake | 8 / 320000 | 12000 | 96000 | 96000 | 1800 | 0.4 | 300000 | 2400 |

- 这些全部是**初始值**；`inflow_m3_day`、`storage_m3` 随 03 的水账变化，08 不再写。`accessible_m3` 在初值可暂等于 `storage_m3`，03 用 `flow_state` 与实际取水扣减的环境流约束必须单独核验（本表只给初值）。`WaterNode` 扩展字段建议 `water_kind, reach_id, lake_id?, tile_keys[], basin_id, rule_version`。
- 语义：`_day` 单位是每 24 tick 的流量；`area` 用 m²；`salinity` 0–1（0.2 表示 0.2，不是20%）。若 02/03 现有字段要求不同编码，由 lead 归一，不在本文件偷偷重定义。

### 6.3 给 03/12 的接口

- 03 的生态池再生读 `resource_patches.location_ref / water_node_id` 与 `StockSeed`；03 的 `h_habitat(PlotState)` 读 `PlotState.forest_cover/wetland_frac/soil_water`；**08 不实现 `G_q`**。
- 12 RecipeCompiler `resolve_label(label, version)` 的输出由 lead 交给 08 或由上层把 `resource_ids` 写入 patch；08 只落实 `resource_id`（和共享池的 `resource_ids` 标签），不定义采集规则/配方/产出率。
- 07 灾害用 `watershed_id, water_node_id, terrain_code, slope_permille, floodplain flood flag` 作暴露/损失修正；本文件不做灾害概率、不写关系或声誉。

## 7. 通行成本、选址评分、初始分布

### 7.1 通行距离与移动成本

- `enter_cost_mtick` 仅对**进入**目标格计费（起点不收费），4 邻接；单位 milli-tick（1000=1 tick），整数：

| 目标 terrain | f | v | t | h | `^` | b | wetland | water（仅 ford） |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| base enter cost (mtick) | 50 | 44 | 55 | 75 | 120 | 55 | 90 | 120 |

- `edge_cost(u→v) = base_enter_mtick[terrain(v)] + 2*max(0, slope_permille(v) − slope_permille(u))`（只惩罚上坡差；下坡不减免），四舍五入为非负整数；不可通行格（water 且 ford=false、越界）无向边。`travel_mtick(path)=Σ edge_cost`；`travel_ticks = ceil(mtick/1000)`，`ceil(a/1000)=(a+999)//1000`；`travel_distance_m=边数*200`。Dijkstra 用 `(cost_mtick, tile_index)` 的稳定堆，不抽 RNG；平手先 tile_index 小。没有边权为负；不能穿水除非 ford。
- `ford=true` 仅允许行军/通行；涉水时是否受伤/减速/冲走由 07 的 hazard 卡读 `ford`+天气决定，本文件不生成事件或伤病。沼泽（wetland）的额外体力/暴露修正也归 07/09，不在 `edge_cost` 里偷加。

### 7.2 聚落选址评分（0..10000 q 分；C1 夹具固定，不靠它重排）

```text
candidate(t) iff terrain NOT IN {"water","wetland","mountain"} and slope_permille <= 80

score(t) = clamp(
  2500
  + water_bonus(d_water(t))                     // d<=4:1500; 5<=d<=8:750; else 0
  + min(2000, floor(arable6_ha(t)*10))         // arable6: 切比雪夫距离<=6 内 sum(arable_area_ha)
  + max(0, 1000 - slope_permille(t)*10)
  + (600 if 任一 R0018 斑块格在切比雪夫<=8 else 0)
  + (400 if 任一 R0056 斑块格在切比雪夫<=8 else 0)
  - (1200 if terrain(t)=="floodplain" else 0),
  0, 10000)
```

`d_water` = 到任一 `terrain_code=="water"` 格的曼哈顿格距；`arable6_ha` 用本文件 §5 的 `arable_area_ha`。选多个聚落：`PROCEDURAL` 按 `(-score,tile_index)` 排序后贪心，只接受与已选中心 4邻 Dijkstra 的 `travel_mtick>=600` 且 `<=3600` 的候选；最多3个，找不到则返回可解释的 `<3`（不硬凑）。C1 夹具直接取 `(12,15),(30,22),(48,27)`，这三个都是 `valley_floor`，坡度≤80，评分分别 **7850、7100、7450**（按上式计算；固定指定，不按评分排序或 tie 重排）；它们的 `site_scores` 仍须输出用于审计。

### 7.3 初始人口分配（5,000 轻量人；设计夹具，不是人口实测）

- 5,000 人全部在初始化时 `pop_lod="light"`（轻量）；不预先把任何人的细算/关系展开。02 要求的所有活跃人权威字段（`attributes_u8[24]`、`emotion_pack_u16[12]`、`emotion_last_tick`、`skills`、库存/权利等）仍存在并由 02/04/05/06 的初始化器生成；08 只给**人口配额与初始位置**，不生成 `attributes/emotion/skills/ties` 的数值。
- 户壳 1,000 户 = 320+380+300，平均5人/户；**户内成员、亲属关系与户主/权利由 05/07 的 bootstrapper 决定，08 不编造亲属边**。若 C1 不启用 05 的户模块，最多以每聚落每5个 slot 一组给 `household_shell_key`，明确它只是壳而非亲属。
- 年龄阈值与 09 一致：`infant 0..2岁`，`child 3..14`，`adult 15..59`，`elder 60..84（初始上限84）`。性别 `F/M` 各 2,500。

| settlement | 总人口 | 户数 | infant F/M | child F/M | adult F/M | elder F/M | 每性别小计 |
|---|---:|---:|---|---|---|---|---:|
| `SET-A` 上湾 | 1,600 | 320 | 48/48 | 192/192 | 464/464 | 96/96 | 800/800 |
| `SET-B` 中滩 | 1,900 | 380 | 57/57 | 228/228 | 551/551 | 114/114 | 950/950 |
| `SET-C` 下渡 | 1,500 | 300 | 45/45 | 180/180 | 435/435 | 90/90 | 750/750 |
| **合计** | **5,000** | **1,000** | **150/150** | **600/600** | **1,450/1,450** | **300/300** | **2,500/2,500** |

**初年年龄表（全局，按 phase 分配）**：`infant`：0、1、2岁各100人；`child`：3..14 岁各100人（共1,200）；`adult`：15..34 岁各65人 + 35..59 岁各64人（20×65+25×64=2,900）；`elder`：60..84 岁各24人（25×24=600）。总计5000。年龄是设计夹具（不是历史人口生命表）。
- **确定性枚举与年龄发放**（每个 phase 独立）：① 构造该 phase 全局年龄多重集（如 infant 为 0、1、2 各100，按年龄升序）；② 按 `settlement A→B→C` 为外循环、每聚落内 `sex F→M`、桶内 ordinal `0..count−1` 枚举该 phase 全部 slot，`population_slot="POP-SET-<A|B|C>-<phase>-<F|M>-<ordinal>"`；③ 按此枚举顺序逐个发放年龄多重集的元素（不是每聚落/性别各发一份）。这样每岁全局人数恰等于上面的初年年龄表、总数 5,000；④ 每个年龄组内按 `population_slot` 字典序取 `i=0..n_age−1`，令 `birthday_doy = (i*73) mod 360`，`birth_hour=0`，`birth_tick = -(age_years*8640 + birthday_doy*24)`；`age_years(T=0) = floor((0-birth_tick)/8640)` 恰为表内年龄，`next_birthday_tick = birth_tick + (age+1)*8640`。真实 `person_id` 由 02 按此顺序分配，不在此假设其前缀。
- `birth_tick` 允许为负（只在 bootstrap；表示 02 的 int64 可存历史出生时刻）。所有人初始 `phase` 按上表；`health` 初值：`nutrition_q=9000, hydration_q=10000, vitality_q=10000, fatigue_q=0, hydration_band="ok", fatigue_band="rested", growth_stall_days=0, growth_ok_days=0, stunted=false, lactation_active=false, care_credit=0`；初始活跃 `statuses=[]`（无病无伤）。08 不替 09 发初始病/伤，否则会污染 BM-HEALTH-10 守恒。
- 每个 slot 的聚落 center tile、初始 `water_node_id`、`household_shell_key` 按聚落表；不把人口预撒到全部2,560格，MVP-0 以三聚落为固定驻点；细粒度日间位置/任务由 01/04 运行时决定。

## 8. 资源斑块、资源量与再生接口

### 8.1 `ResourcePatch` / `StockSeed`

```text
ResourcePatch {
  patch_id, world_id, resource_id: string, resource_ids?: string[],
  kind: "ecological_pool" | "nonrenewable_deposit" | "condition",
  geometry: { tile_owner: "tile_key"|"tile_index", tile_keys: string[], tile_count:int,
              bbox:[x1,y1,x2,y2], area_ha:int },
  primary_stock_id?: string, water_node_id?: string,
  regen_model: "logistic"|"linear_deplete"|"condition",
  stock_seed?: StockSeed,          // 仅 ecological/nonrenewable 有
  rule_version: "PATCH-RG-1"
}
StockSeed {                    // 03 §1.4 的字段名，禁止另造同义词
  stock_id, stock_class:"ecological_pool", resource_id, unit_code,
  standing_stock_q, carrying_capacity_q, stock_floor_q, regen_rate,
  ecological_state, depletion_state, owner_ref:null, location_ref
}
```

- **语义对齐（00-H.2）**：`standing_stock_q = B0`（03 的 `qty_base`），`carrying_capacity_q = K0`，`stock_floor_q = floor`，`regen_rate` 是年增长率（不是日率），为整数万分比/年（`300=0.03/年`；本表 `r_year` 是其十进制显示值）。03 日界先算 `g_year,p(T)=(regen_rate/10000)×13 季节/生态因子` 再除以 360，08 不另存日率。`ecological_state` 初值 `healthy`，合法枚举 `{healthy, stressed, degraded, collapsed}`；`depletion_state` 初值 `none`，合法枚举 `{none, watch, overexploited, exhausted}`（均按 02）。`regen_rate=0` 表示不可再生 `linear_deplete`。`owner_ref` 初值 `null`；权利在 05 建。`location_ref` 对生态池给 `water_node_id` 或第一个 tile 的 `tile_key`，按 03 引用约定。
- 一条林池主行 `resource_id="R0018"`，`resource_ids=["R0018","R0019"]` 表同池可出木材/薪柴；**不得为 R0019 再建第二份 standing_stock_q**。按 00-H.3：不新增 `stock_pool_items`，一份 `resource_stocks` 主行（`resource_id="R0018"`）由 patch 的 `resource_ids` 标记同池两用途；R0018/R0019 共享 `B_wood`。
- 不可再生：`StockSeed` 用 `stock_class="ecological_pool"`, `regen_rate=0`, `stock_floor_q=0`, `standing=B0=K0=储量`，`ecological_state="healthy"`，`depletion_state="none"`；03 的 `U'=U−E` 会单调下降。`resource_patch.kind="nonrenewable_deposit"` 区分，但库存行仍按03 的同一 `resource_stocks` 表。
- `R0001/R0002/R0004/R0008` 等为**条件/覆盖**，不建 `resource_stocks`：`R0001`→`PlotState.arable_suitability/arable_area_ha`；`R0002`→`fertility`；`R0004`→`forest_cover`；`R0008`→`fishery_productivity`。`resource_patches` 中可保留 `kind="condition"` 的索引壳供 12/03 查，但 `primary_stock_id` 为空、`pool_ids` 不包含它。

### 8.2 夹具斑块（全部由 §3.1 地图与下列矩形/允许地类确定，坐标含端点）

| patch_id | resource_id | 几何（x1..x2 × y1..y2，允许的 terrain） | 格数 | 面积 ha | stock_id（主池） |
|---|---|---|---:|---:|---|
| `RPT-WOOD-01` | R0018 (+R0019) | 4..20 × 3..9，`h`/`^` | 48 | 192 | `STK-WOOD-01` |
| `RPT-WOOD-02` | R0018 (+R0019) | 26..40 × 2..9，`h`/`^` | 120 | 480 | `STK-WOOD-02` |
| `RPT-WOOD-03` | R0018 (+R0019) | 36..48 × 31..37，`h`/`^` | 91 | 364 | `STK-WOOD-03` |
| `RPT-WOOD-04` | R0018 (+R0019) | 52..63 × 8..18，`h`/`^` | 132 | 528 | `STK-WOOD-04` |
| `RPT-FORAGE-01` | R0020 | 4..12 × 9..16，`v`/`t` | 30 | 120 | `STK-FORAGE-01` |
| `RPT-HERB-01` | R0032 | 20..28 × 11..15，`v`/`t` | 27 | 108 | `STK-HERB-01` |
| `RPT-FISH-RIVER-01` | R0022 | `RCH-01..03` 河面，`~` 且 x4..63 | 60 | 240 | `STK-FISH-RIVER-01` |
| `RPT-FISH-LAKE-01` | R0022 | 22..25 × 17..18，`~` | 8 | 32 | `STK-FISH-LAKE-01` |
| `RPT-STONE-01` | R0056 | 6..12 × 4..8，`h`/`H`/`^` | 10 | 40 | `STK-STONE-01` |
| `RPT-IRON-01` | R0063 | 31..35 × 1..5，`^` | 25 | 100 | `STK-IRON-01` |
| `RPT-SALT-01` | R0075 | 56..59 × 19..21，`h` | 7 | 28 | `STK-SALT-01` |
| `RPT-ARABLE-A` | R0001（condition） | x0..20，`f`/`v`/`t` | 236 | 944* | — |
| `RPT-ARABLE-B` | R0001（condition） | x21..38，`f`/`v`/`t` | 181 | 724* | — |
| `RPT-ARABLE-C` | R0001（condition） | x39..63，`f`/`v`/`t` | 294 | 1176* | — |

* 耕地 condition 的格数是地形覆盖壳（总711格=2,844 ha），不是可耕面积；实际 `arable_area_ha=Σ格 4ha×arable_suitability`，由坡度×土壤算出（实现时必须用 §5 公式算和，不得把壳格数当耕地）。A/B/C 的分带 x0..20 / x21..38 / x39..63 为确定归属，交叉只取允许地形。石斑块中的 `H` 允许但 `^` 因 `^` 的占比全在 x6..12 y4..8 的计数已由 §3 表验证（共10）；林斑块只计入 `h`/`^`，不是整矩形。

**库存初值表**（`area_ha`×产率，`B0=round_half_away(K0×比例)`，`floor=round_half_away(K0×0.1)`；`r` 为年率小数，落库整数按“万分比/年”示例括注）：

| stock_id | resource_id | unit | K0 | B0 | floor | r/year | 备注 |
|---|---|---|---:|---:|---:|---:|---|
| STK-WOOD-01 | R0018 | m³ | 34,560 | 24,192 | 3,456 | 0.03 (300) | 192ha×180m³/ha；B0=0.7K |
| STK-WOOD-02 | R0018 | m³ | 86,400 | 60,480 | 8,640 | 0.03 (300) | 480ha×180 |
| STK-WOOD-03 | R0018 | m³ | 65,520 | 45,864 | 6,552 | 0.03 (300) | 364ha×180 |
| STK-WOOD-04 | R0018 | m³ | 95,040 | 66,528 | 9,504 | 0.03 (300) | 528ha×180 |
| STK-FORAGE-01 | R0020 | kg | 5,400 | 3,510 | 540 | 0.25 (2500) | 120ha×45kg/ha；B0=.65K |
| STK-HERB-01 | R0032 | kg | 2,592 | 1,555 | 259 | 0.15 (1500) | 108ha×24kg/ha；B0=floor(.6K) |
| STK-FISH-RIVER-01 | R0022 | kg | 14,400 | 10,080 | 1,440 | 0.25 (2500) | 240ha×60kg/ha；B0=.7K |
| STK-FISH-LAKE-01 | R0022 | kg | 1,920 | 1,344 | 192 | 0.25 (2500) | 32ha×60 |
| STK-STONE-01 | R0056 | t | 60,000 | 60,000 | 0 | 0 | 40ha×1500t/ha；不可再生 |
| STK-IRON-01 | R0063 | t | 60,000 | 60,000 | 0 | 0 | 100ha×600t/ha；不可再生 |
| STK-SALT-01 | R0075 | t | 8,400 | 8,400 | 0 | 0 | 28ha×300t/ha；不可再生 |

- 钓鱼/捕捞的捕获率、`R0008` 与 `R0022` 的联合产出、放牧的 `R0003` 承载、采集是否消耗 stock 都由 03 定；08 只给 `K0/B0/floor/r`、`fishery_productivity`、`forest_cover` 等初始条件。
- **再生接口到 02/03**：03 在日界更新 `resource_stocks.standing_stock_q`；每个改变必须 `stock_ledger` 一条（03/02 约束）；08 不给任何“自然 replenishment”日增量，不在 `WorldgenOutput` 里写 `stock_ledger`，只在 bootstrap 时插入初始行（provenance `worldgen:<version>:<content_hash>`）。`regen_rate` 按 00-H.2 为整数万分比/游戏年（300 表示 0.03/年；可为负；0 表示不可再生），不是整数单位/年；`ecological_state` 只用 `healthy|stressed|degraded|collapsed`，`depletion_state` 只用 `none|watch|overexploited|exhausted`，枚举以 02 为准，08 初值取 `healthy` / `none`，不得写 `intact`。
- `resource_patch_ids`：每个 tile 把包含它的 patch 列表（排序）写入；`pool_ids`：包含它的生态池 `stock_id`（含鱼/林/药/野食；不含 condition 和不可再生，待03确认）。`water_nodes` 不与 `resource_stocks` 互拷数量（水账户只在 03）。

## 9. 跨文档接口汇总（字段/调用）

| 对方 | 08 读 | 08 写/给 | 说明 |
|---|---|---|---|
| 01 | `T`（int64）、tick 边界、`WorldgenInput` 的 profile；`step_world` 的调度 | bootstrap 的 `world_map/map_tiles/...`；`tile.ford`、`site center`、`water_node` 供移动/选址；`population_slots` 给初始 person 分配 | 01 调 `on_worldgen_init` 一次；运行期 08 不每 tick 跑 |
| 02 | 无（只在 bootstrap）；ID 分配器 | 08 的 generation-stage 表 `world_maps/map_tiles/climate_zones/watersheds/river_reaches/water_nodes/resource_patches/plot_seeds/population_slots`（08 内为准，加载器消费后不要求 02 再存）；`PlotSeed.plot_state_seed` 填 03 `PlotState` 全字段 | 按 00-H.4：这些表归 08 所有；持久态只用 02 的 `PlotState`/`resource_stocks`/`persons` 等；`plot_id` 不由 08 编 |
| 03 | `resource_catalog`/资源 label 由 12 解析的结果；03 的初值接口 | `WaterNode` 初值（9字段+扩展）；`StockSeed`（03 的字段）；`PlotState` 初始 0–1；`fishery_productivity` | 03 的 `G_q`/`K` 季节因子由 03 和 09/13 读气候正常值；08 不算库存日变化 |
| 07 | 无（08 不读事件结果），只通过静态 hazard 的场地字段被 07 读 | 地形/坡度/floodplain/ford/water_node_id/watershed_id | 07 的洪涝/雨季暴露自行用这些字段；08 不产生灾害或伤病 |
| 09 | 09 的年龄阈值/初始 health 默认值（本文件必须与 09 一致） | `population_slot→person_id`、`birth_tick`、初始 phase/性别/健康默认 | 08 只初始化配额，09 建 `person_health/statuses/pregnancies`；**5,000 初始健康值见 §7.3** |
| 10 | `CheckResolver` 不用于世界生成 | 无 | 本文件所有生成选择不含战斗/技能检定；只有整数公式 |
| 12 | `RecipeCompiler.resolve_label` 的 `resource_ids` 与版本 | `resource_patches` 的 `resource_id(s)` | 08 不拥有标签/配方/创新规则；无解析不生成 patch |
| 13/数据 | `data/resources` 的 `R####/unit/产率参考`；`resource_catalog_version` | `stock_seeds` 的 `unit_code` 与 `R####` 对齐；`r_year` 为设计默认 | 名称/单位以 data/resources 冻结表为准；如有冲突以 00 的数据权威为准 |

## 10. 基准与验收（BM-WORLD）

**层级定义**：C0=纯函数/单模块、无集成依赖；C1=集成 MVP-0 必过（手编夹具/基本场景）；C2=长跑/多 seed/多十年；C3=压力/规模/性能或统计标定（不代替 C1）。所有数值均为**验收目标/设计默认**，非实测结果。每条的 C1 验收输出必须能被测试打印并落盘为 `worldgen` 验收报告；不允许只声称通过。

### BM-WORLD-1 确定性复现与 canonical hash（C0/C1/C2/C3）
- **C0**：`H64`、`vnoise/fbm` 各给固定输入→十六进制输出向量；同输入重复100次逐位一致；跨进程一致；q16 边界0/65536、负向 `floor_div` 测试。
- **C1**：`generate(profile="C1_RIVER_VALLEY", world_id="W000001", seed=any)` 两次 `content_hash` 相同；交换两次调用的输入数组副本不改变 hash；只改 `world_id` 或 `resource_catalog_version` 则 hash 变；同 seed 不同 profile 允许不同但必须记录 profile；输出 2560 行、按 `tile_index` 全序、`len(read back)=len(serialize)`。验收输出：`hash_a==hash_b`、`tile_count=2560`、`wrong_order_count=0`。
- **C2**：100 seeds×1年季节/气候派生同 seed 可重算，无跨 seed 串流；`C2` 只记录差异分布，不要求 hash 相同于其他 seed。**C3**：1000 次生成 wall-time 与内存记录，hash 字节稳定；不改规则。验收：同 seed 复算 hash 100% 一致。

### BM-WORLD-2 网格/海拔/坡度/地形分类（C0/C1/C2/C3）
- **C0**：给定 3×3 小高程矩阵，人工计算 `slope_permille/aspect` 与 D8 向量；越界邻居不访问；平坡 aspect=-1。
- **C1**：夹具地图 64×40 地形计数精确 `^1275,h354,t246,v242,f223,~68,b56,H50,w46`（合计2560）；`yr(x)` 抽样 x=4→10,12→12,30→18,48→24,63→29；三中心 terrain=`valley_floor` 且 slope 15,50,15‰；A/B/C人口1600/1900/1500；水68=河60+湖8；`map_tiles` 每格 `elevation_mm` 等于 §5 表值（water 30000/valley35000 等）。验收输出：打印计数表、断言相等。
- **C2**：季节/海拔派生只改气候带标签，不改静态地形初值；重复加载后地形不变。**C3**：PROCEDURAL 对 64×40×100 seeds 无 NaN/溢出/负土壤；超时上限与内存记录（性能目标另定，只记录不虚报）。

### BM-WORLD-3 时基、季节与月正常值（C0/C1/C2/C3）
- **C0**：`day_index, doy, month, season` 在 T=0,23,24,719,720,8639,8640,34560 的期望值：T=0→d0,doy1,month1,season0；T=24→d1,doy2；T=720→d30,doy31,month2；T=8640→d360,doy1,month1,season0（下一年）；T=17280→d720 下一轮。不得用 /365。
- **C1**：`CZ-VALLEY/CZ-HIGHLAND` 各12月数组长度12、月值来自表；`climate_normal("CZ-VALLEY", day_index=0)` 为月1值（temp20,precip35,et0=25）；wet_months=[5..9] 与 dry_months=[11,12,1,2] 不重叠；season 边界在 doy=91,181,271 分别为夏始/秋始/冬始。验收输出：12项表逐项等于 §4、T=8640 后 day_index 回绕。
- **C2**：连续 3 年（3×360日）按月循环：同 day_index mod 360 输出同正常值；不累积误差，无浮点。**C3**：逐日气候调用 3650 次<预算；抽查 seed 的变化不改变夹具正常值（C1无天气距平）。

### BM-WORLD-4 流域、汇水、水节点与跨河通行（C0/C1/C2/C3）
- **C0**：小 6 格 D8 单元测试无环；流累积按高程降序精确；汇水出口正确；4邻 Dijkstra 代价手算向量（含坡差，平手 tile_index）。
- **C1**：河段=3、`RCH-01/02/03` tile_count 17/21/22、area_m2 680000/840000/880000；`LAKE-01` tile_count8、320000；`water_nodes` 4 行且 9 字段逐项等于 §6.2；河道60格+湖8格等于 `~`；三个 ford 位点可通行，其他 non-ford 水格不可通行；截断/越界查询不越界。验收输出：打印河段/水节点行、断言全部相等、非法水格无路径。

- **C2**：`PROCEDURAL` 100 seeds×完整地图 priority-flood 无内流、D8 无环、总出口/流域面积和=102.4 km²（误差≤1格）；没有水节点 area 为负。**C3**：10000 个查询 Dijkstra 或一次全源缓存对拍 Floyd-Warshall（小图 16×16）一致；性能记录。

### BM-WORLD-5 资源斑块与 02/03 字段/再生接口（C0/C1/C2/C3）
- **C0**：`StockSeed` 的 12 个必需字段名存在；`standing_stock_q` 等为整数≥0；`r_year`/单位/`location_ref` 校验；不可再生 r=0。任何字段别名（`qty_base/K/r` 等）只允许在适配器出现。
- **C1**：夹具每块 `tile_count/area_ha` 等于 §8.2（林48/120/91/132；野食30；药27；河60；湖8；石10；铁25；盐7）；`stock_seeds` 11 行且 K0/B0/floor/r 等于 §8.2 表（例 F1 K34560/B024192/floor3456；F2 86400/60480/8640；矿60k/60k/0、r0；盐8400/8400/0、r0）；林池 `resource_ids=["R0018","R0019"]` 且只一条 R0018 主池行（若lead另定映射，测试读patch级共享标记）；`pool_ids`包含林/野食/药/鱼而不含 condition/矿（以03约定为准）；地块 `pool_ids` 与 patch 包含关系一致；`fishery_productivity` 湖=30000/65536、河=22000/65536、其他=0。验收输出：逐行打印并与期望相等；把整表传给03 `stock_from_seed` 后 `qty_base==B0`。
- **C2**：接03跑365日（正常采伐）后林/鱼 stock≥floor，第365日库存不等于初值（有再生/采集）；枯竭采伐触及floor后不反弹；矿池只减不增；本文件测试只验证“初值/接口”，具体数量归03 BM-ECO。**C3**：多 seed 的 K0/B0 溢出/超 uint32 检查、序列化体积；本夹具固定数值不受种子影响（除 PROFILE 外）。

### BM-WORLD-6 地形/通行、聚落评分与 5,000 初始人口分配（C0/C1/C2/C3）
- **C0**：`score(t)` 在一个手工小图逐项加总等于手算；`travel_ticks=ceil(mtick/1000)` 边界 1→1、1000→1、1001→2、0→0；不可通行 water（非 ford）无路径。
- **C1**：三中心评分=7850/7100/7450（按 §7.2，同 seed 同结果）；12 条邻接/Grid 关系；`population_slots` 总数=5000=Σ三聚落=Σ四阶段×两性别；A 1600+B1900+C1500=5000；户数320+380+300=1000；phase 总数 300/1200/2900/600；F=M=2500；年龄表人数和=5000；逐 slope 值；3个 ford 位点；`travel_path` A→B、B→C 可到达（非 water 阻断；若必须过河，走指定 ford）。验收输出：打印分配汇总矩阵与全部断言 true；`population_slots` 的所有 `phase` 与 `age_years` 初值一致，birth_tick 时 `age_years(0)=表内年龄`。
- **C2**：在不同 seed 的 PROCEDURAL 图上选3聚落满足候选条件、两两 travel_mtick 600..3600；不可达时返回<3；C1 夹具固定不受 seed 影响。**C3**：5000 人分配表的序列化/加载时间与内存；5000 轻量初始行数=5000，`lod_light` 全true；≤64 精细缓存不由世界生成预填（01/04 负责）。

### BM-WORLD-7 Replay / 快照 / 跨模块读取（C0/C1/C2/C3）
- **C0**：对 `WorldgenOutput` 规范 JSON → hash；对同一对象重复解析→重序列化字节相同；非法输入（w/h≠64/40、seed<0、profile 非法、未知资源 id）返回显式错误，不生成半张图。
- **C1**：初始化→保存快照→从快照重启（不重跑生成）得到同一 `map_tiles/site_scores/population_slots` 与 hash；03 读 `PlotState`、`StockSeed`、`WaterNode` 字段无缺失（字段名/类型逐项）；09 读 5000 人口初值有 `nutrition_q=9000/vitality_q=10000/fatigue_q=0/statuses=[]`。验收输出：两个 hash 打印、字段缺失数=0、重读 Population 总数=5000。
- **C2**：更换 generator_version 后旧快照仍能按存档版本读取（不静默用新规则重算）；迁移报告列出差异清单。**C3**：10万次重复解析/生成 hash 的稳定性与耗时；不得因重复调用累积 RNG（08 C1 不用 RNG）。

### BM-WORLD-8 长跑与规模（C0/C1/C2/C3）
- **C0**：纯函数边界：`day_index`/`doy`/`month`/`season` 在 T=0、23、24、8639、8640、3,110,400（360日）处不回绕错位；`H64` 的 FNV1a64+splitmix 测试向量与参考输出逐位一致；`mul_q16`/`lerp_q16` 在 0/65536/相等输入上无除零、无越界；`floor_div` 对负数（历史 birth_tick 月索引）向下取整；空/单格图的重采样不读数组越界。
- **C1**：加载 64×40 夹具生成 2,560 个 `map_tiles`、对应 `plot_seeds`（`plots` 由02分配 id）与 `population_slots` 5,000 行；`GenerateWorld("MVP0-FIXTURE-SEED")` 连续重放两次 `content_hash` 相同；同 seed 不同 `generator_version` 必须变更 hash，改 seed 必须变更 PROCEDURAL 噪声/hash；静态 `world_maps/map_tiles/climate_zones/watersheds/reaches/water_nodes/resource_patches/plot_seeds/population_slots` 在推进 8640/86400 tick 后逐字段不变（可变生态量归03）；无缺失引用、`population_slots` 每人恰有 phase/sex/age 配额，`plot_ids` 与 tiles 1:1。验收输出：`content_hash` 重复值、行数、引用完整率=100%、静态不变字段差异数=0。
- **C2**：PROCEDURAL 30–200年（以 360日/年整数 tick）运行气候/季节正常值及03生态；林/鱼不因正常采伐立即灭绝；过载放牧/毁林1–3年有可观测下降；不可再生矿不反弹；记录均值/分位/灭绝率，非只均值。世界生成静态部分不随时间变，生态结果归03；本 BM 用于接口不变量。
- **C3**：64×40 地图生成/序列化基准、1000 seeds 的内存峰值与耗时；若扩到 256×256 必须仍不溢出（仅压力，不要求 C1 规模）。验收输出：记录表格（机器、版本、ms、MB），不将未测数据写成事实。

## 11. Lead v1.0.1 收口结果 / 风险登记

1. **新表归属（已裁定 H.4）**：`world_maps/map_tiles/climate_zones/watersheds/river_reaches/water_nodes/resource_patches/plot_seeds/population_slots` 是 08 的 generation-stage 输入/中间结构（08 内为准）；加载器消费后持久态只用 02 的 `PlotState`/`resource_stocks`/`persons` 等表，不再要求 02 存一套。`plots.geometry_ref` 用 `grid:<world_id>:<W>x<H>:<tile_side_m>m:v1`。
2. **R 域（已裁定）**：C1 不扩 00 B 的 purpose 白名单；08 的 PROCESS/夹具只用纯整数 H64/FNV，不用 R；天气曝光/结果由 07 的键控 R 承担。任何新增 `worldgen`/`weather` 域须版本化扩白名单，不在本版。
3. **`regen_rate`（已裁定 H.2）**：整数万分比/年（300=0.03/年）；表内 `r_year` 仅十进制显示。
4. **枚举（已裁定 H.2）**：`ecological_state ∈ {healthy, stressed, degraded, collapsed}`；`depletion_state ∈ {none, watch, overexploited, exhausted}`。初值 `healthy`/`none`，不使用 `intact`/`healthy` 代替 depletion。
5. **R0018/R0019（已裁定 H.3）**：单 `resource_stocks` 主行（`resource_id="R0018"`），patch 的 `resource_ids` 带两标签；不加 `stock_pool_items`、不建第二份 B_wood。
6. **WaterNode.area / day**：`area_m2` 用 m²；`.day` 为 24 tick（03/01 统一）。08 的 `forest_cover` 等条件资源只是 03/02 的同名字段输入，不另建库存。
7. **模型/人口阈值**：年龄阶段与初始健康按 09 的最终表（与本文件初始表一致）；初年年龄表、3 聚落、1,000 户是手编夹具/设计默认，不是史实或实测值。
8. **12 接口**：`resolve_label`/`compile_recipe` 以 12 v1.0 为准；载体不足的 label 应拒绝生成/记缺口，不伪造 `resource_id`。08 只消费结果。
9. **PROCEDURAL 质量**：参数阈值/噪声未做视觉/生态调参，仅属 C2 调参卡，不是 C1 门槛，不称实测。
10. **地形码**：`terrain_code` 用 08 的 ASCII 字符串（如 `valley_floor`）加中文显示映射；02 持久化为该字符串，不再另设列码。若未来升版必须全库迁移。

## Closed review issues

- **独立评审 #12「缺失模块」**：08 世界生成与 09 健康人口原为缺失；本文件补上 08（含确定性算法、手编 MVP-0 夹具、5,000 初始人口分配与 BM-WORLD-1..8）。09 由同批 [09 健康与人口](09-health-population.md) 补齐。
- **世界生成/健康人口/跨文档接口**：把 `PlotState`、`StockSeed`（`standing_stock_q/carrying_capacity_q/stock_floor_q/regen_rate/ecological_state/depletion_state`）、`WaterNode` 的 03 字段名与 08 初值表逐项对齐；`R0018/R0019` 共享单池、不可再生 r=0、条件类资源不建库存等已写入 §8。
- **世界生成算法缺确定性/输入输出**：§1–§7 定义 `WorldgenInput/Output`、H64/FNV 整数原语、q16 运算、canonical hash、网格/邻接/坡向/汇水与夹具验证计数，不用外部库或外部数据。
- **手编 MVP-0 小河谷夹具及 5,000 轻量人**：§3.1/§7.3/§8.2 给 64×40、2560 格、3 聚落、水源/耕地/林/石/鱼/矿/盐的精确坐标、格数、库存初值，以及 5,000=1,600+1,900+1,500=1,000户、性别/阶段/年龄/生日 tick 的确定分配；全部标为设计默认、非实测。
- **生成表归属已按 00-H.4 收口**：02/03 的正式稿已存在；`world_maps/.../population_slots` 等是 08 自己的 generation-stage 表（08 内为准，加载器消费），02 不再另存一套；08 不修改其他工作流文件。
- **资源 label resolve 不由世界生成重定义**：§0/§6.3/§9 指定 12 RecipeCompiler 为 label→resource 的唯一解析方；08 不硬编码别名表。
- **与 09/07 的灾害健康边界**：08 只给静态地形/水文 hazard 字段，不定义伤病/天气死亡；健康伤病规则归 09，灾害曝光/传播归 07。
- **验收层次**：§10 每条 BM 均标 C0/C1/C2/C3，C1 覆盖最小集成要求并给打印验收输出；未把长跑/性能冒充实测。

## 来源

- `docs/design-workstreams/00-integration-contract.md`（A 时基、B 随机服务、C 全员/量纲、E C0–C3、F.5 缺失模块要求）
- `docs/reviews/independent-review.md`（#12 缺失模块；世界生成/健康人口/跨文档接口的评审意见）
- `docs/design-workstreams/02-state-data-model.md`（PlotState/ResourceStock/statuses/ID 命名空间/02 数据类型）
- `docs/design-workstreams/03-ecology-production-consumption.md`（`PlotState` 字段、`WaterNode`、`StockPool` 字段与 `G_q/K` 公式、R0018/R0019 共享、R0008 条件、03 BM）
- `docs/design-workstreams/01-core-loop-and-scheduling.md`（24 tick/日、360日/年、step_world 顺序、动作/调度）
- `docs/design-workstreams/04-decision-and-emotion.md`（行动选择、LOD/决策边界——08 只给静态输入）
- `docs/design-workstreams/07-events-network-reputation.md`（`EV-WORK-001`/`EV-ENV-001` 的场地 hazard 字段只读引用）
- `docs/design-workstreams/09-health-population.md`（生命周期阈值与初始健康默认的共同约定；同批交付）
- `data/resources/`（R#### 目录/单位；08 的 `unit_code/R####` 对齐）
- `data/knowledge/skills.json`（仅确认 D01–D04 医药技能 id 的存在；世界生成不调用）
- 12 RecipeCompiler 的 `resolve_label`（跨文档接口，签名/版本由 12 定；本文件只消费解析结果）
