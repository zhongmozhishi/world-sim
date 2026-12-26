# 四季、天气与观察层 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [x]`）语法来跟踪进度。

**目标：** 让 5,000 人的河谷有真正的四季和逐格天气：气温、云水、降水、风随时间演变，进入人的体温、取食、田块与植被；观察者在近处能看见并读到局部天气，从高空能切换地形、等高线、气象云图和人口分布四种预览。

**架构：** 新建纯函数核心 `src/core/weather.ts`，粗网格 `G×G`（512 世界取 32×32）上有状态 `WeatherState`，每 tick 先半拉格朗日平流、扩散、季候与地形强迫、蒸散、凝结潜热、云转雨、雨雪记忆与风。`WorldSimulation` 持有 `weather` 并在快照中持久化；所有规则仍通过 `climateFactors(T,P)` / `fieldClimate` 换算，不另立气候乘数。UI 用同一天气场画半透明云图与近景粒子，用静态高程派生等高线，用真实 `overview.people` 派生人口密度。

**技术栈：** TypeScript、React 19、Three.js、Vite、Vitest、node:sqlite；不新增依赖。

---

### 任务 1：天气核心类型、季节函数与确定性粗格初始化

**文件：**
- 创建：`src/core/weather.ts`
- 创建：`tests/weather.test.ts`

**契约（后续任务必须沿用这些名字与形状）：**

```ts
export const WEATHER_VERSION = 1;
export const SEASON_LABELS = ['春', '夏', '秋', '冬'] as const;
export interface WeatherState {
  version: number;
  tick: number;
  cols: number; rows: number;
  temperatureC: number[]; humidity: number[]; cloud: number[];
  precipMmH: number[]; windU: number[]; windV: number[]; rainMemoryMm: number[];
}
export interface WeatherSample {
  available: boolean;
  temperatureC: number | null; precipMmH: number; effectivePrecipMm: number;
  humidity: number | null; cloud: number | null;
  windU: number | null; windV: number | null;
  precipKind: 'none' | 'rain' | 'snow';
}
export function seasonAt(tick: number): { dayOfYear: number; seasonIndex: number; name: string; phase: number; diurnalPhase: number };
export function weatherGridSize(worldSize: number): number;
export function qSat(T: number): number;
export function createWeatherState(world: WorldData, tick?: number): WeatherState;
```

- 以 `calendar.ts` 的 24 tick/日、360 日/年为准；春=1–3 月、夏=4–6 月、秋=7–9 月、冬=10–12 月，`seasonIndex=floor(dayOfYear/90)`。
- `seasonAt` 的 `phase = cos(2π*(dayOfYear-200)/360)`（200 = 1 月 1 日起第 200 日附近为暖峰，取 `dayOfYear = Math.floor(tick/24)%360`）；`diurnalPhase = cos(2π*(hour-15)/24)`。写下“首片默认可调，非气候科学常数”注释。
- `weatherGridSize(size) = clamp(Math.round(size/16), 8, 32)`。
- `qSat(T)` 用 Tetens 式：`es=6.112*exp(17.67*T/(T+243.5))`，`qsat=0.622*es/(1013.25-0.378*es)*1000`（g/kg）。
- 年较差 `As(row)=2+12*(1-southward)`，`southward=row/(rows-1)`；北冷南暖。`Tclim = world.temperatureC[detailCell] + As(row)*season.phase + 3.2*season.diurnalPhase`。
- 初始 `humidity = 0.68*qSat(Tclim)`（g/kg）、`cloud = 0`、`precipMmH = 0`、`rainMemoryMm = (world.precipitationMm[detailCell] ?? 800)/12`、`windU/V` 为种子相位、幅值 < 0.15 格/h 的弱扰动，不消耗 `RandomSource`；`version=1, tick`，`cols=rows=G`。帮助函数 `weatherGridCell(world,cols,x,z)` 取块中心原始格采样；缺气候数组时以 `temperatureC=12`、`precipitation=800` 做兼容世界（并保持 `hasClimate=false` 的规则回退由 `weatherClimateAt` 负责）。
- 暴露 `weatherGridSample(world,state,x,z)` 双线性取样（用于下一步与 UI）和 `meanWeatherTemperature(state)`。

