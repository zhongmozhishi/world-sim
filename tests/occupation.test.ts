import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from '../src/core/calendar.js';
import { createCivState, type CivicField, type CivicHousehold } from '../src/core/civ.js';
import type { Person, SkillEntry } from '../src/core/contracts.js';
import { OCCUPATION_KINDS, type OccupationKind } from '../src/core/livelihood.js';
import {
  OCCUPATION_MIN_AGE,
  SUBSISTENCE_FORAGE_AT,
  chooseOccupation,
  ensureOccupations,
  isEligibleForOccupation,
  occupationOf,
  shouldForage
} from '../src/core/occupation.js';
import type { WorldSimulation } from '../src/core/simulation.js';

// ---------------------------------------------------------------------------
// Fixtures：只造 occupation.ts 需要的最小 WorldSimulation 替身（真 createCivState + 真生计账），
// 不跑 WorldSimulation 的时间演化，几毫秒一个用例。
// ---------------------------------------------------------------------------

const YEAR = TICKS_PER_YEAR;
/** 故意不是 24 的倍数：分工不假设 T % 24。 */
const T = 5003;

/** 全字段 Person 工厂（抄 lifecycle.test.ts 的口径）。默认成年人、已定居在 H1。 */
function makePerson(overrides: Partial<Person> & Pick<Person, 'id' | 'birthTick'>): Person {
  const { id, birthTick, ...rest } = overrides;
  return {
    id,
    name: id,
    givenName: id,
    sex: 'f',
    birthTick,
    x: 10,
    z: 10,
    attr: Array.from({ length: 24 }, (_, i) => 5 + (i % 10)),
    emotion: Array.from({ length: 12 }, () => 1000),
    emotionLastTick: 0,
    skills: {},
    relations: [],
    alive: true,
    deathTick: null,
    deathCause: null,
    satiety: 80,
    thirst: 80,
    health: 90,
    carryingFood: 0,
    settledTick: T - 240,
    homeCell: null,
    settlementId: 'ST1',
    householdId: 'H1',
    bondId: null,
    targetCell: null,
    lastSettleAttemptTick: -9999,
    history: [],
    ...rest
  };
}

/** 在 tick=T 恰好 ageYears 周岁的成年人；默认已定居在 H1（可被 overrides 改掉）。 */
function adult(
  id: string,
  ageYears: number,
  skills: Record<string, SkillEntry> = {},
  overrides: Partial<Person> = {}
): Person {
  return makePerson({ id, birthTick: T - ageYears * YEAR, skills, ...overrides });
}

/** 技能表小工具：SK('F01', 'F04') → 两门技能都 grade=1。 */
const SK = (...ids: string[]): Record<string, SkillEntry> =>
  Object.fromEntries(ids.map((id) => [id, { grade: 1, xp: 0 }]));

function makeHousehold(id: string, memberIds: string[], fieldIds: string[] = []): CivicHousehold {
  return {
    id,
    settlementId: 'ST1',
    headId: memberIds[0] ?? 'P0',
    memberIds,
    granary: 0,
    foundedTick: 0,
    fieldIds
  };
}

function makeField(id: string, householdId: string): CivicField {
  return {
    id,
    settlementId: 'ST1',
    householdId,
    cell: 0,
    status: 'untilled',
    sownTick: null,
    readyTick: null,
    yieldEstimate: 0,
    lastHarvestTick: null,
    sowings: 0,
    harvests: 0,
    grainProduced: 0,
    failedHarvests: 0,
    sowedBy: null,
    harvestedBy: null
  };
}

/** 最小 sim：people + 真 CivicState（带 livelihood）+ revision；不提供 rng（误用 RNG 会直接炸）。 */
function makeSim(
  people: Person[],
  households: CivicHousehold[] = [],
  fields: CivicField[] = []
): WorldSimulation {
  const civ = createCivState();
  civ.households = households;
  civ.fields = fields;
  const byId = new Map(people.map((p) => [p.id, p]));
  return {
    people,
    civ,
    revision: 0,
    tick: 0,
    getPersonById: (id: string) => byId.get(id)
  } as unknown as WorldSimulation;
}

/**
 * 三户小村：
 *  - H1 有田（fieldIds 记了 FD1），memberIds 里排在前面的是死人/十岁孩子/在役债劳，第一个合格的是 P1；
 *  - H2 有田（只记在 civ.fields 里，fieldIds 为空），第一个合格成人 P5 按技能本是匠人 → 要改农；
 *  - H3 无田：不强制农人；P10 没技能 → 杂工，而不是 farmer。
 * 另有两个不该被分工的人：P13（定居但户名不在户册里）和 P12（未定居）。
 */
const JOB_LABELS: Record<OccupationKind, string> = {
  farmer: '农人',
  forager: '采食者',
  hunter: '猎户',
  artisan: '匠人',
  fisher: '渔户',
  laborer: '杂工'
};

const VILLAGE_JOBS: Record<string, OccupationKind> = {
  P1: 'farmer',
  P2: 'forager',
  P5: 'farmer',
  P6: 'hunter',
  P7: 'laborer',
  P8: 'artisan',
  P9: 'forager',
  P10: 'laborer',
  P11: 'hunter'
};

