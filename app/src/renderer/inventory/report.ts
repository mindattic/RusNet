import type { StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../contract";

export type Report = NonNullable<StateOf<typeof contract, "report.current">>;
export type ReportHost = Report["hosts"][number];

/** A stable colour and glyph per device_type (docs/SCHEMA.md's taxonomy), the same as the HTML report's. */
const TYPES: Record<string, { color: string; glyph: string }> = {
  "Router / gateway": { color: "#e5484d", glyph: "🛡️" },
  Printer: { color: "#8957e5", glyph: "🖨️" },
  "IP camera / NVR": { color: "#d29922", glyph: "📹" },
  "NAS / file server": { color: "#1f6feb", glyph: "💾" },
  "Media server": { color: "#db61a2", glyph: "🎬" },
  "TV / streaming device": { color: "#3fb950", glyph: "📺" },
  "Smart speaker / audio": { color: "#58a6ff", glyph: "🔊" },
  "Smart lighting": { color: "#f2cc60", glyph: "💡" },
  "IoT / smart-home device": { color: "#56d4dd", glyph: "🏠" },
  "Phone / tablet": { color: "#7ee787", glyph: "📱" },
  "Windows PC": { color: "#2f81f7", glyph: "💻" },
  "Linux host / server": { color: "#f0883e", glyph: "🐧" },
  "Apple device": { color: "#a5a5a5", glyph: "" },
  "Single-board computer (Raspberry Pi)": { color: "#c93c6e", glyph: "🍓" },
  "Virtual machine": { color: "#a371f7", glyph: "🧱" },
  "Host with network services": { color: "#6e7681", glyph: "🔌" },
  "Unknown device": { color: "#484f58", glyph: "❓" },
};

/** For charts not keyed by device type (operating systems). */
export const PALETTE = [
  "#1f6feb", "#3fb950", "#d29922", "#8957e5", "#db61a2", "#56d4dd", "#f0883e",
  "#7ee787", "#e5484d", "#a371f7", "#58a6ff", "#f2cc60", "#6e7681",
];

export const UNKNOWN_TYPE = "Unknown device";

/** device_type is optional; a host without one is an "Unknown device" everywhere, so filter and groups agree. */
export function typeOf(h: ReportHost): string {
  return h.device_type ?? UNKNOWN_TYPE;
}

export function typeInfo(type: string): { color: string; glyph: string } {
  return TYPES[type] ?? { color: "#484f58", glyph: "❓" };
}

export function hostName(h: ReportHost): string {
  return h.hostname ?? h.ip;
}

/** A host as one spoken line: name, address, type and whether it is up. */
export function hostLabel(h: ReportHost): string {
  const name = hostName(h);
  return [name, name === h.ip ? undefined : h.ip, typeOf(h), h.is_up === false ? "down" : "up"].filter(Boolean).join(", ");
}

export function countBy<T>(items: readonly T[], key: (item: T) => string | undefined): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const k = key(item) ?? "Unknown";
    counts[k] = (counts[k] ?? 0) + 1;
  }
  return counts;
}

export function portLabel(p: { number: number; service?: string }): string {
  return p.service ? `${String(p.number)} ${p.service.split(" ")[0] ?? ""}` : String(p.number);
}

export function matchesSearch(h: ReportHost, query: string): boolean {
  if (!query) return true;
  const blob = [h.ip, h.hostname, h.mac, h.vendor, h.device_type, h.os_guess, h.model]
    .concat((h.ports ?? []).map((p) => `${String(p.number)} ${p.service ?? ""} ${p.banner ?? ""}`))
    .join(" ")
    .toLowerCase();
  return blob.includes(query.toLowerCase());
}

const HTTP_PORTS = [80, 443, 8080, 8443, 8008, 3000, 5000, 9000];

/** The host's web interface URL, when it has a web port open. */
export function webUrl(h: ReportHost): string | undefined {
  const ports = (h.ports ?? []).map((p) => p.number);
  if (!ports.some((p) => HTTP_PORTS.includes(p))) return undefined;
  if (ports.includes(443)) return `https://${h.ip}`;
  if (ports.includes(8443)) return `https://${h.ip}:8443`;
  if (ports.includes(80)) return `http://${h.ip}`;
  const alt = ports.find((p) => HTTP_PORTS.includes(p)) ?? 80;
  return `http://${h.ip}:${String(alt)}`;
}