**测试（写实现前先失败）：**

```ts
// tests/weather.test.ts
import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/core/worldgen.js';
import { seasonAt, qSat, weatherGridSize, createWeatherState, WEATHER_VERSION } from '../src/core/weather.js';
describe('weather primitives', () => {
  it('四季节名与相位确定', () => {
    expect(seasonAt(0).name).toBe('春'); expect(seasonAt(24*90).name).toBe('夏');
    expect(seasonAt(24*180).name).toBe('秋'); expect(seasonAt(24*270).name).toBe('冬');
    expect(seasonAt(24*90).phase).toBeCloseTo(-1, 6); expect(seasonAt(24*200).phase).toBeCloseTo(1, 6);
  });
  it('qSat 温升增湿、零度正、无 NaN', () => { expect(qSat(20)).toBeGreaterThan(qSat(5)); expect(qSat(0)).toBeGreaterThan(0); });
  it('网格与初始状态有限且同种子确定', () => {
    const w=generateWorld(20261224,512,8); expect(weatherGridSize(w.size)).toBe(32);
    const a=createWeatherState(w); const b=createWeatherState(w);
    expect(a.version).toBe(WEATHER_VERSION); expect(a.cols*a.rows).toBe(32*32);
    for (const k of ['temperatureC','humidity','cloud','precipMmH','windU','windV','rainMemoryMm'] as const) expect(a[k]).toEqual(b[k]);
    expect(a.humidity.every(Number.isFinite)).toBe(true); expect(a.cloud.every((v)=>v>=0)).toBe(true);
    expect(Math.max(...a.windU.map(Math.abs)), Math.max(...a.windV.map(Math.abs))).toBeLessThan(0.15);
  });
});
```

**步骤：**
- [x] 创建 `tests/weather.test.ts`，跑 `npx vitest run tests/weather.test.ts`，确认因找不到模块而失败。
- [x] 实现上述类型、季节、qSat、网格与初始化。不要接 simulation / UI。
- [x] 跑 `npx vitest run tests/weather.test.ts` 和 `npm run typecheck`，应通过。
- [x] 提交：`git add src/core/weather.ts tests/weather.test.ts && git commit -m "feat(core): add seasonal weather state and grid helpers"`。

---

### 任务 2：天气步进、取样与气候换算入口

**文件：**
- 修改：`src/core/weather.ts`
- 修改：`tests/weather.test.ts`

**接口：**

```ts
export function advanceWeather(world: WorldData, prev: WeatherState, tick: number): WeatherState;
export function sampleWeather(world: WorldData, state: WeatherState, tileIndex: number): WeatherSample;
export function weatherClimateAt(world: WorldData, state: WeatherState | undefined, tileIndex: number): ClimateFactors;
export function weatherOverview(world: WorldData, state: WeatherState): WeatherOverview;
```

**实现要点（按此顺序，全部纯函数、不得调用 `Date`/Math.random）：**