/** 期望的 job 账：按 households 顺序、memberIds 顺序。 */
const VILLAGE_NOTES: Array<[string, string]> = [
  ['H1', 'P1 成了农人'],
  ['H1', 'P2 成了采食者'],
  ['H2', 'P5 成了农人'],
  ['H2', 'P6 成了猎户'],
  ['H2', 'P7 成了杂工'],
  ['H3', 'P8 成了匠人'],
  ['H3', 'P9 成了采食者'],
  ['H3', 'P10 成了杂工'],
  ['H3', 'P11 成了猎户']
];

function buildVillage(): { sim: WorldSimulation; people: Record<string, Person> } {
  const people = [
    adult('P14', 33, {}, { alive: false, deathTick: T - 10, deathCause: '病', householdId: 'H1' }),
    adult('P3', 10, {}, { householdId: 'H1' }),
    adult('P4', 30, {}, { householdId: 'H1', bondId: 'BD1' }),
    adult('P1', 20, {}, { householdId: 'H1' }),
    adult('P2', 22, SK('F01'), { householdId: 'H1' }),
    adult('P5', 25, SK('L02'), { householdId: 'H2' }),
    adult('P6', 28, SK('F02'), { householdId: 'H2' }),
    adult('P7', 18, {}, { householdId: 'H2' }),
    adult('P8', 30, SK('L06', 'F01'), { householdId: 'H3' }),
    adult('P9', 20, SK('F01'), { householdId: 'H3' }),
    adult('P10', 40, {}, { householdId: 'H3' }),
    adult('P11', 19, SK('F02', 'F04'), { householdId: 'H3' }),
    adult('P13', 20, {}, { householdId: 'H_GHOST' }),
    adult('P12', 20, SK('F04'), { householdId: null, settledTick: null })
  ];
  const households = [
    makeHousehold('H1', ['P14', 'P3', 'P4', 'P1', 'P2'], ['FD1']),
    makeHousehold('H2', ['P5', 'P6', 'P7'], []),
    makeHousehold('H3', ['P8', 'P9', 'P10', 'P11'], [])
  ];
  // H2 的田只出现在 civ.fields 里（fieldIds 还没回填的旧档形态）。
  const fields = [makeField('FD2', 'H2')];
  return {
    sim: makeSim(people, households, fields),
    people: Object.fromEntries(people.map((p) => [p.id, p]))
  };
}

function householdMembers(sim: WorldSimulation, householdId: string, t: number): Person[] {
  const h = sim.civ.households.find((x) => x.id === householdId)!;
  return h.memberIds
    .map((id) => sim.people.find((p) => p.id === id))
    .filter((p): p is Person => !!p && isEligibleForOccupation(p, t) && p.householdId === householdId);
}

/** 每次分工后都应成立的硬约束。 */
function expectVillageInvariants(sim: WorldSimulation, t: number): void {
  const occ = sim.civ.livelihood.occupations;
  for (const [pid, rec] of Object.entries(occ)) {
    const p = sim.people.find((x) => x.id === pid);
    expect(p, `${pid} 有主业却不在人册里`).toBeDefined();
    expect(isEligibleForOccupation(p, t), `${pid} 不够格却有主业`).toBe(true);
    expect(OCCUPATION_KINDS).toContain(rec.job);
    expect(Number.isFinite(rec.sinceTick)).toBe(true);
  }
  for (const h of sim.civ.households) {
    const members = householdMembers(sim, h.id, t);
    if (members.length === 0) continue;
    const hasLand = h.fieldIds.length > 0 || sim.civ.fields.some((f) => f.householdId === h.id);
    if (hasLand) {
      expect(
        members.some((p) => occ[p.id]?.job === 'farmer'),
        `${h.id} 有田却没人主农`
      ).toBe(true);
    }
    for (const p of members) expect(occ[p.id], `${p.id} 合格却没分到主业`).toBeDefined();
  }
}

// ---------------------------------------------------------------------------
// chooseOccupation
// ---------------------------------------------------------------------------

