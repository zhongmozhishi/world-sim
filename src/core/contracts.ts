/** Pure contracts shared by the deterministic core, the HTTP server and the browser UI. */
import type { ClimateFactors } from './climate.js';
import type { ToolKind } from './livelihood.js';
import type { WeatherOverview } from './weather.js';

export type Sex = 'f' | 'm';

export interface AttributeDef {
  key: string;
  label: string;
  group: '身体' | '心智' | '社会';
}

export const ATTR_DEFS: AttributeDef[] = [
  { key: 'STR', label: '力量', group: '身体' },
  { key: 'CON', label: '体质', group: '身体' },
  { key: 'DEX', label: '敏捷', group: '身体' },
  { key: 'END', label: '耐力', group: '身体' },
  { key: 'IMM', label: '免疫', group: '身体' },
  { key: 'FER', label: '生育力', group: '身体' },
  { key: 'APP', label: '外貌', group: '身体' },
  { key: 'SEN', label: '感官', group: '身体' },
  { key: 'INT', label: '智力', group: '心智' },
  { key: 'MEM', label: '记忆', group: '心智' },
  { key: 'WIS', label: '智慧', group: '心智' },
  { key: 'FOC', label: '专注', group: '心智' },
  { key: 'CRE', label: '创造', group: '心智' },
  { key: 'LRN', label: '学习', group: '心智' },
  { key: 'CHA', label: '魅力', group: '社会' },
  { key: 'ORAT', label: '口才', group: '社会' },
  { key: 'EMP', label: '共情', group: '社会' },
  { key: 'AGG', label: '好斗', group: '社会' },
  { key: 'RISK', label: '冒险', group: '社会' },
  { key: 'IND', label: '独立', group: '社会' },
  { key: 'SEL', label: '自控', group: '社会' },
  { key: 'REC', label: '韧性', group: '社会' },
  { key: 'NER', label: '神经质', group: '社会' },
  { key: 'OPN', label: '开放', group: '社会' }
];

export const EMOTION_LABELS = ['喜', '怒', '哀', '惧', '爱', '恶', '惊', '羞', '愧', '傲', '妒', '焦虑'] as const;

/** 群系索引即 world.biomes 的值；今年起高山上的雪峰是独立群系。 */
export const BIOME_LABELS = ['水域', '草甸', '林地', '灌丛', '岩地', '雪峰'] as const;
export type BiomeId = 0 | 1 | 2 | 3 | 4 | 5;
/** 只按年均温分的热量带；水量由 precipitationMm 单独给出。 */
export const CLIMATE_LABELS = ['水域', '高山冰雪带', '高寒草甸带', '冷温带', '暖温带', '亚热带'] as const;
export type ClimateId = 0 | 1 | 2 | 3 | 4 | 5;

export interface SkillDef {
  id: string;
  name: string;
  layer: string;
  domain: string;
  definition?: string;
  tech_count?: number;
}

export interface SkillEntry {
  grade: number;
  xp: number;
}

/** Stored relations use the first four; 'co-parent' is a read-time projection of shared children. */
export type RelationKind = 'mother' | 'father' | 'child' | 'partner' | 'co-parent';

export interface Relation {
  otherId: string;
  kind: RelationKind;
  intensity: number;
  /** 运行时才形成的伴侣关系记录形成时刻；开局已有关系或旧存档可缺省。 */
  sinceTick?: number;
}

export interface TimelineEntry {
  tick: number;
  kind: string;
  text: string;
}

/** 当前正在进行的妊娠。只由运行时规则写入；旧存档的自然人没有这个字段。 */
export interface PregnancyRecord {
  conceivedTick: number;
  /** 预产时刻；到此刻的下一次黎明，母亲若仍活着就生产。 */
  dueTick: number;
  /** 另一个亲本（运行时婚配的伴侣）的 id。 */
  otherParentId: string;
  /** 本次妊娠的胎儿数；单胎保持缺省，只有多胎才写入。 */
  fetalCount?: number;
}