1. 固定 `WEATHER_PARAMS`：平流/扩散系数、蒸散 `kEvap`、凝结时间常数 `τc`、云转雨 `τrain`、临界云水 `0.25 g/kg`、`Kprecip=12 mm/(g/kg·h)`、雨记忆 720h、风阻 `0.16/h`、气压系数 `cP=0.55 hPa/℃`、风增益 `0.55 格/(h·hPa)`、最大风 0.9 格/h、地形冷却/抬升系数与最大增量。首片默认值可调，但不得取消凝结→云→雨的因果链；把常量集中放在一个对象并注明“可标定首片默认，不是实测常数”。
2. 每步先以旧状态风速对 `T, humidity, cloud` 做半拉格朗日上游平流（双线性、边界夹紧），再对三场做 5 点扩散（权重小、不变量守恒用每场周围均值混合 `alpha`）。
3. 随后对每格：`T += (Tclim - T)/18`；按地形抬升 `max(0, wind·∇elevation)` 做冷却/增凝（上限小；wind 是平流风矢量，沿高度梯度吹向高处为上坡）；`wet=clamp(0.3+0.7*waterFraction + 0.35*rainMemory/(annualPrecip/12+1e-6),0,1)`，`E=kEvap*wet*max(0,qSat(T)-q)`，`q+=E`（蒸散后可短暂过饱和，**先不要夹回 qsat**）。再算 `C=min(q, max(0, q-qSat(T))/τc)`，`q-=C; cloud+=C; T+=2.5*C`（潜热）；凝结后再把 q 夹回 `≤0.999*qSat(T)`。读出 `R=max(0,cloud-0.25)/τrain`，`cloud-=R`，`precipMmH=12*R`；每格 `rainMemory=(1-1/720)*rainMemory+precipMmH`。所有输出取有限非负数（T 可负）。
4. 更新气压 `P=1013 - c.PressureTempGrad * (T - meanT)`，地转风 `u_g=-K*dP/dy`、`v_g=K*dP/dx`（中心差分夹边界），`windU=(1-drag)*windU+drag*u_g` 封顶 0.9 格/h；`tick` 设为目标 `tick`。若 `prev.tick >= tick` 返回原状态副本（幂等，不倒退）。
5. `weatherGridSample` 用双线性。`sampleWeather(world,state,tileIndex)` 由该格 `x`, `z` 映射到粗格连续坐标，返回气候；`available` 要求 `world.temperatureC`、`world.precipitationMm` 存在且长度正确。`effectivePrecipMm = 12 * rainMemoryMm`；`precipKind`：`precipMmH<=0.005 → none`，否则 `temperatureC<=0 → snow`，否则 `rain`。`weatherClimateAt(world,undefined,index)` 或 `!sample.available` 时返回 `climateAt(world,index)`。有天气时返回 `climateFactors(sample.temperatureC, sample.effectivePrecipMm)`；**不得**绕过 `climateFactors`。
6. `weatherOverview(world,state)` 返回：`tick, cols, rows, seasonIndex, seasonName, meanTemperatureC, minTemperatureC, maxTemperatureC, wetFraction, meanCloud, rainCells, snowCells, averageWind`（数组不进入 Overview）。其类型 `WeatherOverview` 稍后放 `contracts.ts`，为避免循环依赖可先在这里 `import type`。

**测试（追加到 `tests/weather.test.ts`）：**
- 用 `generateWorld(20261224,64,8)` 建小世界、`createWeatherState(w,0)`，循环 24 次 `state=advanceWeather(w,state,i)`，测 `state.tick===23`、所有场有限、`cloud/precip/humidity/rainMemory >= 0`、`temperatureC` 的均值和初始不同、`max(cloud)>0.25` 至少出现一次、30 日模拟后至少有格 `precipMmH>0`、风不为零；再跑一次同初值得到完全相同数组。
- 用 `sampleWeather` 测角落/中心给可用样本、越界 index 回退可用但不崩、`effectivePrecipMm` 等于 `12*rainMemoryMm` 取相邻（接受双线性）。构造 `weatherClimateAt(w,undefined,0)` 等于 `climateAt(w,0)`；有天气时等于 `climateFactors(sample.temperatureC, sample.effectivePrecipMm)` 深相等。
- 测旧世界缺 `temperatureC/precipitationMm` 时返回 neutral climate。

