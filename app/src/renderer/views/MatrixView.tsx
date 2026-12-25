import { Fragment, useMemo, useState } from "react";
import { host } from "../host";
import { CATEGORY_COLOR, DEEPSEA, buildFlowGraph, type FlowEdge } from "../graph-shared";

const MAX_PROCESSES = 40;
const MAX_DESTINATIONS = 24;
const CELL = 26;
const ROW_LABEL_W = 180;
const COL_LABEL_H = 120;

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

  return (
    <div style={{ position: "relative", flex: 1, display: "flex", overflow: "hidden" }}>
      <div
        style={{
          flex: 1,
          overflow: "auto",
          background: `radial-gradient(ellipse at 50% 0%, #0a1018 0%, ${DEEPSEA.abyss} 55%, ${DEEPSEA.abyssDeep} 100%)`,
          padding: 24,
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `${String(ROW_LABEL_W)}px repeat(${String(cols.length)}, ${String(CELL)}px)`,
            gridTemplateRows: `${String(COL_LABEL_H)}px repeat(${String(rows.length)}, ${String(CELL)}px)`,
            width: "max-content",
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
          }}
        >
          <div style={{ position: "sticky", top: 0, left: 0, zIndex: 3, background: DEEPSEA.abyssDeep }} />
          {cols.map((c, ci) => (
            <div
              key={c.id}
              style={{
                position: "sticky",
                top: 0,
                zIndex: 2,
                background: DEEPSEA.abyssDeep,
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "center",
                gridColumn: ci + 2,
              }}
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

          {rows.map((r, ri) => (
            <Fragment key={r.id}>
              <div
                key={`${r.id}-label`}
                style={{
                  position: "sticky",
                  left: 0,
                  zIndex: 2,
                  background: DEEPSEA.abyssDeep,
                  display: "flex",
                  alignItems: "center",
                  gridRow: ri + 2,
                  gridColumn: 1,
                  color: DEEPSEA.ink,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  paddingRight: 10,
                }}
              >
                {r.label}
              </div>
              {cols.map((c, ci) => {
                const edge = cellByKey.get(`${r.id}|${c.id}`);
                const isSelected = selected?.id === edge?.id;
                const intensity = edge ? 0.15 + 0.85 * Math.sqrt(edge.weight / maxWeight) : 0;
                const name = edge ? `${r.label} → ${c.label}: ${String(edge.weight)} connection(s)` : undefined;
                // Only a cell with traffic is a control; an empty one is just space in the grid.
                const Cell = edge ? "button" : "div";
                return (
                  <Cell
                    key={c.id}
                    type={edge ? "button" : undefined}
                    aria-label={name}
                    onClick={
                      edge
                        ? () => {
                            setSelected(edge);
                          }
                        : undefined
                    }
                    title={name}
                    style={{
                      gridRow: ri + 2,
                      gridColumn: ci + 2,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: edge ? "pointer" : "default",
                      padding: 0,
                      border: "none",
                      background: "none",
                    }}
                  >
                    {edge ? (
                      <div
                        style={{
                          width: CELL - 6,
                          height: CELL - 6,
                          borderRadius: 4,
                          background: CATEGORY_COLOR[edge.cat],
                          opacity: intensity,
                          boxShadow: isSelected ? `0 0 0 2px #ffffff` : `0 0 8px ${CATEGORY_COLOR[edge.cat]}`,
                        }}
                      />
                    ) : null}
                  </Cell>
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>

      {selected ? (
        <aside
          style={{
            width: 280,
            padding: "20px 22px",
            background: "rgba(8, 11, 18, 0.9)",
            borderLeft: `1px solid rgba(43, 233, 200, 0.18)`,
            color: DEEPSEA.ink,
            fontFamily: "'IBM Plex Mono', monospace",
          }}
        >
          <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontSize: 20, marginBottom: 6 }}>Cell detail</div>
          <div style={{ fontSize: 11, color: CATEGORY_COLOR[selected.cat], textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 14 }}>
            {selected.cat}
          </div>
          <div style={{ fontSize: 13, lineHeight: 1.8 }}>
            <div>{selected.fromId.slice(2)}</div>
            <div style={{ color: DEEPSEA.inkDim }}>→</div>
            <div>{selected.toId === "d:internet" ? "the internet" : selected.toId.slice(2)}</div>
            <div style={{ marginTop: 10, color: DEEPSEA.inkDim }}>{selected.weight} connection(s)</div>
          </div>
        </aside>
      ) : null}
    </div>
  );
}