export interface WeddingRecord {
  tick: number;
  /** 到场见证的家人与邻里人数。 */
  witnesses: number;
  /** 从户仓（或两人随身）凑出的喜粮份数。 */
  feastGrain: number;
  spouseId: string;
}

export interface InfertilityRecord {
  sinceTick: number;
  cause: '先天' | '产后';
}

export interface MultipleBirthRecord {
  groupId: string;
  count: number;
  index: number;
}

/** 仅存运行时才出现的人口序；旧存档缺省时由模拟从 people 反推。 */
export interface LifecycleState {
  nextPersonNumber: number;
  marriages: number;
  births: number;
}

export interface Person {
  id: string;
  name: string;
  /** Short personal name; the display `name` may add a parent byname. Optional for old v1/v2 saves. */
  givenName?: string;
  sex: Sex;
  birthTick: number;
  x: number;
  z: number;
  /** attributes_u8[24] — always present for every living person, light or detailed. */
  attr: number[];
  /** emotion_pack_u16[12] — 0..10000 fixed order; always present. */
  emotion: number[];
  emotionLastTick: number;
  skills: Record<string, SkillEntry>;
  relations: Relation[];
  alive: boolean;
  deathTick: number | null;
  deathCause: string | null;
  satiety: number;
  thirst: number;
  health: number;
  carryingFood: number;
  settledTick: number | null;
  homeCell: number | null;
  settlementId: string | null;
  /** 家户（户册）是文明志观察得到的最小粮仓单位；不是预设的氏族或部落。 */
  householdId: string | null;
  /** 仅因有据债劳而短暂失去自由；null 表示自由或尚未成年。 */
  bondId: string | null;
  targetCell: number | null;
  lastSettleAttemptTick: number;
  history: TimelineEntry[];
  /** 显式二倍体基因型：7 个位点 × 2 等位（0 参考 / 1 变异）。旧存档缺失时确定性补种。 */
  genome?: number[];
  /** 婚礼记录：一场仪式只写一次，此后不在史册里反复出现。 */
  wedding?: WeddingRecord | null;
  /** 不孕原因；有记录时不能受孕。旧存档缺省视为可受孕。 */
  infertility?: InfertilityRecord | null;
  /** 多胎出身标记；单胎没有这个字段。 */
  multipleBirth?: MultipleBirthRecord;
  /** 可选：只记规则已经造成的三类健康损耗；旧存档缺省。 */
  afflictions?: AfflictionRecord[];
  /** 可选：仅正在妊娠的活着的人有；旧存档缺省即 null。 */
  pregnancy?: PregnancyRecord | null;
}

export interface GlobalEvent {
  id: string;
  tick: number;
  kind: string;
  title: string;
  text: string;
  actorIds: string[];
  settlementId?: string;
}

export interface Settlement {
  id: string;
  name: string;
  x: number;
  z: number;
  population: number;
  foundedTick: number;
  founderId: string;
  stage: string;
  active: boolean;
}

export interface WorldData {
  size: number;
  chunkSize: number;
  waterLevel: number;
  seed: number;
  heights: number[];
  biomes: number[];
  waterDist: number[];
  forageCap: number[];
  /** 0.5.0 起可选：相对于水面（0 米）的整数海拔；1 个地形高度层 = 100 米。旧快照可没有。 */
  elevationMeters?: number[];
  /** 年均温 ℃，一位小数。静态年均诊断量，不是逐时天气。 */
  temperatureC?: number[];
  /** 年降水量 mm，80..3000。静态年均诊断量。 */
  precipitationMm?: number[];
  /** climateZones 的索引见 CLIMATE_LABELS。旧快照可没有。 */
  climateZones?: number[];
  /** 这个种子世界现有雪峰中最低的海拔（米）；没有雪时为 null。旧快照可没有。 */
  snowLineMeters?: number | null;
  /** Seed-derived main watersheds; optional so v0.2 snapshots remain readable. */
  basins?: Array<{
    id: number;
    outletCell: number;
    x: number;
    z: number;
    catchmentCells: number;
    lakeCells: number;
    channelCells: number;
  }>;
}

