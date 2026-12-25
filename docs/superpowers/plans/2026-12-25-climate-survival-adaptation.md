# 气候进入生存、收成与适应（A + B1 + B2）实施计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。
>
> **目标：** 把已生成的逐格年均温、年降水接入人的饥渴、受寒、植被再生、定居、选田、产量与旱歉；让家户用实际材料、技能和行动时隙做蓑衣、修水井/水渠/蓄水池；人物与视角落点显示同一套生境读数。不设人口保底。
>
> **架构：** `src/core/climate.ts` 是唯一的气候公式与派生适宜度来源；A 层只在 `simulation.ts` 的每小时损耗和黎明再生中调用它。B1 通过 `civ.ts` 的定居评分、选田评分、产量和旱歉风险调用它。B2 的新状态（`materials`、`outfits`、`works`、`ledger`）挂在 `CivicState.adaptation` 上，由新模块 `adaptation.ts` 的 `adaptationHour` 在既有空闲行动时隙执行，UI/导读只读投影。
>
> **技术栈：** TypeScript ESM（Node 24 原生 type stripping）、Vitest、Vite + React + Three.js、node:sqlite。
>
> **规格：** `docs/superpowers/specs/2026-12-25-climate-survival-adaptation-design.md`（已提交 `65595ea`）。本计划实现 A + B1 + B2 全部内容；A、B1 各自通过验证后才能开始下一段。
>
> **基线：** 当前分支 `feat/first-civilization-slice`，已有 0.5.0 地形气候与 17 个测试文件。不要改数据 JSON 或设计文档中的历史数字。

## 文件地图

- **新建** `src/core/climate.ts`：`clamp`、`climateFactors`、`climateAt`、`fieldClimate`、`coldLossPerHour` 与 `ClimateFactors`。
- **新建** `src/core/adaptation.ts`：材料/衣物/工程状态，`adaptationHour`，`buildAdaptationOverview`，快照 normalization。
- **新建** `tests/climate.test.ts`、`tests/climate-simulation.test.ts`、`tests/adaptation.test.ts`、`tests/adaptation-survival.test.ts`、`tests/viewpoint.test.ts`。
- **修改** `src/core/contracts.ts`：PersonDetail 的 `climate`、Adaptation/Overview/PersonDetail 类型。
- **修改** `src/core/simulation.ts`：A 层损耗、寒损与死因、黎明再生、`SIM_VERSION='0.6.0'`、给 `CivicState` 接 adaptation、overview 的 `adaptation`、`act` 中调用 `adaptationHour`。
- **修改** `src/core/civ.ts`：`CivicState.adaptation`（create/normalize）；`claimField`/`sowField`/`harvestField`/`buildCivicOverview` 等接 S、产量、旱歉；B2 查询衣/水渠/蓄水池。
- **修改** `web/terrainHover.ts`、`web/WorldView.tsx`、`web/App.tsx`、`web/WorldProgress.tsx`、`web/CivicDossier.tsx`、`web/styles.css`：此刻读数、视角落点 HUD、工程/衣物可见性。
- **修改** `scripts/verify-civic-seed.ts`、`tests/civ.test.ts` 等：撤销 S4 保底。
- **文档**：实现完成后再写 `docs/discussions/round-43-*.md`，更新 `docs/discussions/README.md`、`README.md`、当前 handoff。

---

### 任务 1：共用气候公式与旧快照中性回退

**文件：** 创建 `tests/climate.test.ts`、`src/core/climate.ts`。

- [ ] **步骤 1：写失败的公式测试**

```ts
// tests/climate.test.ts
import { describe, expect, it } from 'vitest';
import {
  climateAt,
  climateFactors,
  coldLossPerHour,
  fieldClimate
} from '../src/core/climate.js';

describe('climate factors', () => {
  it('clamps thirst and hunger multipliers at their documented bounds', () => {
    expect(climateFactors(12, 800).thirstMultiplier).toBeCloseTo(1);
    expect(climateFactors(12, 800).foodMultiplier).toBeCloseTo(1);
    expect(climateFactors(20.75, 800).thirstMultiplier).toBeCloseTo(1.35);
    expect(climateFactors(40, 800).thirstMultiplier).toBeCloseTo(1.35);
    expect(climateFactors(-20, 800).thirstMultiplier).toBeCloseTo(1);
    expect(climateFactors(-2, 800).foodMultiplier).toBeCloseTo(1.35);
    expect(climateFactors(-20, 800).foodMultiplier).toBeCloseTo(1.35);
  });

  it('starts cold stress below 4 C and regenerates vegetation only from 2 C', () => {
    const t4 = climateFactors(4, 800);
    expect(t4.coldIntensity).toBe(0);
    expect(t4.vegetationRegenMultiplier).toBeGreaterThan(0);
    expect(climateFactors(-8, 800).coldIntensity).toBeCloseTo(1);
    expect(climateFactors(-2, 800).coldIntensity).toBeCloseTo(0.5);
    expect(climateFactors(2, 800).vegetationRegenMultiplier).toBe(0);
    expect(climateFactors(12, 800).vegetationRegenMultiplier).toBeCloseTo(1);
  });

  it('uses the drought ramp and the crop thresholds from the spec', () => {
    expect(climateFactors(12, 800).droughtRisk).toBeCloseTo(0.08);
    expect(climateFactors(12, 500).droughtRisk).toBeCloseTo(0.14);
    expect(climateFactors(12, 300).droughtRisk).toBeCloseTo(0.18);
    expect(climateFactors(12, 1000).droughtRisk).toBeCloseTo(0.04);
    expect(climateFactors(12, 3000).droughtRisk).toBeCloseTo(0.02);
    expect(climateFactors(2, 800).cropSuitability).toBeCloseTo(0);
    expect(climateFactors(12, 300).cropSuitability).toBeCloseTo(0.375);
    const wet = climateFactors(12, 1334);
    expect(wet.cropSuitability).toBeCloseTo(1);
  });

  it('applies irrigation to crop moisture only and reservoir halves drought risk', () => {
    const base = climateFactors(12, 300);
    const irrigated = fieldClimate(base, { irrigated: true });
    expect(irrigated.cropSuitability).toBeCloseTo(0.9);
    expect(irrigated.droughtRisk).toBeCloseTo(0.18);
    expect(irrigated.temperatureC).toBe(12);
    expect(irrigated.precipitationMm).toBe(300);
    const reservoir = fieldClimate(base, { reservoir: true });
    expect(reservoir.droughtRisk).toBeCloseTo(0.09);
    expect(reservoir.cropSuitability).toBeCloseTo(0.375);
    expect(fieldClimate(base, { irrigated: true, reservoir: true }).cropSuitability).toBeCloseTo(0.9);
  });

  it('returns neutral factors, not fake weather, when an old world has no climate arrays', () => {
    const old = climateFactors(undefined, undefined);
    expect(old.hasClimate).toBe(false);
    expect(old.temperatureC).toBeNull();
    expect(old.precipitationMm).toBeNull();
    expect(old.thirstMultiplier).toBe(1);
    expect(old.foodMultiplier).toBe(1);
    expect(old.coldIntensity).toBe(0);
    expect(old.vegetationRegenMultiplier).toBe(1);
    expect(old.cropSuitability).toBe(1);
    expect(old.droughtRisk).toBe(0.08);
    expect(climateAt({}, 0).hasClimate).toBe(false);
    expect(climateAt({ temperatureC: [12] }, 0).hasClimate).toBe(false);
    expect(climateAt({ temperatureC: [12], precipitationMm: [800] }, 0).hasClimate).toBe(true);
  });

  it('uses one cold-loss formula with optional protection', () => {
    expect(coldLossPerHour(1, 0)).toBeCloseTo(0.12);
    expect(coldLossPerHour(0.5, 0)).toBeCloseTo(0.06);
    expect(coldLossPerHour(1, 0.3)).toBeCloseTo(0.084);
    expect(coldLossPerHour(0, 0.3)).toBe(0);
  });
});
```

运行 `npx vitest run tests/climate.test.ts`，预期因找不到 `../src/core/climate.js` 失败。

- [ ] **步骤 2：实现 `src/core/climate.ts`**