describe('occupation / chooseOccupation：按技能定主业的优先级', () => {
  it('没技能或技能都不到 1 级 → 杂工', () => {
    expect(chooseOccupation(adult('X', 20))).toBe('laborer');
    expect(chooseOccupation(adult('X', 20, { F01: { grade: 0, xp: 999 }, F02: { grade: 0, xp: 999 }, F03: { grade: 0, xp: 999 }, F04: { grade: 0, xp: 999 }, L02: { grade: 0, xp: 999 } }))).toBe('laborer');
    // 未知技能不算
    expect(chooseOccupation(adult('X', 20, SK('X99', 'Z01')))).toBe('laborer');
  });

  it('F01 → 采食者；F02 → 猎户；F03 → 渔户；F04 → 农人', () => {
    expect(chooseOccupation(adult('X', 20, SK('F01')))).toBe('forager');
    expect(chooseOccupation(adult('X', 20, SK('F02')))).toBe('hunter');
    expect(chooseOccupation(adult('X', 20, SK('F03')))).toBe('fisher');
    expect(chooseOccupation(adult('X', 20, SK('F04')))).toBe('farmer');
  });

  it('手艺 L02 / L06 / L04 / L05 任一 >=1 → 匠人', () => {
    for (const craft of ['L02', 'L06', 'L04', 'L05']) {
      expect(chooseOccupation(adult('X', 20, SK(craft))), craft).toBe('artisan');
    }
    expect(chooseOccupation(adult('X', 20, SK('L01', 'L03', 'F01')))).toBe('forager');
    expect(chooseOccupation(adult('X', 20, SK('L02', 'F03')))).toBe('artisan');
  });

  it('优先级：手艺 > F02 狩猎 > F03 捕鱼 > F04 农耕 > F01 采集（越专门越优先）', () => {
    expect(chooseOccupation(adult('X', 20, SK('F04', 'F02', 'F01', 'L05')))).toBe('artisan');
    expect(chooseOccupation(adult('X', 20, SK('F04', 'F03', 'F02', 'F01', 'L05')))).toBe('artisan');
    expect(chooseOccupation(adult('X', 20, SK('F04', 'F03', 'F02', 'F01')))).toBe('hunter');
    expect(chooseOccupation(adult('X', 20, SK('F04', 'F02', 'F01')))).toBe('hunter');
    expect(chooseOccupation(adult('X', 20, SK('F04', 'F03', 'F02')))).toBe('hunter');
    expect(chooseOccupation(adult('X', 20, SK('F04', 'F02')))).toBe('hunter');
    expect(chooseOccupation(adult('X', 20, SK('F04', 'F03', 'F01')))).toBe('fisher');
    expect(chooseOccupation(adult('X', 20, SK('F04', 'F03')))).toBe('fisher');
    expect(chooseOccupation(adult('X', 20, SK('F03', 'F01')))).toBe('fisher');
    expect(chooseOccupation(adult('X', 20, SK('F03')))).toBe('fisher');
    expect(chooseOccupation(adult('X', 20, SK('F04', 'F01')))).toBe('farmer');
    expect(chooseOccupation(adult('X', 20, SK('F04')))).toBe('farmer');
    expect(chooseOccupation(adult('X', 20, SK('F01')))).toBe('forager');
  });

  it('纯函数：不改 person / 技能，重复调用结果一致', () => {
    const p = adult('X', 20, SK('F01', 'F04'));
    const before = JSON.stringify(p);
    expect(chooseOccupation(p)).toBe('farmer');
    expect(chooseOccupation(p)).toBe('farmer');
    expect(JSON.stringify(p)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// isEligibleForOccupation
// ---------------------------------------------------------------------------

describe('occupation / isEligibleForOccupation：谁有资格有主业', () => {
  it('常量：最低 16 岁', () => {
    expect(OCCUPATION_MIN_AGE).toBe(16);
  });

  it('已定居、有户、自由、活着的成年人合格（恰好 16 岁也算；settledTick=0 也算已定居）', () => {
    expect(isEligibleForOccupation(adult('A', 20), T)).toBe(true);
    expect(isEligibleForOccupation(adult('A', 16), T)).toBe(true);
    expect(isEligibleForOccupation(adult('A', 20, {}, { settledTick: 0 }), T)).toBe(true);
  });

  it('未成年不合格：差一个 tick 满 16 岁也不合格', () => {
    expect(isEligibleForOccupation(adult('A', 10), T)).toBe(false);
    expect(isEligibleForOccupation(makePerson({ id: 'A', birthTick: T - 16 * YEAR + 1 }), T)).toBe(false);
    // 同一人在 16 岁生日前一个 tick 不合格，生日当天合格
    const birthday = T + 100;
    const p = makePerson({ id: 'A', birthTick: birthday - 16 * YEAR });
    expect(isEligibleForOccupation(p, birthday - 1)).toBe(false);
    expect(isEligibleForOccupation(p, birthday)).toBe(true);
  });

  it('已死 / 未定居 / 离户（householdId null）/ 在役债劳 都不合格', () => {
    expect(isEligibleForOccupation(adult('A', 30, {}, { alive: false, deathTick: T - 1, deathCause: '病' }), T)).toBe(false);
    expect(isEligibleForOccupation(adult('A', 30, {}, { settledTick: null }), T)).toBe(false);
    expect(isEligibleForOccupation(adult('A', 30, {}, { householdId: null }), T)).toBe(false);
    expect(isEligibleForOccupation(adult('A', 30, {}, { householdId: '' }), T)).toBe(false);
    expect(isEligibleForOccupation(adult('A', 30, {}, { bondId: 'BD1' }), T)).toBe(false);
  });

  it('null / undefined 安全返回 false', () => {
    expect(isEligibleForOccupation(null, T)).toBe(false);
    expect(isEligibleForOccupation(undefined, T)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// ensureOccupations
// ---------------------------------------------------------------------------

describe('occupation / ensureOccupations：逐户分工', () => {
  it('有田户第一个合格成人当农人，其余按技能；无田户不强制农人；逐人记 job 账', () => {
    const { sim } = buildVillage();
    const peopleBefore = JSON.stringify(sim.people);

    const changed = ensureOccupations(sim, T);

    expect(changed).toBe(9);
    const occ = sim.civ.livelihood.occupations;
    expect(Object.keys(occ).sort()).toEqual(Object.keys(VILLAGE_JOBS).sort());
    for (const [pid, job] of Object.entries(VILLAGE_JOBS)) {
      expect(occ[pid], pid).toEqual({ job, sinceTick: T });
      expect(occupationOf(sim, pid), pid).toEqual({ job, label: JOB_LABELS[job], sinceTick: T });
    }

    // H1/H2 有田 → 各有一个农人；H3 无田 → 不出现农人（P10 是杂工而不是 farmer）
    for (const hid of ['H1', 'H2']) {
      expect(householdMembers(sim, hid, T).some((p) => occ[p.id]?.job === 'farmer'), hid).toBe(true);
    }
    expect(householdMembers(sim, 'H3', T).map((p) => occ[p.id]?.job)).toEqual(['artisan', 'forager', 'laborer', 'hunter']);

    // 没资格的人一个都没分：孩子、在役债劳、死人、户册外的人、未定居的人
    for (const pid of ['P3', 'P4', 'P12', 'P13', 'P14']) expect(occ[pid], pid).toBeUndefined();

    // 台账：按户、按成员顺序，每个真正新增/改职的人一条 job 账
    const expectedLedger = VILLAGE_NOTES.map(([householdId, note], i) => ({
      id: `LL${i + 1}`,
      tick: T,
      settlementId: 'ST1',
      householdId,
      kind: 'job',
      note
    }));
    expect(sim.civ.livelihood.ledger).toEqual(expectedLedger);
    expect(sim.civ.livelihood.ledgerSeq).toBe(9);
    expect(sim.civ.livelihood.ledger.every((l) => l.kind === 'job')).toBe(true);

    // revision 涨一次；人本身（技能、属性、户、债）纹丝不动
    expect(sim.revision).toBe(1);
    expect(JSON.stringify(sim.people)).toBe(peopleBefore);

    expectVillageInvariants(sim, T);
  });

  it('幂等：同一状态再调（同 tick 或更晚的 tick）返回 0，不新增账、不改主业、不动 revision', () => {
    const { sim } = buildVillage();
    expect(ensureOccupations(sim, T)).toBe(9);

    const occSnapshot = JSON.stringify(sim.civ.livelihood.occupations);
    const ledgerSnapshot = JSON.stringify(sim.civ.livelihood.ledger);
    const ledgerSeq = sim.civ.livelihood.ledgerSeq;

    expect(ensureOccupations(sim, T)).toBe(0);
    expect(ensureOccupations(sim, T + 30 * 24)).toBe(0);

    expect(JSON.stringify(sim.civ.livelihood.occupations)).toBe(occSnapshot);
    expect(JSON.stringify(sim.civ.livelihood.ledger)).toBe(ledgerSnapshot);
    expect(sim.civ.livelihood.ledgerSeq).toBe(ledgerSeq);
    expect(sim.revision).toBe(1);
  });

  it('确定性：同一初始状态两次独立构造，分工、账、revision 完全一致（不用 RNG）', () => {
    const a = buildVillage().sim;
    const b = buildVillage().sim;
    expect(ensureOccupations(a, T)).toBe(9);
    expect(ensureOccupations(b, T)).toBe(9);
    expect(a.civ.livelihood.occupations).toEqual(b.civ.livelihood.occupations);
    expect(a.civ.livelihood.ledger).toEqual(b.civ.livelihood.ledger);
    expect(a.revision).toBe(b.revision);
  });

  it('有农人的有田户不重派人：已有主业照旧，未分配者按技能补；没农人的有田户把第一个合格成人改农', () => {
    // H6：有田，A(匠人，先) B(农人) → 都不动
    // H7：有田，C(匠人，先) D(采食者) E(未分配，F02) → C 改农，D 不动，E 猎户
    // H8：有田，F1(农人，先) F2(未分配，F01) → F1 不动，F2 采食者（有农人的户不把其他人都变成农人）
    const people = [
      adult('A', 30, SK('L02'), { householdId: 'H6' }),
      adult('B', 40, SK('F04'), { householdId: 'H6' }),
      adult('C', 28, SK('L02'), { householdId: 'H7' }),
      adult('D', 26, SK('F01'), { householdId: 'H7' }),
      adult('E', 22, SK('F02'), { householdId: 'H7' }),
      adult('F1', 45, {}, { householdId: 'H8' }),
      adult('F2', 24, SK('F01'), { householdId: 'H8' })
    ];
    const households = [
      makeHousehold('H6', ['A', 'B'], ['FD6']),
      makeHousehold('H7', ['C', 'D', 'E'], ['FD7']),
      makeHousehold('H8', ['F1', 'F2'], ['FD8'])
    ];
    const sim = makeSim(people, households);
    const occ = sim.civ.livelihood.occupations;
    occ['A'] = { job: 'artisan', sinceTick: 100 };
    occ['B'] = { job: 'farmer', sinceTick: 100 };
    occ['C'] = { job: 'artisan', sinceTick: 100 };
    occ['D'] = { job: 'forager', sinceTick: 100 };
    occ['F1'] = { job: 'farmer', sinceTick: 50 };

    const changed = ensureOccupations(sim, T);

    expect(changed).toBe(3);
    expect(occ['A']).toEqual({ job: 'artisan', sinceTick: 100 });
    expect(occ['B']).toEqual({ job: 'farmer', sinceTick: 100 });
    expect(occ['C']).toEqual({ job: 'farmer', sinceTick: T });
    expect(occ['D']).toEqual({ job: 'forager', sinceTick: 100 });
    expect(occ['E']).toEqual({ job: 'hunter', sinceTick: T });
    expect(occ['F1']).toEqual({ job: 'farmer', sinceTick: 50 });
    expect(occ['F2']).toEqual({ job: 'forager', sinceTick: T });

    // 只给真正新增/改职的三人记账，顺序：H7 的 C（改农）→ H7 的 E（按技能）→ H8 的 F2
    expect(sim.civ.livelihood.ledger.map((l) => [l.householdId, l.note])).toEqual([
      ['H7', 'C 成了农人'],
      ['H7', 'E 成了猎户'],
      ['H8', 'F2 成了采食者']
    ]);
    expect(sim.revision).toBe(1);
    expectVillageInvariants(sim, T);

    // 再来一次：什么都不变
    expect(ensureOccupations(sim, T)).toBe(0);
    expect(sim.civ.livelihood.ledger).toHaveLength(3);
    expect(sim.revision).toBe(1);
  });

  it('清理：已死、离户、不再是成年人、未定居、记录对应的人已不存在 → 都删掉；清理不记账、不计入返回值', () => {
    const { sim, people } = buildVillage();
    expect(ensureOccupations(sim, T)).toBe(9);
    const ledgerBefore = sim.civ.livelihood.ledger.length;
    const T2 = T + 24;

    people['P8'].alive = false;
    people['P8'].deathTick = T + 1;
    people['P8'].deathCause = '病'; // 已死（H3 的匠人）
    people['P9'].householdId = null; // 离户（memberIds 还没同步）
    people['P10'].birthTick = T - 10 * YEAR; // 时间倒回也不会发生；直接改成 10 岁孩子 → 不再是成年人
    people['P11'].settledTick = null; // 不再定居
    const occ = sim.civ.livelihood.occupations;
    occ['P_GHOST'] = { job: 'laborer', sinceTick: 1 }; // 人已不存在
    occ['P12'] = { job: 'hunter', sinceTick: 1 }; // 未定居的成年人（本来就不该有记录）

    const changed = ensureOccupations(sim, T2);

    expect(changed).toBe(0);
    expect(Object.keys(occ).sort()).toEqual(['P1', 'P2', 'P5', 'P6', 'P7']);
    for (const pid of ['P8', 'P9', 'P10', 'P11', 'P_GHOST', 'P12']) expect(occ[pid], pid).toBeUndefined();
    // H3 此刻没剩下任何合格成人 → 不补人
    expect(householdMembers(sim, 'H3', T2)).toEqual([]);
    // 清理不记 job 账，也不动 ledgerSeq
    expect(sim.civ.livelihood.ledger).toHaveLength(ledgerBefore);
    expect(sim.civ.livelihood.ledgerSeq).toBe(ledgerBefore);
    // H1/H2 原样
    expect(occ['P1']).toEqual({ job: 'farmer', sinceTick: T });
    expect(occ['P2']).toEqual({ job: 'forager', sinceTick: T });
    expect(occ['P5']).toEqual({ job: 'farmer', sinceTick: T });
    // 清掉旧条目也算改动 → revision 涨一次；再调就 0、不再涨
    expect(sim.revision).toBe(2);
    expectVillageInvariants(sim, T2);
    expect(ensureOccupations(sim, T2)).toBe(0);
    expect(sim.revision).toBe(2);
  });

  it('有田户的农人死亡后：下次分工清掉他，并把户内第一个合格成人改农、记一条账', () => {
    const { sim, people } = buildVillage();
    expect(ensureOccupations(sim, T)).toBe(9);
    const T2 = T + 24;
    people['P1'].alive = false;
    people['P1'].deathTick = T + 5;
    people['P1'].deathCause = '病';

    const changed = ensureOccupations(sim, T2);

    expect(changed).toBe(1);
    const occ = sim.civ.livelihood.occupations;
    expect(occ['P1']).toBeUndefined();
    // H1 里只剩 P2 合格（P3 孩子、P4 债劳、P14 已死）→ 从采食者改成农人，sinceTick 用新 tick
    expect(occ['P2']).toEqual({ job: 'farmer', sinceTick: T2 });
    // 其他户不动
    expect(occ['P5']).toEqual({ job: 'farmer', sinceTick: T });
    expect(occ['P8']).toEqual({ job: 'artisan', sinceTick: T });

    expect(sim.civ.livelihood.ledger).toHaveLength(10);
    expect(sim.civ.livelihood.ledger[9]).toEqual({
      id: 'LL10',
      tick: T2,
      settlementId: 'ST1',
      householdId: 'H1',
      kind: 'job',
      note: 'P2 成了农人'
    });
    expect(sim.revision).toBe(2);
    expectVillageInvariants(sim, T2);
  });

  it('改行：采食者/杂工后来学会手艺或狩猎，次日 dawn 改行记账；专门职业者不改行', () => {
    const people = [
      adult('A', 30, SK('F01'), { householdId: 'HA' }),
      adult('B', 28, {}, { householdId: 'HA' }),
      adult('C', 33, SK('F02'), { householdId: 'HA' }),
      adult('D', 40, SK('F04'), { householdId: 'HA' }),
      adult('E', 26, SK('L06'), { householdId: 'HA' })
    ];
    const sim = makeSim(people, [makeHousehold('HA', ['A', 'B', 'C', 'D', 'E'])]);
    const occ = sim.civ.livelihood.occupations;
    // 无田户开局：A 只有 F01 → 采食者；B 没技能 → 杂工；C 猎户；D 农人；E 匠人。
    occ['A'] = { job: 'forager', sinceTick: 100 };
    occ['B'] = { job: 'laborer', sinceTick: 100 };
    occ['C'] = { job: 'hunter', sinceTick: 100 };
    occ['D'] = { job: 'farmer', sinceTick: 100 };
    occ['E'] = { job: 'artisan', sinceTick: 100 };

    // 时间过去：采食者 A 学会了织造；杂工 B 学会狩猎；猎户 C 又学会手艺；农人 D 学会狩猎；匠人 E 学会狩猎。
    people[0].skills = SK('F01', 'L02');
    people[1].skills = SK('F02', 'F01');
    people[2].skills = SK('F02', 'L06');
    people[3].skills = SK('F04', 'F02');
    people[4].skills = SK('L06', 'F02');

    const T2 = T + 24;
    const changed = ensureOccupations(sim, T2);

    expect(changed).toBe(2);
    expect(occ['A']).toEqual({ job: 'artisan', sinceTick: T2 });
    expect(occ['B']).toEqual({ job: 'hunter', sinceTick: T2 });
    // 已有专门主业的人不改行（哪怕又学了别的）
    expect(occ['C']).toEqual({ job: 'hunter', sinceTick: 100 });
    expect(occ['D']).toEqual({ job: 'farmer', sinceTick: 100 });
    expect(occ['E']).toEqual({ job: 'artisan', sinceTick: 100 });
    expect(sim.civ.livelihood.ledger.map((l) => l.note)).toEqual(['A 成了匠人', 'B 成了猎户']);
    expect(sim.revision).toBe(1);
    expectVillageInvariants(sim, T2);

    // 幂等：再调不再改行
    expect(ensureOccupations(sim, T2)).toBe(0);
    expect(sim.civ.livelihood.ledger).toHaveLength(2);
    expect(sim.revision).toBe(1);
  });

  it('改行：采食者学会农耕 → 农人；只有 F01 或没有新技能的人不动，不记假账', () => {
    const people = [
      adult('A', 30, SK('F01'), { householdId: 'HB' }),
      adult('B', 28, SK('F01', 'F04'), { householdId: 'HB' }),
      adult('C', 35, {}, { householdId: 'HB' })
    ];
    const sim = makeSim(people, [makeHousehold('HB', ['A', 'B', 'C'])]);
    const occ = sim.civ.livelihood.occupations;
    occ['A'] = { job: 'forager', sinceTick: 100 };
    occ['B'] = { job: 'forager', sinceTick: 100 };
    occ['C'] = { job: 'laborer', sinceTick: 100 };

    const T2 = T + 48;
    expect(ensureOccupations(sim, T2)).toBe(1);
    expect(occ['A']).toEqual({ job: 'forager', sinceTick: 100 });
    expect(occ['B']).toEqual({ job: 'farmer', sinceTick: T2 });
    expect(occ['C']).toEqual({ job: 'laborer', sinceTick: 100 });
    expect(sim.civ.livelihood.ledger.map((l) => l.note)).toEqual(['B 成了农人']);
  });

  it('新合格成人按捕鱼技能分工：F03 → 渔户，F03+F04 也优先渔户；已有 fisher 不会被改回采食者', () => {
    const people = [
      adult('A', 30, SK('F03'), { householdId: 'HC' }),
      adult('B', 28, SK('F01', 'F03'), { householdId: 'HC' }),
      adult('C', 33, SK('F01'), { householdId: 'HC' }),
      adult('D', 40, SK('F02', 'F03'), { householdId: 'HC' }),
      adult('E', 26, SK('F04', 'F03'), { householdId: 'HC' })
    ];
    const sim = makeSim(people, [makeHousehold('HC', ['A', 'B', 'C', 'D', 'E'])]);
    const occ = sim.civ.livelihood.occupations;
    // 已有渔户 C 后来技能只剩 F01（旧记录仍在）：专门主业不改行。
    occ['C'] = { job: 'fisher', sinceTick: 100 };

    const changed = ensureOccupations(sim, T);

    expect(changed).toBe(4);
    expect(occ['A']).toEqual({ job: 'fisher', sinceTick: T });
    expect(occ['B']).toEqual({ job: 'fisher', sinceTick: T });
    expect(occ['C']).toEqual({ job: 'fisher', sinceTick: 100 });
    expect(occ['D']).toEqual({ job: 'hunter', sinceTick: T });
    expect(occ['E']).toEqual({ job: 'fisher', sinceTick: T });
    expect(occupationOf(sim, 'A')).toEqual({ job: 'fisher', label: '渔户', sinceTick: T });
    expect(occupationOf(sim, 'C')).toEqual({ job: 'fisher', label: '渔户', sinceTick: 100 });

    // 只给真正新增的四人记账，按户内成员顺序；已有 fisher 不记假账。
    const expectedLedger = [
      ['HC', 'A 成了渔户'],
      ['HC', 'B 成了渔户'],
      ['HC', 'D 成了猎户'],
      ['HC', 'E 成了渔户']
    ];
    expect(sim.civ.livelihood.ledger.map((l) => [l.householdId, l.note])).toEqual(expectedLedger);
    expect(sim.civ.livelihood.ledger.every((l) => l.kind === 'job')).toBe(true);
    expect(sim.revision).toBe(1);
    expectVillageInvariants(sim, T);

    // 幂等：再调不再改分工、不再记账。
    expect(ensureOccupations(sim, T)).toBe(0);
    expect(occ['C']).toEqual({ job: 'fisher', sinceTick: 100 });
    expect(sim.civ.livelihood.ledger).toHaveLength(4);
    expect(sim.revision).toBe(1);
  });

  it('改行：采食者/杂工后来学会捕鱼 → 渔户，记 kind=job 的账；猎户/农人/匠人/渔户学了捕鱼也不改行', () => {
    const people = [
      adult('A', 30, SK('F01'), { householdId: 'HD' }),
      adult('B', 28, {}, { householdId: 'HD' }),
      adult('C', 33, SK('F02'), { householdId: 'HD' }),
      adult('D', 40, SK('F04'), { householdId: 'HD' }),
      adult('E', 26, SK('L06'), { householdId: 'HD' }),
      adult('F', 24, SK('F03'), { householdId: 'HD' })
    ];
    const sim = makeSim(people, [makeHousehold('HD', ['A', 'B', 'C', 'D', 'E', 'F'])]);
    const occ = sim.civ.livelihood.occupations;
    occ['A'] = { job: 'forager', sinceTick: 100 };
    occ['B'] = { job: 'laborer', sinceTick: 100 };
    occ['C'] = { job: 'hunter', sinceTick: 100 };
    occ['D'] = { job: 'farmer', sinceTick: 100 };
    occ['E'] = { job: 'artisan', sinceTick: 100 };
    occ['F'] = { job: 'fisher', sinceTick: 100 };

    // 时间过去：采食者 A 学会捕鱼；杂工 B 学会捕鱼；其余专门职业者也都学会了捕鱼。
    people[0].skills = SK('F01', 'F03');
    people[1].skills = SK('F03', 'F01');
    people[2].skills = SK('F02', 'F03');
    people[3].skills = SK('F04', 'F03');
    people[4].skills = SK('L06', 'F03');
    people[5].skills = SK('F03', 'F01');

    const T2 = T + 24;
    const changed = ensureOccupations(sim, T2);

    expect(changed).toBe(2);
    expect(occ['A']).toEqual({ job: 'fisher', sinceTick: T2 });
    expect(occ['B']).toEqual({ job: 'fisher', sinceTick: T2 });
    // 已有专门主业的人不改行（哪怕新学的捕鱼在 chooseOccupation 里排得更前）。
    expect(occ['C']).toEqual({ job: 'hunter', sinceTick: 100 });
    expect(occ['D']).toEqual({ job: 'farmer', sinceTick: 100 });
    expect(occ['E']).toEqual({ job: 'artisan', sinceTick: 100 });
    expect(occ['F']).toEqual({ job: 'fisher', sinceTick: 100 });
    expect(sim.civ.livelihood.ledger).toHaveLength(2);
    expect(sim.civ.livelihood.ledger.map((l) => [l.kind, l.note])).toEqual([
      ['job', 'A 成了渔户'],
      ['job', 'B 成了渔户']
    ]);
    expect(sim.revision).toBe(1);
    expectVillageInvariants(sim, T2);

    // 幂等：再调不再改行。
    expect(ensureOccupations(sim, T2)).toBe(0);
    expect(sim.civ.livelihood.ledger).toHaveLength(2);
    expect(sim.revision).toBe(1);
  });

  it('没有家户 / 没有合格成人的空状态是安全的：返回 0，不记任何账', () => {
    const empty = makeSim([], []);
    expect(ensureOccupations(empty, T)).toBe(0);
    expect(empty.civ.livelihood.ledger).toEqual([]);
    expect(empty.revision).toBe(0);

    // 只有孩子和债劳的户：不分任何人
    const kids = makeSim(
      [adult('K1', 9, {}, { householdId: 'HK' }), adult('K2', 17, {}, { householdId: 'HK', bondId: 'BD1' })],
      [makeHousehold('HK', ['K1', 'K2'], ['FDK'])]
    );
    expect(ensureOccupations(kids, T)).toBe(0);
    expect(kids.civ.livelihood.occupations).toEqual({});
    expect(kids.civ.livelihood.ledger).toEqual([]);
    expect(kids.revision).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// shouldForage
// ---------------------------------------------------------------------------

describe('occupation / shouldForage：主业时代还要不要按旧规矩采集', () => {
  const foragerCase = (overrides: Partial<Person> = {}) => {
    const person = adult('S1', 30, {}, overrides);
    const sim = makeSim([person], [makeHousehold('H1', ['S1'], ['FD1'])]);
    return { sim, person, occ: sim.civ.livelihood.occupations };
  };

  it('常量与年龄门槛：不到 6 岁一律不采（不管定居与否）', () => {
    expect(SUBSISTENCE_FORAGE_AT).toBe(8);
    const { sim, person } = foragerCase();
    expect(shouldForage(sim, person, 0)).toBe(false);
    expect(shouldForage(sim, person, 5)).toBe(false);
    expect(shouldForage(sim, person, 5.99)).toBe(false);
    expect(shouldForage(sim, { ...person, settledTick: null }, 5)).toBe(false);
  });

  it('未定居 → 照旧采（哪怕有一条过期的 farmer 记录）；没有主业记录的成年人/未成年人 → 照旧采', () => {
    const { sim, person, occ } = foragerCase();
    // 未定居：回到原有散居采集行为
    expect(shouldForage(sim, person, 6)).toBe(true);
    expect(shouldForage(sim, { ...person, settledTick: null, carryingFood: 18 }, 30)).toBe(true);
    occ['S1'] = { job: 'farmer', sinceTick: T };
    expect(shouldForage(sim, { ...person, settledTick: null, carryingFood: 18 }, 30)).toBe(true);

    // 无主业记录：6 岁孩子、未成年人、未分配的大人，存粮再多也照旧
    delete occ['S1'];
    expect(shouldForage(sim, person, 6)).toBe(true);
    expect(shouldForage(sim, person, 15.9)).toBe(true);
    expect(shouldForage(sim, { ...person, carryingFood: 18 }, 30)).toBe(true);
    expect(shouldForage(sim, { ...person, carryingFood: 0 }, 30)).toBe(true);
  });

  it('采食者 → 照旧采；上限 18 份仍归 tryForage 管', () => {
    const { sim, person, occ } = foragerCase();
    occ['S1'] = { job: 'forager', sinceTick: T };
    for (const food of [0, 7, 8, 17, 18, 25]) {
      expect(shouldForage(sim, { ...person, carryingFood: food }, 30), `carryingFood=${food}`).toBe(true);
    }
  });

  it('其他主业（农人/猎户/渔户/匠人/杂工）：存粮 12 或 8 不去采，7 或更少才去兜底采', () => {
    const { sim, person, occ } = foragerCase();
    for (const job of ['farmer', 'hunter', 'fisher', 'artisan', 'laborer'] as const) {
      occ['S1'] = { job, sinceTick: T };
      expect(shouldForage(sim, { ...person, carryingFood: 12 }, 30), `${job}@12`).toBe(false);
      expect(shouldForage(sim, { ...person, carryingFood: 8 }, 30), `${job}@8`).toBe(false);
      expect(shouldForage(sim, { ...person, carryingFood: 7 }, 30), `${job}@7`).toBe(true);
      expect(shouldForage(sim, { ...person, carryingFood: 0 }, 30), `${job}@0`).toBe(true);
    }
  });

  it('未成年人/在役债劳即使带着旧职业记录也照旧采；自由成年人同样存粮下按主业让路', () => {
    const { sim, person, occ } = foragerCase();
    occ['S1'] = { job: 'farmer', sinceTick: T };
    expect(shouldForage(sim, { ...person, carryingFood: 18 }, 12)).toBe(true); // 未成年
    expect(shouldForage(sim, { ...person, bondId: 'BD1', carryingFood: 18 }, 30)).toBe(true); // 在役债劳
    expect(shouldForage(sim, { ...person, carryingFood: 18 }, 30)).toBe(false); // 自由成年 farmer
  });

  it('只读：不改 person、主业状态，也不要求 sim 有 rng', () => {
    const { sim, person, occ } = foragerCase();
    occ['S1'] = { job: 'farmer', sinceTick: T };
    const before = JSON.stringify({ person, occ });
    expect(shouldForage(sim, person, 30)).toBe(true);
    expect(shouldForage(sim, { ...person, carryingFood: 12 }, 30)).toBe(false);
    expect(JSON.stringify({ person, occ })).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// occupationOf
// ---------------------------------------------------------------------------

describe('occupation / occupationOf：读主业视图', () => {
  it('返回 {job,label,sinceTick}，label 是中文名；没有记录/人不存在 → null；返回副本', () => {
    const { sim } = buildVillage();
    expect(occupationOf(sim, 'P1')).toBeNull(); // 分工前
    expect(ensureOccupations(sim, T)).toBe(9);

    expect(occupationOf(sim, 'P1')).toEqual({ job: 'farmer', label: '农人', sinceTick: T });
    expect(occupationOf(sim, 'P2')).toEqual({ job: 'forager', label: '采食者', sinceTick: T });
    expect(occupationOf(sim, 'P6')).toEqual({ job: 'hunter', label: '猎户', sinceTick: T });
    expect(occupationOf(sim, 'P8')).toEqual({ job: 'artisan', label: '匠人', sinceTick: T });
    expect(occupationOf(sim, 'P10')).toEqual({ job: 'laborer', label: '杂工', sinceTick: T });

    // 没主业：孩子、在役债劳、未定居、户册外的人、不存在的人、空状态
    for (const pid of ['P3', 'P4', 'P12', 'P13', 'NO_SUCH_PERSON']) {
      expect(occupationOf(sim, pid), pid).toBeNull();
    }
    expect(occupationOf(makeSim([], []), 'NO_SUCH_PERSON')).toBeNull();

    // 副本：改返回值不污染状态
    const view = occupationOf(sim, 'P1')!;
    view.job = 'laborer';
    view.label = '改过了';
    view.sinceTick = -1;
    expect(occupationOf(sim, 'P1')).toEqual({ job: 'farmer', label: '农人', sinceTick: T });
    expect(sim.civ.livelihood.occupations['P1']).toEqual({ job: 'farmer', sinceTick: T });
  });
});
