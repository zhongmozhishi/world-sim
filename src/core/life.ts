import type {
  AfflictionKind,
  LifeBelongingsView,
  LifeBondView,
  LifeChronicleEntry,
  LifeChronicleSource,
  LifeDebtView,
  LifeFieldHolding,
  LifeHouseholdView,
  LifeLineageEdge,
  LifeLineageNode,
  LifeMealsView,
  LifeOutfitView,
  Person,
  PersonLifeView
} from './contracts.js';
import type { CivicDebt, CivicField, CivicHousehold } from './civ.js';
import { ageYearsAt, formatTick } from './calendar.js';
import { MATERIAL_IDS, MATERIAL_LABELS, OUTFIT_SPECS, outfitProtection } from './adaptation.js';
import { buildRelationViews } from './relations.js';
import type { WorldSimulation } from './simulation.js';

const HISTORY_TITLES: Record<string, string> = {
  observed: '初次被记录',
  settled: '择地定居',
  settlement: '聚落成形',
  death: '生命终结',
  civic_bond: '以工抵债',
  civic_released: '债劳解除',
  civic_authority: '成为裁断者',
  civic_harvest_failed: '旱歉失收',
  partnership: '结为伴侣',
  pregnancy: '怀有身孕',
  birth: '孩子出生'
};

const FIELD_STATUS_LABELS: Record<CivicField['status'], string> = {
  growing: '生长中',
  ripe: '已成熟',
  stubble: '茬地',
  untilled: '待垦'
};

const DEBT_STATUS_LABELS: Record<CivicDebt['status'], string> = {
  open: '未到期',
  repaid: '已还清',
  defaulted: '已逾期'
};

