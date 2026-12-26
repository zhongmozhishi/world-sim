import { describe, expect, it } from 'vitest';
import type { LifeLineageEdge, LifeLineageNode, LifeLineageView } from '../src/core/contracts.js';
import { buildLineageLayout, LINEAGE_GENERATIONS } from '../src/core/lineageLayout.js';

function node(
  id: string,
  generation: number,
  relation: string,
  focus = false
): LifeLineageNode {
  return {
    id,
    name: id,
    sex: 'f',
    alive: true,
    birthTick: -30 * 360,
    deathTick: null,
    deathCause: null,
    ageYears: 30,
    generation,
    relation,
    focus
  };
}

function lineageOf(
  nodes: LifeLineageNode[],
  edges: LifeLineageEdge[] = [],
  focusId = nodes.find((n) => n.focus)?.id ?? nodes[0]?.id ?? 'missing'
): LifeLineageView {
  return { focusId, nodes, edges };
}

describe('lineage five-generation layout', () => {
  it('lays out the five generation columns in fixed order and labels them', () => {
    const layout = buildLineageLayout(lineageOf([node('me', 0, '本人', true), node('mom', -1, '母亲')]));
    expect(LINEAGE_GENERATIONS).toEqual([-2, -1, 0, 1, 2]);
    expect(layout.columns.map((c) => c.generation)).toEqual(LINEAGE_GENERATIONS);
    expect(layout.columns.map((c) => c.label)).toEqual(['祖辈', '父辈', '同辈', '子女辈', '孙辈']);
  });

  it('places focus first in generation 0, keeps every other column in input order, and loses nobody', () => {
    // Deliberately put 同辈 before 本人 in input so focus-first is not an accident of input order.
    const nodes = [
      node('sis', 0, '兄弟姐妹'),
      node('mom', -1, '母亲'),
      node('me', 0, '本人', true),
      node('dad', -1, '父亲'),
      node('partner', 0, '伴侣'),
      node('gma', -2, '祖辈'),
      node('kid', 1, '子女'),
      node('grand', 2, '孙辈'),
      node('kid2', 1, '子女')
    ];
    const before = JSON.stringify(nodes);
    const layout = buildLineageLayout(lineageOf(nodes));
    expect(layout.columns.map((c) => c.generation)).toEqual([-2, -1, 0, 1, 2]);
    expect(layout.columns.map((c) => c.nodes.map((n) => n.id))).toEqual([
      ['gma'],
      ['mom', 'dad'],
      ['me', 'sis', 'partner'],
      ['kid', 'kid2'],
      ['grand']
    ]);
    expect(layout.columns.flatMap((c) => c.nodes).map((n) => n.id).sort()).toEqual(
      nodes.map((n) => n.id).sort()
    );
    expect(JSON.stringify(nodes)).toBe(before);
  });

  it('clamps deep ancestors into 祖辈, deep descendants into 孙辈, and never duplicates a node', () => {
    const nodes = [
      node('gg', -4, '祖辈'),
      node('gg2', -3, '祖辈'),
      node('gm', -2, '祖辈'),
      node('me', 0, '本人', true),
      node('ggkid', 3, '孙辈'),
      node('ggkid2', 4, '孙辈'),
      node('ggkid2-again', 4, '孙辈'),
      node('gm', -2, '重复行') // same id should still appear once
    ];
    const layout = buildLineageLayout(lineageOf(nodes));
    expect(layout.columns.map((c) => c.generation)).toEqual([-2, -1, 0, 1, 2]);
    expect(layout.columns.map((c) => c.nodes.map((n) => n.id))).toEqual([
      ['gg', 'gg2', 'gm'],
      [],
      ['me'],
      [],
      ['ggkid', 'ggkid2', 'ggkid2-again']
    ]);
    expect(layout.columns.flatMap((c) => c.nodes)).toHaveLength(7);
  });

  it('keeps focus in column 0 even if input marks it otherwise', () => {
    const layout = buildLineageLayout(
      lineageOf([node('me', 2, '本人', true), node('kid', 1, '子女')], [], 'me')
    );
    expect(layout.columns.find((c) => c.generation === 0)?.nodes.map((n) => n.id)).toEqual(['me']);
    expect(layout.columns.find((c) => c.generation === 1)?.nodes.map((n) => n.id)).toEqual(['kid']);
  });

  it('filters invalid and self edges, keeps parent direction and partner slot, and deduplicates edges', () => {
    const nodes = [node('gm', -2, '祖辈'), node('mom', -1, '母亲'), node('me', 0, '本人', true), node('partner', 0, '伴侣')];
    const edges: LifeLineageEdge[] = [
      { from: 'mom', to: 'me', kind: 'parent' },
      { from: 'mom', to: 'me', kind: 'parent' },
      { from: 'me', to: 'partner', kind: 'partner' },
      { from: 'partner', to: 'me', kind: 'partner' },
      { from: 'partner', to: 'me', kind: 'parent' },
      { from: 'ghost', to: 'me', kind: 'parent' },
      { from: 'me', to: 'ghost', kind: 'parent' },
      { from: 'me', to: 'me', kind: 'parent' },
      { from: 'gm', to: 'mom', kind: 'parent' },
      { from: 'gm', to: 'me', kind: 'parent' },
      { from: 'me', to: 'gm', kind: 'partner' }
    ];
    const layout = buildLineageLayout(lineageOf(nodes, edges));
    expect(layout.edges).toEqual([
      { from: 'mom', to: 'me', kind: 'parent' },
      { from: 'me', to: 'partner', kind: 'partner' },
      { from: 'partner', to: 'me', kind: 'parent' },
      { from: 'gm', to: 'mom', kind: 'parent' },
      { from: 'gm', to: 'me', kind: 'parent' },
      { from: 'me', to: 'gm', kind: 'partner' }
    ]);
  });

  it('returns only a generation-0 column for an empty or solitary lineage, with no fabricated edges', () => {
    const empty = buildLineageLayout(lineageOf([], [{ from: 'a', to: 'b', kind: 'parent' }]));
    expect(empty.columns.map((c) => c.generation)).toEqual([0]);
    expect(empty.columns[0].nodes).toEqual([]);
    expect(empty.edges).toEqual([]);
    const solo = buildLineageLayout(lineageOf([node('me', 0, '本人', true)], [{ from: 'me', to: 'x', kind: 'partner' }]));
    expect(solo.columns.map((c) => c.generation)).toEqual([0]);
    expect(solo.columns[0].nodes.map((n) => n.id)).toEqual(['me']);
    expect(solo.edges).toEqual([]);
  });

  it('honours visibleGenerations in canonical order and only emits edges among the visible nodes', () => {
    const nodes = [node('gm', -2, '祖辈'), node('mom', -1, '母亲'), node('me', 0, '本人', true), node('kid', 1, '子女')];
    const edges: LifeLineageEdge[] = [
      { from: 'gm', to: 'mom', kind: 'parent' },
      { from: 'mom', to: 'me', kind: 'parent' },
      { from: 'me', to: 'kid', kind: 'parent' }
    ];
    const sub = buildLineageLayout(lineageOf(nodes, edges), [2, 0, -1, -1, 99]);
    expect(sub.columns.map((c) => c.generation)).toEqual([-1, 0, 2]);
    expect(sub.columns.flatMap((c) => c.nodes).map((n) => n.id)).toEqual(['mom', 'me']);
    expect(sub.edges).toEqual([{ from: 'mom', to: 'me', kind: 'parent' }]);
    const emptySelection = buildLineageLayout(lineageOf(nodes, edges), []);
    expect(emptySelection.columns).toEqual([]);
    expect(emptySelection.edges).toEqual([]);
  });
});
