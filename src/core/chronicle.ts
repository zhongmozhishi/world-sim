/**
 * 《文明史》的只读编年索引。
 *
 * 这里不产生新事实：每条都来自已经存在的人物史册、聚落、账本、田册或工事记录。
 * `sim.events` 只保留最近 800 条，不能拿来做全史底稿。旧档缺少新字段时宁可少记，
 * 也不把当前状态倒填成过去的时刻。
 */
import { createHash } from 'node:crypto';
import type {
  ChronicleRef,
  ChronicleVolume,
  ChronicleVolumeFilter,
  CivilizationChronicleEntry,
  CivilizationChronicleQuery,
  Person,
  WorldChronicle
} from './contracts.js';
import { formatTick, TICKS_PER_YEAR } from './calendar.js';
import { buildHabitationView } from './habitation.js';
import type { WorldSimulation } from './simulation.js';

export const CHRONICLE_PAGE_SIZE = 60;
export const CHRONICLE_VOLUMES: ReadonlyArray<{ id: ChronicleVolume; label: string }> = [
  { id: 'life', label: '生老' },
  { id: 'settlement', label: '聚落' },
  { id: 'field', label: '田事' },
  { id: 'exchange', label: '公廪与债役' },
  { id: 'craft', label: '百工与生计' },
  { id: 'daily', label: '日用' },
  { id: 'other', label: '其他记录' }
];
const VOLUME_IDS = new Set<ChronicleVolume>(CHRONICLE_VOLUMES.map((v) => v.id));
const VOLUME_LABEL = Object.fromEntries(CHRONICLE_VOLUMES.map((v) => [v.id, v.label])) as Record<ChronicleVolume, string>;

const LEDGER_TITLE: Record<string, string> = {
  initial: '开局存粮',
  loan: '借出粮食',
  repay: '偿还借粮',
  harvest: '收成入仓',
  tithe: '公仓征收',
  reward: '债劳折粮',
  seed: '播种耗粮',
  consumption: '吃粮'
};
const WORK_LABEL: Record<string, string> = { well: '水井', canal: '水渠', reservoir: '蓄水池' };
const MATERIAL_LABEL: Record<string, string> = { fiber: '草纤维', wood: '木料', stone: '石料', clay: '黏土' };
const MATERIAL_LEDGER_TITLE: Record<string, string> = {
  gather: '采集材料', deposit: '投入材料', consume: '耗用材料', craft: '制作外衣'
};
const LIVELIHOOD_TITLE: Record<string, string> = {
  job: '择业去向', hunt: '狩猎所得', fish: '捕鱼所得', craft: '制作工具',
  broken: '工具损坏', trade: '以物易物', learn: '学会手艺'
};

export interface ChronicleIndex {
  entries: CivilizationChronicleEntry[];
  byYear: Map<number, CivilizationChronicleEntry[]>;
}

function stableId(prefix: string, raw: string): string {
  return `${prefix}:${createHash('sha1').update(raw).digest('hex').slice(0, 16)}`;
}

function yearOf(tick: number): number {
  return Math.floor(tick / TICKS_PER_YEAR) + 1;
}

/**
 * 从现存快照构造全史索引。id 仅由记录本身生成，同一 revision 重建结果相同。
 * 重复的双方共书、父母为孩子出生共写的历史只保留一个事实。
 */
