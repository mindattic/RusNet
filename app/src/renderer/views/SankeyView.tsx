import { useEffect, useMemo, useRef, useState } from "react";
import { CATEGORY_CUE } from "../a11y/category";
import { Pane } from "../a11y/panes";
import { GRAPHIC_MIN_ALPHA } from "../a11y/tokens";
import { useActiveOptions } from "../a11y/useActiveOptions";
import { host } from "../host";
import { EdgeDetail, edgeLabel } from "./EdgeDetail";
import { CATEGORY_COLOR, DEEPSEA, buildFlowGraph, type FlowBox, type FlowEdge } from "../graph-shared";

const MAX_PROCESSES = 20;
const MAX_DESTINATIONS = 14;
const BOX_W = 14;
const GAP = 6;
const LEFT_X = 140;
const RIGHT_X_FROM_END = 140;

interface Placed {
  box: FlowBox;
  y0: number;
  y1: number;
}

export function SankeyView() {
  const devices = host.useHostState("network.devices", []);
  const connections = host.useHostState("network.connections", []);
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 600 });
  const [selected, setSelected] = useState<FlowEdge | null>(null);

  useEffect(() => {
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setSize({ w: r.width, h: r.height });
    });
    if (containerRef.current) ro.observe(containerRef.current);
    return () => {
      ro.disconnect();
    };
  }, []);

  const { leftPlaced, rightPlaced, ribbons } = useMemo(() => {
    const { processes, destinations, edges } = buildFlowGraph(devices, connections);
    const left = processes.slice(0, MAX_PROCESSES);
    const right = destinations.slice(0, MAX_DESTINATIONS);
    const leftIds = new Set(left.map((b) => b.id));
    const rightIds = new Set(right.map((b) => b.id));
    const kept = edges.filter((e) => leftIds.has(e.fromId) && rightIds.has(e.toId));

    const totalLeft = left.reduce((s, b) => s + b.count, 0) || 1;
    const totalRight = right.reduce((s, b) => s + b.count, 0) || 1;
    const usableH = size.h - 60 - GAP * Math.max(left.length, right.length);
    const pxPerUnitLeft = usableH / totalLeft;
    const pxPerUnitRight = usableH / totalRight;

    const leftPlaced: Placed[] = [];
    let cursor = 40;
    for (const b of left) {
      const h = Math.max(3, b.count * pxPerUnitLeft);
      leftPlaced.push({ box: b, y0: cursor, y1: cursor + h });
      cursor += h + GAP;
    }
    const rightPlaced: Placed[] = [];
    cursor = 40;
    for (const b of right) {
      const h = Math.max(3, b.count * pxPerUnitRight);
      rightPlaced.push({ box: b, y0: cursor, y1: cursor + h });
      cursor += h + GAP;
    }

    const leftCursor = new Map(leftPlaced.map((p) => [p.box.id, p.y0]));
    const rightCursor = new Map(rightPlaced.map((p) => [p.box.id, p.y0]));
    const leftById = new Map(leftPlaced.map((p) => [p.box.id, p]));
    const rightById = new Map(rightPlaced.map((p) => [p.box.id, p]));

    const ribbons = kept
      .sort((a, b) => a.fromId.localeCompare(b.fromId) || a.toId.localeCompare(b.toId))
      .flatMap((e) => {
        const lp = leftById.get(e.fromId);
        const rp = rightById.get(e.toId);
        if (!lp || !rp) return [];
        const lh = Math.max(1, (e.weight / lp.box.count) * (lp.y1 - lp.y0));
        const rh = Math.max(1, (e.weight / rp.box.count) * (rp.y1 - rp.y0));
        const ly0 = leftCursor.get(e.fromId) ?? lp.y0;
        const ry0 = rightCursor.get(e.toId) ?? rp.y0;
        leftCursor.set(e.fromId, ly0 + lh);
        rightCursor.set(e.toId, ry0 + rh);
        return [{ edge: e, ly0, ly1: ly0 + lh, ry0, ry1: ry0 + rh }];
      });

    return { leftPlaced, rightPlaced, ribbons };
  }, [devices, connections, size.h]);

  const marks = useActiveOptions({
    label: "Traffic ribbons, process to destination",
    items: ribbons.map(({ edge }) => ({ id: edge.id, label: edgeLabel(edge, devices) })),
    selectedId: selected?.id,
    onActivate: (id) => {
      setSelected(ribbons.find(({ edge }) => edge.id === id)?.edge ?? null);
    },
  });

  const rightX = size.w - RIGHT_X_FROM_END;

  return (
    <div style={{ position: "relative", flex: 1, display: "flex", overflow: "hidden" }}>
      {/* Nothing here moves on its own, so there is no animation for reduced motion to stop. */}
      <Pane
        main
        label="Sankey graph"
        ref={containerRef}
        style={{
          position: "relative",
          flex: 1,
          overflow: "hidden",
          background: `radial-gradient(ellipse at 50% 0%, ${DEEPSEA.abyssGlow} 0%, ${DEEPSEA.abyss} 55%, ${DEEPSEA.abyssDeep} 100%)`,
        }}
      >
        <div {...marks.listProps} className="rn-marks" style={{ position: "absolute", inset: 0 }}>
          <svg role="none" width={size.w} height={size.h}>
            {ribbons.map(({ edge, ly0, ly1, ry0, ry1 }) => {
              const x1 = LEFT_X + BOX_W;
              const x2 = rightX;
              const cx = (x1 + x2) / 2;
              const isActive = marks.focused && marks.activeId === edge.id;
              const isLit = isActive || selected?.id === edge.id;
              const d = `M ${String(x1)} ${String(ly0)} C ${String(cx)} ${String(ly0)}, ${String(cx)} ${String(ry0)}, ${String(x2)} ${String(ry0)} L ${String(x2)} ${String(ry1)} C ${String(cx)} ${String(ry1)}, ${String(cx)} ${String(ly1)}, ${String(x1)} ${String(ly1)} Z`;
              return (
                <g key={edge.id} {...marks.optionProps(edge.id)}>
                  <path
                    d={d}
                    fill={isLit ? "#ffffff" : CATEGORY_COLOR[edge.cat]}
                    opacity={isLit ? 1 : GRAPHIC_MIN_ALPHA}
                    stroke={isActive ? "#ffffff" : DEEPSEA.abyssDeep}
                    strokeWidth={isActive ? 4 : 1}
                    style={{ cursor: "pointer" }}
                    onClick={() => {
                      marks.setActive(edge.id);
                      setSelected(edge);
                    }}
                  />
                  <text
                    x={cx}
                    y={(ly0 + ly1 + ry0 + ry1) / 4}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={11}
                    fill={DEEPSEA.ink}
                    stroke={DEEPSEA.abyssDeep}
                    strokeWidth={3}
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {CATEGORY_CUE[edge.cat].glyph}
                  </text>
                </g>
              );
            })}
            {leftPlaced.map((p) => (
              <g key={p.box.id} aria-hidden="true">
                <rect
                  x={LEFT_X}
                  y={p.y0}
                  width={BOX_W}
                  height={Math.max(1, p.y1 - p.y0)}
                  fill={CATEGORY_COLOR[p.box.cat]}
                />
                <text
                  x={LEFT_X - 8}
                  y={(p.y0 + p.y1) / 2}
                  textAnchor="end"
                  dominantBaseline="middle"
                  fontSize={11}
                  fontFamily="'IBM Plex Mono', monospace"
                  fill={DEEPSEA.ink}
                >
                  {p.box.label}
                </text>
              </g>
            ))}
            {rightPlaced.map((p) => (
              <g key={p.box.id} aria-hidden="true">
                <rect
                  x={rightX}
                  y={p.y0}
                  width={BOX_W}
                  height={Math.max(1, p.y1 - p.y0)}
                  fill={CATEGORY_COLOR[p.box.cat]}
                />
                <text
                  x={rightX + BOX_W + 8}
                  y={(p.y0 + p.y1) / 2}
                  textAnchor="start"
                  dominantBaseline="middle"
                  fontSize={11}
                  fontFamily="'IBM Plex Mono', monospace"
                  fill={DEEPSEA.ink}
                >
                  {p.box.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </Pane>

      {selected ? (
        <EdgeDetail
          title="Ribbon detail"
          edge={selected}
          onClose={() => {
            setSelected(null);
          }}
        />
      ) : null}
    </div>
  );
}
