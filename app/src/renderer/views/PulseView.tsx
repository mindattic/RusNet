import { useMemo, useState } from "react";
import { CategoryTag } from "../a11y/category";
import { usePrefersReducedMotion } from "../a11y/motion";
import { Pane } from "../a11y/panes";
import {
  CATEGORY_COLOR,
  DEEPSEA,
  buildFlowGraph,
  type Connection,
  type Device,
  type EdgeCategory,
} from "../graph-shared";
import { filterTraffic, type TrafficFilter, type ViewProps } from "./trafficFilter";

const HISTORY_LEN = 90;
const MAX_ROWS = 16;
const ROW_H = 44;

interface Row {
  id: string;
  label: string;
  cat: EdgeCategory;
  history: number[];
}

interface Sample {
  readonly devices: Device[];
  readonly connections: Connection[];
}

/** Each destination's connection count over the samples, busiest first; one that went away falls to zero. */
function rowsOf(samples: readonly Sample[], filter: TrafficFilter): Row[] {
  const rows = new Map<string, Row>();
  samples.forEach((sample, i) => {
    const { devices, connections } = filterTraffic(sample.devices, sample.connections, filter);
    for (const { id, label, cat, count } of buildFlowGraph(devices, connections).destinations) {
      const history = rows.get(id)?.history ?? new Array<number>(HISTORY_LEN).fill(0);
      history[HISTORY_LEN - samples.length + i] = count;
      rows.set(id, { id, label, cat, history });
    }
  });
  const sum = (row: Row) => row.history.reduce((s, v) => s + v, 0);
  return [...rows.values()].sort((a, b) => sum(b) - sum(a)).slice(0, MAX_ROWS);
}

/** Takes the traffic unfiltered, with the filter beside it, so that a new filter applies to the past samples too. */
export function PulseView({ devices, connections, filter, empty }: ViewProps & { readonly filter: TrafficFilter }) {
  const [samples, setSamples] = useState<readonly Sample[]>([]);

  // re-sample whenever the live connection snapshot changes
  const last = samples.at(-1);
  if (last?.devices !== devices || last.connections !== connections) {
    setSamples([...samples, { devices, connections }].slice(-HISTORY_LEN));
  }

  const rows = useMemo(() => rowsOf(samples, filter), [samples, filter]);

  const reduced = usePrefersReducedMotion();
  const maxVal = Math.max(1, ...rows.flatMap((r) => r.history));

  return (
    <Pane
      main
      label="Traffic by destination"
      style={{
        position: "relative",
        flex: 1,
        overflow: "auto",
        background: `radial-gradient(ellipse at 50% 0%, ${DEEPSEA.abyssGlow} 0%, ${DEEPSEA.abyss} 55%, ${DEEPSEA.abyssDeep} 100%)`,
        padding: "20px 28px",
        fontFamily: "'IBM Plex Mono', monospace",
      }}
    >
      {rows.length === 0 ? (
        empty
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {rows.map((r) => {
            const color = CATEGORY_COLOR[r.cat];
            const w = 900;
            const stepX = w / (HISTORY_LEN - 1);
            const points = r.history.map((v, i) => {
              const x = i * stepX;
              const y = ROW_H - 6 - (v / maxVal) * (ROW_H - 12);
              return [x, y] as const;
            });
            const d = points.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
            const last = points.at(-1) ?? [0, ROW_H - 6];
            const now = r.history.at(-1) ?? 0;
            const peak = Math.max(...r.history);
            return (
              <li key={r.id} style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 6 }}>
                <div
                  style={{
                    width: 160,
                    flexShrink: 0,
                    color: DEEPSEA.ink,
                    fontSize: 12,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {r.label}
                  <div style={{ fontSize: 11 }}>
                    <CategoryTag cat={r.cat} />
                  </div>
                </div>
                <svg
                  aria-hidden="true"
                  width="100%"
                  height={ROW_H}
                  viewBox={`0 0 ${String(w)} ${String(ROW_H)}`}
                  preserveAspectRatio="none"
                  style={{ flex: 1, minWidth: 0 }}
                >
                  <line x1={0} y1={ROW_H - 6} x2={w} y2={ROW_H - 6} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
                  {reduced ? (
                    // The trace slides left with every sample; held still, it is a bar of the count now with a mark at its peak.
                    <>
                      <rect x={0} y={ROW_H / 2 - 6} width={(now / maxVal) * w} height={12} fill={color} />
                      <rect
                        x={Math.max(0, (peak / maxVal) * w - 3)}
                        y={ROW_H / 2 - 12}
                        width={3}
                        height={24}
                        fill={DEEPSEA.ink}
                      />
                    </>
                  ) : (
                    <>
                      <path
                        d={d}
                        fill="none"
                        stroke={color}
                        strokeWidth={1.6}
                        opacity={0.9}
                        style={{ filter: `drop-shadow(0 0 4px ${color})` }}
                      />
                      <circle
                        cx={last[0]}
                        cy={last[1]}
                        r={3}
                        fill={color}
                        style={{ filter: `drop-shadow(0 0 6px ${color})` }}
                      />
                    </>
                  )}
                </svg>
                <div style={{ width: 120, textAlign: "right", color: DEEPSEA.inkDim, fontSize: 11, flexShrink: 0 }}>
                  {`${String(now)} now, peak ${String(peak)}`}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Pane>
  );
}
