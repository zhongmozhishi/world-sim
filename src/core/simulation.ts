import { createHash } from 'node:crypto';
import {
  ATTR_DEFS,
  EMOTION_LABELS,
  type AfflictionKind,
  type AttributeView,
  type CivicSettlementDetail,
  type EmotionView,
  type GlobalEvent,
  type LifecycleState,
  type Overview,
  type Person,
  type PersonDetail,
  type PersonLifecycleView,
  type Settlement,
  type SkillDef,
  type SkillView,
  type WorldData
} from './contracts.js';
import { buildRelationViews } from './relations.js';
import { buildKinshipOverview, buildPersonKinView } from './kin.js';
import { buildWorldProgress } from './progress.js';
import { buildCivilizationChronicle } from './chronicle.js';
import type { CivilizationChronicleQuery, WorldChronicle } from './contracts.js';
import { buildHabitationView } from './habitation.js';
import { buildPersonLifeView } from './life.js';
import { buildPersonAfflictionViews, buildPersonNowView, buildPersonTags } from './present.js';
import {
  buildPersonGeneticsView,
  ensureGenetics,
  formatInfertilitySince,
  geneticModifiers,
  maternalDeathRisk,
  postpartumInfertilityChance
} from './genetics.js';
import {
  CARE_AGE_YEARS,
  NEGLECT_LOSS_PER_HOUR,
  infantMortalityRisk,
  resolveCaregiver
} from './nurture.js';
import { RandomSource } from './rng.js';
import { resolveCheck } from './checks.js';
import { ageYearsAt, calendarAt, formatTick, formatYearSpan, TICKS_PER_YEAR } from './calendar.js';
import { coldLossPerHour, type ClimateFactors } from './climate.js';
import { adaptationHour, hasCompletedWork, outfitProtection, wearOutfitsForColdHour } from './adaptation.js';
import { foodRoom, getTool, huntHour, useTool } from './items.js';
import { fishDawn, fishHour } from './fishing.js';
import { ensureOccupations, occupationOf, shouldForage } from './occupation.js';
import { type WorldMap, generateWorld, normalizeSeed } from './worldgen.js';
import { createPopulation } from './population.js';
import {
  attemptConceptions,
  deliverDueBirths,
  formPartnerships,
  type LifecycleContext
} from './lifecycle.js';
import {
  WEATHER_VERSION,
  advanceWeather,
  createWeatherState,
  weatherClimateAt,
  weatherGridSize,
  weatherOverview,
  type WeatherState
} from './weather.js';
import {
  buildCivicOverview,
  buildCivicSettlementDetail,
  civilizationDay,
  civilizationHour,
  consumeHouseholdGrain,
  createCivState,
  normalizeCivicState,
  type CivicField,
  type CivicState
} from './civ.js';

export const SIM_VERSION = '0.8.0';
const ACTION_EVERY = 4;
const SETTLE_MIN_TICK = 48;
const SETTLE_FOOD_NEED = 6;
const SETTLEMENT_MIN_POP = 8;
const SETTLE_SITE_RADIUS = 6;
const SETTLE_CROWD_PULL = 2.2;
const KIN_SITE_PULL = 1.5;
const KIN_SITE_CAP = 3;
const TRAVEL_PER_TICK = 0.26;
// A settled person knows where they are going: their own field by day, home at dusk.
// This is faster than searching for a new foraging site, but still a walk (no teleport).
const SETTLED_WALK_PER_TICK = 0.72;
const SETTLED_DAY_START = 6;
const SETTLED_DAY_END = 19;
const SETTLED_FIELD_AGE = 14;
const HISTORY_EVENT_CAP = 800;

export interface SimulationOptions {
  seed: number;
  population?: number;
  worldSize?: number;
  chunkSize?: number;
  skillDefs: SkillDef[];
}

export interface SimSnapshot {
  format: 'world-sim-snapshot';
  version: number;
  seed: number;
  tick: number;
  revision: number;
  eventSeq: number;
  settlementSeq: number;
  claimEventCount: number;
  world: WorldMap;
  people: Person[];
  events: GlobalEvent[];
  settlements: Settlement[];
  civic?: CivicState;
  weather?: WeatherState;
  /** 可选：运行时婚配/出生才需要的序号与累计数；旧存档缺省时从 people 反推。 */
  lifecycle?: LifecycleState;
}

