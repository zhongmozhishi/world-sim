import { ageYearsAt } from './calendar.js';
import type { CivicState } from './civ.js';
import type {
  KinCommunityView,
  KinshipOverview,
  Person,
  PersonKinView,
  Settlement
} from './contracts.js';
import { givenNamePart } from './naming.js';

const ADULT_YEARS = 16;
const RECENT_FEED_WINDOW = 72;

export interface KinshipInput {
  people: Person[];
  byId: Map<string, Person>;
  civic: CivicState;
  settlements: Settlement[];
  worldSize: number;
  tick: number;
}

/** Follow only recorded mother links. A missing/unknown mother ends the chain. */
export function maternalRoot(person: Person, byId: Map<string, Person>): Person {
  let current = person;
  const seen = new Set<string>();
  while (!seen.has(current.id)) {
    seen.add(current.id);
    const mother = current.relations.find((r) => r.kind === 'mother');
    const next = mother ? byId.get(mother.otherId) : undefined;
    if (!next) return current;
    current = next;
  }
  // Defensive fallback for an impossible cycle in a hand-edited save.
  return current;
}

export function maternalGeneration(person: Person, byId: Map<string, Person>): number {
  let current = person;
  let depth = 0;
  const seen = new Set<string>();
  while (!seen.has(current.id)) {
    seen.add(current.id);
    const mother = current.relations.find((r) => r.kind === 'mother');
    const next = mother ? byId.get(mother.otherId) : undefined;
    if (!next) return depth;
    current = next;
    depth++;
  }
  return depth;
}

/** Conservative close-kin test for an initial pairing rule: parents, children, siblings and shared mother's line. */
export function areCloseKin(a: Person, b: Person, byId: Map<string, Person>): boolean {
  if (a.id === b.id) return true;
  const aParents = new Set(
    a.relations.filter((r) => r.kind === 'mother' || r.kind === 'father').map((r) => r.otherId)
  );
  const bParents = new Set(
    b.relations.filter((r) => r.kind === 'mother' || r.kind === 'father').map((r) => r.otherId)
  );
  for (const parentId of aParents) if (bParents.has(parentId)) return true;
  if (aParents.has(b.id) || bParents.has(a.id)) return true;
  return maternalRoot(a, byId).id === maternalRoot(b, byId).id;
}

/**
 * Observe a small matrilineal kin group without storing a clan id or changing any stage.
 * A group is listed only while at least two co-resident adults from two households share a
 * living mother-line within three home cells. Shared feeding is reported if the ledger has it;
 * it is not assumed, and common ownership / a council is explicitly not claimed.
 */