```ts
import type { WorldData } from './contracts.js';

export interface ClimateFactors {
  hasClimate: boolean;
  temperatureC: number | null;
  precipitationMm: number | null;
  thirstMultiplier: number;
  foodMultiplier: number;
  coldIntensity: number;
  /** gT(T) × gP(P)，直接用于黎明的植被再生增量。 */
  vegetationRegenMultiplier: number;
  cropThermal: number;
  cropMoisture: number;
  /** S = min(1, cropThermal × cropMoisture)，灌溉后可被提升。 */
  cropSuitability: number;
  droughtRisk: number;
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

export function climateFactors(
  temperatureC: number | null | undefined,
  precipitationMm: number | null | undefined
): ClimateFactors {
  const neutral: ClimateFactors = {
    hasClimate: false,
    temperatureC: null,
    precipitationMm: null,
    thirstMultiplier: 1,
    foodMultiplier: 1,
    coldIntensity: 0,
    vegetationRegenMultiplier: 1,
    cropThermal: 1,
    cropMoisture: 1,
    cropSuitability: 1,
    droughtRisk: 0.08
  };
  if (typeof temperatureC !== 'number' || !Number.isFinite(temperatureC) ||
      typeof precipitationMm !== 'number' || !Number.isFinite(precipitationMm)) {
    return neutral;
  }
  const t = temperatureC;
  const p = precipitationMm;
  const thirstMultiplier = clamp(1 + (t - 12) * 0.04, 1, 1.35);
  const foodMultiplier = clamp(1 + (12 - t) * 0.025, 1, 1.35);
  const coldIntensity = clamp((4 - t) / 12, 0, 1);
  // 首片默认：植被从 2℃ 起步，作物从 4℃ 起步。这是可标定规则，不是农业科学常数。
  const gT = clamp((t - 2) / 8, 0, 1);
  const gP = clamp(p / 800, 0.35, 1.1);
  const cropThermal = clamp((t - 4) / 8, 0, 1);
  const cropMoisture = clamp(p / 800, 0.35, 1.1);
  return {
    hasClimate: true,
    temperatureC: t,
    precipitationMm: p,
    thirstMultiplier,
    foodMultiplier,
    coldIntensity,
    vegetationRegenMultiplier: gT * gP,
    cropThermal,
    cropMoisture,
    cropSuitability: Math.min(1, cropThermal * cropMoisture),
    droughtRisk: clamp(0.08 + (800 - p) * 0.0002, 0.02, 0.25)
  };
}

type ClimateWorld = Pick<WorldData, 'temperatureC' | 'precipitationMm'>;

export function climateAt(world: ClimateWorld, index: number): ClimateFactors {
  const t = world.temperatureC;
  const p = world.precipitationMm;
  if (!t || !p || index < 0 || index >= t.length || index >= p.length) {
    return climateFactors(undefined, undefined);
  }
  return climateFactors(t[index], p[index]);
}

/** 已完工水渠提升作物水分下限；蓄水池把该田的旱歉风险减半。 */
export function fieldClimate(
  base: ClimateFactors,
  options: { irrigated?: boolean; reservoir?: boolean } = {}
): ClimateFactors {
  if (!base.hasClimate) return base;
  const cropMoisture = options.irrigated ? Math.max(base.cropMoisture, 0.90) : base.cropMoisture;
  return {
    ...base,
    cropMoisture,
    cropSuitability: Math.min(1, base.cropThermal * cropMoisture),
    droughtRisk: options.reservoir ? base.droughtRisk * 0.5 : base.droughtRisk
  };
}

export function coldLossPerHour(coldIntensity: number, protection: number): number {
  return 0.12 * clamp(coldIntensity, 0, 1) * clamp(1 - protection, 0, 1);
}
```

- [ ] **步骤 3：运行测试并提交**

运行 `npx vitest run tests/climate.test.ts`（全过），再 `npm run typecheck`。提交：`git add src/core/climate.ts tests/climate.test.ts && git commit -m "feat(core): add shared climate response factors"`。

---

### 任务 2：A 层每个活人的饥渴、受寒与植被再生

**文件：** 创建 `tests/climate-simulation.test.ts`；修改 `src/core/simulation.ts`（imports、`SIM_VERSION`、`stepPerson`、`dawn`）。

- [ ] **步骤 1：写受控生存测试**

```ts
// tests/climate-simulation.test.ts
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from '../src/core/calendar.js';
import type { Person, SkillDef } from '../src/core/contracts.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 120, worldSize = 32): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

function fillClimate(sim: WorldSimulation, temperatureC: number, precipitationMm: number): void {
  sim.world.temperatureC = new Array(sim.world.heights.length).fill(temperatureC);
  sim.world.precipitationMm = new Array(sim.world.heights.length).fill(precipitationMm);
}

/** 只留一个已定居的 30 岁成人；每项测试给它铺同一种气候，避免走动换格。 */
function onlySettledAdult(sim: WorldSimulation, temperatureC: number, precipitationMm: number): Person {
  fillClimate(sim, temperatureC, precipitationMm);
  const p = sim.people.find((q) => q.alive);
  if (!p) throw new Error('test population has no living person');
  sim.people = [p];
  const size = sim.world.size;
  p.x = 0.5;
  p.z = 0.5;
  p.settledTick = 1;
  p.homeCell = 0;
  p.settlementId = null;
  p.householdId = null;
  p.bondId = null;
  p.targetCell = null;
  p.birthTick = -30 * TICKS_PER_YEAR;
  p.satiety = 100;
  p.thirst = 100;
  p.health = 100;
  p.carryingFood = 0;
  return p;
}

describe('climate in hourly survival', () => {
  it('applies warm thirst and cold hunger multipliers on the first tick', () => {
    for (const [T, w, f] of [[26, 1.35, 1], [-10, 1, 1.35]] as const) {
      const sim = makeSim(1, 10, 24);
      const p = onlySettledAdult(sim, T, 800);
      sim.advance(1);
      expect(100 - p.satiety).toBeCloseTo(0.22 * f, 8);
      expect(100 - p.thirst).toBeCloseTo(0.35 * w, 8);
      expect(p.alive).toBe(true);
    }
  });

  it('subtracts cold damage before natural recovery and labels a cold death', () => {
    const sim = makeSim(2, 10, 24);
    const p = onlySettledAdult(sim, -10, 800);
    p.health = 0.05;
    sim.advance(1);
    expect(p.alive).toBe(false);
    expect(p.deathCause).toBe('受寒');
    expect(p.health).toBe(0);
  });

  it('attributes death to cold only when cold damage makes an alive person cross zero', () => {
    const weak = makeSim(2, 10, 24);
    const p = onlySettledAdult(weak, -10, 800);
    p.health = 0.2;
    p.satiety = 5;
    p.thirst = 100;
    weak.advance(1);
    expect(p.alive).toBe(false);
    expect(p.deathCause).toBe('衰竭');

    for (const [i, key] of [['satiety', 1], ['thirst', 2]] as const) {
      const sim = makeSim(3 + i, 10, 24);
      const q = onlySettledAdult(sim, -10, 800);
      if (key === 1) q.satiety = 0;
      else q.thirst = 0;
      sim.advance(1);
      expect(q.alive).toBe(false);
      expect(q.deathCause).toBe(key === 1 ? '饥饿' : '干渴');
    }
  });

  it('speeds/slows dawn forage regrowth by gT×gP and never caps above forageCap', () => {
    const values: number[] = [];
    for (const T of [2, 12]) {
      const sim = makeSim(3, 1, 24);
      sim.people = [];
      fillClimate(sim, T, 300);
      sim.world.forageCap.fill(0);
      sim.world.forageStock.fill(0);
      sim.world.forageCap[0] = 10;
      sim.world.forageStock[0] = 0;
      sim.tick = 23;
      sim.advance(1);
      values.push(sim.world.forageStock[0]);
    }
    expect(values[0]).toBe(0); // gT(2)=0
    expect(values[1]).toBeCloseTo(0.32); // (10×.08+.05)×.375=.31875，存储保留两位
    const capped = makeSim(4, 1, 24);
    capped.people = [];
    fillClimate(capped, 12, 300);
    capped.world.forageCap.fill(0);
    capped.world.forageStock.fill(0);
    capped.world.forageCap[0] = 0.001;
    capped.world.forageStock[0] = 0.001;
    capped.tick = 23;
    capped.advance(1);
    expect(capped.world.forageStock[0]).toBeLessThanOrEqual(capped.world.forageCap[0]);
  });

  it('keeps missing climate arrays on the old neutral rules', () => {
    const sim = makeSim(5, 10, 24);
    const p = onlySettledAdult(sim, 12, 800);
    delete sim.world.temperatureC;
    delete sim.world.precipitationMm;
    sim.advance(1);
    expect(100 - p.satiety).toBeCloseTo(0.22, 8);
    expect(100 - p.thirst).toBeCloseTo(0.35, 8);
  });
});
```

- [ ] **步骤 2：改 `simulation.ts` 的 A 层**

1. `import { ageYearsAt, calendarAt, formatTick, TICKS_PER_YEAR } from './calendar.js';` 下方加入：

```ts
import { climateAt, coldLossPerHour, type ClimateFactors } from './climate.js';
```

2. `SIM_VERSION` 从 `'0.5.0'` 改成 `'0.6.0'`。
3. 把 `stepPerson` 的 216–234 行替换为（保持喝水、进食、阈值、自然恢复、死亡判断的次序）：