export interface PersonLite {
  id: string;
  name: string;
  sex: Sex;
  age: number;
  x: number;
  z: number;
  y: number;
  state: 'wander' | 'settled';
  settlementId: string | null;
  settledTick: number | null;
}

export interface CalendarView {
  year: number;
  month: number;
  day: number;
  hour: number;
}

export interface WorldStats {
  population: number;
  adults: number;
  children: number;
  settled: number;
  settlements: number;
  satietyAvg: number;
  food: number;
  deaths: number;
  /** Deaths whose cause was cold exposure; a subset of `deaths`, counted from the dead. */
  coldDeaths: number;
  forage: number;
  /** 从模拟开始后由妊娠规则实际出生的孩子数（不含初始人口）。 */
  births?: number;
  /** 当前活着且正在妊娠的人数。 */
  pregnancies?: number;
  /** 当前两人互认伴侣的对数。 */
  pairs?: number;
  /** 已举行的婚礼场次（等同 lifecycle.marriages）。 */
  weddings?: number;
  /** 因难产死亡的母亲数（从死者死因统计，是 deaths 的子集）。 */
  maternalDeaths?: number;
  /** 因幼年夭折死亡的孩子数（从死者死因统计，是 deaths 的子集）。 */
  infantDeaths?: number;
  /** 多胎分娩的组数（按 groupId 去重）。 */
  multipleBirths?: number;
  /** 当前明确记录为不孕的存活人数。 */
  infertile?: number;
}

export type CivicStageId = 'S0' | 'S1' | 'S2' | 'S3' | 'S4';

export interface CivicEvidence {
  key: string;
  label: string;
  met: boolean;
  detail: string;
  /** 该条件首次有据可查的时刻（由已经记下的账本/记录重放得到）。 */
  metTick?: number | null;
  /** 已核对时的具体时刻；旧档缺少足够记录时明确写“未记时刻”。 */
  timeLabel?: string;
}

export interface CivicStageReport {
  stage: CivicStageId;
  label: string;
  summary: string;
  evidence: CivicEvidence[];
}

/** 只读聚合。所有数字都由 civ.ts 的状态或账本推导，没有任何可点击的“升级”。 */
export interface CivicSummary {
  households: number;
  landholdingHouseholds: number;
  fields: number;
  sownFields: number;
  ripeFields: number;
  harvests: number;
  harvestedGrain: number;
  droughtFailures: number;
  surplusHouseholds: number;
  maxGranary: number;
  totalGranary: number;
  openDebts: number;
  repaidDebts: number;
  defaultedDebts: number;
  activeBonds: number;
  bondedPeople: number;
  freedBonds: number;
  authorities: number;
  publicGranary: number;
  ledgerLines: number;
}

export interface CivicLedgerView {
  id: string;
  tick: number;
  timeLabel: string;
  from: string;
  to: string;
  fromLabel: string;
  toLabel: string;
  amount: number;
  reason: string;
  reasonLabel: string;
  note: string | null;
}

export interface CivicAuthorityView {
  mediatorId: string;
  mediatorName: string;
  sinceTick: number;
  sinceLabel: string;
}

export interface CivicSettlementReport {
  id: string;
  name: string;
  population: number;
  stage: CivicStageReport;
  summary: CivicSummary;
  authority: CivicAuthorityView | null;
  publicGranary: number;
}

export type MaterialId = 'fiber' | 'wood' | 'stone' | 'clay';
export interface MaterialStock { fiber: number; wood: number; stone: number; clay: number; }
export type WorkKind = 'well' | 'canal' | 'reservoir';
/** 外衣种类：蓑衣（草纤维 4）与皮裘（兽皮 3）。 */
export type OutfitKind = 'raincoat' | 'furcoat';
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
  item: OutfitKind;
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
  outfits: Array<{ personId: string; name: string; item: OutfitKind; label: string; condition: number }>;
  works: AdaptationWork[];
  recentLedger: MaterialLedgerLine[];
}

export interface CivicOverview {
  stage: CivicStageReport;
  summary: CivicSummary;
  settlements: CivicSettlementReport[];
  recentLedger: CivicLedgerView[];
  adaptation: AdaptationOverview;
}

