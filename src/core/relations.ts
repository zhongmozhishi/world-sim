import type { Person, RelationKind, RelationView } from './contracts.js';

const RELATION_LABELS: Record<RelationKind, string> = {
  partner: '伴侣',
  'co-parent': '共育者',
  child: '子女',
  father: '父亲',
  mother: '母亲'
};

/** Closest social ties first, then blood kin; within a kind, larger counts/intensity first. */
const RELATION_ORDER: Record<RelationKind, number> = {
  partner: 0,
  'co-parent': 1,
  child: 2,
  father: 3,
  mother: 4
};

export function relationLabel(kind: RelationKind): string {
  return RELATION_LABELS[kind];
}

/**
 * Project stored person records into the profile's relationship list.
 *
 * The stored relations are the source of truth for direct parents/children and
 * partners. Shared parenthood is a separate fact: two people can have children
 * together without being each other's partner, and one person can have several
 * co-parents. Derive those links from both parents recorded on each child so old
 * saves expose them too, without adding a second writable copy.
 */
export function buildRelationViews(person: Person, byId: ReadonlyMap<string, Person>): RelationView[] {
  const sharedByOther = new Map<string, number>();
  for (const relation of person.relations) {
    if (relation.kind !== 'child') continue;
    const child = byId.get(relation.otherId);
    if (!child) continue;
    const otherParents = new Set<string>();
    for (const parentLink of child.relations) {
      if (parentLink.kind !== 'mother' && parentLink.kind !== 'father') continue;
      if (parentLink.otherId !== person.id) otherParents.add(parentLink.otherId);
    }
    for (const otherId of otherParents) {
      sharedByOther.set(otherId, (sharedByOther.get(otherId) ?? 0) + 1);
    }
  }

  const views: RelationView[] = person.relations.map((relation) => {
    const other = byId.get(relation.otherId);
    const view: RelationView = {
      otherId: relation.otherId,
      otherName: other?.name ?? relation.otherId,
      kind: relation.kind,
      label: relationLabel(relation.kind),
      intensity: relation.intensity,
      otherAlive: other?.alive ?? false
    };
    if (relation.kind === 'partner') {
      const shared = sharedByOther.get(relation.otherId);
      if (shared) view.sharedChildren = shared;
    }
    return view;
  });

  for (const [otherId, sharedChildren] of sharedByOther) {
    if (views.some((v) => v.otherId === otherId && (v.kind === 'partner' || v.kind === 'co-parent'))) continue;
    const other = byId.get(otherId);
    views.push({
      otherId,
      otherName: other?.name ?? otherId,
      kind: 'co-parent',
      label: relationLabel('co-parent'),
      intensity: 0,
      otherAlive: other?.alive ?? false,
      sharedChildren
    });
  }

  return views.sort(
    (a, b) =>
      RELATION_ORDER[a.kind] - RELATION_ORDER[b.kind] ||
      (b.sharedChildren ?? 0) - (a.sharedChildren ?? 0) ||
      b.intensity - a.intensity ||
      a.otherId.localeCompare(b.otherId)
  );
}
