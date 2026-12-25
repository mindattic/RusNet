import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { CATEGORY_CUE } from "../a11y/category";
import { usePrefersReducedMotion } from "../a11y/motion";
import { Pane } from "../a11y/panes";
import { GRAPHIC_MIN_ALPHA } from "../a11y/tokens";
import { useActiveOptions } from "../a11y/useActiveOptions";
import { host } from "../host";
import { EdgeDetail, edgeLabel } from "./EdgeDetail";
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

  const reduced = usePrefersReducedMotion();

  const { leftBoxes, rightBoxes, curves } = useMemo(() => {
    const { processes, destinations, edges } = buildFlowGraph(devices, connections);
    const topLeft = processes.slice(0, MAX_PROCESSES);
    const topRight = destinations.slice(0, MAX_DESTINATIONS);
    const leftIds = new Set(topLeft.map((b) => b.id));
    const rightIds = new Set(topRight.map((b) => b.id));
    return {
      leftBoxes: topLeft,
      rightBoxes: topRight,
      // By id, so new data adds and drops curves without shuffling the ones a keyboard user is stepping through.
      curves: edges
        .filter((e) => leftIds.has(e.fromId) && rightIds.has(e.toId))
        .sort((a, b) => a.id.localeCompare(b.id)),
    };
  }, [devices, connections]);

  const marks = useActiveOptions({
    label: "Traffic flows, process to destination",
    items: curves.map((c) => ({ id: c.id, label: edgeLabel(c, devices) })),
    selectedId: selected?.id,
    onActivate: (id) => {
      setSelected(curves.find((c) => c.id === id) ?? null);
    },
  });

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
      <span style={{ color: CATEGORY_COLOR[b.cat], fontSize: 11, flexShrink: 0 }} title={CATEGORY_CUE[b.cat].name}>
        <span aria-hidden="true">{CATEGORY_CUE[b.cat].glyph}</span> {b.count}
      </span>
    </div>
  );

  return (
    <div style={{ position: "relative", flex: 1, display: "flex", overflow: "hidden" }}>
      <Pane
        main
        label="Flow graph"
        style={{
          flex: 1,
          overflow: "auto",
          background: `radial-gradient(ellipse at 50% 0%, ${DEEPSEA.abyssGlow} 0%, ${DEEPSEA.abyss} 55%, ${DEEPSEA.abyssDeep} 100%)`,
          padding: "24px 60px",
        }}
      >
        <div ref={containerRef} style={{ position: "relative" }}>
          <div
            {...marks.listProps}
            className="rn-marks"
            style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
          >
            <svg
              role="none"
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
            >
              <defs>
                <style>{`@keyframes flowdash { to { stroke-dashoffset: -28; } }`}</style>
              </defs>
              {curves.map((c) => {
                const from = positions.get(c.fromId);
                const to = positions.get(c.toId);
                if (!from || !to) return null;
                const cx = (from.x + to.x) / 2;
                const isActive = marks.focused && marks.activeId === c.id;
                const isLit = isActive || selected?.id === c.id;
                const color = isLit ? "#ffffff" : CATEGORY_COLOR[c.cat];
                const width = Math.min(6, 1 + Math.log2(c.weight + 1));
                return (
                  <g key={c.id} {...marks.optionProps(c.id)}>
                    <path
                      d={`M ${String(from.x)} ${String(from.y)} C ${String(cx)} ${String(from.y)}, ${String(cx)} ${String(to.y)}, ${String(to.x)} ${String(to.y)}`}
                      fill="none"
                      stroke={color}
                      strokeWidth={isActive ? width + 3 : isLit ? width + 1.5 : width}
                      strokeOpacity={isLit ? 1 : GRAPHIC_MIN_ALPHA}
                      strokeDasharray="4 10"
                      style={{
                        animation: reduced
                          ? undefined
                          : `flowdash ${String(Math.max(0.6, 3 / Math.sqrt(c.weight)))}s linear infinite`,
                        pointerEvents: "stroke",
                        cursor: "pointer",
                      }}
                      onClick={() => {
                        marks.setActive(c.id);
                        setSelected(c);
                      }}
                    />
                    <text
                      x={cx}
                      y={(from.y + to.y) / 2}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={11}
                      fill={color}
                    >
                      {CATEGORY_CUE[c.cat].glyph}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div
            style={{
              position: "relative",
              display: "flex",
              justifyContent: "space-between",
              gap: 40,
              pointerEvents: "none",
            }}
          >
            <div>
              <div
                style={{
                  fontFamily: "'Instrument Serif', serif",
                  fontStyle: "italic",
                  fontSize: 16,
                  color: DEEPSEA.inkDim,
                  marginBottom: 10,
                }}
              >
                Processes
              </div>
              {leftBoxes.map(renderBox)}
            </div>
            <div>
              <div
                style={{
                  fontFamily: "'Instrument Serif', serif",
                  fontStyle: "italic",
                  fontSize: 16,
                  color: DEEPSEA.inkDim,
                  marginBottom: 10,
                  textAlign: "right",
                }}
              >
                Destinations
              </div>
              {rightBoxes.map(renderBox)}
            </div>
          </div>
        </div>
      </Pane>

      {selected ? (
        <EdgeDetail
          title="Flow detail"
          edge={selected}
          onClose={() => {
            setSelected(null);
          }}
        />
      ) : null}
    </div>
  );
}