export interface WorldProgressSlice {
  stage: CivicStageId;
  label: string;
  settlements: number;
  population: number;
}

export interface WorldProgressGate {
  key: string;
  label: string;
  met: boolean;
  detail: string;
  metTick?: number | null;
  timeLabel?: string;
}

export interface WorldProgressNext {
  to: CivicStageId;
  label: string;
  gates: WorldProgressGate[];
  missing: number;
}

export interface WorldProgressMilestone {
  key: string;
  label: string;
  tick: number;
  timeLabel: string;
  detail: string;
  /** 这条里程碑能指回的主体；只写记录里确实出现过的 id。 */
  refs?: WorldRef[];
}

/** 观察台上可点回地图或档案的实体引用。坐标只在来源确实提供时出现。 */
export interface WorldRef {
  kind: 'person' | 'settlement' | 'household' | 'field';
  id: string;
  label: string;
  x?: number;
  z?: number;
  y?: number;
}

export interface WorldProgressRecent {
  windowTicks: number;
  elapsedTicks: number;
  harvests: number;
  harvestedGrain: number;
  sownCount: number;
  sownGrain: number;
  loans: number;
  loanedGrain: number;
  repayments: number;
  repaidGrain: number;
  defaults: number;
  titheCount: number;
  tithedGrain: number;
  rewardHours: number;
}

/**
 * A read-only snapshot derived from already-recorded civic state.
 * It is not a historical timeline and deliberately has no completion percentage or ETA.
 */
export interface WorldProgress {
  tick: number;
  revision: number;
  leader: CivicSettlementReport | null;
  distribution: WorldProgressSlice[];
  next: WorldProgressNext | null;
  milestones: WorldProgressMilestone[];
  recent: WorldProgressRecent;
}

// —— 《文明史》：只读的逐年全量编年 ——
export type ChronicleVolume = 'life' | 'settlement' | 'field' | 'exchange' | 'craft' | 'daily' | 'other';
export type ChronicleVolumeFilter = ChronicleVolume | 'all';
export type ChronicleRefKind = 'person' | 'settlement' | 'household' | 'field';

export interface ChronicleRef {
  kind: ChronicleRefKind;
  id: string;
  label: string;
  /** 概览格坐标；只有来源确实提供时才有。 */
  x?: number;
  z?: number;
}

export interface CivilizationChronicleEntry {
  id: string;
  tick: number;
  year: number;
  timeLabel: string;
  volume: ChronicleVolume;
  kind: string;
  title: string;
  text: string;
  certainty: 'recorded' | 'derived';
  sourceLabel: string;
  refs: ChronicleRef[];
}

export interface CivilizationChronicleQuery {
  year?: number;
  volume?: ChronicleVolumeFilter;
  q?: string;
  page?: number;
}

export interface ChroniclePageQuery {
  year: number;
  volume: ChronicleVolumeFilter;
  q: string;
  page: number;
  pageSize: number;
}

export interface ChronicleSummary {
  currentYear: number;
  timeLabel: string;
  stats: WorldStats;
  birthsThisYear: number;
  deathsThisYear: number;
  fields: number;
  activeSettlements: number;
  totalEntries: number;
  currentYearEntries: number;
}

export interface WorldChronicle {
  tick: number;
  revision: number;
  currentYear: number;
  query: ChroniclePageQuery;
  years: Array<{ year: number; label: string; total: number }>;
  volumes: Array<{ volume: ChronicleVolume; label: string; count: number }>;
  total: number;
  totalPages: number;
  entries: CivilizationChronicleEntry[];
  summary: ChronicleSummary;
  progress: WorldProgress;
}

export interface CivicHouseholdView {
  id: string;
  settlementId: string;
  headId: string;
  headName: string;
  members: number;
  granary: number;
  fields: number;
  foundedTick: number;
  foundedLabel: string;
}

export interface CivicDebtView {
  id: string;
  creditorHouseholdId: string;
  creditorName: string;
  debtorHouseholdId: string;
  debtorName: string;
  amount: number;
  issuedTick: number;
  dueTick: number;
  dueLabel: string;
  status: 'open' | 'repaid' | 'defaulted';
  statusLabel: string;
}