export function buildKinshipOverview(input: KinshipInput): KinshipOverview {
  const { people, byId, civic, settlements, worldSize, tick } = input;
  const rootOf = new Map<string, Person>();
  const alive = people.filter((p) => p.alive);
  for (const p of alive) rootOf.set(p.id, maternalRoot(p, byId));
  const maternalRoots = new Set([...rootOf.values()].map((p) => p.id)).size;

  let coResidentParentChildLinks = 0;
  const linkSeen = new Set<string>();
  for (const child of alive) {
    if (!child.settlementId) continue;
    for (const rel of child.relations) {
      if (rel.kind !== 'mother' && rel.kind !== 'father') continue;
      const parent = byId.get(rel.otherId);
      if (!parent?.alive || parent.settlementId !== child.settlementId) continue;
      const key = `${child.id}|${parent.id}`;
      if (!linkSeen.has(key)) {
        linkSeen.add(key);
        coResidentParentChildLinks++;
      }
    }
  }

  const minorIdsByRoot = new Map<string, Set<string>>();
  const minorCountByRoot = new Map<string, number>();
  for (const p of alive) {
    if (ageYearsAt(p.birthTick, tick) >= ADULT_YEARS) continue;
    const rootId = rootOf.get(p.id)!.id;
    let set = minorIdsByRoot.get(rootId);
    if (!set) minorIdsByRoot.set(rootId, (set = new Set()));
    set.add(p.id);
    minorCountByRoot.set(rootId, (minorCountByRoot.get(rootId) ?? 0) + 1);
  }

  const settlementsById = new Map(settlements.map((s) => [s.id, s]));
  const bySettlementRoot = new Map<string, Person[]>();
  for (const p of alive) {
    if (!p.settledTick || !p.settlementId || p.homeCell === null) continue;
    if (ageYearsAt(p.birthTick, tick) < ADULT_YEARS) continue;
    const key = `${p.settlementId}|${rootOf.get(p.id)!.id}`;
    const group = bySettlementRoot.get(key);
    if (group) group.push(p);
    else bySettlementRoot.set(key, [p]);
  }

  const communities: KinCommunityView[] = [];
  for (const [key, peopleInGroup] of [...bySettlementRoot.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const [settlementId, rootId] = key.split('|');
    const root = byId.get(rootId);
    if (!root) continue;
    const parents = new Map(peopleInGroup.map((p) => [p.id, p.id]));
    const find = (id: string): string => {
      let x = id;
      while (parents.get(x) !== x) x = parents.get(x)!;
      let y = id;
      while (parents.get(y) !== x) {
        const next = parents.get(y)!;
        parents.set(y, x);
        y = next;
      }
      return x;
    };
    for (let i = 0; i < peopleInGroup.length; i++) {
      const a = peopleInGroup[i];
      const ac = a.homeCell!;
      const ax = ac % worldSize;
      const az = Math.floor(ac / worldSize);
      for (let j = i + 1; j < peopleInGroup.length; j++) {
        const b = peopleInGroup[j];
        const bc = b.homeCell!;
        const bx = bc % worldSize;
        const bz = Math.floor(bc / worldSize);
        if (Math.max(Math.abs(ax - bx), Math.abs(az - bz)) <= 3) parents.set(find(a.id), find(b.id));
      }
    }
    const clusters = new Map<string, Person[]>();
    for (const p of peopleInGroup) {
      const k = find(p.id);
      if (!clusters.has(k)) clusters.set(k, []);
      clusters.get(k)!.push(p);
    }
    const minors = minorCountByRoot.get(rootId) ?? 0;
    const minorIds = minorIdsByRoot.get(rootId) ?? new Set<string>();
    const feedLines = civic.ledger.filter(
      (line) =>
        line.reason === 'consumption' &&
        !!line.consumerId &&
        minorIds.has(line.consumerId) &&
        line.tick <= tick &&
        line.tick >= tick - RECENT_FEED_WINDOW
    );
    const firstFedTick = feedLines.length ? Math.min(...feedLines.map((line) => line.tick)) : null;
    const fedMinors = new Set(feedLines.map((line) => line.consumerId)).size;
    for (const cluster of clusters.values()) {
      const households = new Set(cluster.map((p) => p.householdId).filter(Boolean)).size;
      if (cluster.length < 2 || households < 2) continue;
      const stem = givenNamePart(root);
      const deepest = Math.max(
        ...[...rootOf.entries()]
          .filter(([, r]) => r.id === rootId)
          .map(([id]) => maternalGeneration(byId.get(id)!, byId))
      );
      const settlement = settlementsById.get(settlementId);
      communities.push({
        id: key,
        settlementId,
        settlementName: settlement?.name ?? settlementId,
        stem,
        displayName: `${stem}之后`,
        generations: deepest + 1,
        adults: cluster.length,
        households,
        minors,
        fedMinors,
        recentFeedings: feedLines.length,
        firstFedTick,
        evidence: [
          `同住 ${settlement?.name ?? settlementId} 的 ${cluster.length} 名成年人，分属 ${households} 户，母系同出${stem}`,
          feedLines.length
            ? `近 ${RECENT_FEED_WINDOW} 时辰有 ${feedLines.length} 笔户仓供粮，惠及 ${fedMinors} 名同根未成年人`
            : '尚未观测到以户仓为同根未成年人供粮的记录',
          '这里只认亲缘共居；未记录亲缘组共同财产、成员权或议事会，不称公社'
        ]
      });
    }
  }

  return { maternalRoots, coResidentParentChildLinks, communities };
}

export function buildPersonKinView(
  person: Person,
  byId: Map<string, Person>,
  overview?: KinshipOverview
): PersonKinView {
  const root = maternalRoot(person, byId);
  const communityId =
    overview?.communities.find(
      (c) => c.settlementId === person.settlementId && c.id.endsWith(`|${root.id}`)
    )?.id ?? null;
  return {
    rootId: root.id,
    rootName: root.name,
    rootGivenName: givenNamePart(root),
    generation: maternalGeneration(person, byId),
    communityId
  };
}