**步骤：**
- [x] 先加测试，跑出 `advanceWeather is not a function` 等红灯。
- [x] 实现 `advanceWeather` / `sampleWeather` / `weatherClimateAt` / `weatherOverview`；若 30 日无雨先只调参数/符号（确认风平流方向与 `C` 潜热），不得改测试断言来绕过。
- [x] `npx vitest run tests/weather.test.ts`、`npm run typecheck` 绿。提交：`git add src/core/weather.ts tests/weather.test.ts && git commit -m "feat(core): advance seasonal weather and derive climate factors"`。

---

### 任务 3：把动态天气接入模拟、快照、文明与适应

**文件：**
- 修改：`src/core/contracts.ts`（`Overview.weather: WeatherOverview`；只从 `weather.ts` 导入类型）
- 修改：`src/core/simulation.ts`
- 修改：`src/core/civ.ts`、`src/core/adaptation.ts`
- 修改：`tests/climate-simulation.test.ts`（新建 `tests/weather-integration.test.ts` 均可）

**具体：**
- `WorldSimulation` 新增公开字段 `weather: WeatherState`；constructor 末尾 `this.weather=createWeatherState(this.world,0)`。新增 `public climateAtCell(cell:number): ClimateFactors { return weatherClimateAt(this.world,this.weather,cell); }`。
- `step()`：保留 `const T=this.tick`；在 `this.tick=T+1` 后立即 `this.weather=advanceWeather(this.world,this.weather,this.tick)`，并把 `stepPerson` 内逐小时的 `climateAt(this.world, cell)` 改为 `this.climateAtCell(cell)`；同一 `step` 中所有规则使用同一 `this.weather`。`dawn` 的 `climateAt(...).vegetationRegenMultiplier`（约 703 行）与 `getOverview` 的 `climateAt(world,cellNow)`（约 986 行）都改用 `this.climateAtCell(...)`；任何用 `climateAt(world,tile)` 的代码全部改为方法调用，不能留下静态出口在真实循环里。
- `civ.ts` 4 处（539/658/678/1193）和 `adaptation.ts` 3 处（171/175/199）把 `climateAt(sim.world,cell)` 换为 `sim.climateAtCell(cell)`。`ensureNeededWorks` 的旱渠/蓄水池/水井触发条件仍用 `hasClimate` 与 `cropMoisture/droughtRisk`，所以动态气候会改变工程出现时机。
- `SIM_VERSION='0.7.0'`；`SimSnapshot.version: 3` 并加 `weather?: WeatherState`；`toSnapshot` 带 `weather:this.weather`；`fromSnapshot` 允许 `version` 1、2、3。旧 v1/v2 `snap.weather` 缺失时 `sim.weather=createWeatherState(sim.world,snap.tick)`（按当前 tick 初始化，保留旧静态年均场为之后起点）；v3 恢复快照里的天气且恢复后 `sim.weather.tick===sim.tick`。恢复/存档后 `getOverview().weather` 有值。
- `getOverview()` 的 `weather: weatherOverview(this.world,this.weather)`；缓存 key 仍需 revision；`getStateHash` 因为含 weather 会随天气变化，不要删除 weather。
- 既有 `getWorldData` 的 `temperatureC/precipitationMm` 保持原义（静态年均），不要覆盖成此刻。

**测试（先写）：**
- `new WorldSimulation(seed, smallWorld, 50)` 初始 `weather.tick===0`；`step()` 后 `weather.tick===tick`；`climateAtCell` 等于 `weatherClimateAt(world,sim.weather,cell)`；两同种子模拟 48 tick 序列化一致。
- `JSON.parse(JSON.stringify(sim.toSnapshot())).version===3`，`toSnapshot().weather` 存在；`WorldSimulation.fromSnapshot(snap,skillDefs)` 的 `tick/weather` 一致；取旧 v2 快照（把 version 改 2 并删 weather）可恢复，tick 不变且 `weather.tick===tick`。
- 动态有效性：在新世界跑 24*45 tick，记录同一 `cell` 的 `sim.climateAtCell(cell).temperatureC` 至少有 8 个不同值或与首日不同；或 `getOverview().weather.meanTemperatureC` 在冬夏不同（不要求必然下雨，天气随机确定性以模型实际为准）。
- 回归：`tests/climate-simulation.test.ts`, `tests/civ.test.ts`, `tests/adaptation*` 全绿。