export interface CivicBondView {
  id: string;
  personId: string;
  personName: string;
  debtId: string;
  creditorHouseholdId: string;
  creditorName: string;
  remainingHours: number;
  rewardedHours: number;
  startedTick: number;
  startedLabel: string;
  endedTick: number | null;
  reason: string;
  active: boolean;
}

export interface CivicSettlementDetail extends CivicSettlementReport {
  households: CivicHouseholdView[];
  /** First page of this settlement's fields, ordered growing → ripe → stubble → untilled. */
  fields: CivicFieldView[];
  debts: CivicDebtView[];
  bonds: CivicBondView[];
  recentLedger: CivicLedgerView[];
}

export interface CivicFieldView {
  id: string;
  settlementId: string;
  householdId: string;
  householdName: string;
  cell: number;
  status: 'untilled' | 'growing' | 'ripe' | 'stubble';
  statusLabel: string;
  /**
   * Crop suitability (0..1) and drought-failure baseline (0..1) for this field's cell,
   * computed from the same `fieldClimate(climateAt(world, cell))` factors that drive
   * sowing and harvest. Worlds without climate data use the neutral fieldClimate defaults.
   */
  cropSuitability: number;
  droughtRisk: number;
}

/**
 * 「人居」是观察投影，不是模拟里的新状态：
 * 房屋位置由家户与成员住地确定性推出，家具和状态从已有家户、田块、适应物品读取。
 */
export type HabitationFurnitureKind = 'bedroll' | 'hearth' | 'grainJar' | 'materialRack' | 'raincoat';

export interface HabitationFurnitureView {
  kind: HabitationFurnitureKind;
  label: string;
  count: number;
  detail: string;
}

export interface HabitationResidentView {
  id: string;
  name: string;
  sex: Sex;
  sexLabel: string;
  age: number;
  isHead: boolean;
  /** 相对户主的关系（伴侣、子女、母亲、父亲、共育家长或同户）。 */
  relation: string;
}

export interface HabitationHouseView {
  /** 与 householdId 相同的稳定房屋 id（D + 家户数字）。 */
  id: string;
  householdId: string;
  settlementId: string;
  settlementName: string;
  headId: string;
  headName: string;
  /** 世界坐标（与 Overview.people 的 x/z 同一坐标轴）。 */
  x: number;
  z: number;
  /** 3×3 占地中心格的索引。 */
  anchorCell: number;
  /** 占地内所有格索引（最多 9 格；遇水、田块或他户房屋会减少）。 */
  cells: number[];
  groundY: number;
  granary: number;
  fieldCount: number;
  residents: HabitationResidentView[];
  furniture: HabitationFurnitureView[];
}

export interface HabitationFieldView extends CivicFieldView {
  x: number;
  z: number;
  /** 田块所在格的可见分层高度（与地形方块顶面一致）。 */
  y: number;
  /** 从最近一次的相似气候规则读出，仅供悬停解释，不另加天气倍率。 */
  cropThermal: number;
  cropMoisture: number;
}

export interface HabitationStats {
  households: number;
  housedHouseholds: number;
  unhousedHouseholds: number;
  residents: number;
  fields: number;
  untilled: number;
  growing: number;
  ripe: number;
  stubble: number;
}

export interface HabitationView {
  tick: number;
  revision: number;
  houses: HabitationHouseView[];
  fields: HabitationFieldView[];
  stats: HabitationStats;
}

export interface Overview {
  version: string;
  seed: number;
  tick: number;
  revision: number;
  weather: WeatherOverview;
  calendar: CalendarView;
  stamp: string;
  stats: WorldStats;
  people: PersonLite[];
  settlements: Settlement[];
  events: GlobalEvent[];
  civic: CivicOverview;
  kinship?: KinshipOverview;
  progress: WorldProgress;
}

export interface AttributeView extends AttributeDef {
  value: number;
  modifier: number;
}

export interface EmotionView {
  label: string;
  q: number;
  display: string;
}

