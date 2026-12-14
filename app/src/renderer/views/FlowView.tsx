import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { host } from "../host";
import { CATEGORY_COLOR, DEEPSEA, buildFlowGraph, type FlowBox, type FlowEdge } from "../graph-shared";

const MAX_PROCESSES = 30;
const MAX_DESTINATIONS = 20;

export function FlowView() {
  const devices = host.useHostState("network.devices", []);
  const connections = host.useHostState("network.connections", []);

  const containerRef = useRef<HTMLDivElement>(null);
  const boxRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(new Map());
  const [selected, setSelected] = useState<FlowEdge | null>(null);

  const { leftBoxes, rightBoxes, curves } = useMemo(() => {
    const { processes, destinations, edges } = buildFlowGraph(devices, connections);
    const topLeft = processes.slice(0, MAX_PROCESSES);
    const topRight = destinations.slice(0, MAX_DESTINATIONS);
    const leftIds = new Set(topLeft.map((b) => b.id));
    const rightIds = new Set(topRight.map((b) => b.id));
    return {
      leftBoxes: topLeft,
      rightBoxes: topRight,
      curves: edges.filter((e) => leftIds.has(e.fromId) && rightIds.has(e.toId)),
    };
  }, [devices, connections]);

  useLayoutEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const next = new Map<string, { x: number; y: number }>();
      for (const [id, el] of boxRefs.current) {
        const r = el.getBoundingClientRect();
        const onLeft = id.startsWith("p:");
        next.set(id, {
          x: (onLeft ? r.right : r.left) - rect.left,
          y: r.top - rect.top + r.height / 2,
        });
      }
      setPositions(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (containerRef.current) ro.observe(containerRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [leftBoxes, rightBoxes]);

  const registerBox = (id: string) => (el: HTMLDivElement | null) => {
    if (el) boxRefs.current.set(id, el);
    else boxRefs.current.delete(id);
  };

  const renderBox = (b: FlowBox) => (
    <div
      key={b.id}
      ref={registerBox(b.id)}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        padding: "7px 12px",
        margin: "5px 0",
        width: 220,
        borderRadius: 8,
        border: `1px solid ${CATEGORY_COLOR[b.cat]}55`,
        background: "rgba(10,14,22,0.7)",
        boxShadow: `0 0 16px ${CATEGORY_COLOR[b.cat]}22`,
        color: DEEPSEA.ink,
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 12,
      }}
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.label}</span>
      <span style={{ color: CATEGORY_COLOR[b.cat], fontSize: 11, flexShrink: 0 }}>{b.count}</span>
    </div>
  );

  return (
    <div style={{ position: "relative", flex: 1, display: "flex", overflow: "hidden" }}>
      <div
        ref={containerRef}
        style={{
          position: "relative",
          flex: 1,
          overflow: "auto",
          background: `radial-gradient(ellipse at 50% 0%, #0a1018 0%, ${DEEPSEA.abyss} 55%, ${DEEPSEA.abyssDeep} 100%)`,
          padding: "24px 60px",
        }}
      >
        <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
          <defs>
            <style>{`@keyframes flowdash { to { stroke-dashoffset: -32; } }`}</style>
          </defs>
          {curves.map((c) => {
            const from = positions.get(c.fromId);
            const to = positions.get(c.toId);
            if (!from || !to) return null;
            const cx = (from.x + to.x) / 2;
            const isSelected = selected?.id === c.id;
            const color = isSelected ? "#ffffff" : CATEGORY_COLOR[c.cat];
            const width = Math.min(6, 1 + Math.log2(c.weight + 1));
            return (
              <path
                key={c.id}
                d={`M ${String(from.x)} ${String(from.y)} C ${String(cx)} ${String(from.y)}, ${String(cx)} ${String(to.y)}, ${String(to.x)} ${String(to.y)}`}
                fill="none"
                stroke={color}
                strokeWidth={isSelected ? width + 1.5 : width}
                strokeOpacity={isSelected ? 0.95 : 0.45}
                strokeDasharray="4 10"
                style={{ animation: `flowdash ${String(Math.max(0.6, 3 / Math.sqrt(c.weight)))}s linear infinite`, pointerEvents: "stroke", cursor: "pointer" }}
                onClick={() => {
                  setSelected(c);
                }}
              />
            );
          })}
        </svg>

        <div style={{ position: "relative", display: "flex", justifyContent: "space-between", gap: 40 }}>
          <div>
            <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontSize: 16, color: DEEPSEA.inkDim, marginBottom: 10 }}>
              Processes
            </div>
            {leftBoxes.map(renderBox)}
          </div>
          <div>
            <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontSize: 16, color: DEEPSEA.inkDim, marginBottom: 10, textAlign: "right" }}>
              Destinations
            </div>
            {rightBoxes.map(renderBox)}
          </div>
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
          <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontSize: 20, marginBottom: 6 }}>Flow detail</div>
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