**步骤：**
- [x] 先加集成测试并确认红灯。
- [x] 改 contracts/simulation/civ/adaptation；`npm test`、`npm run typecheck` 全绿。
- [x] 提交：`git add -A && git commit -m "feat(core): drive survival and fields with hourly weather"`。

---

### 任务 4：只读 `/api/weather` 与浏览器 API

**文件：**
- 修改：`src/server/index.ts`
- 修改：`web/api.ts`
- 修改：`tests/api.test.ts`

**步骤：**
- 在 `pathname === '/api/state'` 路由旁新增 `if (pathname === '/api/weather' && method === 'GET') return this.send(res, 200, sim.weather);`（按当前文件实际 helper 名调整）；它不能调用 step、不能改 revision/tick、不写 DB。POST 走现有 404/405 规则。
- `web/api.ts` 加 `import type { WeatherState } from '../src/core/weather.js';` 和 `weather: () => request<WeatherState>('/api/weather')`。
- 在 `tests/api.test.ts` 加：`GET /api/weather` 返回 200、`cols*rows` 数组等长有限；响应 `tick===state.tick`；读两次 `GET /api/state` 的 tick/revision 不变；`POST /api/weather` 非 200；`GET /api/state` 的 `weather.meanTemperatureC` 为有限数。
- 运行 `npx vitest run tests/api.test.ts`，绿后跑 `npm test`。提交：`git add src/server/index.ts web/api.ts tests/api.test.ts && git commit -m "feat(api): expose read-only weather field"`。

---

### 任务 5：可独立测试的地图层算法

**文件：**
- 创建：`web/mapLayers.ts`（或 `web/weatherLayers.ts`）
- 创建：`tests/mapLayers.test.ts`

**接口（React 无关、可在 node 下测）：**

```ts
export type MapMode = 'terrain' | 'contour' | 'weather' | 'population';
export const MAP_MODE_LABELS: Record<MapMode,string> = { terrain:'地形', contour:'等高线', weather:'气象云图', population:'人口分布' };
export interface ContourSegment { ax:number; az:number; bx:number; bz:number; level:number; major:boolean }
export function contourSegments(world: WorldData, stepMeters?: number): ContourSegment[];
export interface DensityGrid { cols:number; rows:number; counts:number[]; max:number }
export function populationDensity(people: {x:number;z:number}[], worldSize:number, grid?: number): DensityGrid;
export function weatherCellColor(kind:'cloud'|'precip'|'temperature', sample: WeatherSample): string;
export function densityColor(value:number, max:number): string;
```

- `contourSegments` 用行主序 `elevationMeters[idx]`。默认每 100m 一级，500 的倍数为 `major`；每层阈值 `v`，对每个网格单元四角 `a=e_a-v,b=e_b-v,c=e_c-v,d=e_d-v` 作 marching squares，线性插值得到交点、组合线段，只返回至少一个角在阈值上方的跨越单元；不绘制 `elevationMeters` 缺省的世界（返回空数组）。输出坐标使用世界地图坐标 `x−size/2 +0.5`、`z−size/2 +0.5`，与 `WorldView` 的地形坐标一致，`WorldView` 用 `y=elevationMeters/100 + waterLevel−1 + 0.06` 定位线。
- `populationDensity` 用 `cols=rows=grid??32`，把 `people` 的 `x,z∈[0,size)` 映射到 `floor(x/size*cols)`，边界夹紧；返回计数与最大值。忽略越界/NaN。空人口 max=0。颜色 `densityColor(0)=transparent`，低值→黄，高值→橙红。
- `weatherCellColor('cloud',s)` 取 `cloud` 值：透明到白灰（0.1→透明，≥4→白）；`precip` 取 `precipMmH`：0→透明，弱→蓝，强→紫；`temperature` 为蓝（冷）→白→红（暖，-10..30）且 `available=false` 返回中性灰。
- 测试：构造 3×3 `elevationMeters` 与简单 `heights`，断言 100m 线数 >0、500 线 `major=true`、全低于阈值空、坐标落在范围内、总体线端不 NaN；人口密度把 4 个点放四角时 counts 和 sum 等于 4、max=1；颜色函数对 0 透明和高降水不透明有断言。