```ts
const age = ageYearsAt(p.birthTick, T);
const child = age < 14 ? 0.62 : 1;
const cell = this.cellIndex(p.x, p.z);
const climate = climateAt(this.world, cell);
p.satiety = Math.max(0, p.satiety - 0.22 * child * climate.foodMultiplier);
p.thirst = Math.max(0, p.thirst - 0.35 * (age < 14 ? 0.72 : 1) * climate.thirstMultiplier);

const waterDist = this.world.waterDist[cell] ?? 9999;
if (p.thirst < 82 && waterDist <= 5) p.thirst = Math.min(100, p.thirst + 60);
this.tryFeed(p, age, T);

if (p.satiety <= 8) p.health -= 0.42;
if (p.thirst <= 8) p.health -= 0.5;
const coldLoss = coldLossPerHour(climate.coldIntensity, this.outfitProtection(p));
const healthBeforeCold = p.health;
p.health -= coldLoss;
if (p.satiety > 55 && p.thirst > 45) p.health = Math.min(100, p.health + 0.02);
if (p.health <= 0 || p.satiety <= 0 || p.thirst <= 0) {
  const cause = p.satiety <= 0 ? '饥饿' : p.thirst <= 0 ? '干渴'
    : coldLoss > 0 && healthBeforeCold > 0 ? '受寒' : '衰竭';
  this.kill(p, T, cause);
  return;
}
```

`satiety<=0`/`thirst<=0` 的优先级仍高于寒损。只有 `coldLoss > 0 && healthBeforeCold > 0` 且扣除后健康 ≤0 才归因「受寒」；若低饥渴损血已先把健康压到 ≤0，仍为「衰竭」。`deathCause='受寒'` 自然记录所在格温标；可选给 `GlobalEvent`/timeline 文本带 `cell` 与 `temperatureC`（不要编造实测天气）。

4. A 层还没有衣物：在 `WorldSimulation` 先加一个私有 helper：

```ts
private outfitProtection(_p: Person): number {
  return 0; // B2 改成从 this.civ.adaptation.outfits 读取
}
```

B2 task 8 会把该函数替换为实际查衣物。

5. 在 `dawn` 里替换植被再生公式（当前约 676–685 行）：

```ts
const factors: ClimateFactors = climateAt(this.world, i);
const regen = (cap * 0.08 + 0.05) * factors.vegetationRegenMultiplier;
this.world.forageStock[i] = Math.min(cap, Math.round((stock + regen) * 100) / 100);
```

旧缺数组时 `climateAt` 返回 `vegetationRegenMultiplier=1` → 与旧公式一致。`forageCap` 本身不改。A 层不改 `movePerson`、`chooseHomeSite`、生育、`getOverview` 的语义。

- [ ] **步骤 3：跑测试、提交**

`npx vitest run tests/climate.test.ts tests/climate-simulation.test.ts` → 通过；`npm run typecheck` → 0 错误。提交 `git add src/core/simulation.ts tests/climate-simulation.test.ts && git commit -m "feat(sim): apply climate to hourly survival and forage regrowth"`。若有旧的 `tests/simulation.test.ts` 因 `SIM_VERSION`/数值变而失败，逐个核对是预期变化后更新断言；不要把 A 层调回中性。

---

### 任务 3：人物档案“此刻”展示当前格的生境读数

**文件：** 修改 `src/core/contracts.ts`、`src/core/simulation.ts`（`getPersonDetail`）、`web/terrainHover.ts`（共享文案）、`web/App.tsx`；创建 `web/viewpoint.ts`（纯投影，见任务 4）。

- [ ] **步骤 1：先加共享文案测试**（放 `tests/viewpoint.test.ts`）

```ts
import { describe, expect, it } from 'vitest';
import { climateFactors } from '../src/core/climate.js';
import { describeClimateLine } from '../web/terrainHover.js';

describe('climate display', () => {
  it('shows old-world fallback and never invents numbers', () => {
    expect(describeClimateLine(climateFactors(undefined, undefined))).toBe('旧版地形无气候数据');
  });
  it('shows T, P, w/f, regen and cold loss with protection', () => {
    const s = describeClimateLine(climateFactors(-8, 300), 0.3);
    expect(s).toContain('年均温 −8.0℃');
    expect(s).toContain('年降水 300 mm');
    expect(s).toContain('口渴 ×1.00');
    expect(s).toContain('耗粮 ×1.35');
    expect(s).toContain('植被再生 ×0.00');
    expect(s).toContain('受寒损血 0.084/时');
  });
  it('does not mention cold loss at T>=4', () => {
    expect(describeClimateLine(climateFactors(12, 800))).not.toContain('受寒损血');
  });
});
```

`describeClimateLine(f, protection=0)` 在 `web/terrainHover.ts` 实现：旧世界返回 `旧版地形无气候数据`；否则格式化 `年均温 ${T.toFixed(1).replace('-', '−')}℃ · 年降水 ${Math.round(P)} mm · 口渴 ×${w.toFixed(2)} · 耗粮 ×${f.toFixed(2)} · 植被再生 ×${regen.toFixed(2)}`，`coldIntensity>0` 时追加 ` · 受寒损血 ${coldLossPerHour(coldIntensity, protection).toFixed(3)}/时`（有防护时再显示 `（防护 ${Math.round(protection*100)}%）`）。这样人物档案和 HUD 共用同一段文字，不会两处公式漂移。测试后可调整负号实现保持断言通过。

- [ ] **步骤 2：契约 + getPersonDetail 投影**

在 `src/core/contracts.ts` 顶部加入类型导入 `import type { ClimateFactors } from './climate.js';`，再定义并挂到 `PersonDetail`：

```ts
/** 当前格的环境投影，只读。旧世界 hasClimate=false（界面显示旧版地形无气候数据）。 */
export type PersonClimateView = ClimateFactors & {
  cell: number;
  climateZone: number | null;
  protection: number;
  coldLossPerHour: number;
};

export interface PersonDetail {
  // 保留原有全部字段；
  climate: PersonClimateView | null;
}
```

在 `src/core/simulation.ts` 的 `getPersonDetail(personId)` 里，**区分“住地”与“此刻”**：

```ts
const cellNow = this.cellIndex(p.x, p.z);
const cf = climateAt(this.world, cellNow);
const protection = this.outfitProtection(p);
const climate: PersonDetail['climate'] = {
  ...cf,
  cell: cellNow,
  climateZone: cf.hasClimate && this.world.climateZones ? this.world.climateZones[cellNow] ?? null : null,
  protection,
  coldLossPerHour: coldLossPerHour(cf.coldIntensity, protection)
};
```

把这段代码放在 `getPersonDetail` 里 `p` 已确认存在之后、构造返回值之前；在函数原有的 `return { ... }` 对象字面量最后一个属性之后加 `, climate`，其余字段不动。
不要用 `p.homeCell` 或 settlement center 代替 `cellNow`；`home` 字段保持原语义。旧世界 `temperatureC/precipitationMm` 未定义时 `hasClimate=false`，但 `climate` 仍返回（除非 person 不存在返回 null）。

- [ ] **步骤 3：在 `web/App.tsx` 的 PersonDossier 顶部“此刻”区域显示**

在 `web/App.tsx` 顶部加入 `import { describeClimateLine } from './terrainHover.js';`。在 `<p className="dossier-home">…</p>` 后、特质条之前加入（若 `detail.climate` 存在）：

```tsx
{detail.climate && (
  <section className="dossier-climate" aria-label="此刻所在格生境">
    <div className="dossier-climate-label">此刻所在格</div>
    <div className="dossier-climate-line">{describeClimateLine(detail.climate, detail.climate.protection)}</div>
  </section>
)}
```

`PersonClimateView` 扩展自 `ClimateFactors`，所以 `describeClimateLine(detail.climate, detail.climate.protection)` 不需要 `as any`。在 `web/terrainHover.ts` 顶部加入 `import { coldLossPerHour, type ClimateFactors } from '../src/core/climate.js';`，并加完整函数：

```ts
export function describeClimateLine(f: ClimateFactors, protection = 0): string {
  if (!f.hasClimate) return '旧版地形无气候数据';
  const t = (f.temperatureC ?? 0).toFixed(1).replace('-', '−');
  let s = `年均温 ${t}℃ · 年降水 ${Math.round(f.precipitationMm ?? 0)} mm · 口渴 ×${f.thirstMultiplier.toFixed(2)} · 耗粮 ×${f.foodMultiplier.toFixed(2)} · 植被再生 ×${f.vegetationRegenMultiplier.toFixed(2)}`;
  if (f.coldIntensity > 0) {
    s += ` · 受寒损血 ${coldLossPerHour(f.coldIntensity, protection).toFixed(3)}/时`;
    if (protection > 0) s += `（防护 ${Math.round(protection * 100)}%）`;
  }
  return s;
}
```

CSS：

```css
.dossier-climate { margin: 10px 0 4px; padding: 9px 12px; border-left: 2px solid #c2a068; background: rgba(194,160,104,.08); }
.dossier-climate-label { font-size: 10px; letter-spacing: .16em; color: #c2a068; text-transform: uppercase; }
.dossier-climate-line { margin-top: 4px; font-size: 12px; line-height: 1.65; color: #d9d0bd; }
```

- [ ] **步骤 4：测试并提交**

`npx vitest run tests/viewpoint.test.ts`、`npm run typecheck` → 通过。手工：`npm run dev` → 选中人物 → 此刻栏应出现 `年均温 −8.3℃ ...`（不是住地读数），切换人物/不同格读数会变。提交 `git add ... && git commit -m "feat(web): show the selected person's current-cell climate"`。