export function buildChronicleIndex(sim: WorldSimulation): ChronicleIndex {
  const people = sim.people;
  const personById = new Map(people.map((p) => [p.id, p]));
  const nameCounts = new Map<string, number>();
  for (const p of people) nameCounts.set(p.name, (nameCounts.get(p.name) ?? 0) + 1);
  const settlementById = new Map(sim.settlements.map((s) => [s.id, s]));
  const householdById = new Map(sim.civ.households.map((h) => [h.id, h]));
  const fieldById = new Map(sim.civ.fields.map((f) => [f.id, f]));
  const habitation = buildHabitationView(sim);
  const houseById = new Map(habitation.houses.map((h) => [h.id, h]));
  const habitationFieldById = new Map(habitation.fields.map((f) => [f.id, f]));

  function personLabel(p: Person): string {
    return (nameCounts.get(p.name) ?? 0) > 1 ? `${p.name} · ${p.id}` : p.name;
  }
  function personRef(id: string): ChronicleRef | null {
    const p = personById.get(id);
    if (!p) return null;
    const ref: ChronicleRef = { kind: 'person', id: p.id, label: personLabel(p) };
    if (Number.isFinite(p.x) && Number.isFinite(p.z)) { ref.x = p.x; ref.z = p.z; }
    return ref;
  }
  function settlementRef(id: string): ChronicleRef | null {
    const s = settlementById.get(id);
    if (!s) return null;
    return { kind: 'settlement', id: s.id, label: s.name, x: s.x, z: s.z };
  }
  function householdRef(id: string): ChronicleRef | null {
    const h = householdById.get(id);
    if (!h) return null;
    const house = houseById.get(`D${id.replace(/^H/, '')}`);
    const ref: ChronicleRef = { kind: 'household', id: h.id, label: `${h.id}户` };
    if (house) { ref.x = house.x; ref.z = house.z; }
    return ref;
  }
  function fieldRef(id: string): ChronicleRef | null {
    const f = fieldById.get(id);
    if (!f) return null;
    const view = habitationFieldById.get(id);
    const ref: ChronicleRef = { kind: 'field', id: f.id, label: f.id };
    if (view) { ref.x = view.x; ref.z = view.z; }
    return ref;
  }
  /** 从一段已经写好的文字里找回真正存在的实体 id；找不到的 id 不硬造引用。 */
  function refsFromText(text: string): ChronicleRef[] {
    const found: ChronicleRef[] = [];
    const seen = new Set<string>();
    const re = /\b(?:P\d{4,}|ST\d{4,}|H\d{4,}|F\d{4,})\b/g;
    for (const id of text.match(re) ?? []) {
      const ref = id.startsWith('P') ? personRef(id)
        : id.startsWith('ST') ? settlementRef(id)
          : id.startsWith('H') ? householdRef(id) : fieldRef(id);
      if (!ref) continue;
      const key = `${ref.kind}:${ref.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(ref);
    }
    return found;
  }
  function ledgerSideLabel(raw: string): string {
    const household = householdById.get(raw);
    if (household) {
      const head = personById.get(household.headId);
      return head ? `${household.id}（${head.name}户）` : `${household.id}户`;
    }
    if (raw === 'sink:consumption') return '口粮消耗';
    if (raw === 'source:labour') return '劳力';
    const field = /^(?:source:field\s+|field:)(F\d+)$/.exec(raw);
    if (field) return `${field[1]} 田块`;
    const person = /^personal:(P\d+)$/.exec(raw);
    if (person) return personRef(person[1])?.label ? `${personRef(person[1])!.label}（${person[1]}）` : person[1];
    const publicStore = /^public:(ST\d+)$/.exec(raw);
    if (publicStore) return `${settlementById.get(publicStore[1])?.name ?? publicStore[1]} 公仓`;
    return raw;
  }

  const entries: CivilizationChronicleEntry[] = [];
  type EntryInput = Pick<CivilizationChronicleEntry, 'id' | 'tick' | 'volume' | 'kind' | 'title' | 'text' | 'certainty' | 'sourceLabel'> & {
    refs?: Array<ChronicleRef | null>;
  };
  function push(entry: EntryInput): void {
    if (!Number.isFinite(entry.tick) || entry.tick < 0) return;
    const tick = Math.floor(entry.tick);
    const refs: ChronicleRef[] = [];
    const seen = new Set<string>();
    for (const candidate of entry.refs ?? []) {
      if (!candidate) continue;
      const key = `${candidate.kind}:${candidate.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      refs.push(candidate);
    }
    entries.push({ ...entry, tick, year: yearOf(tick), timeLabel: formatTick(tick), refs });
  }

  // ── 人物史册 → 编年 ──
  // 同一聚落的成立被抄进每位目睹者的史册；按史册正文里点名的聚落归并，不能按人物此刻的住址归。
  const settlersBySettlement = new Map<string, Array<{ p: Person; tick: number; text: string }>>();
  const seenPartnership = new Set<string>();
  const seenPregnancy = new Set<string>();
  for (const p of people) {
    const history = Array.isArray(p.history) ? p.history : [];
    history.forEach((h, index) => {
      if (h.kind === 'observed') return;
      const tick = Math.floor(h.tick);
      if (!Number.isFinite(tick) || tick < 0) return;
      if (h.kind === 'birth') return; // 下面由孩子本人的 birthTick 生成一条，不取父母史册里的同一胎。
      if (h.kind === 'settled') {
        push({
          id: `settled:${p.id}:${tick}:${index}`, tick, volume: 'settlement', kind: 'settled',
          title: '安家落户', text: `${personLabel(p)}：${h.text}`, certainty: 'recorded', sourceLabel: '人物史册',
          refs: [personRef(p.id), p.settlementId ? settlementRef(p.settlementId) : null]
        });
        return;
      }
      if (h.kind === 'settlement') {
        const item = { p, tick, text: h.text };
        const mentioned = sim.settlements.find((s) => h.text.startsWith(`${s.name} `));
        if (mentioned) {
          const list = settlersBySettlement.get(mentioned.id) ?? [];
          list.push(item);
          settlersBySettlement.set(mentioned.id, list);
        } else {
          push({
            id: `settlement-note:${p.id}:${tick}:${index}`, tick, volume: 'settlement', kind: 'settlement',
            title: '聚落见闻', text: `${personLabel(p)}：${h.text}`, certainty: 'recorded', sourceLabel: '人物史册',
            refs: [personRef(p.id)]
          });
        }
        return;
      }
      if (h.kind === 'civic_authority' || h.kind === 'civic_bond' || h.kind === 'civic_released') return;

      if (h.kind === 'partnership') {
        // 事实键取两人 id 排序后的组合，而不是相信两边抄本是否一字不差。
        const partners = p.relations
          .filter((r) => r.kind === 'partner' && r.sinceTick === tick)
          .map((r) => r.otherId).sort();
        const factKey = partners.length ? partners.join('|') : `history:${p.id}:${tick}:${index}`;
        if (seenPartnership.has(factKey)) return;
        seenPartnership.add(factKey);
        push({
          id: stableId('partnership', factKey), tick, volume: 'life', kind: h.kind,
          title: '结为伴侣', text: h.text, certainty: 'recorded', sourceLabel: '人物史册',
          refs: [personRef(p.id), ...partners.map(personRef), ...refsFromText(h.text)]
        });
        return;
      }
      if (h.kind === 'pregnancy') {
        const factKey = `${tick}:${h.text}`;
        if (seenPregnancy.has(factKey)) return;
        seenPregnancy.add(factKey);
        push({
          id: stableId('pregnancy', factKey), tick, volume: 'life', kind: h.kind,
          title: '有孕', text: h.text, certainty: 'recorded', sourceLabel: '人物史册',
          refs: [personRef(p.id), ...refsFromText(h.text)]
        });
        return;
      }
      if (h.kind === 'death') {
        push({
          id: `death:${p.id}:${tick}:${index}`, tick, volume: 'life', kind: 'death',
          title: '离世', text: h.text, certainty: 'recorded', sourceLabel: '人物史册',
          refs: [personRef(p.id), ...refsFromText(h.text)]
        });
        return;
      }
      if (h.kind === 'civic_harvest_failed') {
        push({
          id: `harvest-failed:${p.id}:${tick}:${index}`, tick, volume: 'field', kind: 'civic_harvest_failed',
          title: '一季失收', text: `${p.name}：${h.text}`, certainty: 'recorded', sourceLabel: '人物史册',
          refs: [personRef(p.id), ...refsFromText(h.text)]
        });
        return;
      }
      // 以后新增的人物史册类型也不能静默丢掉；未知类型落 other，保留原始 kind 和原文。
      push({
        id: `history:${p.id}:${tick}:${index}:${h.kind}`, tick, volume: 'other', kind: h.kind,
        title: '其他纪事', text: `${personLabel(p)}：${h.text}`, certainty: 'recorded', sourceLabel: '人物史册',
        refs: [personRef(p.id), ...refsFromText(h.text)]
      });
    });

    // 出生：只取本人的 birthTick 和本人史册；父母史册里“孩子出生”的抄本不重复入史。
    if (p.birthTick >= 0) {
      const birthText = history.find((h) => h.kind === 'birth')?.text ?? `${p.name}出生于${formatTick(p.birthTick)}。`;
      const parents = p.relations
        .filter((r) => r.kind === 'mother' || r.kind === 'father')
        .map((r) => personRef(r.otherId));
      push({
        id: `birth:${p.id}:${p.birthTick}`, tick: p.birthTick, volume: 'life', kind: 'birth',
        title: '新生儿', text: birthText, certainty: 'recorded', sourceLabel: '人物史册',
        refs: [personRef(p.id), ...parents]
      });
    }

    // 婚礼只写一次：用两位当事人的 id 排序作事实键，兼容旧档缺 wedding 字段。
    if (p.wedding && Number.isFinite(p.wedding.tick)) {
      const pair = [p.id, p.wedding.spouseId].sort().join('|');
      const id = stableId('wedding', pair);
      if (!entries.some((e) => e.id === id)) {
        const spouse = personById.get(p.wedding.spouseId);
        const text = `${personLabel(p)} 与 ${spouse ? personLabel(spouse) : p.wedding.spouseId} 举行婚礼；`
          + `${p.wedding.witnesses} 位亲友见证，凑出 ${p.wedding.feastGrain} 份喜粮。`;
        push({
          id, tick: p.wedding.tick, volume: 'life', kind: 'wedding', title: '举行婚礼', text,
          certainty: 'derived', sourceLabel: '婚礼簿',
          refs: [personRef(p.id), spouse ? personRef(spouse.id) : personRef(p.wedding.spouseId)]
        });
      }
    }
  }

  // ── 聚落：成立时刻取 foundedTick；人物史册里的逐人定居抄本并入同一聚落条目 ──
  for (const settlement of sim.settlements) {
    const founder = personRef(settlement.founderId);
    const founderName = founder?.label ?? settlement.founderId;
    const settlers = [...(settlersBySettlement.get(settlement.id) ?? [])].sort((a, b) => a.tick - b.tick || a.p.id.localeCompare(b.p.id));
    const firstNames = settlers.slice(0, 3).map((s) => personLabel(s.p)).join('、');
    const text = `${settlement.name} 在${formatTick(settlement.foundedTick)}留下第一笔聚落记录，先行者是${founderName}。`
      + (settlers.length ? ` 同一笔史册里记下的在册者是 ${firstNames}${settlers.length > 3 ? ' 等' : ''}，共 ${settlers.length} 人。` : '');
    push({
      id: `settlement-founded:${settlement.id}`, tick: settlement.foundedTick, volume: 'settlement',
      kind: 'settlement_founded', title: '聚落成立', text, certainty: 'derived', sourceLabel: '聚落册',
      refs: [settlementRef(settlement.id), founder, ...settlers.map((s) => personRef(s.p.id))]
    });
  }

  // ── 公仓与家户往来（全量，不截断） ──
  const ledger = Array.isArray(sim.civ.ledger) ? sim.civ.ledger : [];
  for (const line of ledger) {
    const title = LEDGER_TITLE[line.reason] ?? line.reason;
    const label = `${ledgerSideLabel(line.from)} → ${ledgerSideLabel(line.to)}`;
    const volume: ChronicleVolume = line.reason === 'seed' || line.reason === 'harvest' ? 'field'
      : line.reason === 'consumption' ? 'daily' : (LEDGER_TITLE[line.reason] ? 'exchange' : 'other');
    push({
      id: `civic-ledger:${line.id}`, tick: line.tick, volume, kind: line.reason, title,
      text: `${label}：${title} ${line.amount} 份${line.note ? `（${line.note}）` : ''}`,
      certainty: 'recorded', sourceLabel: '公仓总账',
      refs: [
        line.settlementId ? settlementRef(line.settlementId) : null,
        ...refsFromText(`${line.from} ${line.to}`), ...refsFromText(line.note ?? '')
      ]
    });
  }

  // ── 债劳、裁断者、逾期债据 ──
  const bonds = Array.isArray(sim.civ.bonds) ? sim.civ.bonds : [];
  for (const bond of bonds) {
    const p = personRef(bond.personId);
    const who = p?.label ?? bond.personId;
    const creditor = householdRef(bond.creditorHouseholdId);
    const settlement = settlementRef(bond.settlementId);
    push({
      id: `bond-start:${bond.id}`, tick: bond.startedTick, volume: 'exchange', kind: 'civic_bond_start',
      title: '背负债劳', text: `${who} 因“${bond.reason}”开始为 ${bond.creditorHouseholdId} 户承担债劳。`,
      certainty: 'recorded', sourceLabel: '债劳册', refs: [p, creditor, settlement]
    });
    if (bond.endedTick != null) {
      push({
        id: `bond-end:${bond.id}`, tick: bond.endedTick, volume: 'exchange', kind: 'civic_bond_end',
        title: '债劳抵满', text: `${who} 在 ${bond.creditorHouseholdId} 户处抵满 ${bond.rewardedHours} 小时债劳，债劳记录到此结束。`,
        certainty: 'recorded', sourceLabel: '债劳册', refs: [p, creditor, settlement]
      });
    }
  }
  const authorities = Array.isArray(sim.civ.authorities) ? sim.civ.authorities : [];
  for (const authority of authorities) {
    const person = personRef(authority.mediatorId);
    const settlement = settlementRef(authority.settlementId);
    push({
      id: `authority:${authority.settlementId}:${authority.mediatorId}:${authority.sinceTick}`,
      tick: authority.sinceTick, volume: 'exchange', kind: 'civic_authority', title: '出任裁断者',
      text: `${person?.label ?? authority.mediatorId} 开始为${settlement?.label ?? authority.settlementId}裁断纠纷。`,
      certainty: 'recorded', sourceLabel: '裁断册', refs: [person, settlement]
    });
  }
  const debts = Array.isArray(sim.civ.debts) ? sim.civ.debts : [];
  for (const debt of debts) {
    if (debt.status !== 'defaulted' || debt.settledTick == null) continue;
    if (bonds.some((b) => b.debtId === debt.id)) continue;
    push({
      id: `debt-default:${debt.id}`, tick: debt.settledTick, volume: 'exchange', kind: 'debt_default',
      title: '债据逾期', text: `${debt.debtorHouseholdId} 户欠 ${debt.creditorHouseholdId} 户的 ${debt.amount} 份粮，逾期未还。`,
      certainty: 'recorded', sourceLabel: '债据册',
      refs: [householdRef(debt.debtorHouseholdId), householdRef(debt.creditorHouseholdId), settlementRef(debt.settlementId)]
    });
  }

  // ── 田册：有 claimedTick 的认领记录（derived）；收成/播种已在公仓账里 ──
  for (const field of sim.civ.fields) {
    if (field.claimedTick == null || !Number.isFinite(field.claimedTick)) continue;
    push({
      id: `field-claim:${field.id}:${field.claimedTick}`, tick: field.claimedTick, volume: 'field',
      kind: 'field_claimed', title: '认领田块',
      text: `${field.householdId} 户认领一块田 ${field.id}（格 ${field.cell}），此后从这里落种、收粮。`,
      certainty: 'derived', sourceLabel: '田册',
      refs: [fieldRef(field.id), householdRef(field.householdId), settlementRef(field.settlementId)]
    });
  }

  // ── 适应：水利工事、材料账与生计账 ──
  const adaptation = sim.civ.adaptation;
  const works = Array.isArray(adaptation?.works) ? adaptation.works : [];
  for (const work of works) {
    const label = WORK_LABEL[work.kind] ?? work.kind;
    const settlement = settlementRef(work.settlementId);
    push({
      id: `work-start:${work.id}`, tick: work.startedTick, volume: 'craft', kind: 'work_started',
      title: '兴修水利', text: `${settlement?.label ?? work.settlementId}开始筹措一座${label}（${work.id}）。`,
      certainty: 'derived', sourceLabel: '营造册', refs: [settlement]
    });
    if (work.completedTick != null) {
      push({
        id: `work-complete:${work.id}`, tick: work.completedTick, volume: 'craft', kind: 'work_completed',
        title: '公共工程落成', text: `${settlement?.label ?? work.settlementId}的${label}（${work.id}）完工，投入了 ${work.laborHours} 个工时。`,
        certainty: 'derived', sourceLabel: '营造册', refs: [settlement]
      });
    }
  }
  const materialLedger = Array.isArray(adaptation?.ledger) ? adaptation.ledger : [];
  for (const line of materialLedger) {
    const title = MATERIAL_LEDGER_TITLE[line.kind] ?? line.kind;
    const material = line.material ? (MATERIAL_LABEL[line.material] ?? line.material) : '';
    const fallback = `${settlementRef(line.settlementId)?.label ?? line.settlementId ?? '聚落不明'}：${title}${material ? `（${material}）` : ''}。`;
    push({
      id: `material-ledger:${line.id}`, tick: line.tick, volume: 'craft', kind: line.kind, title,
      text: line.note || fallback, certainty: 'recorded', sourceLabel: '材料账',
      refs: [settlementRef(line.settlementId), householdRef(line.householdId), ...refsFromText(line.note ?? '')]
    });
  }
  const livelihoodLedger = Array.isArray(sim.civ.livelihood?.ledger) ? sim.civ.livelihood.ledger : [];
  for (const line of livelihoodLedger) {
    const title = LIVELIHOOD_TITLE[line.kind] ?? line.kind;
    push({
      id: `livelihood-ledger:${line.id}`, tick: line.tick, volume: 'craft', kind: line.kind, title,
      text: line.note || `${settlementRef(line.settlementId)?.label ?? line.settlementId ?? '聚落不明'}：${title}。`,
      certainty: 'recorded', sourceLabel: '生计账',
      refs: [settlementRef(line.settlementId), householdRef(line.householdId), ...refsFromText(line.note ?? '')]
    });
  }

  entries.sort((a, b) => a.tick - b.tick || a.id.localeCompare(b.id));
  const byYear = new Map<number, CivilizationChronicleEntry[]>();
  for (const entry of entries) {
    const list = byYear.get(entry.year) ?? [];
    list.push(entry);
    byYear.set(entry.year, list);
  }
  return { entries, byYear };
}

/** 取单个函数的查询结果；页面与统计共享同一份按 revision 缓存的索引。 */
const indexCache = new WeakMap<WorldSimulation, { revision: number; index: ChronicleIndex }>();
function indexFor(sim: WorldSimulation): ChronicleIndex {
  const cached = indexCache.get(sim);
  if (cached && cached.revision === sim.revision) return cached.index;
  const index = buildChronicleIndex(sim);
  indexCache.set(sim, { revision: sim.revision, index });
  return index;
}

function validVolume(value: unknown): value is ChronicleVolume {
  return typeof value === 'string' && VOLUME_IDS.has(value as ChronicleVolume);
}

export function buildCivilizationChronicle(
  sim: WorldSimulation,
  query: CivilizationChronicleQuery = {}
): WorldChronicle {
  const index = indexFor(sim);
  const currentYear = yearOf(sim.tick);
  const year = typeof query.year === 'number' && Number.isInteger(query.year) && query.year >= 1 && query.year <= currentYear
    ? query.year : currentYear;
  const volume: ChronicleVolumeFilter = query.volume === 'all' || validVolume(query.volume) ? query.volume : 'all';
  const q = typeof query.q === 'string' ? query.q.trim() : '';
  const pageSize = CHRONICLE_PAGE_SIZE;
  const pageRequested = typeof query.page === 'number' && Number.isInteger(query.page) && query.page >= 1 ? query.page : 1;

  const yearEntries = index.byYear.get(year) ?? [];
  const qLower = q.toLowerCase();
  const matches = (entry: CivilizationChronicleEntry): boolean => {
    if (!qLower) return true;
    const haystack = `${entry.title} ${entry.text} ${entry.sourceLabel} ${entry.refs.map((r) => r.label).join(' ')}`.toLowerCase();
    return haystack.includes(qLower);
  };
  const withoutVolume = yearEntries.filter(matches);
  const volumes = CHRONICLE_VOLUMES.map((v) => ({
    volume: v.id,
    label: v.label,
    count: withoutVolume.filter((e) => e.volume === v.id).length
  }));
  const filtered = volume === 'all' ? withoutVolume : withoutVolume.filter((entry) => entry.volume === volume);
  const total = filtered.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const page = total === 0 ? 1 : Math.max(1, Math.min(totalPages, pageRequested));
  const years = Array.from({ length: currentYear }, (_, i) => {
    const y = i + 1;
    return { year: y, label: `第 ${y} 年`, total: index.byYear.get(y)?.length ?? 0 };
  });
  const overview = sim.getOverview();
  const yearStart = (currentYear - 1) * TICKS_PER_YEAR;
  const yearEnd = currentYear * TICKS_PER_YEAR;
  const summary = {
    currentYear,
    timeLabel: formatTick(sim.tick),
    stats: overview.stats,
    birthsThisYear: sim.people.filter((p) => p.birthTick >= yearStart && p.birthTick < yearEnd).length,
    deathsThisYear: sim.people.filter((p) => typeof p.deathTick === 'number' && p.deathTick >= yearStart && p.deathTick < yearEnd).length,
    fields: sim.civ.fields.length,
    activeSettlements: sim.settlements.filter((s) => s.active).length,
    totalEntries: index.entries.length,
    currentYearEntries: index.byYear.get(currentYear)?.length ?? 0
  };

  return {
    tick: sim.tick,
    revision: sim.revision,
    currentYear,
    query: { year, volume, q, page, pageSize },
    years,
    volumes,
    total,
    totalPages,
    entries: filtered.slice((page - 1) * pageSize, page * pageSize),
    summary,
    progress: overview.progress
  };
}

export { VOLUME_LABEL };
