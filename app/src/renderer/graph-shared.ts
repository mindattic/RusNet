import type { StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../contract";
import { DEEPSEA, TRAFFIC_TOKENS } from "./a11y/tokens";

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

export const SETTINGS_SLIDERS: { key: "magnetism" | "spring" | "curve" | "damping" | "speed"; label: string; min: number; max: number; step: number }[] = [
  { key: "magnetism", label: "Magnetism", min: 1200, max: 7000, step: 100 },
  { key: "spring", label: "Spring", min: 0.004, max: 0.03, step: 0.001 },
  { key: "curve", label: "Curve", min: 0.3, max: 2.2, step: 0.05 },
  { key: "damping", label: "Settle", min: 0.6, max: 0.94, step: 0.01 },
  { key: "speed", label: "Flow speed", min: 0.3, max: 2.5, step: 0.05 },
];

export type EdgeCategory = keyof typeof TRAFFIC_TOKENS;

export { DEEPSEA };

/**
 * Each traffic kind's colour as #rrggbb, read from the kit's stylesheet: a canvas silently ignores a `var(--token)`, and
 * the views add an alpha to the hex.
 */
export const CATEGORY_COLOR = readTrafficColors();

function readTrafficColors(): Record<EdgeCategory, string> {
  const probe = document.createElement("div");
  probe.dataset.theme = "dark";
  document.documentElement.append(probe);
  const style = getComputedStyle(probe);
  const colors = Object.fromEntries(
    Object.entries(TRAFFIC_TOKENS).map(([cat, token]) => {
      const color = style.getPropertyValue(`--ma-${token}`).trim();
      if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(`--ma-${token} is not a #rrggbb colour: "${color}"`);
      return [cat, color];
    }),
  ) as Record<EdgeCategory, string>;
  probe.remove();
  return colors;
}

/** The remote ports that put a connection in a kind; any other port is "control". */
export const CATEGORY_PORTS: Record<Exclude<EdgeCategory, "control">, readonly number[]> = {
  web: [80, 443, 8080, 8443],
  smb: [139, 445],
  rdp: [3389],
  print: [515, 631, 9100],
  db: [1433, 3306, 5432, 6379, 27017],
};

const CATEGORY_BY_PORT = new Map(
  Object.entries(CATEGORY_PORTS).flatMap(([cat, ports]) => ports.map((port) => [port, cat as EdgeCategory] as const)),
);

export function portCategory(port: number | undefined): EdgeCategory {
  return (port === undefined ? undefined : CATEGORY_BY_PORT.get(port)) ?? "control";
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
