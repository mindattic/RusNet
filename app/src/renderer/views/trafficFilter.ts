import type { ReactNode } from "react";
import { portCategory, type Connection, type Device, type EdgeCategory } from "../graph-shared";

/** What every Network view gets from the page. */
export interface ViewProps {
  readonly devices: Device[];
  readonly connections: Connection[];
  /** What to show in place of the marks when there are none. */
  readonly empty: ReactNode;
}

export interface TrafficFilter {
  /** Part of a process, address, port or device name. */
  readonly text: string;
  /** The kinds to show; none chosen shows them all. */
  readonly kinds: ReadonlySet<EdgeCategory>;
}

export const NO_FILTER: TrafficFilter = { text: "", kinds: new Set() };

export function isFiltering({ text, kinds }: TrafficFilter): boolean {
  return text.trim() !== "" || kinds.size > 0;
}

/** The connections the filter lets through, and the devices they reach or that the text names. This PC always stays. */
export function filterTraffic(
  devices: Device[],
  connections: Connection[],
  filter: TrafficFilter,
): { devices: Device[]; connections: Connection[] } {
  if (!isFiltering(filter)) return { devices, connections };
  const text = filter.text.trim().toLowerCase();
  const says = (...parts: string[]) => parts.join(" ").toLowerCase().includes(text);
  const names = new Map(devices.map((d) => [d.ip, d.hostname]));
  const kept = connections.filter(
    (c) =>
      (filter.kinds.size === 0 || filter.kinds.has(portCategory(c.remotePort))) &&
      says(c.processName, `${c.remoteIp}:${String(c.remotePort)}`, names.get(c.remoteIp) ?? ""),
  );
  const reached = new Set(kept.map((c) => c.remoteIp));
  return {
    connections: kept,
    devices: devices.filter(
      (d) =>
        d.isSelf ||
        reached.has(d.ip) ||
        (filter.kinds.size === 0 && says(d.hostname, d.ip, d.mac, d.vendor, d.deviceType)),
    ),
  };
}