export interface SkillView {
  id: string;
  name: string;
  domain: string;
  grade: number;
  xp: number;
}

export interface RelationView {
  otherId: string;
  otherName: string;
  kind: RelationKind;
  label: string;
  intensity: number;
  otherAlive: boolean;
  /** Number of recorded children this person shares with the related person. */
  sharedChildren?: number;
}

export interface KinCommunityView {
  id: string;
  settlementId: string;
  settlementName: string;
  stem: string;
  displayName: string;
  generations: number;
  adults: number;
  households: number;
  minors: number;
  fedMinors: number;
  recentFeedings: number;
  firstFedTick: number | null;
  evidence: string[];
}

/** Read-only observation of matrilineal, co-resident kin groups. Not a stage or preassigned clan id. */
export interface KinshipOverview {
  maternalRoots: number;
  coResidentParentChildLinks: number;
  communities: KinCommunityView[];
}

export interface PersonKinView {
  rootId: string;
  rootName: string;
  rootGivenName: string;
  generation: number;
  communityId: string | null;
}

/** 当前格的环境投影，只读。旧世界 hasClimate=false（界面显示旧版地形无气候数据）。 */
export type PersonClimateView = ClimateFactors & {
  cell: number;
  climateZone: number | null;
  protection: number;
  coldLossPerHour: number;
};

export type AfflictionKind = 'cold' | 'hunger' | 'thirst' | 'neglect';

export interface AfflictionRecord {
  id: string;
  kind: AfflictionKind;
  startedTick: number;
  lastDamagedTick: number;
  endedTick: number | null;
  hours: number;
  totalLoss: number;
  minHealth: number;
}

export interface AfflictionView extends AfflictionRecord {
  label: string;
  status: 'active' | 'ended';
  statusLabel: string;
  severity: 'mild' | 'moderate' | 'severe';
  severityLabel: string;
  startedLabel: string;
  lastDamagedLabel: string;
  endedLabel: string | null;
}

export interface PersonTagView {
  id: string;
  label: string;
  category: 'condition' | 'household' | 'aptitude';
  detail: string;
}

export interface PersonNowHousehold {
  id: string;
  settlementName: string | null;
  headId: string;
  headName: string;
  isHead: boolean;
  memberCount: number;
  granary: number;
  materials: LifeMaterialLine[];
  fieldCount: number;
  fields: Array<{ id: string; cell: number; statusLabel: string; grainProduced: number }>;
}

export interface PersonNowView {
  tick: number;
  timeLabel: string;
  alive: boolean;
  stateLabel: string;
  settled: boolean;
  cell: number;
  x: number;
  z: number;
  biome: string | null;
  elevationMeters: number | null;
  annualTemperatureC: number | null;
  annualPrecipitationMm: number | null;
  climate: {
    temperatureC: number | null;
    precipitationMm: number | null;
    thirstMultiplier: number;
    foodMultiplier: number;
    coldIntensity: number;
    protection: number;
    coldLossPerHour: number;
  } | null;
  home: { x: number; z: number; label: string } | null;
  householdId: string | null;
  householdName: string | null;
  isHead: boolean;
  bondId: string | null;
  carryingFood: number;
  /** 当前主业（只读投影）；旧版快照或还没有分工的人为 null/缺省。 */
  occupation?: { job: 'farmer' | 'forager' | 'hunter' | 'artisan' | 'fisher' | 'laborer'; label: string; sinceTick: number } | null;
  outfit: { item: OutfitKind; label: string; condition: number; protection: number } | null;
  personal: {
    carryingFood: number;
    outfit: { item: OutfitKind; label: string; condition: number; protection: number } | null;
  };
  /** 随身负重（只读派生：干粮 + 工具重量 / 容量）；旧快照可能缺省。 */
  carry?: { food: number; foodRoom: number; toolWeight: number; capacity: number; load: number };
  /** 随身工具（只列耐久 > 0 的）；旧快照可能缺省。 */
  tools?: { kind: ToolKind; label: string; durability: number; maxDurability: number; weight: number }[];
  vitals: { satiety: number; thirst: number; health: number } | null;
  hourly: { hungerLoss: number; thirstLoss: number; coldLoss: number };
  critical: { hungry: boolean; thirsty: boolean; cold: boolean };
  household: PersonNowHousehold | null;
  activeAfflictions: AfflictionView[];
  tags: PersonTagView[];
}

