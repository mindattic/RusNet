import { useEffect, useMemo, useState } from "react";
import { announceNow } from "../a11y/announcer";
import { CATEGORY_CUE } from "../a11y/category";
import { Pane } from "../a11y/panes";
import { GRAPHIC_MIN_ALPHA } from "../a11y/tokens";
import { useActiveCell } from "../a11y/useActiveCell";
import { host } from "../host";
import { EdgeDetail } from "./EdgeDetail";
import { CATEGORY_COLOR, DEEPSEA, buildFlowGraph, type FlowEdge } from "../graph-shared";

const MAX_PROCESSES = 40;
const MAX_DESTINATIONS = 24;
const CELL = 26;
const ROW_LABEL_W = 180;
const COL_LABEL_H = 120;
const PAGE_ROWS = 10;

export function MatrixView() {
  const devices = host.useHostState("network.devices", []);
  const connections = host.useHostState("network.connections", []);
  const [selected, setSelected] = useState<FlowEdge | null>(null);

  const { rows, cols, cellByKey, maxWeight } = useMemo(() => {
    const { processes, destinations, edges } = buildFlowGraph(devices, connections);
    const rows = processes.slice(0, MAX_PROCESSES);
    const cols = destinations.slice(0, MAX_DESTINATIONS);
    const rowIds = new Set(rows.map((r) => r.id));
    const colIds = new Set(cols.map((c) => c.id));
    const cellByKey = new Map<string, FlowEdge>();
    let maxWeight = 1;
    for (const e of edges) {
      if (!rowIds.has(e.fromId) || !colIds.has(e.toId)) continue;
      cellByKey.set(`${e.fromId}|${e.toId}`, e);
      if (e.weight > maxWeight) maxWeight = e.weight;
    }
    return { rows, cols, cellByKey, maxWeight };
  }, [devices, connections]);

  // Kept by id, not position: the rows are ranked by traffic, so they change places as it changes.
  const [at, setAt] = useState<{ row?: string; col?: string }>({});
  const active = {
    row: Math.max(
      0,
      rows.findIndex((r) => r.id === at.row),
    ),
    col: Math.max(
      0,
      cols.findIndex((c) => c.id === at.col),
    ),
  };
  const edgeAt = (row: number, col: number) => cellByKey.get(`${rows[row]?.id ?? ""}|${cols[col]?.id ?? ""}`);
  const { focused, cellId, gridProps } = useActiveCell({
    label: "Connections, processes by destinations",
    size: { rows: rows.length, cols: cols.length, page: PAGE_ROWS },
    cell: active,
    onMove: ({ row, col }) => {
      setAt({ row: rows[row]?.id, col: cols[col]?.id });
    },
    onActivate: ({ row, col }) => {
      const edge = edgeAt(row, col);
      if (edge) setSelected(edge);
      else announceNow("No connections here");
    },
  });

  const activeDomId = cellId(active.row, active.col);
  useEffect(() => {
    if (focused) document.getElementById(activeDomId)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [focused, activeDomId]);

  const template = `${String(ROW_LABEL_W)}px repeat(${String(cols.length)}, ${String(CELL)}px)`;
  const sticky = { position: "sticky", background: DEEPSEA.abyssDeep } as const;

  return (
    <div style={{ position: "relative", flex: 1, display: "flex", overflow: "hidden" }}>
      {/* Nothing here moves on its own, so there is no animation for reduced motion to stop. */}
      <Pane
        main
        label="Traffic matrix"
        style={{
          flex: 1,
          overflow: "auto",
          // The sticky headers must not cover the cell the keyboard moves to (2.4.11).
          scrollPadding: `${String(COL_LABEL_H + 8)}px 8px 8px ${String(ROW_LABEL_W + 8)}px`,
          background: `radial-gradient(ellipse at 50% 0%, ${DEEPSEA.abyssGlow} 0%, ${DEEPSEA.abyss} 55%, ${DEEPSEA.abyssDeep} 100%)`,
          padding: 24,
        }}
      >
        <div
          {...gridProps}
          className="rn-marks"
          style={{ width: "max-content", fontFamily: "'IBM Plex Mono', monospace", fontSize: 11 }}
        >
          {/* With no connections the box is a plain group, which may not hold a row. */}
          {gridProps.role === "grid" ? (
            <div
              role="row"
              style={{
                display: "grid",
                gridTemplateColumns: template,
                height: COL_LABEL_H,
                ...sticky,
                top: 0,
                zIndex: 3,
              }}
            >
              <div role="columnheader" style={{ ...sticky, left: 0, zIndex: 3 }}>
                <span className="ma-visually-hidden">Process</span>
              </div>
              {cols.map((c) => (
                <div
                  key={c.id}
                  role="columnheader"
                  title={c.label}
                  style={{ display: "flex", alignItems: "flex-end", justifyContent: "center", height: COL_LABEL_H }}
                >
                  <span
                    style={{
                      writingMode: "vertical-rl",
                      transform: "rotate(180deg)",
                      color: DEEPSEA.inkDim,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      maxHeight: COL_LABEL_H - 10,
                      paddingBottom: 6,
                    }}
                  >
                    {c.label}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          {rows.map((r, ri) => (
            <div key={r.id} role="row" style={{ display: "grid", gridTemplateColumns: template, height: CELL }}>
              <div
                role="rowheader"
                title={r.label}
                style={{
                  ...sticky,
                  left: 0,
                  zIndex: 2,
                  color: DEEPSEA.ink,
                  lineHeight: `${String(CELL)}px`,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  paddingRight: 10,
                }}
              >
                {r.label}
              </div>
              {cols.map((c, ci) => {
                const edge = edgeAt(ri, ci);
                const share = edge ? Math.sqrt(edge.weight / maxWeight) : 0;
                const isActive = focused && ri === active.row && ci === active.col;
                const isSelected = edge !== undefined && selected?.id === edge.id;
                const mark = CELL - 14 + 8 * share;
                const name = edge
                  ? `${r.label} to ${c.label}: ${String(edge.weight)} connection(s), ${CATEGORY_CUE[edge.cat].name}`
                  : `${r.label} to ${c.label}: none`;
                return (
                  <div
                    key={c.id}
                    id={cellId(ri, ci)}
                    role="gridcell"
                    tabIndex={-1}
                    aria-label={name}
                    aria-selected={isSelected}
                    title={edge ? name : undefined}
                    onPointerDown={() => {
                      setAt({ row: r.id, col: c.id });
                      if (edge) setSelected(edge);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: edge ? "pointer" : "default",
                      outline: isActive ? "2px solid #ffffff" : "none",
                      outlineOffset: -1,
                    }}
                  >
                    {edge ? (
                      // Size says how much as well as strength of colour, and the shape says what kind.
                      <div
                        aria-hidden="true"
                        style={{
                          display: "grid",
                          placeItems: "center",
                          width: mark,
                          height: mark,
                          borderRadius: 4,
                          color: DEEPSEA.abyssDeep,
                          fontSize: 10,
                          background: CATEGORY_COLOR[edge.cat],
                          opacity: GRAPHIC_MIN_ALPHA + (1 - GRAPHIC_MIN_ALPHA) * share,
                          boxShadow: isSelected ? "0 0 0 2px #ffffff" : "none",
                        }}
                      >
                        {CATEGORY_CUE[edge.cat].glyph}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </Pane>

      {selected ? (
        <EdgeDetail
          title="Cell detail"
          edge={selected}
          onClose={() => {
            setSelected(null);
          }}
        />
      ) : null}
    </div>
  );
}