function maxPersonNumber(people: Person[]): number {
  let max = 0;
  for (const person of people) {
    const match = /^P(\d+)$/.exec(person.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max;
}

function normalizeLifecycle(value: unknown, people: Person[]): LifecycleState {
  const fallbackBirths = people.filter((p) => p.birthTick >= 0).length;
  const raw = value && typeof value === 'object' ? (value as Partial<LifecycleState>) : {};
  const safeCount = (candidate: unknown, fallback: number) =>
    typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0 ? Math.floor(candidate) : fallback;
  return {
    nextPersonNumber: Math.max(maxPersonNumber(people) + 1, safeCount(raw.nextPersonNumber, 1)),
    marriages: safeCount(raw.marriages, 0),
    births: safeCount(raw.births, fallbackBirths)
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function snapshotTick(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

const WEATHER_ARRAY_FIELDS = [
  'temperatureC',
  'humidity',
  'cloud',
  'precipMmH',
  'windU',
  'windV',
  'rainMemoryMm'
] as const;

/**
 * v3 快照里的天气必须完整且与快照 tick 对齐才可信；否则（非整数/非有限 tick、
 * 错长度数组、非有限场值）由恢复方在存档 tick 重新初始化，避免脏存档把
 * NaN 或错误时间推进带进模拟。
 */
function isRestorableWeather(world: WorldMap, value: unknown, tick: number): value is WeatherState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<WeatherState>;
  if (state.version !== WEATHER_VERSION || state.tick !== tick) return false;
  const expected = weatherGridSize(world.size);
  if (typeof state.cols !== 'number' || typeof state.rows !== 'number') return false;
  if (!Number.isInteger(state.cols) || !Number.isInteger(state.rows)) return false;
  if (state.cols !== expected || state.rows !== expected) return false;
  const cells = state.cols * state.rows;
  for (const field of WEATHER_ARRAY_FIELDS) {
    const fieldValue = state[field];
    if (!Array.isArray(fieldValue) || fieldValue.length !== cells) return false;
    for (const v of fieldValue) {
      if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    }
  }
  return true;
}

function restoreWeather(world: WorldMap, snap: SimSnapshot, tick: number): WeatherState {
  if (snap.version === 3 && isRestorableWeather(world, snap.weather, tick)) {
    // 相同 tick 下 advanceWeather 返回深拷贝：既保留原天气，又不与快照对象共享数组。
    return advanceWeather(world, snap.weather, tick);
  }
  return createWeatherState(world, tick);
}

export class WorldSimulation {
  public seed: number;
  public world: WorldMap;
  public weather: WeatherState;
  public people: Person[];
  public tick = 0;
  public revision = 0;
  public events: GlobalEvent[] = [];
  public settlements: Settlement[] = [];
  public skillDefs: SkillDef[];
  public rng: RandomSource;
  public civ: CivicState;
  public lifecycle: LifecycleState;
  private byId: Map<string, Person>;
  private eventSeq = 0;
  private settlementSeq = 0;
  private claimEventCount = 0;
  private homeCounts = new Map<number, number>();
  private overviewCache: { revision: number; value: Overview } | null = null;
  /** Destination for each settled person during the current day (rebuilt at dawn). */
  private settledDayPlan: { day: number; targets: Map<string, number> } | null = null;
  /** Local outing spots for children and households without a field. */
  private settledStrollTargets = new Map<string, number>();

  constructor(options: SimulationOptions) {
    this.seed = normalizeSeed(options.seed);
    this.skillDefs = options.skillDefs;
    this.rng = new RandomSource(this.seed);
    this.world = generateWorld(this.seed, options.worldSize ?? 512, options.chunkSize ?? 8);
    this.people = createPopulation({
      seed: this.seed,
      count: options.population ?? 5000,
      world: this.world,
      skillDefs: this.skillDefs
    });
    this.civ = createCivState();
    this.lifecycle = { nextPersonNumber: maxPersonNumber(this.people) + 1, marriages: 0, births: 0 };
    this.byId = new Map(this.people.map((p) => [p.id, p]));
    ensureGenetics(this.people);
    for (const p of this.people) {
      if (p.pregnancy === undefined) p.pregnancy = null;
      this.addHomeCount(p);
    }
    this.revision = 0;
    this.weather = createWeatherState(this.world, 0);
  }

  static fromSnapshot(snap: SimSnapshot, skillDefs: SkillDef[]): WorldSimulation {
    if (!snap || snap.format !== 'world-sim-snapshot' || (snap.version !== 1 && snap.version !== 2 && snap.version !== 3)) {
      throw new Error('unreadable simulation snapshot');
    }
    if (!Array.isArray(snap.people) || !snap.world || !Array.isArray(snap.events) || !Array.isArray(snap.settlements)) {
      throw new Error('snapshot missing required fields');
    }
    const sim = Object.create(WorldSimulation.prototype) as WorldSimulation;
    sim.seed = snap.seed;
    sim.world = snap.world;
    sim.people = snap.people;
    sim.tick = snapshotTick(snap.tick);
    sim.revision = snap.revision;
    sim.events = snap.events;
    sim.settlements = snap.settlements;
    sim.skillDefs = skillDefs;
    sim.civ = normalizeCivicState(snap.civic);
    sim.lifecycle = normalizeLifecycle(snap.lifecycle, sim.people);
    ensureGenetics(sim.people);
    for (const p of sim.people) {
      if (p.householdId === undefined) p.householdId = null;
      if (p.bondId === undefined) p.bondId = null;
      if (p.pregnancy === undefined) p.pregnancy = null;
    }
    sim.rng = new RandomSource(snap.seed);
    sim.byId = new Map(snap.people.map((p) => [p.id, p]));
    sim.homeCounts = new Map<number, number>();
    for (const p of sim.people) sim.addHomeCount(p);
    sim.eventSeq = snap.eventSeq;
    sim.settlementSeq = snap.settlementSeq;
    sim.claimEventCount = snap.claimEventCount;
    sim.overviewCache = null;
    sim.settledDayPlan = null;
    sim.settledStrollTargets = new Map();
    sim.weather = restoreWeather(sim.world, snap, sim.tick);
    return sim;
  }

  toSnapshot(): SimSnapshot {
    return {
      format: 'world-sim-snapshot',
      version: 3,
      seed: this.seed,
      tick: this.tick,
      revision: this.revision,
      eventSeq: this.eventSeq,
      settlementSeq: this.settlementSeq,
      claimEventCount: this.claimEventCount,
      world: this.world,
      people: this.people,
      events: this.events,
      settlements: this.settlements,
      civic: this.civ,
      weather: this.weather,
      lifecycle: this.lifecycle
    };
  }

  serialize(): string {
    return JSON.stringify(this.toSnapshot());
  }

  getWorldData(): WorldData {
    return {
      size: this.world.size,
      chunkSize: this.world.chunkSize,
      waterLevel: this.world.waterLevel,
      seed: this.world.seed,
      heights: this.world.heights,
      biomes: this.world.biomes,
      waterDist: this.world.waterDist,
      forageCap: this.world.forageCap,
      basins: this.world.basins ?? [],
      elevationMeters: this.world.elevationMeters,
      temperatureC: this.world.temperatureC,
      precipitationMm: this.world.precipitationMm,
      climateZones: this.world.climateZones,
      snowLineMeters: this.world.snowLineMeters
    };
  }

  public climateAtCell(cell: number): ClimateFactors {
    return weatherClimateAt(this.world, this.weather, cell);
  }

  advance(ticks: number): void {
    if (!Number.isInteger(ticks) || ticks < 1) throw new Error('ticks must be a positive integer');
    for (let i = 0; i < ticks; i++) this.step();
  }

  /** Process hour T, advance to T+1, and close the day at the new midnight. */
  step(): void {
    const T = this.tick;
    this.tick = T + 1;
    this.weather = advanceWeather(this.world, this.weather, this.tick);
    for (let i = 0; i < this.people.length; i++) {
      const p = this.people[i];
      if (!p.alive) continue;
      this.stepPerson(p, i, T);
    }
    if (this.tick % 24 === 0) this.dawn(this.tick);
    this.revision++;
  }

  private stepPerson(p: Person, index: number, T: number): void {
    const age = ageYearsAt(p.birthTick, T);
    const child = age < 14 ? 0.62 : 1;
    const geneMods = geneticModifiers(p.genome);
    const cell = this.cellIndex(p.x, p.z);
    const climate = this.climateAtCell(cell);
    p.satiety = Math.max(0, p.satiety - 0.22 * child * climate.foodMultiplier * geneMods.foodLossMultiplier);
    p.thirst = Math.max(
      0,
      p.thirst - 0.35 * (age < 14 ? 0.72 : 1) * climate.thirstMultiplier * geneMods.thirstLossMultiplier
    );

    const waterDist = this.world.waterDist[cell] ?? 9999;
    if (p.thirst < 82 && (waterDist <= 5 || this.hasWell(p))) {
      p.thirst = Math.min(100, p.thirst + 60);
    }
    this.tryFeed(p, age, T);

    if (p.satiety <= 8) {
      p.health -= 0.42;
      this.recordAffliction(p, 'hunger', T, 0.42);
    }
    if (p.thirst <= 8) {
      p.health -= 0.5;
      this.recordAffliction(p, 'thirst', T, 0.5);
    }
    // 五岁未满且没有活着母亲、父亲、成年兄姐或同户户主时，没人喂水喂饭。
    const caregiver = age < CARE_AGE_YEARS ? resolveCaregiver(p, this.byId, T, this.civ.households) : null;
    const neglected = age < CARE_AGE_YEARS && caregiver === null;
    if (neglected) {
      p.health -= NEGLECT_LOSS_PER_HOUR;
      this.recordAffliction(p, 'neglect', T, NEGLECT_LOSS_PER_HOUR);
    }
    const protection = this.outfitProtection(p);
    const coldLoss = coldLossPerHour(climate.coldIntensity, protection) * geneMods.coldLossMultiplier;
    const healthBeforeCold = p.health;
    p.health -= coldLoss;
    if (coldLoss > 0) this.recordAffliction(p, 'cold', T, coldLoss);
    if (protection > 0 && climate.coldIntensity > 0) wearOutfitsForColdHour(this.civ.adaptation, p.id);
    if (p.satiety > 55 && p.thirst > 45) p.health = Math.min(100, p.health + 0.02 * geneMods.recoveryMultiplier);
    if (p.health <= 0 || p.satiety <= 0 || p.thirst <= 0) {
      const cause = p.satiety <= 0 ? '饥饿' : p.thirst <= 0 ? '干渴'
        : coldLoss > 0 && healthBeforeCold > 0 ? '受寒' : neglected ? '无人照护' : '衰竭';
      this.kill(p, T, cause);
      return;
    }
    this.closeAfflictionGaps(p, T);

    if (p.settledTick === null) this.movePerson(p, T);
    else this.moveSettledPerson(p, T);
    if ((T + index) % ACTION_EVERY === 0) this.act(p, age, T);
  }

  private outfitProtection(p: Person): number {
    return outfitProtection(this.civ.adaptation, p.id);
  }

  /** 只有本聚落已完工的水井才让定居者不必走到地表水边；散居者与施工中的井不享受。 */
  private hasWell(p: Person): boolean {
    return p.settledTick !== null && !!p.settlementId &&
      hasCompletedWork(this.civ.adaptation, p.settlementId, 'well');
  }

  /** A child too young to forage is fed from the mother's carried food; otherwise the person eats own food. */
  private tryFeed(p: Person, age: number, T: number): void {
    if (p.satiety >= 58) return;
    if (p.householdId !== null) {
      const household = this.civ.households.find((h) => h.id === p.householdId && h.memberIds.includes(p.id));
      if (household && consumeHouseholdGrain(this.civ, household, T)) {
        p.satiety = Math.min(100, p.satiety + 48);
        return;
      }
    }
    if (p.carryingFood >= 1) {
      p.carryingFood -= 1;
      p.satiety = Math.min(100, p.satiety + 48);
      return;
    }
    if (age < 16) {
      // A minor can be fed from a living parent's household granary. The consumption ledger
      // records who ate the grain, which makes kin care observable rather than hypothetical.
      for (const kind of ['mother', 'father'] as const) {
        const parentRel = p.relations.find((r) => r.kind === kind);
        const parent = parentRel ? this.byId.get(parentRel.otherId) : undefined;
        if (!parent?.alive || !parent.householdId) continue;
        const household = this.civ.households.find(
          (h) => h.id === parent.householdId && h.settlementId === parent.settlementId && h.granary >= 1
        );
        if (household && consumeHouseholdGrain(this.civ, household, T, '亲长户仓供幼日食', p.id)) {
          p.satiety = Math.min(100, p.satiety + 46);
          return;
        }
      }
    }
    if (age < 10) {
      const momRel = p.relations.find((r) => r.kind === 'mother');
      const mom = momRel ? this.byId.get(momRel.otherId) : undefined;
      if (mom && mom.alive && mom.carryingFood > 0) {
        mom.carryingFood -= 1;
        p.satiety = Math.min(100, p.satiety + 45);
      }
    }
  }

  private kill(p: Person, T: number, cause: string): void {
    for (const record of p.afflictions ?? []) {
      if (record.endedTick === null) record.endedTick = T;
    }
    p.pregnancy = null;
    p.alive = false;
    this.removeHomeCount(p);
    p.deathTick = T;
    p.deathCause = cause;
    p.health = 0;
    const deathText =
      cause === '难产'
        ? '母亲在分娩时难产离世，留下了刚出生的孩子。'
        : cause === '幼殇'
          ? '孩子没能度过幼年，在襁褓中夭折。'
          : `生命在${cause}中耗尽，倒在了河谷里。`;
    p.history.push({ tick: T, kind: 'death', text: deathText });
    this.emit(T, 'death', '有人未能撑过这一天', `${p.name}（${p.id}）死于${cause}。`, [p.id], undefined);
  }

  /** Append only when the existing hourly damage rules actually subtracted health. */
  private recordAffliction(p: Person, kind: AfflictionKind, T: number, loss: number): void {
    const records = (p.afflictions ??= []);
    const open = records.find(
      (record) => record.kind === kind && record.endedTick === null && record.lastDamagedTick === T - 1
    );
    if (open) {
      open.lastDamagedTick = T;
      open.hours += 1;
      open.totalLoss += loss;
      open.minHealth = Math.min(open.minHealth, p.health);
      return;
    }
    records.push({
      id: `${p.id}:${kind}:${T}`,
      kind,
      startedTick: T,
      lastDamagedTick: T,
      endedTick: null,
      hours: 1,
      totalLoss: loss,
      minHealth: p.health
    });
  }

  /** Twelve complete ticks after the last damage closes an open episode. */
  private closeAfflictionGaps(p: Person, T: number): void {
    for (const record of p.afflictions ?? []) {
      if (record.endedTick === null && record.lastDamagedTick + 12 <= T) {
        record.endedTick = record.lastDamagedTick + 12;
      }
    }
  }

  private cellIndex(x: number, z: number): number {
    const cx = clamp(Math.floor(x), 0, this.world.size - 1);
    const cz = clamp(Math.floor(z), 0, this.world.size - 1);
    return cz * this.world.size + cx;
  }

  private movePerson(p: Person, T: number): void {
    if (p.thirst < 70) {
      const here = this.cellIndex(p.x, p.z);
      if (this.world.waterDist[here] > 5) {
        this.moveTowardWater(p);
        return;
      }
    }
    let target = p.targetCell;
    if (target !== null && target >= 0 && target < this.world.heights.length) {
      const tx = (target % this.world.size) + 0.5;
      const tz = Math.floor(target / this.world.size) + 0.5;
      const dist = Math.hypot(tx - p.x, tz - p.z);
      if (dist < 0.05) target = p.targetCell = null;
      else if (dist <= TRAVEL_PER_TICK) {
        p.x = tx;
        p.z = tz;
        p.targetCell = null;
        return;
      } else {
        const step = TRAVEL_PER_TICK / dist;
        const nx = p.x + (tx - p.x) * step;
        const nz = p.z + (tz - p.z) * step;
        if (this.world.heights[this.cellIndex(nx, nz)] < this.world.waterLevel) {
          p.targetCell = null;
        } else {
          p.x = nx;
          p.z = nz;
        }
        return;
      }
    }
    if (target === null) {
      p.targetCell = this.pickWanderTarget(p, T);
      if (p.targetCell === null) return;
      // Move one step toward the newly selected target.
      this.movePerson(p, T);
    }
  }

  /** Follow the waterDist gradient a step at a time; only applies when thirsty and away from the river. */
  private moveTowardWater(p: Person): void {
    const size = this.world.size;
    const cell = this.cellIndex(p.x, p.z);
    const cx = cell % size;
    const cz = Math.floor(cell / size);
    let best = cell;
    let bestDist = this.world.waterDist[cell] ?? 99999;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        const ni = nz * size + nx;
        const wd = this.world.waterDist[ni] ?? 99999;
        if (wd < bestDist) {
          bestDist = wd;
          best = ni;
        }
      }
    }
    if (best === cell) return;
    const tx = (best % size) + 0.5;
    const tz = Math.floor(best / size) + 0.5;
    const dx = tx - p.x;
    const dz = tz - p.z;
    const dist = Math.hypot(dx, dz);
    const speed = 0.5;
    if (dist <= speed) {
      p.x = tx;
      p.z = tz;
    } else {
      p.x += (dx / dist) * speed;
      p.z += (dz / dist) * speed;
    }
    if (this.world.heights[this.cellIndex(p.x, p.z)] < this.world.waterLevel) {
      p.x = (cell % size) + 0.5;
      p.z = Math.floor(cell / size) + 0.5;
    }
    p.targetCell = null;
  }

  /**
   * A settled person is anchored to a home cell, not pinned to it.
   * Adults in a landholding household walk to their nearest field in the daytime;
   * children and people without a field take a short outing nearby. Everyone
   * walks home by dusk. Field work itself is unchanged: it is still selected by
   * household and needs (chosenFieldWorker), never by distance from the field.
   */
  private moveSettledPerson(p: Person, T: number): void {
    const home = p.homeCell;
    if (home === null) return;
    const hour = T % 24;
    const target =
      hour >= SETTLED_DAY_START && hour < SETTLED_DAY_END ? this.settledDayTarget(p, Math.floor(T / 24), T) : home;
    p.targetCell = target;

    const size = this.world.size;
    const tx = (target % size) + 0.5;
    const tz = Math.floor(target / size) + 0.5;
    let dx = tx - p.x;
    let dz = tz - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= SETTLED_WALK_PER_TICK) {
      p.x = tx;
      p.z = tz;
      return;
    }
    dx /= dist;
    dz /= dist;
    const step = SETTLED_WALK_PER_TICK;
    // The walk is direct. A narrow river-cell on the way is forded rather than
    // treated as a wall; adding pathfinding around water is a later concern.
    p.x += dx * step;
    p.z += dz * step;
  }

  private settledDayTarget(p: Person, day: number, T: number): number {
    if (this.settledDayPlan?.day !== day) {
      const targets = new Map<string, number>();
      const households = new Map(this.civ.households.map((h) => [h.id, h] as const));
      const fields = new Map(this.civ.fields.map((f) => [f.id, f] as const));
      for (const q of this.people) {
        if (!q.alive || q.settledTick === null || q.homeCell === null) continue;
        let target: number | null = null;
        if (q.householdId !== null && ageYearsAt(q.birthTick, T) >= SETTLED_FIELD_AGE) {
          const household = households.get(q.householdId);
          if (household && household.fieldIds.length > 0) {
            target = this.nearestFieldTarget(q.homeCell, household.fieldIds, fields);
          }
        }
        if (target === null) target = this.settledStrollTarget(q);
        if (target !== null) targets.set(q.id, target);
      }
      this.settledDayPlan = { day, targets };
    }
    return this.settledDayPlan.targets.get(p.id) ?? p.homeCell!;
  }

  private nearestFieldTarget(homeCell: number, fieldIds: string[], fields: Map<string, CivicField>): number | null {
    const size = this.world.size;
    const hx = (homeCell % size) + 0.5;
    const hz = Math.floor(homeCell / size) + 0.5;
    let best: number | null = null;
    let bestScore = Infinity;
    for (const fieldId of fieldIds) {
      const field = fields.get(fieldId);
      if (!field) continue;
      const fx = (field.cell % size) + 0.5;
      const fz = Math.floor(field.cell / size) + 0.5;
      const score = (fx - hx) ** 2 + (fz - hz) ** 2;
      if (score < bestScore || (score === bestScore && (best === null || field.cell < best))) {
        bestScore = score;
        best = field.cell;
      }
    }
    return best;
  }

  private settledStrollTarget(p: Person): number | null {
    const cached = this.settledStrollTargets.get(p.id);
    if (cached !== undefined) return cached;
    const home = p.homeCell;
    if (home === null) return null;
    const size = this.world.size;
    const hx = (home % size) + 0.5;
    const hz = Math.floor(home / size) + 0.5;
    let target = home;
    for (let k = 0; k < 6; k += 1) {
      const angle = this.rng.unit('settled-stroll', 0, p.id, 'outing', k, 0, 'angle') * Math.PI * 2;
      const radius = 1.4 + this.rng.unit('settled-stroll', 0, p.id, 'outing', k, 1, 'radius') * 2.6;
      const nx = Math.floor(clamp(hx + Math.cos(angle) * radius, 0, size - 0.001));
      const nz = Math.floor(clamp(hz + Math.sin(angle) * radius, 0, size - 0.001));
      const idx = nz * size + nx;
      if (this.world.heights[idx] > this.world.waterLevel) {
        target = idx;
        break;
      }
    }
    this.settledStrollTargets.set(p.id, target);
    return target;
  }

  private pickWanderTarget(p: Person, T: number): number | null {
    const size = this.world.size;
    let best: number | null = null;
    let bestScore = -Infinity;
    for (let k = 0; k < 8; k++) {
      const angle = this.rng.unit('move', T, p.id, 'wander', k, 0, 'angle') * Math.PI * 2;
      const radius = 4 + this.rng.unit('move', T, p.id, 'wander', k, 1, 'radius') * 20;
      const nx = clamp(Math.round(p.x + Math.cos(angle) * radius), 0, size - 1);
      const nz = clamp(Math.round(p.z + Math.sin(angle) * radius), 0, size - 1);
      const idx = nz * size + nx;
      if (this.world.heights[idx] < this.world.waterLevel) continue;
      if (idx === this.cellIndex(p.x, p.z)) continue;
      const wd = this.world.waterDist[idx];
      const score =
        this.world.forageCap[idx] * 1.6 -
        wd * 0.09 +
        this.rng.unit('move', T, p.id, 'wander', k, 2, 'preference') * 4.5 -
        radius * 0.03;
      if (score > bestScore) {
        bestScore = score;
        best = idx;
      }
    }
    return best;
  }

  private act(p: Person, age: number, T: number): void {
    if (shouldForage(this, p, age)) this.tryForage(p, T);
    if (p.settledTick === null) this.trySettle(p, age, T);
    if (p.settledTick !== null && (huntHour(this, p, T) || fishHour(this, p, T))) return;
    const fieldWorkDone = civilizationHour(this, p, T);
    if (!fieldWorkDone) adaptationHour(this, p, T);
  }

  private tryForage(p: Person, T: number): void {
    const livelihood = this.civ.livelihood;
    // 能带多少是「基础 18 + 背篓 − 身上工具的重量」的派生值，不再写死 18。
    if (p.carryingFood >= foodRoom(livelihood, p.id)) return;
    const current = p.settledTick !== null && p.homeCell !== null ? p.homeCell : this.cellIndex(p.x, p.z);
    let cell = current;
    if (p.settledTick !== null) {
      let bestStock = this.world.forageStock[current] ?? 0;
      const cx = current % this.world.size;
      const cz = Math.floor(current / this.world.size);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nz < 0 || nx >= this.world.size || nz >= this.world.size) continue;
          const ni = nz * this.world.size + nx;
          if (this.world.heights[ni] < this.world.waterLevel) continue;
          if (this.world.forageStock[ni] > bestStock) {
            bestStock = this.world.forageStock[ni];
            cell = ni;
          }
        }
      }
    }
    if (this.world.forageStock[cell] < 1) return;
    const skillGrade = p.skills.F01?.grade ?? 0;
    const before = p.carryingFood;
    const res = resolveCheck(this.rng, {
      tick: T,
      actorId: p.id,
      actionId: 'ACT-FORAGE-WILD',
      attribute: p.attr[2],
      skillGrade,
      contextMod: this.world.forageCap[cell] >= 9 ? 1 : 0,
      dc: 10
    });
    if (!res.success) return;
    let take = 1 + this.rng.die('yield', T, p.id, 'ACT-FORAGE-WILD', 0, 0, 'quantity', 2);
    if (res.grade === 'critical_success') take += 1;
    const stick = getTool(livelihood, p.id, 'diggingStick');
    if (stick) take += 1;
    take = Math.min(take, Math.floor(this.world.forageStock[cell]));
    if (take <= 0) return;
    this.world.forageStock[cell] = Math.round((this.world.forageStock[cell] - take) * 100) / 100;
    // 采集照旧按「实际带走」递减地块存量；随身只装到负重上限，超出的部分不计入。
    p.carryingFood = Math.min(foodRoom(livelihood, p.id), before + take);
    if (stick) useTool(this, p.id, 'diggingStick', T);
    const entry = p.skills.F01;
    if (entry) {
      entry.xp += take;
      if (entry.xp >= 100 && entry.grade < 100) {
        entry.xp -= 100;
        entry.grade += 1;
      }
    }
  }

  private trySettle(p: Person, age: number, T: number): void {
    if (age < 16 || T < SETTLE_MIN_TICK || p.carryingFood < SETTLE_FOOD_NEED) return;
    if (T - p.lastSettleAttemptTick < 24) return;
    const cell = this.chooseHomeSite(p);
    if (cell === null) return;
    p.lastSettleAttemptTick = T;
    const res = resolveCheck(this.rng, {
      tick: T,
      actorId: p.id,
      actionId: 'ACT-SETTLE',
      attribute: p.attr[10],
      skillGrade: p.skills.F04?.grade ?? 0,
      contextMod: this.world.forageCap[cell] >= 8 ? 1 : 0,
      dc: 10
    });
    if (!res.success) return;
    p.homeCell = cell;
    p.settledTick = T;
    p.carryingFood = Math.max(0, p.carryingFood - 2);
    p.targetCell = null;
    p.x = (cell % this.world.size) + 0.5;
    p.z = Math.floor(cell / this.world.size) + 0.5;
    this.addHomeCount(p);
    p.history.push({ tick: T, kind: 'settled', text: '在近水处停下脚步，留下了一处固定的居所。' });
    if (this.claimEventCount < 18) {
      this.claimEventCount++;
      this.emit(T, 'claim', '有人留了下来', `${p.name} 在近水处拥有一处固定居所；还没有人宣布这是“聚落”。`, [p.id]);
    }
  }

  private addHomeCount(p: Person): void {
    if (p.alive && p.homeCell !== null) {
      this.homeCounts.set(p.homeCell, (this.homeCounts.get(p.homeCell) ?? 0) + 1);
    }
  }

  private removeHomeCount(p: Person): void {
    if (p.homeCell === null) return;
    const n = (this.homeCounts.get(p.homeCell) ?? 0) - 1;
    if (n > 0) this.homeCounts.set(p.homeCell, n);
    else this.homeCounts.delete(p.homeCell);
  }

  /**
   * A settler looks for a workable home site in walking reach instead of freezing exactly where
   * they stand. The best local sites win; once a few households sit together, their neighbourhood
   * becomes a stronger draw. This is how settlements grow from individual choices, without any
   * preset village id or group.
   */
  private chooseHomeSite(p: Person): number | null {
    const size = this.world.size;
    const cx = Math.floor(p.x);
    const cz = Math.floor(p.z);
    const kinCells = new Set<number>();
    const addKin = (q: Person | undefined) => {
      if (q && q.id !== p.id && q.alive && q.homeCell !== null) kinCells.add(q.homeCell);
    };
    for (const rel of p.relations) {
      if (rel.kind !== 'mother' && rel.kind !== 'father' && rel.kind !== 'child' && rel.kind !== 'partner') continue;
      addKin(this.byId.get(rel.otherId));
    }
    // Adult siblings share the same parents and are also close kin worth settling beside.
    for (const rel of p.relations) {
      if (rel.kind !== 'mother' && rel.kind !== 'father') continue;
      const parent = this.byId.get(rel.otherId);
      if (!parent) continue;
      for (const childRel of parent.relations) {
        if (childRel.kind === 'child') addKin(this.byId.get(childRel.otherId));
      }
    }
    let best = -1;
    let bestScore = -Infinity;
    for (let dz = -SETTLE_SITE_RADIUS; dz <= SETTLE_SITE_RADIUS; dz++) {
      for (let dx = -SETTLE_SITE_RADIUS; dx <= SETTLE_SITE_RADIUS; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > SETTLE_SITE_RADIUS * SETTLE_SITE_RADIUS) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        const idx = nz * size + nx;
        if (this.world.heights[idx] < this.world.waterLevel) continue;
        if (this.world.waterDist[idx] > 2 || this.world.forageCap[idx] <= 0) continue;
        let nearbyHomes = 0;
        for (let oz = -1; oz <= 1; oz++) {
          for (let ox = -1; ox <= 1; ox++) {
            const qx = nx + ox;
            const qz = nz + oz;
            if (qx < 0 || qz < 0 || qx >= size || qz >= size) continue;
            nearbyHomes += this.homeCounts.get(qz * size + qx) ?? 0;
          }
        }
        let kinNearby = 0;
        for (const kinCell of kinCells) {
          const kx = kinCell % size;
          const kz = Math.floor(kinCell / size);
          if (Math.max(Math.abs(nx - kx), Math.abs(nz - kz)) <= 3) kinNearby++;
        }
        const cf = this.climateAtCell(idx);
        const score =
          this.world.forageCap[idx] +
          Math.min(nearbyHomes, 12) * SETTLE_CROWD_PULL +
          Math.min(kinNearby, KIN_SITE_CAP) * KIN_SITE_PULL -
          Math.sqrt(d2) * 0.08 +
          4 * cf.cropSuitability;
        if (score > bestScore) {
          bestScore = score;
          best = idx;
        }
      }
    }
    return best >= 0 ? best : null;
  }

  private dawn(now: number): void {
    for (let i = 0; i < this.world.forageCap.length; i++) {
      const cap = this.world.forageCap[i];
      if (cap > 0) {
        const factors: ClimateFactors = this.climateAtCell(i);
        const regen = (cap * 0.08 + 0.05) * factors.vegetationRegenMultiplier;
        this.world.forageStock[i] = Math.min(cap, Math.round((this.world.forageStock[i] + regen) * 100) / 100);
      }
    }
    fishDawn(this);
    this.lifecycleDawn(now);
    this.refreshSettlements(now);
    civilizationDay(this, now);
    ensureOccupations(this, now);
  }

  /** 每逢黎明：婚配按周判定、受孕按月判定，到期妊娠当黎明生产。 */
  private lifecycleDawn(now: number): void {
    const ctx: LifecycleContext = {
      people: this.people,
      byId: this.byId,
      households: this.civ.households,
      rng: this.rng,
      tick: now,
      state: this.lifecycle,
      worldSize: this.world.size
    };
    const pairs = formPartnerships(ctx);
    for (const pair of pairs) {
      const a = this.byId.get(pair.aId);
      const b = this.byId.get(pair.bId);
      if (!a || !b) continue;
      this.emit(
        now,
        'partnership',
        '两人结为伴侣',
        `${a.name}（${a.id}）与${b.name}（${b.id}）结为伴侣，开始共同生活。`,
        [a.id, b.id],
        a.settlementId ?? undefined
      );
    }
    attemptConceptions(ctx);
    const births = deliverDueBirths(ctx);
    const delivered = new Map<string, { mother: Person; count: number }>();
    for (const birth of births) {
      this.addHomeCount(birth.child);
      const mother = this.byId.get(birth.motherId);
      const father = birth.fatherId ? this.byId.get(birth.fatherId) : undefined;
      if (mother) {
        const entry = delivered.get(mother.id) ?? { mother, count: 0 };
        entry.count += 1;
        delivered.set(mother.id, entry);
      }
      this.emit(
        now,
        'birth',
        `${birth.child.name} 出生`,
        `${birth.child.name}（${birth.child.id}）出生。母亲 ${mother?.name ?? birth.motherId}${father ? `，父亲 ${father.name}` : ''}。`,
        [birth.child.id, birth.motherId, ...(birth.fatherId ? [birth.fatherId] : [])],
        mother?.settlementId ?? undefined
      );
    }

    // 母婴死亡：难产风险在分娩后掷一次；幸存者可能留下产后不孕。
    for (const { mother, count } of delivered.values()) {
      if (!mother.alive) continue;
      const risk = maternalDeathRisk(mother, count, now);
      if (this.rng.unit('birth', now, mother.id, 'deliver', 0, 0, 'maternal') < risk) {
        this.kill(mother, now, '难产');
        continue;
      }
      const postpartumRisk = postpartumInfertilityChance(mother, count);
      if (this.rng.unit('birth', now, mother.id, 'deliver', 1, 0, 'postpartum') < postpartumRisk) {
        mother.infertility = { sinceTick: now, cause: '产后' };
      }
    }

    // 婴儿夭折：未满一周岁者每黎明掷一次，按多胎、照护缺失与低健康加成。
    for (const child of this.people) {
      if (!child.alive || ageYearsAt(child.birthTick, now) >= 1) continue;
      const risk = infantMortalityRisk(child, this.byId, now, this.civ.households);
      if (risk > 0 && this.rng.unit('childcare', now, child.id, 'survive', 0, 0, 'roll') < risk) {
        this.kill(child, now, '幼殇');
      }
    }
  }

  /** Settlement is a late, observational grouping of people who already have a fixed home. */
  private refreshSettlements(now: number): void {
    const size = this.world.size;
    const homes = new Map<number, Person[]>();
    for (const p of this.people) {
      if (!p.alive || p.settledTick === null || p.homeCell === null) continue;
      const list = homes.get(p.homeCell);
      if (list) list.push(p);
      else homes.set(p.homeCell, [p]);
    }
    const visited = new Set<number>();
    const clusters: Person[][] = [];
    for (const start of [...homes.keys()].sort((a, b) => a - b)) {
      if (visited.has(start)) continue;
      visited.add(start);
      const queue = [start];
      const members: Person[] = [];
      let qh = 0;
      while (qh < queue.length) {
        const cell = queue[qh++];
        members.push(...(homes.get(cell) ?? []));
        const cx = cell % size;
        const cz = Math.floor(cell / size);
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const nx = cx + dx;
            const nz = cz + dz;
            if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
            const ni = nz * size + nx;
            if (!visited.has(ni) && homes.has(ni)) {
              visited.add(ni);
              queue.push(ni);
            }
          }
        }
      }
      if (members.length >= SETTLEMENT_MIN_POP) clusters.push(members);
    }

    const hadActiveBefore = this.settlements.some((s) => s.active);
    const previous = new Map(this.settlements.map((s) => [s.id, s]));
    let emittedNewSettlement = false;
    const nextAll = this.settlements.map((s) => ({ ...s, active: false }));
    const used = new Set<string>();
    for (const members of clusters) {
      const votes = new Map<string, number>();
      for (const p of members) {
        if (p.settlementId && previous.has(p.settlementId)) {
          votes.set(p.settlementId, (votes.get(p.settlementId) ?? 0) + 1);
        }
      }
      let id =
        [...votes.entries()]
          .filter(([sid]) => !used.has(sid))
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
      if (!id) {
        this.settlementSeq++;
        id = `ST${String(this.settlementSeq).padStart(4, '0')}`;
      }
      used.add(id);
      const prev = previous.get(id);
      const existing = nextAll.find((s) => s.id === id);
      const sortedByFounder = [...members].sort(
        (a, b) => (a.settledTick ?? 0) - (b.settledTick ?? 0) || a.id.localeCompare(b.id)
      );
      const founder = sortedByFounder[0];
      const cx = members.reduce((s, p) => s + ((p.homeCell ?? 0) % size) + 0.5, 0) / members.length;
      const cz = members.reduce((s, p) => s + Math.floor((p.homeCell ?? 0) / size) + 0.5, 0) / members.length;
      const population = members.length;
      const stage = population >= 180 ? '大聚落' : population >= 45 ? '村落' : '初聚';
      const foundedTick = prev?.foundedTick ?? Math.min(...members.map((p) => p.settledTick ?? now));
      const record: Settlement = {
        id,
        name: prev?.name ?? `河湾聚落 · ${String(this.settlementSeq).padStart(2, '0')}`,
        x: Math.round(cx * 100) / 100,
        z: Math.round(cz * 100) / 100,
        population,
        foundedTick,
        founderId: prev?.founderId ?? founder.id,
        stage,
        active: true
      };
      if (existing) Object.assign(existing, record);
      else nextAll.push(record);
      const wasActive = prev?.active === true;
      for (const p of members) {
        const before = p.settlementId;
        p.settlementId = id;
        if (before !== id && (!prev || !wasActive)) {
          p.history.push({
            tick: now,
            kind: 'settlement',
            text: `${record.name} 开始被观测为一个聚落：${population} 个已在河畔安家的人。`
          });
        }
      }
      if (!prev || !wasActive) {
        this.emit(
          now,
          'settlement',
          !hadActiveBefore && !emittedNewSettlement ? '第一处聚落形成' : '聚落形成',
          `${record.name} 在河谷边成形：${population} 个人已经各自留下固定居所，才被观测为同一个聚落。`,
          [record.founderId],
          id
        );
        emittedNewSettlement = true;
      } else if (prev.stage !== stage) {
        this.emit(
          now,
          'settlement_stage',
          `${record.name} 成长为${stage}`,
          `已有 ${population} 人在这里定居。`,
          [record.founderId],
          id
        );
      }
    }
    for (const p of this.people) {
      if (!p.alive || p.settledTick === null) continue;
      const inCluster = clusters.some((c) => c.includes(p));
      if (!inCluster) p.settlementId = null;
    }
    this.settlements = nextAll;
  }

  emit(tick: number, kind: string, title: string, text: string, actorIds: string[], settlementId?: string): void {
    this.eventSeq++;
    this.events.push({
      id: `E${String(this.eventSeq).padStart(6, '0')}`,
      tick,
      kind,
      title,
      text,
      actorIds,
      ...(settlementId ? { settlementId } : {})
    });
    if (this.events.length > HISTORY_EVENT_CAP) this.events.splice(0, this.events.length - HISTORY_EVENT_CAP);
  }

  getStateHash(): string {
    const s = this.toSnapshot();
    delete (s as Partial<SimSnapshot>).revision;
    return createHash('sha256').update(JSON.stringify(s)).digest('hex');
  }

  getPersonById(id: string): Person | undefined {
    return this.byId.get(id);
  }

  getCivicSettlementDetail(settlementId: string): CivicSettlementDetail | null {
    return buildCivicSettlementDetail(this, settlementId);
  }

  getWorldProgress() {
    return this.getOverview().progress;
  }

  getHabitationView() {
    return buildHabitationView(this);
  }

  getCivilizationChronicle(query: CivilizationChronicleQuery = {}): WorldChronicle {
    return buildCivilizationChronicle(this, query);
  }

  getOverview(): Overview {
    if (this.overviewCache?.revision === this.revision) return this.overviewCache.value;
    let aliveCount = 0;
    let adults = 0;
    let children = 0;
    let settled = 0;
    let food = 0;
    let sat = 0;
    let coldDeaths = 0;
    let pregnancies = 0;
    let partneredAlive = 0;
    let maternalDeaths = 0;
    let infantDeaths = 0;
    let infertile = 0;
    const multipleBirthGroups = new Set<string>();
    const people = [] as Overview['people'];
    for (const p of this.people) {
      if (p.multipleBirth) multipleBirthGroups.add(p.multipleBirth.groupId);
      if (!p.alive) {
        if (p.deathCause === '受寒') coldDeaths++;
        if (p.deathCause === '难产') maternalDeaths++;
        if (p.deathCause === '幼殇') infantDeaths++;
        continue;
      }
      aliveCount++;
      if (p.pregnancy) pregnancies++;
      if (p.infertility) infertile++;
      if (p.relations.some((r) => r.kind === 'partner' && this.byId.get(r.otherId)?.alive)) partneredAlive++;
      const age = ageYearsAt(p.birthTick, this.tick);
      if (age >= 16) adults++;
      else children++;
      if (p.settledTick !== null) settled++;
      food += p.carryingFood;
      sat += p.satiety;
      const cell = this.cellIndex(p.x, p.z);
      people.push({
        id: p.id,
        name: p.name,
        sex: p.sex,
        age: Math.floor(age),
        x: Math.round(p.x * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        y: this.world.heights[cell],
        state: p.settledTick !== null ? 'settled' : 'wander',
        settlementId: p.settlementId,
        settledTick: p.settledTick
      });
    }
    let forage = 0;
    for (let i = 0; i < this.world.forageStock.length; i++) forage += this.world.forageStock[i];
    const activeSettlements = this.settlements.filter((s) => s.active);
    const civic = buildCivicOverview(this);
    const overview: Overview = {
      version: SIM_VERSION,
      seed: this.seed,
      tick: this.tick,
      revision: this.revision,
      weather: weatherOverview(this.world, this.weather),
      calendar: calendarAt(this.tick),
      stamp: formatTick(this.tick),
      stats: {
        population: aliveCount,
        adults,
        children,
        settled,
        settlements: activeSettlements.length,
        satietyAvg: aliveCount ? Math.round((sat / aliveCount) * 10) / 10 : 0,
        food,
        deaths: this.people.length - aliveCount,
        coldDeaths,
        forage: Math.round(forage),
        births: this.lifecycle.births,
        pregnancies,
        pairs: Math.floor(partneredAlive / 2),
        weddings: this.lifecycle.marriages,
        maternalDeaths,
        infantDeaths,
        multipleBirths: multipleBirthGroups.size,
        infertile
      },
      people,
      settlements: activeSettlements,
      events: this.events.slice(-26).reverse(),
      civic,
      progress: buildWorldProgress(this, civic),
      kinship: buildKinshipOverview({
        people: this.people,
        byId: this.byId,
        civic: this.civ,
        settlements: this.settlements,
        worldSize: this.world.size,
        tick: this.tick
      })
    };
    this.overviewCache = { revision: this.revision, value: overview };
    return overview;
  }

  getPersonDetail(id: string): PersonDetail | null {
    const p = this.byId.get(id);
    if (!p) return null;
    const now = this.tick;
    const age = ageYearsAt(p.birthTick, now);
    const attributes: AttributeView[] = ATTR_DEFS.map((d, i) => ({
      ...d,
      value: p.attr[i],
      modifier: Math.floor((p.attr[i] - 10) / 2)
    }));
    const emotions: EmotionView[] = EMOTION_LABELS.map((label, i) => {
      const q = p.emotion[i];
      return { label, q, display: (q / 100).toFixed(1) };
    });
    const skillMap = new Map(this.skillDefs.map((d) => [d.id, d]));
    const skills: SkillView[] = Object.entries(p.skills)
      .filter(([, v]) => v.grade > 0 || v.xp > 0)
      .map(([sid, v]) => ({
        id: sid,
        name: skillMap.get(sid)?.name ?? sid,
        domain: skillMap.get(sid)?.domain ?? '',
        grade: v.grade,
        xp: v.xp
      }))
      .sort((a, b) => b.grade - a.grade || a.id.localeCompare(b.id));
    const relations = buildRelationViews(p, this.byId);
    const timeline = [...p.history]
      .sort((a, b) => b.tick - a.tick)
      .map((h) => ({ ...h, timeLabel: formatTick(h.tick) }));
    const topTraits = ATTR_DEFS.map((d, i) => ({ label: d.label, value: p.attr[i] }))
      .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'zh'))
      .slice(0, 4)
      .map((x) => `${x.label} ${x.value}`);
    const homeCell = p.settledTick !== null && p.homeCell !== null ? p.homeCell : this.cellIndex(p.x, p.z);
    const hx = Math.floor(((homeCell % this.world.size) + 0.5) * 100) / 100;
    const hz = Math.floor((Math.floor(homeCell / this.world.size) + 0.5) * 100) / 100;
    const wd = this.world.waterDist[homeCell];
    const label = wd <= 1 ? '河畔' : wd <= 5 ? '河边台地' : wd <= 20 ? '丘陵缓坡' : '高地';
    const cellNow = this.cellIndex(p.x, p.z);
    const cf = this.climateAtCell(cellNow);
    const protection = this.outfitProtection(p);
    const outfitEntry = this.civ.adaptation.outfits[p.id];
    const climate: PersonDetail['climate'] = {
      ...cf,
      cell: cellNow,
      climateZone: cf.hasClimate && this.world.climateZones ? this.world.climateZones[cellNow] ?? null : null,
      protection,
      coldLossPerHour: coldLossPerHour(cf.coldIntensity, protection) * geneticModifiers(p.genome).coldLossMultiplier
    };
    return {
      id: p.id,
      name: p.name,
      sex: p.sex,
      sexLabel: p.sex === 'f' ? '女' : '男',
      ageYears: Math.round(age * 10) / 10,
      alive: p.alive,
      stateLabel: !p.alive ? '已故' : p.settledTick !== null ? '定居' : '迁徙采集',
      birthText: `约 ${Math.abs(p.birthTick) / TICKS_PER_YEAR < 0.1 ? '数月' : Math.round((p.birthTick / TICKS_PER_YEAR) * 10) / 10 + ' 年前'}出生`,
      appearedText: formatTick(0),
      settlementName: p.settlementId ? this.settlements.find((s) => s.id === p.settlementId)?.name ?? null : null,
      home: { x: hx, z: hz, label },
      satiety: Math.round(p.satiety * 10) / 10,
      thirst: Math.round(p.thirst * 10) / 10,
      health: Math.round(p.health * 10) / 10,
      carryingFood: p.carryingFood,
      householdId: p.householdId,
      bondId: p.bondId,
      occupation: occupationOf(this, p.id),
      attributes,
      emotions,
      skills,
      relations,
      timeline,
      topTraits,
      deathCause: p.deathCause,
      kin: buildPersonKinView(p, this.byId, this.getOverview().kinship),
      outfit: outfitEntry
        ? { item: outfitEntry.item, condition: outfitEntry.condition, protection }
        : null,
      climate,
      life: buildPersonLifeView(this, p),
      now: buildPersonNowView(this, p),
      afflictions: buildPersonAfflictionViews(p),
      tags: buildPersonTags(this, p),
      lifecycle: this.buildPersonLifecycleView(p),
      genetics: buildPersonGeneticsView(p, now)
    };
  }

  /** 只读的家与生育投影：现任伴侣、当前妊娠、孩子与父母。 */
  private buildPersonLifecycleView(p: Person): PersonLifecycleView {
    const now = this.tick;
    const partnerRel =
      p.relations.find((r) => r.kind === 'partner' && this.byId.get(r.otherId)?.alive) ??
      p.relations.find((r) => r.kind === 'partner');
    const partnerPerson = partnerRel ? this.byId.get(partnerRel.otherId) : undefined;
    const pairedTick = partnerRel?.sinceTick ?? null;
    const pregnancy = p.alive && p.pregnancy ? p.pregnancy : null;
    const otherParent = pregnancy ? this.byId.get(pregnancy.otherParentId) : undefined;
    const children = p.relations
      .filter((r) => r.kind === 'child')
      .map((r) => this.byId.get(r.otherId))
      .filter((child): child is Person => !!child)
      .sort((a, b) => a.birthTick - b.birthTick || a.id.localeCompare(b.id))
      .map((child) => ({
        id: child.id,
        name: child.name,
        sex: child.sex,
        alive: child.alive,
        birthTick: child.birthTick,
        birthLabel: child.birthTick < 0
          ? `开局前约 ${formatYearSpan(Math.abs(child.birthTick))}`
          : formatTick(child.birthTick),
        ageYears: Math.round(ageYearsAt(child.birthTick, now) * 10) / 10,
        ...(child.multipleBirth ? { multipleBirth: child.multipleBirth } : {})
      }));
    const parents = (['mother', 'father'] as const).flatMap((kind) => {
      const rel = p.relations.find((r) => r.kind === kind);
      const person = rel ? this.byId.get(rel.otherId) : undefined;
      return person ? [{ id: person.id, name: person.name, kind, alive: person.alive }] : [];
    });
    return {
      partner:
        partnerRel && partnerPerson
          ? {
              id: partnerPerson.id,
              name: partnerPerson.name,
              alive: partnerPerson.alive,
              pairedTick,
              pairedLabel: pairedTick !== null ? formatTick(pairedTick) : null
            }
          : null,
      pregnancy: pregnancy
        ? {
            conceivedTick: pregnancy.conceivedTick,
            dueTick: pregnancy.dueTick,
            conceivedLabel: formatTick(pregnancy.conceivedTick),
            dueLabel: formatTick(pregnancy.dueTick),
            remainingHours: Math.max(0, pregnancy.dueTick - now),
            otherParentId: pregnancy.otherParentId,
            otherParentName: otherParent?.name ?? pregnancy.otherParentId,
            ...(pregnancy.fetalCount && pregnancy.fetalCount > 1 ? { fetalCount: pregnancy.fetalCount } : {})
          }
        : null,
      children,
      parents,
      wedding: p.wedding
        ? {
            tick: p.wedding.tick,
            tickLabel: formatTick(p.wedding.tick),
            witnesses: p.wedding.witnesses,
            feastGrain: p.wedding.feastGrain,
            spouseId: p.wedding.spouseId,
            spouseName: this.byId.get(p.wedding.spouseId)?.name ?? p.wedding.spouseId
          }
        : null,
      infertility: p.infertility
        ? { sinceTick: p.infertility.sinceTick, sinceLabel: formatInfertilitySince(p.infertility.sinceTick), cause: p.infertility.cause }
        : null,
      caregiver:
        ageYearsAt(p.birthTick, now) < CARE_AGE_YEARS
          ? resolveCaregiver(p, this.byId, now, this.civ.households)
          : null,
      multipleBirth: p.multipleBirth ?? null
    };
  }
}
