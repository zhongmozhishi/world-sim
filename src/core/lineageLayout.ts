import type { LifeLineageEdge, LifeLineageNode, LifeLineageView } from './contracts.js';

export const LINEAGE_GENERATIONS: number[] = [-2, -1, 0, 1, 2];

export const LINEAGE_GENERATION_LABELS: Record<number, string> = {
  '-2': '祖辈',
  '-1': '父辈',
  '0': '同辈',
  '1': '子女辈',
  '2': '孙辈'
};

export interface LineageColumn {
  generation: number;
  label: string;
  nodes: LifeLineageNode[];
}

export interface LineageLayout {
  columns: LineageColumn[];
  edges: LifeLineageEdge[];
}

function clampGeneration(generation: number): number {
  if (!Number.isFinite(generation)) return 0;
  const whole = Math.trunc(generation);
  if (whole <= -2) return -2;
  if (whole >= 2) return 2;
  return whole;
}

/**
 * Pure layout for the five-generation lineage tree.
 *
 * With no explicit `visibleGenerations`, a real lineage always shows all five
 * columns. An empty or single-person view keeps only the focus column so the
 * caller can render its "nothing to draw yet" state without inventing people.
 * Passing `LINEAGE_GENERATIONS` explicitly always yields all five columns.
 */
export function buildLineageLayout(
  lineage: LifeLineageView,
  visibleGenerations?: number[]
): LineageLayout {
  const visible =
    visibleGenerations === undefined
      ? lineage.nodes.length <= 1
        ? [0]
        : [...LINEAGE_GENERATIONS]
      : LINEAGE_GENERATIONS.filter((generation) => visibleGenerations.includes(generation));

  const nodesByGeneration = new Map<number, LifeLineageNode[]>();
  for (const generation of visible) nodesByGeneration.set(generation, []);

  const seen = new Set<string>();
  const uniqueNodes: LifeLineageNode[] = [];
  for (const node of lineage.nodes) {
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    uniqueNodes.push(node);
  }
  const isFocus = (node: LifeLineageNode): boolean => node.focus || node.id === lineage.focusId;
  for (const node of uniqueNodes) {
    const generation = isFocus(node) ? 0 : clampGeneration(node.generation);
    nodesByGeneration.get(generation)?.push(node);
  }

  // Focus leads 同辈; every other node keeps its original input order.
  const peers = nodesByGeneration.get(0);
  if (peers) {
    const focusIndex = peers.findIndex(isFocus);
    if (focusIndex > 0) {
      const [focus] = peers.splice(focusIndex, 1);
      peers.unshift(focus);
    }
  }

  const columns: LineageColumn[] = LINEAGE_GENERATIONS.filter((g) => nodesByGeneration.has(g)).map(
    (generation) => ({
      generation,
      label: LINEAGE_GENERATION_LABELS[generation],
      nodes: nodesByGeneration.get(generation) ?? []
    })
  );

  const visibleIds = new Set(columns.flatMap((column) => column.nodes.map((node) => node.id)));
  const seenEdges = new Set<string>();
  const edges: LifeLineageEdge[] = [];
  for (const edge of lineage.edges) {
    if (edge.from === edge.to || !visibleIds.has(edge.from) || !visibleIds.has(edge.to)) continue;
    const key =
      edge.kind === 'partner'
        ? `partner|${[edge.from, edge.to].sort().join('|')}`
        : `parent|${edge.from}|${edge.to}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    edges.push(edge);
  }

  return { columns, edges };
}
