import { useEffect, useRef, useState } from "react";
import { host } from "../host";
import { CATEGORY_COLOR, DEEPSEA, buildFlowGraph, type EdgeCategory } from "../graph-shared";

const HISTORY_LEN = 90;
const MAX_ROWS = 16;
const ROW_H = 44;

interface Row {
  id: string;
  label: string;
  cat: EdgeCategory;
  history: number[];
}

export function PulseView() {
  const devices = host.useHostState("network.devices", []);
  const connections = host.useHostState("network.connections", []);
  const historyRef = useRef<Map<string, { label: string; cat: EdgeCategory; history: number[] }>>(new Map());
  const [, forceTick] = useState(0);

  useEffect(() => {
    const { destinations } = buildFlowGraph(devices, connections);
    const seen = new Set<string>();
    for (const d of destinations) {
      seen.add(d.id);
      const entry = historyRef.current.get(d.id) ?? { label: d.label, cat: d.cat, history: new Array(HISTORY_LEN).fill(0) };
      entry.label = d.label;
      entry.cat = d.cat;
      entry.history = [...entry.history.slice(1), d.count];
      historyRef.current.set(d.id, entry);
    }
    // destinations that dropped out of live connections this tick still decay to zero, not vanish
    for (const [id, entry] of historyRef.current) {
      if (!seen.has(id)) entry.history = [...entry.history.slice(1), 0];
    }
    forceTick((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-sample whenever the live connection snapshot changes
  }, [devices, connections]);

  const rows: Row[] = [...historyRef.current.entries()]
    .map(([id, e]) => ({ id, label: e.label, cat: e.cat, history: e.history }))
    .sort((a, b) => b.history.reduce((s, v) => s + v, 0) - a.history.reduce((s, v) => s + v, 0))
    .slice(0, MAX_ROWS);

  const maxVal = Math.max(1, ...rows.flatMap((r) => r.history));

  return (
    <div
      style={{
        position: "relative",
        flex: 1,
        overflow: "auto",
        background: `radial-gradient(ellipse at 50% 0%, #0a1018 0%, ${DEEPSEA.abyss} 55%, ${DEEPSEA.abyssDeep} 100%)`,
        padding: "20px 28px",
        fontFamily: "'IBM Plex Mono', monospace",
      }}
    >
      {rows.length === 0 ? (
        <div style={{ color: DEEPSEA.inkDim, fontSize: 13 }}>Waiting for traffic to pulse…</div>
      ) : (
        rows.map((r) => {
          const color = CATEGORY_COLOR[r.cat];
          const w = 900;
          const stepX = w / (HISTORY_LEN - 1);
          const points = r.history.map((v, i) => {
            const x = i * stepX;
            const y = ROW_H - 6 - (v / maxVal) * (ROW_H - 12);
            return [x, y] as const;
          });
          const d = points.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
          const last = points.at(-1)!;
          return (
            <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 6 }}>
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
              </div>
              <svg width="100%" height={ROW_H} viewBox={`0 0 ${w} ${ROW_H}`} preserveAspectRatio="none" style={{ flex: 1, minWidth: 0 }}>
                <line x1={0} y1={ROW_H - 6} x2={w} y2={ROW_H - 6} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
                <path d={d} fill="none" stroke={color} strokeWidth={1.6} opacity={0.9} style={{ filter: `drop-shadow(0 0 4px ${color})` }} />
                <circle cx={last[0]} cy={last[1]} r={3} fill={color} style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
              </svg>
              <div style={{ width: 28, textAlign: "right", color: DEEPSEA.inkDim, fontSize: 11, flexShrink: 0 }}>
                {r.history.at(-1)}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
