import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShortcut } from "@mindattic/electron-react";
import { announceNow } from "../a11y/announcer";
import { CATEGORY_CUE, CategoryTag } from "../a11y/category";
import { usePrefersReducedMotion } from "../a11y/motion";
import { Pane, focusMainPane } from "../a11y/panes";
import { useA11ySettings } from "../a11y/settings";
import { SHORTCUTS } from "../a11y/shortcuts";
import { GRAPHIC_MIN_ALPHA } from "../a11y/tokens";
import { useActiveOptions } from "../a11y/useActiveOptions";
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
import type { ViewProps } from "./trafficFilter";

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

const PANEL_WIDTH = 320;

type NodeSpec = Omit<GraphNode, "x" | "y" | "vx" | "vy" | "pinned">;

/** What the graph holds, without where anything is: the simulation owns positions, this owns the names. */
function buildNerves(devices: Device[], connections: Connection[]): { nodes: NodeSpec[]; edges: GraphEdge[] } {
  const nodes: NodeSpec[] = [];
  const edges: GraphEdge[] = [];
  const edge = (
    id: string,
    a: string,
    b: string,
    kind: GraphEdge["kind"],
    port: number | undefined,
    conns: Connection[],
    seedId: string,
  ) => {
    const seed = hashSeed(seedId);
    edges.push({ id, a, b, kind, cat: portCategory(port), connections: conns, bend: (seed % 200) / 1000 - 0.1, seed });
  };

  const selfDevice = devices.find((d) => d.isSelf);
  nodes.push({ id: "self", label: (selfDevice?.hostname ?? "") || "This machine", kind: "self", r: 24 });
  for (const d of devices) {
    if (d.isSelf) continue;
    const id = `dev:${d.ip}`;
    nodes.push({ id, label: d.hostname || d.ip, kind: "device", r: d.isGateway ? 20 : 13, device: d });
    edge(`disc:${id}`, "self", id, "discovery", d.ports[0]?.number, [], id);
  }

  const byIp = new Set(devices.map((d) => d.ip));
  let anyExternal = false;
  let orbitIndex = 0;
  for (const [key, conns] of groupByProcess(connections)) {
    const [pidStr, ...rest] = key.split(":");
    const processName = rest.join(":");
    const procId = `proc:${key}`;
    nodes.push({
      id: procId,
      label: processName,
      kind: "process",
      r: 9,
      process: { pid: Number(pidStr), processName, connections: conns },
      orbitIndex: orbitIndex++,
    });
    const byDest = new Map<string, Connection[]>();
    for (const c of conns) {
      const destId = byIp.has(c.remoteIp) ? `dev:${c.remoteIp}` : "internet";
      if (destId === "internet") anyExternal = true;
      byDest.set(destId, [...(byDest.get(destId) ?? []), c]);
    }
    for (const [destId, list] of byDest) {
      const id = `${procId}->${destId}`;
      edge(id, procId, destId, "traffic", list[0]?.remotePort, list, id);
    }
  }
  if (anyExternal)
    nodes.push({ id: "internet", label: "the internet", kind: "internet", r: 22, anchorFx: 0.88, anchorFy: 0.82 });
  return { nodes, edges };
}

function nodeLabel(n: NodeSpec): string {
  if (n.kind === "self") return `${n.label}, this machine`;
  if (n.process) return `${n.label}, process, ${String(n.process.connections.length)} connections`;
  if (n.device)
    return `${n.label}, ${n.device.isGateway ? "gateway" : n.device.deviceType || "device"}, ${n.device.ip}`;
  return n.label;
}