---

### 任务 4：视角落点 HUD 与准星

**文件：** 创建 `web/viewpoint.ts`、`tests/viewpoint.test.ts` 扩展；修改 `web/WorldView.tsx`、`web/styles.css`。

- [ ] **步骤 1：纯函数 `web/viewpoint.ts`（可单元测试）**

```ts
import type { WorldData } from '../src/core/contracts.js';
import { climateAt } from '../src/core/climate.js';
import { describeClimateLine, describeTerrainAt } from './terrainHover.js';

/** 已投影的落点文字；只读，不发事件不改状态。 */
export function describeViewpointCell(world: WorldData, cell: number, protection = 0): string {
  if (!Number.isInteger(cell) || cell < 0 || cell >= world.heights.length) return '未落在陆地';
  if (world.heights[cell] < world.waterLevel) return '水域 · 无陆地生境读数';
  const base = describeTerrainAt(world, cell);
  const cf = climateAt(world, cell);
  return `${base}\n${describeClimateLine(cf, protection)}`;
}
```

`web/terrainHover.ts` 的实际导出是 `describeTerrainAt`；不要新造 `terrainHoverText`。测试 `describeViewpointCell`：水面格返回「水域 · 无陆地生境读数」、`-1`/越界返回「未落在陆地」、陆地格包含坐标/海拔/年均温/年降水/热量带，气候缺失时含 `旧版地形无气候数据` 且不含假数值。水面落点判定 `heights[i] < world.waterLevel`（`worldgen.ts` 的陆地高度是 `>= world.waterLevel`）。

- [ ] **步骤 2：给 Three 场景加中心格状态与准星**

在 `web/WorldView.tsx` 的 `useEffect` 中：

1. 抽出（已有鼠标 hover 的射线代码可复用）：`const pickCenterTile = (): number => { raycaster.setFromCamera(new THREE.Vector2(0,0), camera); const hit = raycaster.intersectObject(terrainRef.current!)[0]; if (!hit) return -1; const ix=Math.floor(hit.point.x), iz=Math.floor(hit.point.z); if (ix<0||iz<0||ix>=world.size||iz>=world.size) return -1; return iz*world.size+ix; }`
   若不选择 raycast，可沿中心射线用与鼠标 `pickTile` 相同的按高度步行算法；但必须从真正的地表命中得到整数格，不能在 JSX 中用 `Math.round(camera.position.x)` 假装。
2. 新的 React 状态 `const [centerTile, setCenterTile] = useState<number>(-1);`。在 `animate` 中每帧 `controls.update()` 之后（或 `renderer.render` 前）计算 `const next = pickCenterTile(); setCenterTile(prev => prev === next ? prev : next);`；只在变化时 setState，避免每帧重渲染。`pickCenterTile` 闭包从 effect 里的 `world, camera, raycaster` 读取。
3. 鼠标的 `pointermove`/`click` 选择小人、hover 的 tooltip 逻辑完全不变；HUD 状态只由中心射线更新。不要给 HUD 的 `onClick` 绑事件，也不要把它写入 `overview`/store/snapshot。
4. 在 canvas 之上加固定准星（CSS 伪元素即可：`.world-crosshair { position:absolute; inset:0; pointer-events:none; } .world-crosshair::before/::after` 画两条线；不阻挡 pick）。
5. 加 HUD JSX：

```tsx
<div className="viewpoint-hud" id="viewpoint-hud" aria-live="polite">
  <div className="viewpoint-hud-title">视角落点 · 生境读数</div>
  <div className="viewpoint-hud-line">{world ? describeViewpointCell(world, centerTile) : '等待世界'}</div>
</div>
```

把它放在 `.world-panel`/canvas wrapper 内，绝对定位 `top: 46px; left: 16px; max-width: 280px; pointer-events:none; z-index:5`（不能挡住 `.world-coordinates` 的 top:12px 或 `.world-legend` 的 bottom:12px）。`white-space: pre-line;` 让换行生效。`@media (max-width: 1020px)` 调窄 `max-width: 220px; font-size: 11px;` 并保持高度不影响布局。

- [ ] **步骤 3：构建与真实浏览器检查**

`npm run typecheck && npm run build`。重启 dev（如果 App/WorldView 文件被 Vite 锁住先停旧进程），用 Playwright/截图验证：
- 1440×900 和 390×844 下 `#viewpoint-hud` 存在、无横向溢出（`document.documentElement.scrollWidth <= innerWidth + 1`），HUD 不遮挡顶部工具条与左上地形读数。
- 移动相机（WASD 或拖拽）后 HUD 文字从河湾/草甸变到另一格；只移动鼠标而相机不动，HUD 不变。
- 中心指向水面/天空时显示对应的空态；console 无错误。
提交 `git add web/viewpoint.ts web/WorldView.tsx web/styles.css tests/viewpoint.test.ts && git commit -m "feat(web): add a camera-center habitat HUD"`。

---

### 任务 5：B1——选田评分、旱歉和产量接入适宜度

**文件：** 修改 `src/core/civ.ts`（`claimField`、`sowField`、`harvestField`），`tests/civ.test.ts` 加测试；创建 `tests/civ-climate.test.ts`。

- [ ] **步骤 1：读实际函数并写测试**

对照 `src/core/civ.ts` 的 `claimField`（约 490–539 行）、`sowField`（约 548–620 行）、`harvestField`（约 626–775 行）的现有字段。测试放 `tests/civ-climate.test.ts`，用现有 `makeSim`/`makeCiv` 模式；至少覆盖：
- **选田门槛**：对一个 active settlement，构造 5 半径内唯一候选格，`temperatureC=2, precipitationMm=800` → S=0 → `claimField` 返回 null；把同一格温度改到 12 → 能被选；田被选完后不会在低 S 格回退。
- **评分换向**：两个候选格，近的 S=.25 距离近，远的 S=.90 距离远（距离平方差够大）→ 选远的好地；`6*S - 0.05*d²` 严格计算，同分按 d² 小 → cell 小。
- **播种估算**：sowField 成功后该田 `yieldEstimate = max(1, round((7 + floor(F04.grade/12))*S))`，用实际 worker `F04.grade`（先填 0；再填 24 验证 +2）；`sowings` 计 1，种子扣现行 `SOWING_FOOD_COST=1` 不变。
- **收获**：到 ripe 后 `harvestField` 应得到 `max(1, round(7 * S))` 份毛粮；先跑原 drought 随机字节；用 mock/受控 rng 做 `droughtRisk` 边界（P=800→.08、500→.14、300→.18、1000→.04），断言 `failedHarvests`/`droughtFailures` 与粮仓/公仓和守恒相符；S=0 的田产量下限 1。
- **确定性**：同一 seed/world 的两次独立 sim 在选田、收获后的 `yieldEstimate`、grain、ledger 一致；不新增 rng 调用。

- [ ] **步骤 2：改 `claimField`**

在 `civ.ts` 顶部 `import { climateAt, fieldClimate } from './climate.js';`。在候选循环中：

```ts
const cell = z * sim.world.size + x;
if (occupied.has(cell)) continue;
if ((sim.world.heights[cell] ?? 0) <= sim.world.waterLevel) continue;
// existing fields: 紧邻聚落中心半径 5 的循环保持不变
const fieldFactors = fieldClimate(climateAt(sim.world, cell));
if (fieldFactors.hasClimate && fieldFactors.cropSuitability < 0.20) continue;
const dx = x + 0.5 - centerX;
const dz = z + 0.5 - centerZ;
const score = 6 * fieldFactors.cropSuitability - 0.05 * (dx * dx + dz * dz);
```

（按现有 `claimField` 的实际变量：循环里是 `x/z/cell/centerX/centerZ/homeX/homeZ`，原有的 `if (heights[cell] <= waterLevel) continue;` 过滤保留不动；生成世界的水格高度为 `waterLevel - 1`，陆地至少 `waterLevel + 1`。`hasCompletedWork` 在任务 8 才实现；本任务先用基础 `fieldClimate(base)`，任务 11 接入水渠后再传 `{irrigated: ...}`。）同分数时用距离平方更小者，最后用 cell 索引更小者；不要用数组遍历顺序隐式决定。选不到返回 null。

- [ ] **步骤 3：改 `sowField` 的 `yieldEstimate`**

在 `sowField` 已算出 worker 后：

```ts
const f = fieldClimate(climateAt(sim.world, field.cell));
const yieldEstimate = Math.max(1, Math.round((7 + Math.floor((worker.skills.F04?.grade ?? 0) / 12)) * f.cropSuitability));
```

`field.growTicks`、seed 扣减、ledger 不改变；用已经实际播种的 worker。旧世界 `hasClimate=false` 时 `cropSuitability=1` → 旧公式 7+skill 保持。任务 11 再给这里的 `fieldClimate` options 接上 `hasCompletedWork(state, field.settlementId, 'canal')`。

- [ ] **步骤 4：改 `harvestField`**

在 worker/田取出后：把固定 `DROUGHT_CHANCE` 比较的右侧改成 `fieldClimate(climateAt(sim.world, field.cell)).droughtRisk`（任务 11 完成后再在 options 里传 irrigated/reservoir）。**仍用完全相同的一次**：