**步骤：**
- [x] 写测试先失败 → 实现 → `npx vitest run tests/mapLayers.test.ts` → `npm run typecheck` → 提交 `feat(web): add contour and population map helpers`。

---

### 任务 6：`WorldView` 四模式、地图预览层、季节/本地天气 HUD

**文件：**
- 修改：`web/WorldView.tsx`
- 修改：`web/styles.css`
- 修改：`web/App.tsx`（仅传参和取天气）

**状态与接口：**
- `WorldViewProps` 增加 `weather?: WeatherState | null`；内部 `mapMode` 状态、`setMapMode`，aria-pressed 按钮组 `role="group" aria-label="地图预览"`，四按钮文本用 `MAP_MODE_LABELS`。按钮在画布左上区域；选择非地形后记住选择，不因普通 `overview` 更新自动改回。
- `App.tsx` 增加 `weather` state：首次挂载、`state.tick` 变化后 `api.weather()` 更新（in-flight 要保留最新 tick 的结果，失败只 console.warn，不清空旧天气）；把 `weather` 和 `state.weather` 传下去。顶栏 `timepiece-main` 加 `· 春` 等季节名（`seasonAt(state.tick).name`）与小的昼/夜（hour 6–18 为昼）标签；CSS 在窄屏允许换行。
- 相机 `controls` 当前距离 < `world.size*0.25` 视为近景（`nearViewRef`），进入近景且 `mapMode!=='terrain'` 时自动 `setMapMode('terrain')`；保留选中人物不变。高炮/全图状态（`>= size*0.25`）提供模式切换。
- 新本地天气 HUD：读 `centerTile`（已有 `pickCenterTile` 每帧的视角中心真实落点），读 `sampleWeather(world,weather,centerTile)`， `seasonAt(overview.tick)`；只在 `weather && nearView && centerTile>=0` 时显示在 `.viewpoint-hud` 下方或同一 HUD 的第二行：如「此刻 12.4℃ · 小雨 · 1.2 mm/h · 云水 0.8 g/kg」；无雨用「无降水」，雪用「降雪」。离开近景显示「把视角拉近，读此刻的天气」。旧世界 `weather` 缺省不显示此刻，只留原HUD。
- 近景 3D 天气：由当前中心格 `sampleWeather` 的 `precipMmH`、`temperatureC` 决定是否在照相机前方/地形上方渲染 `THREE.Points` 雨（蓝白短线）或雪（慢白点），云水 `cloud`/世界云覆盖可以生成几片半透明体积平面或 sprites 盖在中心周围；它们只在近景且 `precipMmH>0.02` 或云>阈值时可见，数量/速度与真值成比例，不允许无雨凭空下雨。离开近景 or 无降水就隐藏并清空速度。不要扰乱 OrbitControls 事件与人物选择。
- 四模式预览（全部是观察层，禁止写 store / API step）：
  1. `terrain`：现状；隐藏 contour/weather/population overlays。
  2. `contour`：在地形上叠加 `contourSegments(world,100)` 的 `THREE.LineSegments`，普通线浅金 alpha .45，500m 线加粗/亮色 alpha .8；线贴到每段两端的真实高度插值（`elevationMeters/100+waterLevel-1+0.06`），非贴图平面。图例显示「等高线 100m / 粗线 500m」。
  3. `weather`：用 `/api/weather` 的 `cols×rows` 真值画 `CanvasTexture` 半透明平面（在最高地形上方，转成世界坐标全幅），云水白/灰、降水蓝/紫，颜色由 `weatherCellColor`；至少显示云量/降水组合，图例含此刻值。无 weather 数据时展示提示「天气场加载中」，不假造。
  4. `population`：隐藏地形、水面、植被和人物（场景所有 terrain/water/people 可见性），清掉上一模式层，画黑底透明 CanvasTexture 按 `populationDensity(overview.people,size)` 的真实格计数黄→红，图例「人口密度 · 5,000 个实际点位」，不显示聚落名、不能有点/名。切回 terrain 恢复可见性；隐藏场景不能破坏重新显示后的选择器/指针（指针直接 raycast，无需 scene.visible）。
  - 所有叠加层纳入 `disposeObject` 清理，不能跨 `world`/`overview.tick` 泄漏；在每次天气/人口更新时重绘纹理并释放旧 texture（不要重建 renderer/controls）。`mapMode` 读实时 ref 防 stale closure。