const STEPS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** The buttons that do what dragging does, for a pointer that can't drag (2.5.7). */
function MoveButtons({ what, onMove }: { what: string; onMove: (dx: number, dy: number) => void }) {
  return (
    <div role="group" aria-label={`Move ${what}`} style={{ display: "flex", gap: 4 }}>
      {(
        [
          ["left", "←", -1, 0],
          ["up", "↑", 0, -1],
          ["down", "↓", 0, 1],
          ["right", "→", 1, 0],
        ] as const
      ).map(([name, arrow, dx, dy]) => (
        <button
          key={name}
          type="button"
          className="rn-target"
          aria-label={`Move ${what} ${name}`}
          title={`Move ${what} ${name}`}
          onClick={() => {
            onMove(dx, dy);
          }}
          style={{
            borderRadius: 6,
            border: `1px solid ${DEEPSEA.inkDim}`,
            background: DEEPSEA.abyss,
            color: DEEPSEA.ink,
            cursor: "pointer",
          }}
        >
          {arrow}
        </button>
      ))}
    </div>
  );
}

/** `unread`: the connections could not be read, which the devices alone would hide. */
export function NervefieldView({ devices, connections, empty, unread }: ViewProps & { readonly unread: boolean }) {
  const listening = host.useHostState("network.listening");
  const startListening = host.useHostCall("network.startListening");
  const stopListening = host.useHostCall("network.stopListening");

  const settings = host.useHostState("settings.current", SETTINGS_DEFAULTS);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const reduced = usePrefersReducedMotion();
  const { settleSteps, nudgePx } = useA11ySettings();
  /** With motion reduced nothing draws on its own: whoever changes a ref calls this. Otherwise the next frame shows it. */
  const redrawRef = useRef<() => void>(() => undefined);
  /** The layout must be worked out again before the next still frame. */
  const settleRef = useRef(true);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodesRef = useRef<Map<string, GraphNode>>(new Map());
  /** Every device drawn so far, by id. */
  const placesRef = useRef<Map<string, GraphNode>>(new Map());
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

  const togglePinned = useCallback(() => {
    allPinnedRef.current = !allPinnedRef.current;
    setPinned(allPinnedRef.current);
    announceNow(allPinnedRef.current ? "Layout pinned" : "Layout let go");
  }, []);
  // Not a bare letter: those must stay free for typing a name in the graph (2.1.4).
  useShortcut(SHORTCUTS.pinLayout, togglePinned);

  const model = useMemo(() => buildNerves(devices, connections), [devices, connections]);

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

    // A device the filter hides comes back where it was, pinned if it was.
    for (const node of existing.values()) if (node.kind === "device") placesRef.current.set(node.id, node);
    for (const spec of model.nodes) {
      const prior = existing.get(spec.id) ?? placesRef.current.get(spec.id);
      const p = prior ?? { ...spawnPosition(), vx: 0, vy: 0 };
      next.set(spec.id, { ...spec, x: p.x, y: p.y, vx: p.vx, vy: p.vy, pinned: prior?.pinned });
    }
    nodesRef.current = next;
    edgesRef.current = model.edges;

    // Too many animated nerves at once reads as noise, not signal — only the busiest traffic edges
    // (by real connection count) get the full moving-particle treatment; the rest stay as quiet,
    // dim lines that still show the connection exists. The threshold is one of the tunable dials.
    const traffic = model.edges
      .filter((e) => e.kind === "traffic")
      .sort((a, b) => b.connections.length - a.connections.length);
    prominentRef.current = new Set(traffic.slice(0, settings.maxAnimatedTraffic).map((e) => e.id));
    settleRef.current = true;
    redrawRef.current();
  }, [model, settings]);

  const panelOpen = !!selectedNode || !!selectedEdge;

  /** Moves what is under `id` inside the canvas, clear of the detail pane, when the view has been panned off it. */
  const reveal = (id: string) => {
    const canvas = canvasRef.current;
    const e = model.edges.find((edge) => edge.id === id);
    const ends = (e ? [e.a, e.b] : [id]).flatMap((end) => nodesRef.current.get(end) ?? []);
    if (!canvas || ends.length === 0) return;
    const margin = 60;
    const fit = (at: number, size: number) => Math.max(0, margin - at) + Math.min(0, size - margin - at);
    const mean = (pick: (n: GraphNode) => number) => ends.reduce((sum, n) => sum + pick(n), 0) / ends.length;
    const right = canvas.clientWidth - (panelOpen ? PANEL_WIDTH : 0);
    panRef.current = {
      x: panRef.current.x + fit(mean((n) => n.x) + panRef.current.x, right),
      y: panRef.current.y + fit(mean((n) => n.y) + panRef.current.y, canvas.clientHeight),
    };
    redrawRef.current();
  };

  const panBy = (dx: number, dy: number) => {
    panRef.current = { x: panRef.current.x - dx * nudgePx, y: panRef.current.y - dy * nudgePx };
    redrawRef.current();
  };

  /** Puts a device one step over and holds it there, as dropping it does; processes only orbit this machine. */
  const nudge = (id: string, dx: number, dy: number) => {
    const node = nodesRef.current.get(id);
    if (!node || node.kind === "process") return;
    node.x += dx * nudgePx;
    node.y += dy * nudgePx;
    node.vx = 0;
    node.vy = 0;
    node.pinned = true;
    reveal(id);
  };

  const release = (id: string) => {
    const node = nodesRef.current.get(id);
    if (!node?.pinned) return;
    node.pinned = false;
    settleRef.current = true;
    redrawRef.current();
    announceNow(`${node.label} let go`);
  };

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

  const items = useMemo(() => {
    const names = new Map(model.nodes.map((n) => [n.id, n.label]));
    return [
      ...model.nodes.map((n) => ({ id: n.id, label: nodeLabel(n) })),
      ...model.edges
        .filter((e) => e.kind === "traffic")
        .map((e) => ({
          id: e.id,
          label: `${names.get(e.a) ?? ""} to ${names.get(e.b) ?? ""}, ${CATEGORY_CUE[e.cat].name}, ${String(e.connections.length)} connections`,
        })),
    ];
  }, [model]);
  const marks = useActiveOptions({
    label: "Nervefield: devices, processes and their traffic",
    items,
    selectedId: selectedNode?.id ?? selectedEdge?.id,
    onActivate: (id) => {
      selectFromHit(nodesRef.current.get(id) ?? null, model.edges.find((e) => e.id === id) ?? null);
      announceNow("Details open. F6 goes to them.");
    },
    onActiveChange: reveal,
    scroll: false,
  });
  /** The mark the keyboard is on, while it is in the graph. */
  const keyboardId = marks.focused ? marks.activeId : undefined;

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
    const onResize = () => {
      resize();
      settleRef.current = true;
      redrawRef.current();
    };
    window.addEventListener("resize", onResize);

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

    const draw = (now: number) => {
      // Held at zero, the clock stops every orbit, breath and particle at once.
      const t = reduced ? 0 : now;
      const s = settingsRef.current;
      const tsec = t / 1000;
      if (reduced) {
        if (settleRef.current) for (let i = 0; i < settleSteps; i++) step(1);
        settleRef.current = false;
      } else {
        step(Math.min(32, t - lastT) / 16);
        lastT = t;
      }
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
        const selected = selectedEdge?.id === e.id || keyboardId === e.id;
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
        ctx.globalAlpha = selected ? 1 : animated ? 0.85 : GRAPHIC_MIN_ALPHA;
        ctx.strokeStyle = color;
        ctx.lineWidth = selected ? 2 : 1;
        ctx.stroke(path);
        ctx.globalAlpha = 1;

        // the category's shape on the busiest nerves, so colour isn't the only thing that tells them apart
        if (prominentRef.current.has(e.id)) {
          const [gx, gy] = quadPoint(a.x, a.y, b.x, b.y, bend, 0.5);
          ctx.font = "11px 'IBM Plex Mono', monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = color;
          ctx.fillText(CATEGORY_CUE[e.cat].glyph, gx, gy + 4);
        }

        // bidirectional particles — real traffic flowing both ways along the nerve
        if (animated && !reduced) {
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
        const hovered = hoverId === n.id || keyboardId === n.id;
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
      if (!reduced) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    redrawRef.current = () => {
      if (!reduced) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    };
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [selectedNode, selectedEdge, hoverId, keyboardId, reduced, settleSteps]);

  /** Screen (client) coordinates to graph-world coordinates — undoes the pan offset. */
  const toWorld = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: clientX - rect.left - panRef.current.x, y: clientY - rect.top - panRef.current.y };
  }, []);

  const hitTest = useCallback(
    (clientX: number, clientY: number) => {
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
    },
    [toWorld],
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
      redrawRef.current();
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
        redrawRef.current();
      }
    },
    [hitTest, selectFromHit],
  );

  const onCanvasDoubleClick = useCallback(
    (ev: React.MouseEvent<HTMLCanvasElement>) => {
      const { node } = hitTest(ev.clientX, ev.clientY);
      if (!node?.pinned) return;
      node.pinned = false;
      settleRef.current = true;
      redrawRef.current();
    },
    [hitTest],
  );

  const onWheel = useCallback((ev: React.WheelEvent<HTMLCanvasElement>) => {
    panRef.current = { x: panRef.current.x - ev.deltaX, y: panRef.current.y - ev.deltaY };
    redrawRef.current();
  }, []);

  const closePanel = useCallback(() => {
    setSelectedNode(null);
    if (selectedEdge) {
      setSelectedEdge(null);
      void stopListening.call({});
    }
    focusMainPane();
  }, [selectedEdge, stopListening]);
  useShortcut("Escape", closePanel, { enabled: panelOpen });

  const lastSample = listening?.samples.at(-1);

  return (
    <div style={{ position: "relative", flex: 1, overflow: "hidden" }}>
      <Pane main label="Nervefield graph" style={{ position: "absolute", inset: 0 }}>
        <canvas
          ref={canvasRef}
          aria-hidden="true"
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

        {/* The canvas as a list: focus sits here, the canvas draws the ring on the active mark. */}
        <div
          {...marks.listProps}
          role={marks.listProps.role}
          className="rn-marks"
          style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}
          onKeyDown={(event) => {
            const step = STEPS[event.key];
            const { activeId } = marks;
            if (event.altKey || event.metaKey || activeId === undefined) return;
            if (step && event.ctrlKey !== event.shiftKey) {
              event.preventDefault();
              if (event.ctrlKey) panBy(...step);
              else nudge(activeId, ...step);
            } else if (event.key === "Delete") {
              event.preventDefault();
              release(activeId);
            } else {
              marks.listProps.onKeyDown(event);
            }
          }}
        >
          {items.map((item) => (
            <div key={item.id} {...marks.optionProps(item.id)} className="ma-visually-hidden" />
          ))}
        </div>

        <div style={{ position: "absolute", left: 14, bottom: 14 }}>
          <MoveButtons what="the view" onMove={panBy} />
        </div>

        <button
          type="button"
          aria-pressed={pinned}
          aria-keyshortcuts="Alt+P"
          className="rn-target"
          onClick={togglePinned}
          style={{
            position: "absolute",
            top: 14,
            left: 14,
            padding: "6px 12px",
            borderRadius: 999,
            border: `1px solid ${pinned ? DEEPSEA.amber : DEEPSEA.inkDim}`,
            background: pinned ? "rgba(255,184,107,0.15)" : "rgba(8,11,18,0.6)",
            color: pinned ? DEEPSEA.amber : DEEPSEA.inkDim,
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            cursor: "pointer",
            backdropFilter: "blur(8px)",
          }}
        >
          {`Pin layout (${SHORTCUTS.pinLayout})`}
        </button>
        {/* This PC is always there, so it alone is an empty graph. */}
        {model.nodes.length === 1 || unread ? empty : null}
      </Pane>

      <Pane
        label="Nervefield details"
        inert={!panelOpen}
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          right: 0,
          width: PANEL_WIDTH,
          padding: "20px 22px",
          background: "rgba(8, 11, 18, 0.94)",
          backdropFilter: "blur(16px)",
          borderLeft: `1px solid rgba(43, 233, 200, 0.18)`,
          color: DEEPSEA.ink,
          fontFamily: "'IBM Plex Mono', monospace",
          overflowY: "auto",
          transform: panelOpen ? "translateX(0)" : "translateX(100%)",
          transition: reduced ? "none" : "transform 220ms ease",
          boxShadow: "-24px 0 48px rgba(0,0,0,0.35)",
        }}
      >
        <button
          type="button"
          className="rn-target"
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
          aria-label="Close Nervefield details"
        >
          ×
        </button>

        {selectedNode ? (
          <>
            <div
              style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontSize: 22, marginBottom: 4 }}
            >
              {selectedNode.label}
            </div>
            <div
              style={{
                fontSize: 11,
                color: DEEPSEA.inkDim,
                marginBottom: 16,
                textTransform: "uppercase",
                letterSpacing: "0.08em",
              }}
            >
              {selectedNode.kind === "self"
                ? "this machine"
                : selectedNode.kind === "process"
                  ? "live process"
                  : selectedNode.kind === "internet"
                    ? "aggregate"
                    : (selectedNode.device?.deviceType ?? "device")}
            </div>
            {selectedNode.device ? (
              <div style={{ fontSize: 13, lineHeight: 2 }}>
                <div>IP: {selectedNode.device.ip}</div>
                <div>MAC: {selectedNode.device.mac || "—"}</div>
                <div>Vendor: {selectedNode.device.vendor || "—"}</div>
                <div>Sources: {selectedNode.device.sources.join(", ") || "—"}</div>
                <div>
                  Ports:{" "}
                  {selectedNode.device.ports.map((p) => `${String(p.number)}/${p.service}`).join(", ") || "none seen"}
                </div>
              </div>
            ) : selectedNode.process ? (
              <div style={{ fontSize: 13, lineHeight: 1.8 }}>
                <div>PID {selectedNode.process.pid}</div>
                <div style={{ margin: "10px 0 4px", color: DEEPSEA.inkDim }}>
                  {selectedNode.process.connections.length} connection(s):
                </div>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {selectedNode.process.connections.map((c) => (
                    <li key={c.id}>
                      {c.remoteIp}:{c.remotePort} ({c.state})
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: DEEPSEA.inkDim }}>
                {selectedNode.kind === "self" ? "This machine, scanned as itself." : "Everything outside your network."}
              </div>
            )}
            {selectedNode.kind === "process" ? null : (
              <div style={{ marginTop: 16, display: "flex", gap: 8 }}>
                <MoveButtons
                  what={selectedNode.label}
                  onMove={(dx, dy) => {
                    nudge(selectedNode.id, dx, dy);
                  }}
                />
                <button
                  type="button"
                  className="rn-target"
                  onClick={() => {
                    release(selectedNode.id);
                  }}
                  style={{
                    borderRadius: 6,
                    border: `1px solid ${DEEPSEA.inkDim}`,
                    background: DEEPSEA.abyss,
                    color: DEEPSEA.ink,
                    cursor: "pointer",
                  }}
                >
                  Let go
                </button>
              </div>
            )}
          </>
        ) : selectedEdge ? (
          <>
            <div
              style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontSize: 22, marginBottom: 4 }}
            >
              Nerve detail
            </div>
            <div style={{ fontSize: 11, marginBottom: 16 }}>
              {selectedEdge.kind} · <CategoryTag cat={selectedEdge.cat} />
            </div>
            {selectedEdge.kind === "discovery" ? (
              <div style={{ fontSize: 13, color: DEEPSEA.inkDim }}>
                Discovered on the network — no active connection to it right now.
              </div>
            ) : (
              <div style={{ fontSize: 13, lineHeight: 1.8 }}>
                <div style={{ color: DEEPSEA.inkDim }}>
                  {selectedEdge.connections.length} connection(s) on this nerve.
                </div>
                {listening && listening.connectionId === selectedEdge.connections[0]?.id ? (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ color: DEEPSEA.inkDim, fontSize: 11, marginBottom: 6 }}>
                      Live I/O — {listening.processName} (real, sampled every second):
                    </div>
                    <div aria-hidden="true" style={{ display: "flex", gap: 2, alignItems: "flex-end", height: 48 }}>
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
      </Pane>
    </div>
  );
}