const AFFLICTION_TITLES: Record<AfflictionKind, string> = {
  cold: '受寒所伤',
  hunger: '饥饿所伤',
  thirst: '干渴所伤',
  neglect: '无人照护所伤'
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function personName(byId: Map<string, Person>, id: string | null | undefined): string {
  if (!id) return '佚名';
  return byId.get(id)?.name ?? id;
}

function householdLabel(household: CivicHousehold | undefined, byId: Map<string, Person>): string {
  if (!household) return '无户';
  return `户主 ${personName(byId, household.headId)} 的 ${household.id}`;
}

function buildLineage(
  person: Person,
  byId: Map<string, Person>,
  tick: number
): PersonLifeView['lineage'] {
  const picked = new Map<string, { generation: number; relation: string }>();
  const add = (id: string, generation: number, relation: string): void => {
    if (!byId.has(id) || picked.has(id)) return;
    picked.set(id, { generation, relation });
  };
  add(person.id, 0, '本人');

  const direct = buildRelationViews(person, byId);
  const parents = direct.filter((r) => r.kind === 'mother' || r.kind === 'father');
  for (const r of parents) add(r.otherId, -1, r.kind === 'mother' ? '母亲' : '父亲');
  for (const r of parents) {
    const parent = byId.get(r.otherId);
    if (!parent) continue;
    for (const up of buildRelationViews(parent, byId)) {
      if (up.kind === 'mother' || up.kind === 'father') add(up.otherId, -2, '祖辈');
    }
  }

  const children = direct.filter((r) => r.kind === 'child');
  for (const r of children) add(r.otherId, 1, '子女');
  for (const r of children) {
    const child = byId.get(r.otherId);
    if (!child) continue;
    for (const down of buildRelationViews(child, byId)) {
      if (down.kind === 'child') add(down.otherId, 2, '孙辈');
    }
  }

  for (const r of parents) {
    const parent = byId.get(r.otherId);
    if (!parent) continue;
    for (const sib of buildRelationViews(parent, byId)) {
      if (sib.kind === 'child' && sib.otherId !== person.id) add(sib.otherId, 0, '兄弟姐妹');
    }
  }
  for (const r of direct) {
    if (r.kind === 'partner') add(r.otherId, 0, '伴侣');
    if (r.kind === 'co-parent') add(r.otherId, 0, '共育者');
  }

  const ordered = [...picked.entries()].sort((a, b) => {
    const ga = a[1].generation;
    const gb = b[1].generation;
    if (ga !== gb) return ga - gb;
    if (a[0] === person.id) return -1;
    if (b[0] === person.id) return 1;
    return a[0].localeCompare(b[0]);
  });
  const nodes: LifeLineageNode[] = ordered.map(([id, meta]) => {
    const q = byId.get(id)!;
    return {
      id,
      name: q.name,
      sex: q.sex,
      alive: q.alive,
      birthTick: q.birthTick,
      deathTick: q.deathTick,
      deathCause: q.deathCause,
      ageYears: Math.round(ageYearsAt(q.birthTick, q.deathTick ?? tick) * 10) / 10,
      generation: meta.generation,
      relation: meta.relation,
      focus: id === person.id
    };
  });
  const ids = new Set(nodes.map((n) => n.id));
  const edgeKey = new Set<string>();
  const edges: LifeLineageEdge[] = [];
  const pushEdge = (from: string, to: string, kind: LifeLineageEdge['kind']): void => {
    if (!ids.has(from) || !ids.has(to) || from === to) return;
    const key = kind === 'partner' ? [kind, ...[from, to].sort()].join('|') : `${kind}|${from}|${to}`;
    if (edgeKey.has(key)) return;
    edgeKey.add(key);
    edges.push({ from, to, kind });
  };
  for (const id of ids) {
    const q = byId.get(id);
    if (!q) continue;
    for (const r of buildRelationViews(q, byId)) {
      if (!ids.has(r.otherId)) continue;
      if (r.kind === 'mother' || r.kind === 'father') pushEdge(r.otherId, id, 'parent');
      else if (r.kind === 'partner') pushEdge(id, r.otherId, 'partner');
    }
  }
  return { focusId: person.id, nodes, edges };
}

function fieldHolding(field: CivicField, byId: Map<string, Person>): LifeFieldHolding {
  return {
    id: field.id,
    cell: field.cell,
    status: field.status,
    statusLabel: FIELD_STATUS_LABELS[field.status],
    sowings: field.sowings,
    harvests: field.harvests,
    grainProduced: field.grainProduced,
    lastSownTick: field.sownTick,
    lastHarvestTick: field.lastHarvestTick,
    sowedByName: field.sowedBy ? personName(byId, field.sowedBy) : null,
    harvestedByName: field.harvestedBy ? personName(byId, field.harvestedBy) : null
  };
}

function buildBelongings(
  sim: WorldSimulation,
  person: Person,
  byId: Map<string, Person>,
  household: CivicHousehold | undefined,
  fields: CivicField[]
): LifeBelongingsView {
  const outfit = sim.civ.adaptation.outfits[person.id];
  const outfitView: LifeOutfitView | null = outfit
    ? {
        item: outfit.item,
        label: OUTFIT_SPECS[outfit.item]?.label ?? outfit.item,
        condition: Math.round(outfit.condition * 10) / 10,
        protection: outfitProtection(sim.civ.adaptation, person.id),
        madeTick: outfit.madeTick,
        madeBy: outfit.madeBy,
        madeByName: personName(byId, outfit.madeBy)
      }
    : null;

  let householdView: LifeHouseholdView | null = null;
  if (household && person.householdId) {
    const settlementName = sim.settlements.find((s) => s.id === household.settlementId)?.name ?? household.settlementId;
    const stock = sim.civ.adaptation.materials[household.id] ?? { fiber: 0, wood: 0, stone: 0, clay: 0 };
    householdView = {
      id: household.id,
      settlementId: household.settlementId,
      settlementName,
      headId: household.headId,
      headName: personName(byId, household.headId),
      isHead: household.headId === person.id,
      foundedTick: household.foundedTick,
      foundedLabel: formatTick(household.foundedTick),
      granary: household.granary,
      memberCount: household.memberIds.length,
      members: household.memberIds
        .map((id) => byId.get(id))
        .filter((q): q is Person => Boolean(q))
        .map((q) => ({ id: q.id, name: q.name, isHead: q.id === household.headId, alive: q.alive })),
      materials: MATERIAL_IDS.map((id) => ({ id, label: MATERIAL_LABELS[id], amount: stock[id] ?? 0 })),
      fields: fields.map((f) => fieldHolding(f, byId)),
      totalFieldGrain: fields.reduce((sum, f) => sum + f.grainProduced, 0)
    };
  }

  const mealLines = sim.civ.ledger.filter((l) => l.reason === 'consumption' && l.consumerId === person.id);
  const meals: LifeMealsView = {
    count: mealLines.length,
    grain: mealLines.reduce((sum, l) => sum + l.amount, 0),
    firstTick: mealLines.length ? Math.min(...mealLines.map((l) => l.tick)) : null,
    lastTick: mealLines.length ? Math.max(...mealLines.map((l) => l.tick)) : null
  };

  const debts: LifeDebtView[] = [];
  const bonds: LifeBondView[] = [];
  if (household && person.householdId) {
    for (const debt of sim.civ.debts) {
      const owe = debt.debtorHouseholdId === household.id;
      const lent = debt.creditorHouseholdId === household.id;
      if (!owe && !lent) continue;
      const otherId = owe ? debt.creditorHouseholdId : debt.debtorHouseholdId;
      debts.push({
        id: debt.id,
        direction: owe ? 'owe' : 'lent',
        counterpartyHouseholdId: otherId,
        counterpartyName: `户主 ${personName(byId, sim.civ.households.find((h) => h.id === otherId)?.headId)} 的 ${otherId}`,
        amount: debt.amount,
        issuedTick: debt.issuedTick,
        dueTick: debt.dueTick,
        issuedLabel: formatTick(debt.issuedTick),
        dueLabel: formatTick(debt.dueTick),
        status: debt.status,
        statusLabel: DEBT_STATUS_LABELS[debt.status],
        settledTick: debt.settledTick
      });
    }
    debts.sort((a, b) => {
      const rank = (x: LifeDebtView) => (x.status === 'open' ? 0 : 1);
      return rank(a) - rank(b) || b.issuedTick - a.issuedTick || a.id.localeCompare(b.id);
    });
  }
  for (const b of sim.civ.bonds) {
    if (b.personId !== person.id) continue;
    const creditor = sim.civ.households.find((h) => h.id === b.creditorHouseholdId);
    bonds.push({
      id: b.id,
      debtId: b.debtId,
      creditorHouseholdId: b.creditorHouseholdId,
      creditorName: creditor ? householdLabel(creditor, byId) : b.creditorHouseholdId,
      remainingHours: b.remainingHours,
      rewardedHours: b.rewardedHours,
      startedTick: b.startedTick,
      endedTick: b.endedTick,
      reason: b.reason,
      active: b.endedTick === null,
      startedLabel: formatTick(b.startedTick),
      endedLabel: b.endedTick === null ? null : formatTick(b.endedTick)
    });
  }
  bonds.sort((a, b) => Number(b.active) - Number(a.active) || b.startedTick - a.startedTick);

  return {
    personal: {
      carryingFood: person.carryingFood,
      outfit: outfitView
    },
    household: householdView,
    meals,
    debts,
    bonds
  };
}

/**
 * Assemble a person's read-only life view from records the simulation already keeps.
 * Nothing here mutates the simulation, advances time, or writes Person.history.
 */
export function buildPersonLifeView(sim: WorldSimulation, person: Person): PersonLifeView {
  const byId = new Map(sim.people.map((p) => [p.id, p]));
  const household = person.householdId
    ? sim.civ.households.find((h) => h.id === person.householdId)
    : undefined;
  const fields = household
    ? household.fieldIds
        .map((id) => sim.civ.fields.find((f) => f.id === id))
        .filter((f): f is CivicField => Boolean(f))
    : [];
  const chronicle: LifeChronicleEntry[] = [];
  const seen = new Set<string>();
  let seq = 0;
  type NewEntry = Omit<LifeChronicleEntry, 'id' | 'timeLabel'>;
  const add = (entry: NewEntry): void => {
    const key = `${entry.tick}|${entry.kind}|${entry.text}`;
    if (seen.has(key)) return;
    seen.add(key);
    chronicle.push({
      ...entry,
      id: `life:${person.id}:${++seq}`,
      timeLabel: formatTick(entry.tick)
    });
  };
  const hasHistoryAt = (tick: number, kinds: string[]): boolean =>
    person.history.some((h) => h.tick === tick && kinds.includes(h.kind));

  for (const h of person.history) {
    add({
      tick: h.tick,
      kind: h.kind,
      title: HISTORY_TITLES[h.kind] ?? '个人经历',
      text: h.text,
      source: 'history',
      certainty: 'recorded'
    });
  }

  for (const record of person.afflictions ?? []) {
    const span =
      record.endedTick === null
        ? `自 ${formatTick(record.startedTick)} 起，最近一次受损在 ${formatTick(record.lastDamagedTick)}，尚未结束`
        : `自 ${formatTick(record.startedTick)} 起，至 ${formatTick(record.endedTick)} 结束`;
    add({
      tick: record.startedTick,
      kind: 'affliction',
      title: AFFLICTION_TITLES[record.kind],
      text: `${span}；累计 ${record.hours} 小时受损，共损血 ${round2(record.totalLoss)}，其间最低健康 ${round2(record.minHealth)}。`,
      source: 'affliction',
      certainty: 'recorded'
    });
  }

  // Only partners from the opening ledger get the derived "from the start" entry.
  // Runtime marriages carry `sinceTick` and already have their recorded
  // `partnership` history, so they must not be back-dated to tick 0.
  for (const relation of person.relations) {
    if (relation.kind !== 'partner' || relation.sinceTick !== undefined) continue;
    const other = byId.get(relation.otherId);
    if (!other) continue;
    add({
      tick: 0,
      kind: 'partner_from_start',
      title: '开局已有伴侣',
      text: `开局关系账本中已有 ${other.name}。这是开局时就有的伴侣关系，不是后来成婚。`,
      source: 'partner',
      certainty: 'derived'
    });
  }

  if (household) {
    add({
      tick: household.foundedTick,
      kind: 'household_founded',
      title: '家户立灶',
      text: `户册记载这户此时已经立灶：${householdLabel(household, byId)}。它只记户成立的时间，不记你何时入的户。`,
      source: 'household',
      certainty: 'derived'
    });
    for (const f of fields) {
      const who = household.headId === person.id ? '你所在的家户' : `你所在的${householdLabel(household, byId)}`;
      if (f.claimedTick !== undefined) {
        const fx = f.cell % sim.world.size;
        const fz = Math.floor(f.cell / sim.world.size);
        add({
          tick: f.claimedTick,
          kind: 'field_claimed',
          title: '家户开垦',
          text: `${who}在格 ${fx}, ${fz} 开垦了田块 ${f.id}；户册只记家户分得这块地，不记谁举的锄头。`,
          source: 'field',
          certainty: 'derived'
        });
      }
      if (f.sownTick !== null) {
        add({
          tick: f.sownTick,
          kind: 'field_sown',
          title: '家户播种',
          text: `${who}在田块 ${f.id} 播下最近一季种子（${personName(byId, f.sowedBy)} 播种）；这块田累计播过 ${f.sowings} 次。`,
          source: 'field',
          certainty: 'derived'
        });
      }
      if (f.lastHarvestTick !== null) {
        add({
          tick: f.lastHarvestTick,
          kind: 'field_harvested',
          title: '家户收割',
          text: `${who}在田块 ${f.id} 收下最近一季庄稼（${personName(byId, f.harvestedBy)} 收割）；这块田累计收过 ${f.harvests} 回、产粮 ${f.grainProduced} 份。`,
          source: 'field',
          certainty: 'derived'
        });
      }
    }
  }

  for (const b of sim.civ.bonds) {
    if (b.personId !== person.id) continue;
    const creditor = sim.civ.households.find((h) => h.id === b.creditorHouseholdId);
    const creditorName = creditor ? householdLabel(creditor, byId) : b.creditorHouseholdId;
    if (!hasHistoryAt(b.startedTick, ['civic_bond'])) {
      add({
        tick: b.startedTick,
        kind: 'civic_bond',
        title: '以工抵债',
        text: `你因家户欠下 ${creditorName} 的债开始以工抵债，约定劳役 ${b.remainingHours} 个时辰（${b.reason}）。`,
        source: 'bond',
        certainty: 'derived'
      });
    }
    if (b.endedTick !== null) {
      if (!hasHistoryAt(b.endedTick, ['civic_released'])) {
        add({
          tick: b.endedTick,
          kind: 'bond_ended',
          title: '债劳终止',
          text: `对 ${creditorName} 的债劳记录到此结束：累计记酬 ${b.rewardedHours} 个时辰，剩余 ${b.remainingHours} 个时辰。`,
          source: 'bond',
          certainty: 'derived'
        });
      } else {
        add({
          tick: b.endedTick,
          kind: 'bond_summary',
          title: '债劳的账',
          text: `对 ${creditorName} 的债劳在此画上句号：累计记酬 ${b.rewardedHours} 个时辰。`,
          source: 'bond',
          certainty: 'derived'
        });
      }
    }
  }

  if (household && person.householdId) {
    for (const d of sim.civ.debts) {
      const owe = d.debtorHouseholdId === household.id;
      const lent = d.creditorHouseholdId === household.id;
      if (!owe && !lent) continue;
      const otherId = owe ? d.creditorHouseholdId : d.debtorHouseholdId;
      const otherName = householdLabel(sim.civ.households.find((h) => h.id === otherId), byId);
      add({
        tick: d.issuedTick,
        kind: owe ? 'debt_borrowed' : 'debt_lent',
        title: owe ? '家户借粮' : '家户放粮',
        text: owe
          ? `你所在的家户向 ${otherName} 借入 ${d.amount} 份粮，约定 ${formatTick(d.dueTick)} 前还；这是户级借据，不是你个人签的。`
          : `你所在的家户向 ${otherName} 放出 ${d.amount} 份粮，约定 ${formatTick(d.dueTick)} 前还；这是户级借据。`,
        source: 'debt',
        certainty: 'derived'
      });
      if (d.settledTick !== null) {
        add({
          tick: d.settledTick,
          kind: d.status === 'repaid' ? 'debt_repaid' : 'debt_defaulted',
          title: d.status === 'repaid' ? '家户还清借粮' : '家户借粮逾期',
          text:
            d.status === 'repaid'
              ? `与 ${otherName} 的这份 ${d.amount} 份粮借据已经还清。`
              : `与 ${otherName} 的这份 ${d.amount} 份粮借据已经逾期。`,
          source: 'debt',
          certainty: 'derived'
        });
      }
    }
  }

  const outfit = sim.civ.adaptation.outfits[person.id];
  if (outfit) {
    const outfitLabel = OUTFIT_SPECS[outfit.item]?.label ?? outfit.item;
    const outfitVerb = outfit.item === 'furcoat' ? '用兽皮做成了一' : '编成了一';
    const maker = outfit.madeBy === person.id ? '你' : personName(byId, outfit.madeBy);
    add({
      tick: outfit.madeTick,
      kind: 'outfit_made',
      title: `${outfitLabel}上身`,
      text: `${maker} ${outfitVerb}件${outfitLabel}；它现在由你随身带着，余量 ${Math.round(outfit.condition * 10) / 10}%。`,
      source: 'outfit',
      certainty: 'derived'
    });
  }

  const eventAlias: Record<string, string[]> = {
    death: ['death'],
    settlement: ['settlement'],
    civic_authority: ['civic_authority'],
    civic_release: ['civic_released', 'bond_ended', 'bond_summary'],
    civic_loan: ['debt_borrowed', 'debt_lent'],
    civic_repay: ['debt_repaid'],
    civic_default: ['debt_defaulted']
  };
  for (const e of sim.events) {
    if (!e.actorIds.includes(person.id)) continue;
    const aliases = eventAlias[e.kind] ?? [];
    if (
      chronicle.some(
        (c) =>
          (c.tick === e.tick && (c.text === e.text || c.kind === e.kind || aliases.includes(c.kind))) ||
          c.text === e.text
      )
    ) {
      continue;
    }
    add({
      tick: e.tick,
      kind: e.kind,
      title: e.title,
      text: e.text,
      source: 'event',
      certainty: 'recorded'
    });
  }

  chronicle.sort((a, b) => b.tick - a.tick || a.id.localeCompare(b.id));
  return {
    asOfTick: sim.tick,
    chronicle,
    lineage: buildLineage(person, byId, sim.tick),
    belongings: buildBelongings(sim, person, byId, household, fields)
  };
}
