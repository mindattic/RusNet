import type { StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../contract";

type Contract = typeof contract;
export type Device = StateOf<Contract, "network.devices">[number];
export type Connection = StateOf<Contract, "network.connections">[number];
export type GraphSettings = StateOf<Contract, "settings.current">;

export const SETTINGS_DEFAULTS: GraphSettings = {
  magnetism: 3200,
  spring: 0.012,
  curve: 1,
  damping: 0.82,
  speed: 1,
  maxAnimatedTraffic: 18,
};

export const SETTINGS_SLIDERS: { key: keyof Omit<GraphSettings, "maxAnimatedTraffic">; label: string; min: number; max: number; step: number }[] = [
  { key: "magnetism", label: "Magnetism", min: 1200, max: 7000, step: 100 },
  { key: "spring", label: "Spring", min: 0.004, max: 0.03, step: 0.001 },
  { key: "curve", label: "Curve", min: 0.3, max: 2.2, step: 0.05 },
  { key: "damping", label: "Settle", min: 0.6, max: 0.94, step: 0.01 },
  { key: "speed", label: "Flow speed", min: 0.3, max: 2.5, step: 0.05 },
];

export type EdgeCategory = "control" | "smb" | "rdp" | "print" | "db" | "web";

/**
 * The graph views' own bioluminescent palette — deliberately not the house UI tokens. Canvas
 * fillStyle/strokeStyle can't read a `var(--token)` reference the way a DOM element's style can
 * (it silently keeps whatever colour was last set, which is how an earlier pass collapsed every
 * node to one stray colour), and a generative glowing network diagram is a data visualisation,
 * not app chrome — the house tokens (chrome/accent/good/warn/bad/other) have no "six traffic
 * categories" slot to begin with.
 */
export const DEEPSEA = {
  abyss: "#04060b",
  abyssDeep: "#010208",
  cyan: "#2be9c8",
  amber: "#ffb86b",
  coral: "#ff6b6b",
  violet: "#b48cff",
  steel: "#6ba3ff",
  slate: "#8a94a6",
  ink: "#eef2f6",
  inkDim: "#90a0ad",
};

export const CATEGORY_COLOR: Record<EdgeCategory, string> = {
  control: DEEPSEA.cyan,
  smb: DEEPSEA.amber,
  rdp: DEEPSEA.violet,
  print: DEEPSEA.coral,
  db: DEEPSEA.steel,
  web: DEEPSEA.slate,
};

export function portCategory(port: number | undefined): EdgeCategory {
  if (port === 9100 || port === 515 || port === 631) return "print";
  if (port === 3389) return "rdp";
  if (port === 1433 || port === 5432 || port === 3306 || port === 27017 || port === 6379) return "db";
  if (port === 445 || port === 139) return "smb";
  if (port === 80 || port === 443 || port === 8080 || port === 8443) return "web";
  return "control";
}

export function hashSeed(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

export function quadPoint(ax: number, ay: number, bx: number, by: number, bend: number, t: number): [number, number] {
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const cx = mx + nx * bend * len;
  const cy = my + ny * bend * len;
  const u = 1 - t;
  return [u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by];
}

/** Group live connections by owning process, the same key every view uses. */
export function groupByProcess(connections: Connection[]): Map<string, Connection[]> {
  const groups = new Map<string, Connection[]>();
  for (const c of connections) {
    const key = `${String(c.pid)}:${c.processName}`;
    const list = groups.get(key) ?? [];
    list.push(c);
    groups.set(key, list);
  }
  return groups;
}

export interface FlowBox {
  id: string;
  label: string;
  count: number;
  cat: EdgeCategory;
}

export interface FlowEdge {
  id: string;
  fromId: string;
  toId: string;
  cat: EdgeCategory;
  weight: number;
}

/** The process -> destination traffic graph every non-Nervefield view shares: who (process) is
 * talking to what (a known LAN device, or "the internet" when the remote IP isn't one RusNet found). */
export function buildFlowGraph(devices: Device[], connections: Connection[]) {
  const byIp = new Map(devices.map((d) => [d.ip, d]));
  const groups = groupByProcess(connections);
  const processes: FlowBox[] = [];
  const destinationMap = new Map<string, FlowBox>();
  const edges: FlowEdge[] = [];
  for (const [key, conns] of groups) {
    const [, ...rest] = key.split(":");
    const name = rest.join(":") || key;
    processes.push({ id: `p:${key}`, label: name, count: conns.length, cat: portCategory(conns[0]?.remotePort) });
    const byDest = new Map<string, Connection[]>();
    for (const c of conns) {
      const destId = byIp.has(c.remoteIp) ? `d:${c.remoteIp}` : "d:internet";
      const list = byDest.get(destId) ?? [];
      list.push(c);
      byDest.set(destId, list);
    }
    for (const [destId, list] of byDest) {
      let destination = destinationMap.get(destId);
      if (!destination) {
        const device = destId === "d:internet" ? null : byIp.get(destId.slice(2));
        destination = {
          id: destId,
          label: destId === "d:internet" ? "the internet" : device ? device.hostname || device.ip || destId : destId,
          count: 0,
          cat: portCategory(list[0]?.remotePort),
        };
        destinationMap.set(destId, destination);
      }
      destination.count += list.length;
      edges.push({ id: `${key}->${destId}`, fromId: `p:${key}`, toId: destId, cat: portCategory(list[0]?.remotePort), weight: list.length });
    }
  }
  processes.sort((a, b) => b.count - a.count);
  const destinations = [...destinationMap.values()].sort((a, b) => b.count - a.count);
  return { processes, destinations, edges };
}
