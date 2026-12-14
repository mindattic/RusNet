import { useCallback, useEffect, useRef, useState } from "react";
import { host } from "../host";
import {
  CATEGORY_COLOR,
  DEEPSEA,
  SETTINGS_DEFAULTS,
  groupByProcess,
  hashSeed,
  portCategory,
  quadPoint,
  type Connection,
  type Device,
} from "../graph-shared";

interface GraphNode {
  id: string;
  label: string;
  kind: "self" | "device" | "process" | "internet";
  device?: Device;
  process?: { pid: number; processName: string; connections: Connection[] };
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  anchorFx?: number;
  anchorFy?: number;
  /** Process nodes aren't simulated — they orbit `self` at a fixed polar offset, so they always
   * read as "this machine's," never drift toward whatever they're talking to. */
  orbitIndex?: number;
  /** Set by dragging the node and letting go — it keeps repelling/anchoring others but stops
   * accepting force on itself, so it stays exactly where you dropped it. Double-click to release. */
  pinned?: boolean;
}

interface GraphEdge {
  id: string;
  a: string;
  b: string;
  kind: "discovery" | "traffic";
  cat: ReturnType<typeof portCategory>;
  connections: Connection[];
  bend: number;
  seed: number;
}

export function NervefieldView() {
  const devices = host.useHostState("network.devices", []);
  const connections = host.useHostState("network.connections", []);
  const listening = host.useHostState("network.listening");
  const startListening = host.useHostCall("network.startListening");
  const stopListening = host.useHostCall("network.stopListening");

  const settings = host.useHostState("settings.current", SETTINGS_DEFAULTS);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodesRef = useRef<Map<string, GraphNode>>(new Map());
  const edgesRef = useRef<GraphEdge[]>([]);
  const prominentRef = useRef<Set<string>>(new Set());
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [draggingNode, setDraggingNode] = useState(false);

  const panRef = useRef({ x: 0, y: 0 });
  const allPinnedRef = useRef(false);
  const [pinned, setPinned] = useState(false);
  const dragRef = useRef<
    | { kind: "node"; node: GraphNode; moved: boolean; startClientX: number; startClientY: number }
    | { kind: "pan"; moved: boolean; startClientX: number; startClientY: number; startPanX: number; startPanY: number }
    | null
  >(null);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "p" && ev.key !== "P") return;
      allPinnedRef.current = !allPinnedRef.current;
      setPinned(allPinnedRef.current);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // rebuild the graph model whenever real data changes, keeping existing node positions
  useEffect(() => {
    const existing = nodesRef.current;
    const next = new Map<string, GraphNode>();
    // Brand-new nodes land on a golden-angle spiral, not stacked in one tiny cluster — crammed-together
    // nodes trigger a repulsion explosion as soon as the sim starts (the "starburst" bug).
    let spawnIndex = 0;
    const GOLDEN_ANGLE = 2.399963;
    const spawnPosition = () => {
      const i = spawnIndex++;
      const angle = i * GOLDEN_ANGLE;
      const radius = 30 * Math.sqrt(i + 4);
      return { x: 420 + Math.cos(angle) * radius, y: 300 + Math.sin(angle) * radius };
    };

    const place = (id: string, label: string, kind: GraphNode["kind"], r: number, extra: Partial<GraphNode> = {}) => {
      const prior = existing.get(id);
      const p = prior ?? { ...spawnPosition(), vx: 0, vy: 0 };
      next.set(id, { id, label, kind, r, x: p.x, y: p.y, vx: p.vx, vy: p.vy, pinned: prior?.pinned, ...extra });
    };

    const selfDevice = devices.find((d) => d.isSelf);
    place("self", (selfDevice?.hostname ?? "") || "This machine", "self", 24);

    for (const d of devices) {
      if (d.isSelf) continue;
      place(`dev:${d.ip}`, d.hostname || d.ip, "device", d.isGateway ? 20 : 13, { device: d });
    }

    const byIp = new Map(devices.map((d) => [d.ip, d]));
    const processGroups = groupByProcess(connections);
    let anyExternal = false;
    let orbitIndex = 0;
    for (const [key, conns] of processGroups) {
      const [pidStr, ...rest] = key.split(":");
      place(`proc:${key}`, rest.join(":"), "process", 9, {
        process: { pid: Number(pidStr), processName: rest.join(":"), connections: conns },
        orbitIndex: orbitIndex++,
      });
      if (conns.some((c) => !byIp.has(c.remoteIp))) anyExternal = true;
    }
    if (anyExternal) {
      place("internet", "the internet", "internet", 22, { anchorFx: 0.88, anchorFy: 0.82 });
    }

    nodesRef.current = next;

    const edges: GraphEdge[] = [];
    for (const d of devices) {
      if (d.isSelf) continue;
      const id = `dev:${d.ip}`;
      const seed = hashSeed(id);
      edges.push({
        id: `disc:${id}`,
        a: "self",
        b: id,
        kind: "discovery",
        cat: portCategory(d.ports[0]?.number),
        connections: [],
        bend: (seed % 200) / 1000 - 0.1,
        seed,
      });
    }
    for (const [key, conns] of processGroups) {
      const procId = `proc:${key}`;
      const byDest = new Map<string, Connection[]>();
      for (const c of conns) {
        const destId = byIp.has(c.remoteIp) ? `dev:${c.remoteIp}` : "internet";
        const list = byDest.get(destId) ?? [];
        list.push(c);
        byDest.set(destId, list);
      }
      for (const [destId, list] of byDest) {
        const id = `${procId}->${destId}`;
        const seed = hashSeed(id);
        edges.push({
          id,
          a: procId,
          b: destId,
          kind: "traffic",
          cat: portCategory(list[0]?.remotePort),
          connections: list,
          bend: (seed % 200) / 1000 - 0.1,
          seed,
        });
      }
    }
    edgesRef.current = edges;

    // Too many animated nerves at once reads as noise, not signal — only the busiest traffic edges
    // (by real connection count) get the full moving-particle treatment; the rest stay as quiet,
    // dim lines that still show the connection exists. The threshold is one of the tunable dials.
    const traffic = edges.filter((e) => e.kind === "traffic").sort((a, b) => b.connections.length - a.connections.length);
    prominentRef.current = new Set(traffic.slice(0, settings.maxAnimatedTraffic).map((e) => e.id));
  }, [devices, connections, settings.maxAnimatedTraffic]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let lastT = performance.now();
    const dpr = window.devicePixelRatio || 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
    };
    resize();
    window.addEventListener("resize", resize);

    const step = (dt: number) => {
      if (allPinnedRef.current) return;
      const W = canvas.width / dpr;
      const H = canvas.height / dpr;
      // process nodes are not simulated at all — see orbitProcesses below — so the real network
      // topology (this machine, its LAN devices, the internet) settles independently of how many
      // processes happen to be talking right now.
      const s = settingsRef.current;
      const nodes = [...nodesRef.current.values()].filter((n) => n.kind !== "process");
      for (const n of nodes) {
        if (n.pinned) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        let fx = 0;
        let fy = 0;
        for (const other of nodes) {
          if (other === n) continue;
          const dx = n.x - other.x;
          const dy = n.y - other.y;
          const d2 = dx * dx + dy * dy + 40;
          const push = s.magnetism / d2;
          fx += (dx / Math.sqrt(d2)) * push;
          fy += (dy / Math.sqrt(d2)) * push;
        }
        const tx = n.anchorFx !== undefined ? n.anchorFx * W : W / 2;
        const ty = n.anchorFy !== undefined ? n.anchorFy * H : H / 2;
        const ck = n.anchorFx !== undefined ? 0.012 : 0.0018;
        fx += (tx - n.x) * ck;
        fy += (ty - n.y) * ck;
        n.vx = (n.vx + fx * dt) * s.damping;
        n.vy = (n.vy + fy * dt) * s.damping;
      }
      // only discovery edges (self<->LAN device) drive the layout; traffic edges (process->dest)
      // are purely visual — a process's destination never tugs it, or the destination, around
      for (const e of edgesRef.current) {
        if (e.kind !== "discovery") continue;
        const a = nodesRef.current.get(e.a);
        const b = nodesRef.current.get(e.b);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy) + 0.01;
        const rest = a.kind === "self" || b.kind === "self" ? 150 : 100;
        const f = (d - rest) * s.spring;
        const ux = dx / d;
        const uy = dy / d;
        if (!a.pinned) {
          a.vx += ux * f * dt;
          a.vy += uy * f * dt;
        }
        if (!b.pinned) {
          b.vx -= ux * f * dt;
          b.vy -= uy * f * dt;
        }
      }
      for (const n of nodes) {
        if (n.pinned) continue;
        const speed = Math.hypot(n.vx, n.vy);
        if (speed > 5.5) {
          n.vx = (n.vx / speed) * 5.5;
          n.vy = (n.vy / speed) * 5.5;
        }
        n.x = Math.min(W - 40, Math.max(40, n.x + n.vx * dt));
        n.y = Math.min(H - 40, Math.max(40, n.y + n.vy * dt));
      }
    };

    const GOLDEN_ANGLE = 2.399963;
    const orbitProcesses = (t: number) => {
      const self = nodesRef.current.get("self");
      if (!self) return;
      const tsec = t / 1000;
      for (const n of nodesRef.current.values()) {
        if (n.kind !== "process" || n.orbitIndex === undefined) continue;
        const angle = n.orbitIndex * GOLDEN_ANGLE + tsec * 0.04;
        const radius = 50 + 7 * Math.sqrt(n.orbitIndex + 1);
        n.x = self.x + Math.cos(angle) * radius;
        n.y = self.y + Math.sin(angle) * radius;
      }
    };

    const nodeColor = (n: GraphNode): string => {
      if (n.kind === "self") return DEEPSEA.cyan;
      if (n.kind === "internet") return DEEPSEA.slate;
      if (n.kind === "process") return DEEPSEA.ink;
      if (n.device?.isGateway) return DEEPSEA.amber;
      return DEEPSEA.cyan;
    };

    const draw = (t: number) => {
      const s = settingsRef.current;
      const tsec = t / 1000;
      const dt = Math.min(32, t - lastT) / 16;
      lastT = t;
      step(dt);
      orbitProcesses(t);
      ctx.save();
      ctx.scale(dpr, dpr);
      const W = canvas.width / dpr;
      const H = canvas.height / dpr;

      const bg = ctx.createRadialGradient(W * 0.5, H * 0.42, 0, W * 0.5, H * 0.42, Math.max(W, H) * 0.75);
      bg.addColorStop(0, "#0a1018");
      bg.addColorStop(0.55, DEEPSEA.abyss);
      bg.addColorStop(1, DEEPSEA.abyssDeep);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.translate(panRef.current.x, panRef.current.y);

      // nerves: a soft wide glow pass additively blended, then a crisp narrow core
      for (const e of edgesRef.current) {
        const a = nodesRef.current.get(e.a);
        const b = nodesRef.current.get(e.b);
        if (!a || !b) continue;
        const selected = selectedEdge?.id === e.id;
        const isTraffic = e.kind === "traffic";
        // only the busiest traffic edges animate — the rest of real traffic still gets full colour,
        // just no particles, so the picture stays readable instead of 150 connections' worth of noise
        const animated = isTraffic && prominentRef.current.has(e.id);
        const color = selected ? "#ffffff" : CATEGORY_COLOR[e.cat];
        const bend = e.bend * s.curve;
        const steps = 20;
        const path = new Path2D();
        path.moveTo(a.x, a.y);
        for (let i = 1; i <= steps; i++) {
          const [px, py] = quadPoint(a.x, a.y, b.x, b.y, bend, i / steps);
          path.lineTo(px, py);
        }
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.shadowBlur = selected ? 14 : animated ? 9 : isTraffic ? 6 : 5;
        ctx.shadowColor = color;
        ctx.strokeStyle = color;
        ctx.globalAlpha = selected ? 0.9 : animated ? 0.55 : isTraffic ? 0.3 : 0.22;
        ctx.lineWidth = selected ? 2.2 : animated ? 1.5 : 1;
        ctx.stroke(path);
        ctx.restore();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = selected ? 1 : animated ? 0.85 : isTraffic ? 0.5 : 0.4;
        ctx.strokeStyle = color;
        ctx.lineWidth = selected ? 1.3 : 0.7;
        ctx.stroke(path);
        ctx.globalAlpha = 1;

        // bidirectional particles — real traffic flowing both ways along the nerve
        if (animated) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          const lapsPerSec = (0.2 + Math.min(e.connections.length, 6) * 0.05) * s.speed;
          const count = Math.max(1, Math.min(3, e.connections.length));
          for (let p = 0; p < count; p++) {
            const phase = ((e.seed % 1000) / 1000 + p * 0.33) % 1;
            const tOut = (tsec * lapsPerSec + phase) % 1;
            const tIn = 1 - ((tsec * lapsPerSec * 0.8 + phase + 0.5) % 1);
            for (const [pt, r, alpha] of [
              [quadPoint(a.x, a.y, b.x, b.y, bend, tOut), 2.3, 0.95],
              [quadPoint(a.x, a.y, b.x, b.y, bend, tIn), 1.6, 0.65],
            ] as const) {
              ctx.beginPath();
              ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
              ctx.fillStyle = color;
              ctx.globalAlpha = alpha;
              ctx.shadowBlur = 7;
              ctx.shadowColor = color;
              ctx.fill();
            }
          }
          ctx.restore();
        }
      }

      for (const n of nodesRef.current.values()) {
        const selected = selectedNode?.id === n.id;
        const hovered = hoverId === n.id;
        const color = nodeColor(n);
        const breathe = n.kind === "process" ? 1 : 1 + Math.sin(tsec * 1.6 + n.r) * 0.04;

        const aura = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r * 3.2 * breathe);
        aura.addColorStop(0, color + "55");
        aura.addColorStop(1, color + "00");
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r * 3.2 * breathe, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r * breathe, 0, Math.PI * 2);
        ctx.shadowBlur = n.kind === "process" ? 4 : 12;
        ctx.shadowColor = color;
        ctx.fillStyle = color;
        ctx.globalAlpha = n.kind === "process" ? 0.85 : 1;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r * breathe * 0.45, 0, Math.PI * 2);
        ctx.fillStyle = DEEPSEA.abyssDeep;
        ctx.fill();

        if (n.kind === "internet") {
          ctx.beginPath();
          ctx.setLineDash([3, 5]);
          ctx.arc(n.x, n.y, n.r * breathe + 7, 0, Math.PI * 2);
          ctx.strokeStyle = color + "99";
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.setLineDash([]);
        }

        if (n.pinned) {
          ctx.beginPath();
          ctx.setLineDash([2, 3]);
          ctx.arc(n.x, n.y, n.r * breathe + 5, 0, Math.PI * 2);
          ctx.strokeStyle = DEEPSEA.amber;
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.setLineDash([]);
        }

        if (selected || hovered) {
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r * breathe + 3, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.font = n.kind === "process" ? "10px 'IBM Plex Mono', monospace" : "11px 'IBM Plex Mono', monospace";
        ctx.textAlign = "center";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(2,3,8,0.85)";
        ctx.strokeText(n.label, n.x, n.y + n.r * breathe + 14);
        ctx.fillStyle = n.kind === "process" ? DEEPSEA.inkDim : DEEPSEA.ink;
        ctx.fillText(n.label, n.x, n.y + n.r * breathe + 14);
      }
      ctx.restore(); // undo pan translate
      ctx.restore(); // undo dpr scale
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [selectedNode, selectedEdge, hoverId]);

  /** Screen (client) coordinates to graph-world coordinates — undoes the pan offset. */
  const toWorld = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: clientX - rect.left - panRef.current.x, y: clientY - rect.top - panRef.current.y };
  }, []);

  const hitTest = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { node: null as GraphNode | null, edge: null as GraphEdge | null };
    const { x, y } = toWorld(clientX, clientY);
    for (const n of nodesRef.current.values()) {
      if (Math.hypot(n.x - x, n.y - y) <= n.r + 4) return { node: n, edge: null };
    }
    let bestEdge: GraphEdge | null = null;
    let bestD = 8;
    for (const e of edgesRef.current) {
      const a = nodesRef.current.get(e.a);
      const b = nodesRef.current.get(e.b);
      if (!a || !b) continue;
      for (let i = 0; i <= 16; i++) {
        const [px, py] = quadPoint(a.x, a.y, b.x, b.y, e.bend * settingsRef.current.curve, i / 16);
        const d = Math.hypot(px - x, py - y);
        if (d < bestD) {
          bestD = d;
          bestEdge = e;
        }
      }
    }
    return { node: null, edge: bestEdge };
  }, [toWorld]);

  const selectFromHit = useCallback(
    (node: GraphNode | null, edge: GraphEdge | null) => {
      if (node) {
        setSelectedNode(node);
        setSelectedEdge(null);
      } else if (edge) {
        setSelectedEdge(edge);
        setSelectedNode(null);
        const conn = edge.connections[0];
        if (conn) void startListening.call({ connectionId: conn.id });
      }
    },
    [startListening],
  );

  const DRAG_THRESHOLD = 4;

  const onPointerDown = useCallback(
    (ev: React.PointerEvent<HTMLCanvasElement>) => {
      ev.currentTarget.setPointerCapture(ev.pointerId);
      const { node } = hitTest(ev.clientX, ev.clientY);
      if (node && node.kind !== "process") {
        dragRef.current = { kind: "node", node, moved: false, startClientX: ev.clientX, startClientY: ev.clientY };
        setDraggingNode(true);
      } else {
        dragRef.current = {
          kind: "pan",
          moved: false,
          startClientX: ev.clientX,
          startClientY: ev.clientY,
          startPanX: panRef.current.x,
          startPanY: panRef.current.y,
        };
      }
    },
    [hitTest],
  );

  const onPointerMove = useCallback(
    (ev: React.MouseEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      if (!drag) {
        const { node, edge } = hitTest(ev.clientX, ev.clientY);
        setHoverId(node?.id ?? edge?.id ?? null);
        return;
      }
      const dx = ev.clientX - drag.startClientX;
      const dy = ev.clientY - drag.startClientY;
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD) drag.moved = true;
      if (drag.kind === "node") {
        const { x, y } = toWorld(ev.clientX, ev.clientY);
        drag.node.x = x;
        drag.node.y = y;
        drag.node.vx = 0;
        drag.node.vy = 0;
      } else {
        panRef.current = { x: drag.startPanX + dx, y: drag.startPanY + dy };
      }
    },
    [hitTest, toWorld],
  );

  const onPointerUp = useCallback(
    (ev: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      setDraggingNode(false);
      if (!drag) return;
      if (!drag.moved) {
        if (drag.kind === "node") {
          selectFromHit(drag.node, null);
        } else {
          const { node, edge } = hitTest(ev.clientX, ev.clientY);
          selectFromHit(node, edge);
        }
      } else if (drag.kind === "node") {
        // let go after an actual drag: it sticks exactly there instead of springing back
        drag.node.pinned = true;
      }
    },
    [hitTest, selectFromHit],
  );

  const onCanvasDoubleClick = useCallback(
    (ev: React.MouseEvent<HTMLCanvasElement>) => {
      const { node } = hitTest(ev.clientX, ev.clientY);
      if (node?.pinned) node.pinned = false;
    },
    [hitTest],
  );

  const onWheel = useCallback((ev: React.WheelEvent<HTMLCanvasElement>) => {
    panRef.current = { x: panRef.current.x - ev.deltaX, y: panRef.current.y - ev.deltaY };
  }, []);

  const closePanel = useCallback(() => {
    setSelectedNode(null);
    if (selectedEdge) {
      setSelectedEdge(null);
      void stopListening.call({});
    }
  }, [selectedEdge, stopListening]);

  const panelOpen = !!selectedNode || !!selectedEdge;
  const lastSample = listening?.samples.at(-1);

  return (
    <div style={{ position: "relative", flex: 1, overflow: "hidden" }}>
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={onCanvasDoubleClick}
        onWheel={onWheel}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          cursor: draggingNode ? "grabbing" : hoverId ? "pointer" : "grab",
          touchAction: "none",
        }}
      />

      <button
        type="button"
        onClick={() => {
          allPinnedRef.current = !allPinnedRef.current;
          setPinned(allPinnedRef.current);
        }}
        style={{
          position: "absolute",
          top: 14,
          left: 14,
          padding: "6px 12px",
          borderRadius: 999,
          border: `1px solid ${pinned ? DEEPSEA.amber : "rgba(255,255,255,0.2)"}`,
          background: pinned ? "rgba(255,184,107,0.15)" : "rgba(8,11,18,0.6)",
          color: pinned ? DEEPSEA.amber : DEEPSEA.inkDim,
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11,
          cursor: "pointer",
          backdropFilter: "blur(8px)",
        }}
      >
        {pinned ? "Layout pinned (P)" : "Pin layout (P)"}
      </button>

      <aside
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          right: 0,
          width: 320,
          padding: "20px 22px",
          background: "rgba(8, 11, 18, 0.82)",
          backdropFilter: "blur(16px)",
          borderLeft: `1px solid rgba(43, 233, 200, 0.18)`,
          color: DEEPSEA.ink,
          fontFamily: "'IBM Plex Mono', monospace",
          overflowY: "auto",
          transform: panelOpen ? "translateX(0)" : "translateX(100%)",
          transition: "transform 220ms ease",
          boxShadow: "-24px 0 48px rgba(0,0,0,0.35)",
        }}
      >
        <button
          type="button"
          onClick={closePanel}
          style={{
            position: "absolute",
            top: 14,
            right: 14,
            background: "none",
            border: "none",
            color: DEEPSEA.inkDim,
            cursor: "pointer",
            fontSize: 16,
          }}
          aria-label="Close"
        >
          ×
        </button>

        {selectedNode ? (
          <>
            <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontSize: 22, marginBottom: 4 }}>
              {selectedNode.label}
            </div>
            <div style={{ fontSize: 11, color: DEEPSEA.inkDim, marginBottom: 16, textTransform: "uppercase", letterSpacing: "0.08em" }}>
              {selectedNode.kind === "self"
                ? "this machine"
                : selectedNode.kind === "process"
                  ? "live process"
                  : selectedNode.kind === "internet"
                    ? "aggregate"
                    : selectedNode.device?.deviceType ?? "device"}
            </div>
            {selectedNode.device ? (
              <dl style={{ fontSize: 13, lineHeight: 2 }}>
                <div>IP: {selectedNode.device.ip}</div>
                <div>MAC: {selectedNode.device.mac || "—"}</div>
                <div>Vendor: {selectedNode.device.vendor || "—"}</div>
                <div>Sources: {selectedNode.device.sources.join(", ") || "—"}</div>
                <div>Ports: {selectedNode.device.ports.map((p) => `${String(p.number)}/${p.service}`).join(", ") || "none seen"}</div>
              </dl>
            ) : selectedNode.process ? (
              <div style={{ fontSize: 13, lineHeight: 1.8 }}>
                <div>PID {selectedNode.process.pid}</div>
                <div style={{ margin: "10px 0 4px", color: DEEPSEA.inkDim }}>{selectedNode.process.connections.length} connection(s):</div>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {selectedNode.process.connections.map((c) => (
                    <li key={c.id}>
                      {c.remoteIp}:{c.remotePort} ({c.state})
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: DEEPSEA.inkDim }}>This machine, scanned as itself.</div>
            )}
          </>
        ) : selectedEdge ? (
          <>
            <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontSize: 22, marginBottom: 4 }}>
              Nerve detail
            </div>
            <div style={{ fontSize: 11, color: CATEGORY_COLOR[selectedEdge.cat], marginBottom: 16, textTransform: "uppercase", letterSpacing: "0.08em" }}>
              {selectedEdge.kind} · {selectedEdge.cat}
            </div>
            {selectedEdge.kind === "discovery" ? (
              <div style={{ fontSize: 13, color: DEEPSEA.inkDim }}>Discovered on the network — no active connection to it right now.</div>
            ) : (
              <div style={{ fontSize: 13, lineHeight: 1.8 }}>
                <div style={{ color: DEEPSEA.inkDim }}>{selectedEdge.connections.length} connection(s) on this nerve.</div>
                {listening && listening.connectionId === selectedEdge.connections[0]?.id ? (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ color: DEEPSEA.inkDim, fontSize: 11, marginBottom: 6 }}>
                      Live I/O — {listening.processName} (real, sampled every second):
                    </div>
                    <div style={{ display: "flex", gap: 2, alignItems: "flex-end", height: 48 }}>
                      {listening.samples.length === 0 ? (
                        <div style={{ color: DEEPSEA.inkDim, fontSize: 11 }}>listening…</div>
                      ) : (
                        listening.samples.map((s, i) => (
                          <div
                            key={i}
                            title={`${String(Math.round(s.ioBytesPerSec))} B/s`}
                            style={{
                              width: 6,
                              background: CATEGORY_COLOR[selectedEdge.cat],
                              boxShadow: `0 0 6px ${CATEGORY_COLOR[selectedEdge.cat]}`,
                              height: Math.max(2, Math.min(48, Math.sqrt(s.ioBytesPerSec) / 4)),
                            }}
                          />
                        ))
                      )}
                    </div>
                    {lastSample ? (
                      <div style={{ marginTop: 6, fontSize: 12, color: DEEPSEA.ink }}>
                        {Math.round(lastSample.ioBytesPerSec).toLocaleString()} B/s
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div style={{ color: DEEPSEA.inkDim, fontSize: 12, marginTop: 10 }}>Starting live listen…</div>
                )}
              </div>
            )}
          </>
        ) : null}
      </aside>
    </div>
  );
}