export interface PersonDetail {
  id: string;
  name: string;
  sex: Sex;
  sexLabel: string;
  ageYears: number;
  alive: boolean;
  stateLabel: string;
  birthText: string;
  appearedText: string;
  settlementName: string | null;
  home: { x: number; z: number; label: string } | null;
  satiety: number;
  thirst: number;
  health: number;
  carryingFood: number;
  householdId: string | null;
  bondId: string | null;
  /** 当前主业（只读投影）；旧版捕获或还没有分工的人为 null/缺省。 */
  occupation?: { job: 'farmer' | 'forager' | 'hunter' | 'artisan' | 'fisher' | 'laborer'; label: string; sinceTick: number } | null;
  attributes: AttributeView[];
  emotions: EmotionView[];
  skills: SkillView[];
  relations: RelationView[];
  timeline: Array<TimelineEntry & { timeLabel: string }>;
  topTraits: string[];
  deathCause: string | null;
  /** Optional so old API captures remain structurally compatible. */
  kin?: PersonKinView;
  outfit: { item: OutfitKind; condition: number; protection: number } | null;
  climate: PersonClimateView | null;
  /** Read-only biography assembled from records already held by the simulation. Optional for old captures. */
  life?: PersonLifeView;
  /** 只读的「此刻」投影；旧 API 捕获可能没有。 */
  now?: PersonNowView;
  afflictions?: AfflictionView[];
  tags?: PersonTagView[];
  /** 家与生育的只读投影；旧 API 捕获或旧存档可能没有。 */
  lifecycle?: PersonLifecycleView;
  /** 第五阶段的显式基因与生育能力读模型；旧 API 捕获可能没有。 */
  genetics?: PersonGeneticsView;
}

export interface PersonLifecycleView {
  /** 现任伴侣（运行时婚配或开局已有）；没有则 null。 */
  partner: {
    id: string;
    name: string;
    alive: boolean;
    pairedTick: number | null;
    pairedLabel: string | null;
  } | null;
  /** 本人当前妊娠；没有则 null。 */
  pregnancy: {
    conceivedTick: number;
    dueTick: number;
    conceivedLabel: string;
    dueLabel: string;
    remainingHours: number;
    otherParentId: string;
    otherParentName: string;
    fetalCount?: number;
  } | null;
  /** 与本人有 parent→child 关系的孩子，出生序由 birthTick/id 排。 */
  children: Array<{
    id: string;
    name: string;
    sex: Sex;
    alive: boolean;
    birthTick: number;
    birthLabel: string;
    ageYears: number;
    multipleBirth?: MultipleBirthRecord;
  }>;
  /** 本人是被谁所生；初始人口按同一套既有关系读，运行时新人也有。 */
  parents: Array<{ id: string; name: string; kind: 'mother' | 'father'; alive: boolean }>;
  /** 婚礼记录；旧快照或未举行时缺省。 */
  wedding?: {
    tick: number;
    tickLabel: string;
    witnesses: number;
    feastGrain: number;
    spouseId: string;
    spouseName: string;
  } | null;
  /** 不孕记录；旧快照或可受孕时缺省。 */
  infertility?: { sinceTick: number; sinceLabel: string; cause: '先天' | '产后' } | null;
  /** 未成年人的照护人；找不到或成年后为 null。 */
  caregiver?: { id: string; name: string; relation: string; alive: boolean } | null;
  /** 本人出身的多胎标记；单胎没有。 */
  multipleBirth?: MultipleBirthRecord | null;
}

export interface GeneticLocusView {
  key: string;
  label: string;
  kind: 'condition' | 'trait';
  genotypeLabel: string;
  status: 'reference' | 'carrier' | 'affected' | 'minor' | 'strong' | 'max';
  statusLabel: string;
  description: string;
}

