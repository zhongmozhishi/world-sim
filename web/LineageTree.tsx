import { useEffect, useMemo, useRef, useState } from 'react';
import type { LifeLineageEdge, LifeLineageView } from '../src/core/contracts.js';
import { LINEAGE_GENERATIONS, buildLineageLayout } from '../src/core/lineageLayout.js';

const CARD_W = 92;
const CARD_H = 72;
const ROW_GAP = 12;
const COL_GAP = 38;
const COL_STEP = CARD_W + COL_GAP;
const PAD_X = 12;
const PAD_RIGHT = 28;
const HEADER_H = 42;
const ROW_STEP = CARD_H + ROW_GAP;

// The dossier briefly unmounts while a newly selected person loads. Remember
// this one display choice in the tab so an open tree stays open across kin.
let rememberedExpansion = false;

interface NodeBox {
  x: number;
  y: number;
}

function boxAt(columnIndex: number, rowIndex: number): NodeBox {
  return {
    x: PAD_X + columnIndex * COL_STEP,
    y: HEADER_H + rowIndex * ROW_STEP
  };
}

function edgePath(edge: LifeLineageEdge, a: NodeBox, b: NodeBox): string {
  if (edge.kind === 'partner') {
    if (Math.abs(a.x - b.x) < 1) {
      const laneX = a.x + CARD_W + 10;
      const y1 = a.y + CARD_H / 2;
      const y2 = b.y + CARD_H / 2;
      return `M ${a.x + CARD_W} ${y1} H ${laneX} V ${y2} H ${b.x + CARD_W}`;
    }
    const left = a.x < b.x ? a : b;
    const right = left === a ? b : a;
    const x1 = left.x + CARD_W;
    const y1 = left.y + CARD_H / 2;
    const x2 = right.x;
    const y2 = right.y + CARD_H / 2;
    const mid = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
  }

  if (Math.abs(a.x - b.x) >= 1) {
    const forward = a.x < b.x;
    const x1 = forward ? a.x + CARD_W : a.x;
    const y1 = a.y + CARD_H / 2;
    const x2 = forward ? b.x : b.x + CARD_W;
    const y2 = b.y + CARD_H / 2;
    const dx = Math.max(22, Math.abs(x2 - x1) * 0.42) * (forward ? 1 : -1);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }

  const x = a.x + CARD_W / 2;
  const y1 = a.y + CARD_H;
  const y2 = b.y;
  const dy = Math.max(16, Math.abs(y2 - y1) * 0.4);
  return `M ${x} ${y1} C ${x} ${y1 + dy}, ${x} ${y2 - dy}, ${x} ${y2}`;
}