```ts
const drought = sim.rng.unit('civic', T, field.id, 'harvest', 0, 0, 'drought') < droughtRisk;
```

旱歉时确保 `failedHarvests++`、`stats[settlementId].droughtFailures++`、产 0、不抽税/不产粮；非旱歉时 `gross = Math.max(1, Math.round((7 + Math.floor(grade / 12)) * S))`，再调用现有 `produceGrain`/`stats`/`tithe`/`maxPostHarvestGranary` 逻辑。`tithe` 是否执行按现有 `gross >= 4` 的判定，保持。`yieldEstimate` 与 `gross` 用同一 `S_eff` 计算。

- [ ] **步骤 5：测试、回归、提交**

`npx vitest run tests/civ-climate.test.ts tests/civ.test.ts` 通过；`npm test` 全量（暂时可能只有 A 和 B1 的预期失败：确认它们不是因旧 S4 保底/新数值错误；按规格更新测试）。提交 `git add src/core/civ.ts tests/civ-climate.test.ts && git commit -m "feat(civ): let climate decide field choice, yields and drought"`。

---

### 任务 6：B1——定居评分 +4S、无 S 硬门槛

**文件：** 修改 `src/core/simulation.ts` 的 `chooseHomeSite`；`tests/civ-climate.test.ts` 增加。

- [ ] **步骤 1：定位并替换评分**

`chooseHomeSite` 的现有候选循环里已有 `score`。改为：

```ts
const cf = climateAt(this.world, idx);
const score =
  this.world.forageCap[idx] +
  Math.min(nearbyHomes, 12) * SETTLE_CROWD_PULL +
  Math.min(kinNearby, KIN_SITE_CAP) * KIN_SITE_PULL -
  Math.sqrt(d2) * 0.08 +
  4 * cf.cropSuitability;
```

（候选格是 `idx = nz * size + nx`，这是 `chooseHomeSite` 里实际的 `idx`；**追加** `+4*S`，不要改变其它项。）**不要**加 `cf.cropSuitability >= 0.20` 的条件；S=0 的寒地或旱地仅不得气候分。旧世界 S=1 → +4 恒定（旧行为相对评分次序不变）。硬条件仍是非水、`waterDist <= 2`、`forageCap > 0`，半径 `SETTLE_SITE_RADIUS` 不变。

- [ ] **步骤 2：测试**

- 同一候选世界、改动温度使 S=0 与 S=1：选出的 home 分数相差 4（如果可观察就通过同一候选列表重新排序）；构造一个 S=0 的冷地，`chooseSettlement` 只要满足旧硬条件仍能形成聚落（无 S 门槛）。在 `tests/civ-climate.test.ts` 末尾测试；如 `chooseHomeSite` 为私有，用可观察的 `settlements/people.settledTick` 结果或 `(sim as any).chooseHomeSite` 做白盒。确保测试名写明“cold site allowed — no S floor”。
- 旧存档（`delete temperatureC/precipitationMm`）的定居与改动前一致。

- [ ] **步骤 3：回归、提交**

`npm test`（B1 后若 `civ.test.ts` 的固定 S4 梯度因真实气候变化失败，先不要削弱损耗；转到任务 9 把“固定 S4 保底”改成探索报告，其余非保底断言保留）。提交 `git add src/core/simulation.ts tests/civ-climate.test.ts && git commit -m "feat(sim): include crop suitability in settlement siting without a hard floor"`。

---

### 任务 7：B1 可见性与探索性验收（撤销 S4 保底）

**文件：** 修改 `src/core/contracts.ts`（CivicFieldView 可选字段）、`src/core/civ.ts` 的 view 构建、`web/CivicDossier.tsx`、`web/WorldProgress.tsx`、`scripts/verify-civic-seed.ts`、`tests/civ.test.ts`。

- [ ] **步骤 1：田块卡显示同源 S 与旱歉基线**

`CivicFieldView` 增加 `cropSuitability: number`、`droughtRisk: number`。在 `buildCivicSettlementDetail`/田块映射处用 `fieldClimate(climateAt(sim.world, f.cell))` 直接得出（任务 11 完成后再补上水渠/蓄水池 options）；旧世界缺气候可返回 `cropSuitability: 1, droughtRisk: 0.08`。UI 在田块卡显示「地力 0.90 · 旱歉基线 9%」（用 `Math.round` 百分比，别称天气预报）。测试断言显示值来自同一函数而非写死。
`world progress` 可以加一小段水渠/蓄水池建成数，或只让 civ view 成为唯一数据入口；如果加 schema 必须同步 `buildWorldProgress` 测试，不要造空字段。

- [ ] **步骤 2：把 `verify-civic-seed.ts` 改为探索报告**

原来结尾：

```ts
if (s4Tick === null) {
  console.error(`FAIL: seed ${seed} did not reach S4 within ${maxTicks} ticks`);
  process.exitCode = 1;
}
```

改为：**绝不再因 `s4Tick === null` 设非零退出码**；输出 `REPORT: seed ... reached S4 at ${s4Tick ?? 'not reached'}; alive=...; coldDeaths=...; droughtFailures=...; food...`，并返回 `process.exitCode = 0`（除非程序自身异常）。统计若 API 没有 coldDeaths 字段，可读 `stages`/`hash`/`stats`，需要先加 `WorldStats.coldDeaths` 才报；没有就只报告可见的 alive/deaths。不能伪报。旧固定 seed 的 tick 888/S4 仅作为 `HISTORICAL_BASELINE` 注释或文本，不是通过条件。

- [ ] **步骤 3：改旧测试的保底断言**

`tests/civ.test.ts` 第 ~142 行「reaches the documented S4 evidence ladder with one fixed demo seed」：删除 `expect(report.stage).toBe('S4')`、`expect(s4Tick).toBe(888)` 及同类的固定阶段/固定余粮要求；保留并加强“账本守恒、无债务凭空产生、关闭 autoLoans 无新增借粮、可复现”的断言。改为新测试名 `does not promise S4 or a fixed population for any seed — reports honestly`（正向断言：同 seed 两次运行阶段/人口/账本一致即可）。`tests/civ.test.ts` 的 `SimSnapshot.version` 断言若存在，改为 0.6.0 的版本逻辑（仍接受旧 v2）。不要把新规则的 loss 调回 0.22 旧值去兼容旧 S4 数字。

- [ ] **步骤 4：跑探索报告和全量测试**

`npm run verify:civic` 应退出 0，并打印新默认种子的实际阶段/人口/饥寒结果（不要求 S4）。`npm test && npm run typecheck` 全过。提交 `git add ... && git commit -m "test: treat civic baseline as an exploratory report"`。若默认种子在 A/B1 后灭绝：保留结果，报告；需要截图时另选种子并注明，不能削弱规则。

---

---

### 任务 8：B2 地基——适配状态、最小材料库存与真实来源

**文件：** 新建 `src/core/adaptation.ts`、`tests/adaptation.test.ts`；修改 `src/core/contracts.ts`、`src/core/civ.ts`。

- [ ] **步骤 1：写失败的状态/来源/账本测试**

在 `tests/adaptation.test.ts` 用与 `tests/civ.test.ts` 相同的 `skills` 读取法和 `new WorldSimulation({seed, population, worldSize, skillDefs: skills})`。测试：

1. `createAdaptationState()` 是 `{version:1,materials:{},outfits:{},works:[],ledger:[],workSeq:0,ledgerSeq:0}`；`normalizeAdaptationState(undefined)` 与 `normalizeCivicState({})` 也给出同样空状态（旧快照迁移）。
2. 用固定 seed/尺寸的世界验证 `materialAvailable(sim, settlementId, material)` 四种地类规则：`biome` 1–3 有 fiber；只有 2 有 wood；只有 4 有 stone；非水（`heights[i] >= world.waterLevel`）且 `1 <= waterDist[i] <= 2` 有 clay。把 `biomes`/`waterDist` 受控改写后应翻转结果；无 active settlement 或半径 8 格内没有对应格均 false。
3. `hasAnyWork` 对 building/complete 都 true；`hasCompletedWork` 只对 complete true。
4. `stockFor(state, householdId)` 第一次返回全 0 库存并挂在 state 上；`gatherOneMaterial(sim, householdId, 'fiber')` 只在 `materialAvailable` 为 true 时让该库存 +1，并向 `state.ledger` 追加一条 `kind='gather',material='fiber',amount=1,householdId`；地类不存在时 false 且不写账。stone 用同样的受控世界测试。
5. `normalizeCivicState` round-trip 保留 adaptation 的材料/衣/工程；旧 `version:1` 快照缺 adaptation 时得到空状态。

- [ ] **步骤 2：在 `src/core/contracts.ts` 加入纯类型**