- 布局：在工作片区的 `world-stage` 加模式条和天气图例，1440×900 与 390×844 无横向溢出；模式按钮有 `aria-pressed`、至少 36px 可点；颜色之外还有文字图例。`WorldView` `aria-label` 更新包含四模式。

**手动验收：** `npm run dev`（5173/8788）→ Playwright 截图地形/等高线/气象云图/人口分布（1440×900 与 390×844），拉近到 `camera distance < size*.25` 时截图雨/雪 HUD；检查 `GET /api/state` tick/revision 切换模式前后不变。**不在本任务写单元测试给 WebGL**（node 无 GPU）；纯算法已在任务5 测。

---

### 任务 7：全量验收、文档与截图

**步骤：**
- [x] `npm test`、`npm run typecheck`、`npm run build`、`npm run verify:civic` 全部通过（旧回归不许为了新天气改弱）。
- [x] `npm run dev` 起 5173/8788；对默认种子 20261224 截 `docs/screenshots/09-weather-*.png` 至少地形/等高线/云图/人口四模式，再用 Playwright 拉近相机验证 HUD/粒子，1440×900 与 390×844 无横向溢出。
- [x] 更新 `docs/discussions/round-47-seasons-weather-observation.md`（用户愿景、实现内容、验证、未做：物候/积温/播种日历/真实GCM、旧快照载入天气、`verify:civic` 结果），`docs/discussions/README.md` 当前轮改 47；README 加天气/四季/四模式入口与截图、SIM_VERSION 0.7.0；`.superpowers/sdd/progress.md` 记录完成。
- [x] `git status` 清掉临时探针文件，只留应提交内容；`git add -A && git commit -m "feat: add seasonal weather and observer map layers"`。
- [x] 最终回复只给结果、如何看（npm run dev → http://127.0.0.1:5173）、验证数字和未做事项；不要夸大准确气象/未实现物候。

---

**计划自检：**
- 规格每项均有落点：季节/相位→任务1；天气演变→2；生命/田/植被/存档→3；只读API→4；四模式算法→5；UI/HUD/粒子→6；验收文档→7。
- 类型一致性：`WeatherState`/`WeatherSample` 只在 `weather.ts`；`WeatherOverview` 在 `contracts.ts`（如有循环 import 只允许 `import type`）。`climateFactors`/`fieldClimate`/`coldLossPerHour` 不复制公式。
- 禁止在 UI 直接写 `climateAt` 静态年均读数代替此刻天气；禁止为了通过而降低旧回归（旧气候测试给无天气 world 时 `weatherClimateAt` 回退）。允许暴死、不设 S4 / 人口保底；`verify:civic` 只要求命令能跑完并如实记录，不硬断言旧 seed 的 tick 888/S4。