export function LineageTree({
  lineage,
  onSelectPerson
}: {
  lineage: LifeLineageView;
  onSelectPerson: (id: string) => void;
}) {
  const [expanded, setExpandedState] = useState(rememberedExpansion);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const canDraw = lineage.nodes.length > 1;
  const layout = useMemo(
    () => buildLineageLayout(lineage, LINEAGE_GENERATIONS),
    [lineage]
  );
  const positions = useMemo(() => {
    const boxes = new Map<string, NodeBox>();
    layout.columns.forEach((column, columnIndex) => {
      column.nodes.forEach((node, rowIndex) => {
        boxes.set(node.id, boxAt(columnIndex, rowIndex));
      });
    });
    return boxes;
  }, [layout]);
  const maxRows = Math.max(1, ...layout.columns.map((column) => column.nodes.length));
  const canvasWidth = PAD_X + layout.columns.length * CARD_W +
    Math.max(0, layout.columns.length - 1) * COL_GAP + PAD_RIGHT;
  const canvasHeight = HEADER_H + maxRows * CARD_H + (maxRows - 1) * ROW_GAP + 12;
  const paths = layout.edges.flatMap((edge, index) => {
    const a = positions.get(edge.from);
    const b = positions.get(edge.to);
    if (!a || !b) return [];
    return [{
      key: `${edge.kind}|${edge.from}|${edge.to}|${index}`,
      edge,
      d: edgePath(edge, a, b)
    }];
  });
  const focusColumn = layout.columns.findIndex((column) =>
    column.nodes.some((node) => node.focus || node.id === lineage.focusId)
  );

  useEffect(() => {
    if (!expanded || !canDraw || focusColumn < 0) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const focusCenter = PAD_X + focusColumn * COL_STEP + CARD_W / 2;
    scroller.scrollLeft = Math.max(0, Math.round(focusCenter - scroller.clientWidth / 2));
  }, [expanded, canDraw, focusColumn]);

  return (
    <div className="life-lineage-tree">
      <div className="lineage-tree-bar">
        <button
          type="button"
          className="lineage-tree-toggle"
          aria-expanded={canDraw && expanded}
          aria-controls={canDraw ? 'lineage-tree-region' : undefined}
          disabled={!canDraw}
          onClick={() =>
            setExpandedState((value) => {
              rememberedExpansion = !value;
              return !value;
            })
          }
        >
          <span className="lineage-tree-caret" aria-hidden="true">
            {expanded && canDraw ? '−' : '+'}
          </span>
          {expanded && canDraw ? '收起世系图' : '展开世系图'}
        </button>
        <span className="lineage-tree-legend" aria-hidden={!expanded || !canDraw}>
          <i className="is-parent" aria-hidden="true" /> 亲子
          <i className="is-partner" aria-hidden="true" /> 伴侣
        </span>
      </div>
      {!canDraw ? (
        <p className="lineage-tree-empty">
          {lineage.nodes.length === 0
            ? '还没有可展开的世系记录。'
            : '只有本人，尚无世系可画；还没有可展开的世系记录。'}
        </p>
      ) : null}
      {canDraw && expanded ? (
        <div
          className="lineage-tree-scroll"
          id="lineage-tree-region"
          ref={scrollerRef}
          role="region"
          aria-label="五列世系图，可横向滚动"
          tabIndex={0}
        >
          <div
            className="lineage-tree-canvas"
            data-lineage-tree="true"
            data-columns={layout.columns.length}
            style={{ width: canvasWidth, height: canvasHeight }}
          >
            <svg
              className="lineage-tree-edges"
              width={canvasWidth}
              height={canvasHeight}
              viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
              aria-hidden="true"
            >
              {paths.map((item) => (
                <path
                  key={item.key}
                  className={`lineage-edge is-${item.edge.kind}`}
                  data-edge-kind={item.edge.kind}
                  data-from={item.edge.from}
                  data-to={item.edge.to}
                  d={item.d}
                />
              ))}
            </svg>
            {layout.columns.map((column, columnIndex) => (
              <div
                className="lineage-tree-column-heading"
                data-generation={column.generation}
                key={`heading-${column.generation}`}
                style={{
                  left: PAD_X + columnIndex * COL_STEP,
                  top: 8,
                  width: CARD_W
                }}
              >
                <span>{column.label}</span>
                <small>{column.nodes.length} 人</small>
              </div>
            ))}
            {layout.columns.map((column, columnIndex) => {
              const x = PAD_X + columnIndex * COL_STEP;
              if (column.nodes.length === 0) {
                return (
                  <span
                    className="lineage-tree-column-empty"
                    key={`empty-${column.generation}`}
                    style={{ left: x, top: HEADER_H, width: CARD_W, height: CARD_H }}
                  >
                    无记录
                  </span>
                );
              }
              return column.nodes.map((node, rowIndex) => {
                const box = boxAt(columnIndex, rowIndex);
                const isFocus = node.focus || node.id === lineage.focusId;
                const displayName = node.name.split('（', 1)[0];
                const label = `${node.name} · ${node.relation} · 约 ${Math.round(node.ageYears)} 岁${
                  node.alive ? '' : '（已故）'
                }`;
                const title = node.deathCause
                  ? `${node.name} · ${node.relation} · 已故：${node.deathCause}`
                  : label;
                return (
                  <button
                    type="button"
                    key={node.id}
                    className={`lineage-tree-node is-${node.sex} ${
                      isFocus ? 'is-focus' : ''
                    } ${node.alive ? '' : 'is-dead'}`}
                    style={{
                      left: box.x,
                      top: box.y,
                      width: CARD_W,
                      height: CARD_H
                    }}
                    data-lineage-node={node.id}
                    disabled={isFocus}
                    aria-current={isFocus ? 'true' : undefined}
                    aria-label={label}
                    title={title}
                    onClick={() => {
                      if (!isFocus) onSelectPerson(node.id);
                    }}
                  >
                    <span className="lineage-tree-node-top">
                      <strong>{displayName}</strong>
                      <span className={`lineage-tree-node-sex is-${node.sex}`}>
                        {node.sex === 'f' ? '女' : '男'}
                      </span>
                    </span>
                    <span className="lineage-tree-node-relation">{node.relation}</span>
                    <span className="lineage-tree-node-age">
                      约 {Math.round(node.ageYears)} 岁{node.alive ? '' : ' · 已故'}
                    </span>
                  </button>
                );
              });
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