```ts
export type MaterialId = 'fiber' | 'wood' | 'stone' | 'clay';
export interface MaterialStock { fiber: number; wood: number; stone: number; clay: number; }
export type WorkKind = 'well' | 'canal' | 'reservoir';
export interface AdaptationWork {
  id: string;
  settlementId: string;
  kind: WorkKind;
  status: 'building' | 'complete';
  need: MaterialStock;
  paid: MaterialStock;
  laborHours: number;
  requiredLabor: number;
  startedTick: number;
  completedTick: number | null;
}
export interface AdaptationOutfit {
  personId: string;
  item: 'raincoat';
  condition: number;
  madeTick: number;
  madeBy: string;
}
export interface MaterialLedgerLine {
  id: string;
  tick: number;
  settlementId: string;
  householdId: string;
  kind: 'gather' | 'deposit' | 'consume' | 'craft';
  material: MaterialId | null;
  amount: number;
  note: string;
}
export interface AdaptationState {
  version: 1;
  materials: Record<string, MaterialStock>;
  outfits: Record<string, AdaptationOutfit>;
  works: AdaptationWork[];
  ledger: MaterialLedgerLine[];
  workSeq: number;
  ledgerSeq: number;
}
export interface AdaptationMaterialsView {
  householdId: string;
  headName: string;
  stock: MaterialStock;
}
export interface AdaptationOverview {
  materials: AdaptationMaterialsView[];
  outfits: Array<{ personId: string; name: string; condition: number }>;
  works: AdaptationWork[];
  recentLedger: MaterialLedgerLine[];
}
```

在 `CivicOverview` 加 `adaptation: AdaptationOverview;`；在 `CivicState`（见 `src/core/civ.ts`）加 `adaptation: AdaptationState;`。人物当前是否穿衣由 `getPersonDetail` 的 `outfit` 字段后面提供，不在档案里复制账本。

- [ ] **步骤 3：实现 `src/core/adaptation.ts` 的状态、常量与查询**

```ts
import { climateAt } from './climate.js';
import { ageYearsAt } from './calendar.js';
import type {
  AdaptationOverview, AdaptationOutfit, AdaptationState, AdaptationWork,
  MaterialId, MaterialLedgerLine, MaterialStock, Person, WorkKind
} from './contracts.js';
import type { WorldSimulation } from './simulation.js';

export const MATERIAL_IDS: MaterialId[] = ['fiber', 'wood', 'stone', 'clay'];
export const MATERIAL_LABELS: Record<MaterialId, string> = { fiber: '草纤维', wood: '木料', stone: '石料', clay: '黏土' };
export const WORK_SPECS: Record<WorkKind, { label: string; need: MaterialStock; requiredLabor: number }> = {
  well: { label: '水井', need: { fiber: 0, wood: 2, stone: 3, clay: 1 }, requiredLabor: 12 },
  canal: { label: '水渠', need: { fiber: 0, wood: 1, stone: 2, clay: 4 }, requiredLabor: 18 },
  reservoir: { label: '蓄水池', need: { fiber: 0, wood: 0, stone: 2, clay: 4 }, requiredLabor: 15 }
};
export const RAINCOAT_FIBER = 4;
export const RAINCOAT_PROTECTION = 0.30;
export const RAINCOAT_WEAR_PER_COLD_HOUR = 1 / 8640;

export function emptyStock(): MaterialStock { return { fiber: 0, wood: 0, stone: 0, clay: 0 }; }
export function createAdaptationState(): AdaptationState {
  return { version: 1, materials: {}, outfits: {}, works: [], ledger: [], workSeq: 0, ledgerSeq: 0 };
}
export function normalizeAdaptationState(raw: unknown): AdaptationState {
  const r = raw && typeof raw === 'object' ? raw as Partial<AdaptationState> : {};
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v));
  return {
    version: 1,
    materials: obj(r.materials) ? r.materials as Record<string, MaterialStock> : {},
    outfits: obj(r.outfits) ? r.outfits as Record<string, AdaptationOutfit> : {},
    works: Array.isArray(r.works) ? r.works : [],
    ledger: Array.isArray(r.ledger) ? r.ledger : [],
    workSeq: typeof r.workSeq === 'number' ? r.workSeq : 0,
    ledgerSeq: typeof r.ledgerSeq === 'number' ? r.ledgerSeq : 0
  };
}
export function hasAnyWork(state: AdaptationState, settlementId: string, kind: WorkKind): boolean {
  return state.works.some((w) => w.settlementId === settlementId && w.kind === kind);
}
export function hasCompletedWork(state: AdaptationState, settlementId: string, kind: WorkKind): boolean {
  return state.works.some((w) => w.settlementId === settlementId && w.kind === kind && w.status === 'complete');
}
export function stockFor(state: AdaptationState, householdId: string): MaterialStock {
  return (state.materials[householdId] ??= emptyStock());
}
export function materialAvailable(sim: WorldSimulation, settlementId: string, material: MaterialId): boolean {
  const s = sim.settlements.find((x) => x.id === settlementId && x.active);
  if (!s) return false;
  const size = sim.world.size;
  const cx = Math.floor(s.x);
  const cz = Math.floor(s.z);
  for (let dz = -8; dz <= 8; dz++) {
    for (let dx = -8; dx <= 8; dx++) {
      const x = cx + dx;
      const z = cz + dz;
      if (x < 0 || z < 0 || x >= size || z >= size) continue;
      const i = z * size + x;
      if (sim.world.heights[i] < sim.world.waterLevel) continue;
      const biome = sim.world.biomes[i];
      const wd = sim.world.waterDist[i] ?? 9999;
      if (material === 'fiber' && biome >= 1 && biome <= 3) return true;
      if (material === 'wood' && biome === 2) return true;
      if (material === 'stone' && biome === 4) return true;
      if (material === 'clay' && wd >= 1 && wd <= 2) return true;
    }
  }
  return false;
}
```

同文件再加 `appendMaterialLedger(state, {tick,settlementId,householdId,kind,material,amount,note})`：`id = 'ML' + String(++state.ledgerSeq)`, push 进 `state.ledger`。`gatherOneMaterial(sim, householdId, material): boolean`：找 household，`materialAvailable` false 就 false；否则 `stockFor(state, householdId)[material] += 1`，追加 `gather` 一条 +1 账，返回 true。此阶段不自动调用采集。

同文件先加基本 `buildAdaptationOverview(sim): AdaptationOverview`：

```ts
export function buildAdaptationOverview(sim: WorldSimulation): AdaptationOverview {
  const state = sim.civ.adaptation;
  const name = (id: string) => sim.getPersonById(id)?.name ?? id;
  return {
    materials: Object.keys(state.materials).sort().map((householdId) => {
      const h = sim.civ.households.find((x) => x.id === householdId);
      return { householdId, headName: name(h?.headId ?? ''), stock: state.materials[householdId] };
    }),
    outfits: Object.keys(state.outfits).sort().map((pid) => ({
      personId: pid, name: name(pid), condition: state.outfits[pid].condition
    })),
    works: state.works,
    recentLedger: state.ledger.slice(-24).reverse()
  };
}
```

- [ ] **步骤 4：接入 `civ.ts`**

`src/core/civ.ts` import `{ buildAdaptationOverview, createAdaptationState, normalizeAdaptationState }` from `./adaptation.js` 和 type `AdaptationState`；`CivicState` 加 `adaptation: AdaptationState`；`createCivState()` 返回对象里加 `adaptation: createAdaptationState()`；`normalizeCivicState(raw)` 返回对象里加 `adaptation: normalizeAdaptationState(r.adaptation)`。`buildCivicOverview` 返回对象里加 `adaptation: buildAdaptationOverview(sim)`。不要再把这些直接写进旧的 `civ.ledger`（粮单位不同）；适配账在 `civ.adaptation.ledger`，UI 单独显示。

- [ ] **步骤 5：跑测试并提交**

`npx vitest run tests/adaptation.test.ts tests/civ.test.ts && npm run typecheck`。提交 `git add src/core/adaptation.ts src/core/contracts.ts src/core/civ.ts tests/adaptation.test.ts && git commit -m "feat(civic): add household material and adaptation state"`。

---

### 任务 9：B2——蓑衣的防护、磨损和人物可见性

**文件：** 修改 `src/core/adaptation.ts`、`src/core/simulation.ts`（`outfitProtection` 已完成 A 接点）、`src/core/contracts.ts`、`web/App.tsx`、`web/styles.css`；新建 `tests/adaptation-survival.test.ts`。

- [ ] **步骤 1：写测试**

1. `outfitProtection(state,pid)`：有 `raincoat condition=1` → `.30`；`condition=0`/不存在 → 0；`coldLossPerHour(1,.3)=.084`、无衣 `.12`。
2. `wearOutfitsForColdHour(state,pid)` 只在受寒环境（`climate.coldIntensity>0`）减 `1/8640`；暖格不减。把 `condition` 设为 `1/8640` 再磨一次，outfit 从 `state.outfits` 删除，下一次防护 0。
3. 通过 `sim.advance(1)` 对比同一受控寒格、同健康的两名成人：有衣者 health 少掉 `.036`（0.12 vs 0.084）；若把衣磨到 0 后下一 tick 防护也为 0。存档并 `fromSnapshot` 后衣与 condition 保留；旧快照无 outfit 不崩。
4. `getPersonDetail(p.id).outfit`：无衣 null；有衣返回 `{item:'raincoat', condition, protection}`。UI 字段存在测试可做纯投影断言，不必上浏览器。