export interface PersonGeneticsView {
  tick: number;
  loci: GeneticLocusView[];
  conditions: Array<{ key: string; label: string; kind: 'affected' | 'carrier' }>;
  traits: Array<{ key: string; label: string; copies: number; description: string }>;
  modifiers: {
    coldLossMultiplier: number;
    foodLossMultiplier: number;
    thirstLossMultiplier: number;
    recoveryMultiplier: number;
    conceptionMultiplier: number;
    multipleBirthBonus: number;
  };
  infertility: { cause: '先天' | '产后'; sinceTick: number; sinceLabel: string } | null;
}

export type LifeChronicleSource =
  | 'history'
  | 'household'
  | 'field'
  | 'debt'
  | 'bond'
  | 'outfit'
  | 'event'
  | 'affliction'
  | 'partner';

export interface LifeChronicleEntry {
  id: string;
  tick: number;
  timeLabel: string;
  kind: string;
  title: string;
  text: string;
  source: LifeChronicleSource;
  /** 'recorded' quotes a stored life event; 'derived' was joined from another ledger. */
  certainty: 'recorded' | 'derived';
}

export interface LifeLineageNode {
  id: string;
  name: string;
  sex: Sex;
  alive: boolean;
  birthTick: number;
  deathTick: number | null;
  deathCause: string | null;
  ageYears: number;
  generation: number;
  relation: string;
  focus: boolean;
}

export interface LifeLineageEdge {
  from: string;
  to: string;
  kind: 'parent' | 'partner';
}

export interface LifeLineageView {
  focusId: string;
  nodes: LifeLineageNode[];
  edges: LifeLineageEdge[];
}

export interface LifeOutfitView {
  item: OutfitKind;
  label: string;
  condition: number;
  protection: number;
  madeTick: number;
  madeBy: string;
  madeByName: string;
}

export interface LifeFieldHolding {
  id: string;
  cell: number;
  status: 'untilled' | 'growing' | 'ripe' | 'stubble';
  statusLabel: string;
  sowings: number;
  harvests: number;
  grainProduced: number;
  lastSownTick: number | null;
  lastHarvestTick: number | null;
  sowedByName: string | null;
  harvestedByName: string | null;
}

export interface LifeMaterialLine {
  id: MaterialId;
  label: string;
  amount: number;
}

export interface LifeHouseholdView {
  id: string;
  settlementId: string;
  settlementName: string;
  headId: string;
  headName: string;
  isHead: boolean;
  foundedTick: number;
  foundedLabel: string;
  granary: number;
  memberCount: number;
  members: Array<{ id: string; name: string; isHead: boolean; alive: boolean }>;
  materials: LifeMaterialLine[];
  fields: LifeFieldHolding[];
  totalFieldGrain: number;
}

export interface LifeDebtView {
  id: string;
  direction: 'owe' | 'lent';
  counterpartyHouseholdId: string;
  counterpartyName: string;
  amount: number;
  issuedTick: number;
  dueTick: number;
  issuedLabel: string;
  dueLabel: string;
  status: 'open' | 'repaid' | 'defaulted';
  statusLabel: string;
  settledTick: number | null;
}

export interface LifeBondView {
  id: string;
  debtId: string;
  creditorHouseholdId: string;
  creditorName: string;
  remainingHours: number;
  rewardedHours: number;
  startedTick: number;
  endedTick: number | null;
  reason: string;
  active: boolean;
  startedLabel: string;
  endedLabel: string | null;
}

export interface LifeMealsView {
  count: number;
  grain: number;
  firstTick: number | null;
  lastTick: number | null;
}

export interface LifeBelongingsView {
  personal: {
    carryingFood: number;
    outfit: LifeOutfitView | null;
  };
  household: LifeHouseholdView | null;
  meals: LifeMealsView;
  debts: LifeDebtView[];
  bonds: LifeBondView[];
}

export interface PersonLifeView {
  asOfTick: number;
  chronicle: LifeChronicleEntry[];
  lineage: LifeLineageView;
  belongings: LifeBelongingsView;
}

export interface StepRequest {
  ticks?: number;
}

export interface ResetRequest {
  seed?: number;
}