- [ ] **步骤 2：实现磨损与接入**

`adaptation.ts`：

```ts
export function outfitProtection(state: AdaptationState, personId: string): number {
  const o = state.outfits[personId];
  return o && o.item === 'raincoat' && o.condition > 0 ? RAINCOAT_PROTECTION : 0;
}
export function wearOutfitsForColdHour(state: AdaptationState, personId: string): void {
  const o = state.outfits[personId];
  if (!o) return;
  o.condition = Math.max(0, o.condition - RAINCOAT_WEAR_PER_COLD_HOUR);
  if (o.condition <= 0) delete state.outfits[personId];
}
```

`simulation.ts` 的 `private outfitProtection(p): number` 改为 `return outfitProtection(this.civ.adaptation, p.id);`。`stepPerson` 在扣寒损之后、自然恢复之前，若 `protection > 0 && climate.coldIntensity > 0` 调 `wearOutfitsForColdHour(this.civ.adaptation, p.id)`（本 tick 仍按穿戴时保护扣；到 0 下一 tick 失效）。
`contracts.ts` 的 `PersonDetail` 加 `outfit: { item: 'raincoat'; condition: number; protection: number } | null;`；`simulation.ts::getPersonDetail` 从 `this.civ.adaptation.outfits[p.id]` 构造；`web/App.tsx` 的人物卡显示「蓑衣 · 剩余 xx%（受寒防护 30%）」或「无蓑衣」，不把它显示成永久性格。CSS 加 `.dossier-outfit` 与边框样式。

- [ ] **步骤 3：跑测试并提交**

`npx vitest run tests/adaptation-survival.test.ts tests/climate-simulation.test.ts && npm run typecheck`。提交 `git add src/core/adaptation.ts src/core/simulation.ts src/core/contracts.ts web/App.tsx web/styles.css tests/adaptation-survival.test.ts && git commit -m "feat(civic): raincoats cut cold loss and wear out in cold hours"`。

---

### 任务 10：B2——户内“会想去做”：采纤维、编蓑衣、只占空闲时隙

**文件：** 修改 `src/core/adaptation.ts`、`src/core/civ.ts`、`src/core/simulation.ts`；扩展 `tests/adaptation.test.ts`。

- [ ] **步骤 1：写测试**

- `adaptationHour(sim, p, T)`：`p` 是已定居、有 household、成年、非债劳，才可能返回 true。未成年/债劳/无户/未定居立即 false 且不改 state。
- 造受寒（`climate.coldIntensity>0`）的户、无衣成员、4 名自由成人和足够 fiber 来源：第一次返回 true 并 `stock.fiber` 0→1；连续 4 个有效时隙后 fiber=4；下一次有时 `L02` 或 `L06≥1` 的成人返回 true：`stock.fiber` 4→0，`outfits[缺衣者.id]` 出现 condition=1，ledger 依次有 gather 与 craft，craft 的 `madeBy` 是这个人。
- 无技能者即使有 4 fiber 也不 crafting（返回 false、库存不变）；然后让有技能的另一成人行动 → 成功。无森林/草甸/灌丛时 `materialAvailable fiber=false`，永远采不到、不送衣。已有衣的人不重复给；完成户不再囤衣。
- 该动作只由现有每个 `ACTION_EVERY=4` 的 `act` 空时隙调用 **一次**（`adaptationHour` 自己不再看 `%4`，不递归 `step`，不增加每人时隙总数）。

- [ ] **步骤 2：实现**

`src/core/adaptation.ts` 加：

```ts
export function adaptationHour(sim: WorldSimulation, person: Person, T: number): boolean {
  if (!person.alive || person.settledTick === null || person.householdId === null) return false;
  if (person.bondId !== null || ageYearsAt(person.birthTick, T) < 16) return false;
  const state = sim.civ.adaptation;
  const household = sim.civ.households.find((h) => h.id === person.householdId && h.memberIds.includes(person.id));
  if (!household) return false;
  const coldAt = (m: Person): number => {
    const home = m.homeCell ?? person.homeCell ?? 0;
    const here = Math.floor(m.z) * sim.world.size + Math.floor(m.x);
    return Math.max(climateAt(sim.world, home).coldIntensity, climateAt(sim.world, here).coldIntensity);
  };
  const needMember = household.memberIds
    .map((id) => sim.getPersonById(id))
    .filter((m): m is Person => !!m && m.alive && outfitProtection(state, m.id) === 0 && coldAt(m) > 0)
    .sort((a, b) => coldAt(b) - coldAt(a) || a.id.localeCompare(b.id))[0];
  if (!needMember) return false;
  const stock = stockFor(state, household.id);
  if (stock.fiber < RAINCOAT_FIBER) {
    if (materialAvailable(sim, household.settlementId, 'fiber')) {
      stock.fiber += 1;
      appendMaterialLedger(state, { tick: T, settlementId: household.settlementId, householdId: household.id, kind: 'gather', material: 'fiber', amount: 1, note: `${person.name} 采了一份草纤维` });
      return true;
    }
    return false;
  }
  if ((person.skills.L02?.grade ?? 0) < 1 && (person.skills.L06?.grade ?? 0) < 1) return false;
  stock.fiber -= RAINCOAT_FIBER;
  state.outfits[needMember.id] = { personId: needMember.id, item: 'raincoat', condition: 1, madeTick: T, madeBy: person.id };
  appendMaterialLedger(state, { tick: T, settlementId: household.settlementId, householdId: household.id, kind: 'craft', material: 'fiber', amount: RAINCOAT_FIBER, note: `${person.name} 用 4 份草纤维编成蓑衣给 ${needMember.name}` });
  return true;
}
```

（`ageYearsAt` 已在任务 8 的 `adaptation.ts` 顶部 import。）同时把 `civilizationHour` 返回类型改成 `boolean`：`person.bondId !== null` 时 `workBond(...); return true;`；实际执行 `harvestField/sowField` 后 return true；其余 return false。`simulation.ts` 的 `act` 最后改为：

```ts
const fieldWorkDone = civilizationHour(this, p, T);
if (!fieldWorkDone) adaptationHour(this, p, T);
```

保持 `act` 里原有 `tryForage`/`trySettle` 顺序。农忙或债劳的成人不会同时再做 adaptation。本任务只处理衣服，不接工程（任务 11 接）。

- [ ] **步骤 3：测试并提交**

`npx vitest run tests/adaptation.test.ts tests/adaptation-survival.test.ts tests/climate-simulation.test.ts`；然后 `npm test`。提交 `git add src/core/adaptation.ts src/core/civ.ts src/core/simulation.ts tests/adaptation.test.ts && git commit -m "feat(civic): households gather fiber and sew raincoats in free slots"`。

---

### 任务 11：B2——水井、水渠、蓄水池从缺料开工到完工生效

**文件：** 修改 `src/core/adaptation.ts`、`src/core/civ.ts`、`src/core/simulation.ts`、`web/CivicDossier.tsx`、`web/styles.css`；扩展 `tests/adaptation.test.ts`、`tests/civ-climate.test.ts`。

- [ ] **步骤 1：写受控测试**

- **发起**：active settlement 有田且 `cropMoisture < .90` → 出现 `canal building`；`droughtRisk > .08` → `reservoir building`；有田格 `waterDist > 5` → `well building`。同种不会重复（building/complete 都算已有）。旧世界无气候层不发起 canal/reservoir（well 用旧水距仍可发）。
- **每时隙一步**：库存缺料且地类可产 → 只 gather 1；库存有缺料 → deposit 1 从 stock 转到 work.paid 并写 deposit 账；paid 齐后才 laborHours+1；未支付齐绝不完成、料不足/工时不足停 `building`。达到 need 与 requiredLabor 才变 `complete`，`completedTick=T`。优先完成当前最早 building，不要求全体停产。
- **水渠生效**：同田 `base.cropSuitability` 在完工前 unchanged；完工后 `max(cropMoisture,.90)`，选田/产量/可见性变。`hasCompletedWork('...','reservoir')` 使 P=300 的 droughtRisk `.18→.09`；同一 `sim.rng.unit(...'drought')` 单次调用产生相同 byte，不新增 RNG。井完工后，在册定居者 `thirst<82` 且 `waterDist>5` 仍可 +60（无井不可）；没井水距≤5 旧行为不变；不消除渴死。
- **旧档/SIM_VERSION**：`sim.toSnapshot()`→`fromSnapshot()` 保留 adaptation；旧 v2 无 adaptation 迁为空状态；SIM_VERSION 已在任务 2 设为 `0.6.0`，本任务不改。

- [ ] **步骤 2：实现工程函数**

在 `adaptation.ts` 中实现：

```ts
function addWork(state: AdaptationState, settlementId: string, kind: WorkKind, T: number): AdaptationWork {
  const spec = WORK_SPECS[kind];
  const work: AdaptationWork = {
    id: 'W' + String(++state.workSeq), settlementId, kind, status: 'building',
    need: { ...spec.need }, paid: emptyStock(), laborHours: 0, requiredLabor: spec.requiredLabor,
    startedTick: T, completedTick: null
  };
  state.works.push(work);
  return work;
}
export function ensureNeededWorks(sim: WorldSimulation, settlementId: string, T: number): void {
  const state = sim.civ.adaptation;
  const fields = sim.civ.fields.filter((f) => f.settlementId === settlementId);
  const wetNeed = fields.some((f) => {
    const c = climateAt(sim.world, f.cell);
    return c.hasClimate && c.cropMoisture < 0.90;
  });
  const dryNeed = fields.some((f) => {
    const c = climateAt(sim.world, f.cell);
    return c.hasClimate && c.droughtRisk > 0.08;
  });
  const wellNeed = fields.some((f) => (sim.world.waterDist[f.cell] ?? 9999) > 5);
  if (wetNeed && !hasAnyWork(state, settlementId, 'canal')) addWork(state, settlementId, 'canal', T);
  if (dryNeed && !hasAnyWork(state, settlementId, 'reservoir')) addWork(state, settlementId, 'reservoir', T);
  if (wellNeed && !hasAnyWork(state, settlementId, 'well')) addWork(state, settlementId, 'well', T);
}
```

把工程分支接进 `adaptationHour`，位置在衣服分支返回 false 之后：

```ts
ensureNeededWorks(sim, household.settlementId, T);
const work = state.works.find((w) => w.settlementId === household.settlementId && w.status === 'building');
if (!work) return false;
const stock = stockFor(state, household.id);
const short = MATERIAL_IDS.filter((m) => work.paid[m] < work.need[m]);
const stocked = short.find((m) => stock[m] > 0);
if (stocked) {
  stock[stocked] -= 1;
  work.paid[stocked] += 1;
  appendMaterialLedger(state, { tick: T, settlementId: household.settlementId, householdId: household.id, kind: 'deposit', material: stocked, amount: 1, note: `${person.name} 为${WORK_SPECS[work.kind].label}投料` });
  return true;
}
const gatherable = short.find((m) => materialAvailable(sim, household.settlementId, m));
if (gatherable) return gatherOneMaterial(sim, household.id, gatherable);
if (short.length > 0) return false;
if (work.laborHours < work.requiredLabor) {
  work.laborHours += 1;
  if (work.laborHours === work.requiredLabor) {
    work.status = 'complete';
    work.completedTick = T;
  }
  return true;
}
return false;
```

一个时隙只做一件；若衣服分支返回 true 就不会碰工程。注意 `const stock` 在衣服分支后需重新取同名（或分开命名 `matStock`）以避免 TS block-scope 冲突。

- [ ] **步骤 3：接真实效果**

1. `simulation.ts::stepPerson` 喝水：`if (p.thirst < 82 && (waterDist <= 5 || this.hasWell(p))) p.thirst = Math.min(100, p.thirst + 60);`。新增 private `hasWell(p): boolean`：`p.settledTick !== null && !!p.settlementId && hasCompletedWork(this.civ.adaptation, p.settlementId, 'well')`。
2. `civ.ts` 三个函数用 `hasCompletedWork(state, field.settlementId, 'canal')` 换掉任务5的 `false` 灌溉参数；`harvestField` 的 `droughtRisk` 使用 `{ irrigated: canal, reservoir: hasCompletedWork(...'reservoir') }` 的 `fieldClimate(...).droughtRisk`；`claimField` 评分/门槛用 canal 灌溉后的 S。import `{ hasCompletedWork }` from `./adaptation.js`。`adaptation.ts` 只 `import type` from `simulation.js`/`civ.js`，必要时把 `hasCompletedWork` 移到一个纯 helper 文件以避开运行期循环 import。
3. `CivicDossier.tsx` 的 `civic`（`CivicOverview` 类型）新增 adaptation：在现有板块下加 `材料与适应`：家户名 + 四种材料数量、工程卡（水井/水渠/蓄水池 · 施工中或已完工 · 已投料列出每料 paid/need · 已投工 laborHours/requiredLabor）、最近材料账（kind/material/amount/note）、蓑衣人数。**已投料 / 已完工 / 已生效** 分开写：building 只显示已投料与投工；complete 显示「已完工，生效」。不得显示百分比进度伪装成确定性完工时间。CSS 变量沿用 `--bg-panel`/`--line`/`--muted` 等。

- [ ] **步骤 4：集成测试与提交**

`npx vitest run tests/adaptation*.test.ts tests/civ-climate.test.ts tests/civ.test.ts && npm test && npm run typecheck && npm run build`。提交 `git add src/core/adaptation.ts src/core/civ.ts src/core/simulation.ts web/CivicDossier.tsx web/styles.css tests/adaptation.test.ts tests/civ-climate.test.ts && git commit -m "feat(civic): build wells canals and reservoirs with materials and labor"`。

---

### 任务 12：全量回归、探索性事实、浏览器验收与文档

**文件：** `docs/discussions/round-43-*.md`、`docs/discussions/README.md`、`README.md`、`docs/HANDOFF*.md`、`docs/screenshots/*`（如截图）。

- [ ] **步骤 1：跑全套和探索报告**

`npm test && npm run typecheck && npm run build && npm run verify:civic`。全部须退出 0；`verify:civic` 已改为探索报告，因没到 S4/人口变化**不得**非零退出。记录默认 seed 20261224 的实际 `tick, alive, settled, stage 分布, coldDeaths（若加了该统计）, droughtFailures` 以及能否观察到 outfit/works；若需要单独测 B2 自然发生，另跑一个明确标注 seed 的小脚本，不能白送材料/工时。不得说“人口不会暴死”。若默认种子全灭，如实写，不能削规则。

- [ ] **步骤 2：浏览器验收**

重启 dev（编辑器锁 App 前先停 `pwsh` 的 Vite 任务），在 1440×900 与 390×844：人物“此刻”读数出现、随所选人物/移动变化；屏幕中心 HUD 随相机移动变化、不随鼠标变化（水面/天空空态）；文明志/世界进度可读材料、衣、工程（building vs complete）；正文无横向溢出 `document.documentElement.scrollWidth <= innerWidth + 1`；console 无 error。若自然模拟没有衣物/工程，使用受控 fixture/短脚本的可复现截图并如实标注，绝不能谎称默认种子已发生。截图保存到 `docs/screenshots/` 并在 round43 引用。

- [ ] **步骤 3：文档和清理**

写 `docs/discussions/round-43-climate-survival-adaptation.md`：用户确认的 A+B，实施要点，关键常数（S 门槛只选田、定居无 S 门槛、水井只免 waterDist≤5 限制），默认 seed 实际结果，未发生/未验证项，测试命令，截图。更新 `docs/discussions/README.md` 追加第 43 行和“到当前第 43 轮”；更新根 `README.md` 的当前版本/测试数/最近变更（以实测为准），找到现有 handoff 更新。删除所有临时 `.tmp-*.ts`、旧 dev 进程、`climate-tail.tmp.md` 等临时文件；`git status --short` 只应是本任务源/测试/文档/截图。

- [ ] **步骤 4：最终自检提交**

`npm test && npm run typecheck && npm run build` 再跑一次；`git diff --check`；`git add -A && git commit -m "feat: connect climate to survival, harvest and adaptation"`。不修改 567/156 等原始 JSON 数据（`data/` 里没有新规范）。完成标准：上述新测试全绿，旧测试若因撤销 S4 保底改过名字/断言也有记录；未能验证的项在 round43 和答复中明说，不带勾。

---

## 自检（写计划时）

- 覆盖规格 §1–2（任务1–2），§3（任务3–4），§4（任务5–7），§5–6（任务8–11），§7–8（任务12）。没有加季节、天气、土壤水等规格外内容。
- 关键口径：`add` 的 `S≥.20` 只用于选田，**不**用于定居；干旱仍用原来那一次 `rng.unit(...,'drought')`，不新增 RNG；`SOWING_FOOD_COST=1`；water 判定是 `heights[i] < world.waterLevel` 才是水，陆地用 `>=`（原计划两处 `<=` 已纠正）；`p.homeCell` 是住地，“此刻”用 `cellIndex(p.x,p.z)`；`sim.advance(n)` 是推进入口，`sim.step()` 无参数。
- 适配状态默认不写旧 `civ.ledger`（粮/工时/材料单位不同），写 `civ.adaptation.ledger`；UI 用同一个 `buildAdaptationOverview` 结果；`WorldProgress` 不改 schema，除非实现时需要再另测。
- 可能回归点：`civilizationHour` 改返回 boolean 会影响所有调用方（搜索所有调用，仅 simulation `act`），别忘 `workBond` 分支；`CivicOverview` 多了 adaptation 字段，所有构造该对象的地方（`buildCivicOverview` 与 fixtures）需补；`PersonDetail` 多 outfit/climate 字段，typecheck 找漏。`adaptation.ts` 的类型已从 `contracts.js` 取纯类型、仅从 `simulation.js` `import type { WorldSimulation }`，运行期不会成环。
