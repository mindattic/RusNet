import type { StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../contract/usageHeatmap";
import type { CounterReading } from "./adapterCounters";
import { Calendar, addDays } from "./calendar";
import { type CapSettings, isCounted, trafficOf } from "./capUsage";
import type { UsageLedger } from "./usageLedger";

export type HeatmapUsage = NonNullable<StateOf<typeof contract, "usageHeatmap.usage">>;
type Cell = HeatmapUsage["cells"][number];

/** The ledger's hours of the last `weeks` weeks, today included, added up by day of the week. */
export function usageHeatmap(
  ledger: UsageLedger,
  now: CounterReading,
  settings: Pick<CapSettings, "counted">,
  weeks: number,
): HeatmapUsage | undefined {
  const { hours: hourly } = ledger;
  if (!hourly) return undefined;
  const calendar = new Calendar(now.at, now.utcOffsetMinutes);
  const to = calendar.dayOf(now.at);
  const sinceDay = calendar.dayOf(hourly.since);
  const earliest = addDays(to, 1 - weeks * 7);
  const from = sinceDay > earliest && sinceDay <= to ? sinceDay : earliest;
  const counted = Object.entries(ledger.adapters).filter(([id, adapter]) => isCounted(settings, id, adapter));
  const ids = counted.map(([id]) => id);

  const cells = new Map<string, Cell>();
  const unplaced = { received: 0, sent: 0, atLeast: false };
  const addUnplaced = (more: typeof unplaced): void => {
    unplaced.received += more.received;
    unplaced.sent += more.sent;
    unplaced.atLeast ||= more.atLeast;
  };
  for (const [day, entry] of Object.entries(hourly.days)) {
    if (day < from || day > to) continue;
    const weekday = Calendar.weekdayOf(day);
    addUnplaced(trafficOf(entry.unplaced, ids));
    for (const [hour, use] of Object.entries(entry.hours)) {
      const key = `${String(weekday)} ${hour}`;
      const was = cells.get(key);
      const more = trafficOf(use, ids);
      cells.set(key, {
        weekday,
        hour: Number(hour),
        received: (was?.received ?? 0) + more.received,
        sent: (was?.sent ?? 0) + more.sent,
        atLeast: more.atLeast || (was?.atLeast ?? false),
        measuredMs: (was?.measuredMs ?? 0) + use.measuredMs,
      });
    }
  }
  // A span recorded before hours were kept ends on the day they began at the latest, and every later one after it.
  for (const span of ledger.spans) {
    if (span.to > sinceDay && span.to >= from && span.from <= to) addUnplaced(trafficOf(span, ids));
  }

  return {
    since: hourly.since,
    from,
    to,
    readAt: now.at,
    adapters: counted.map(([, { name }]) => name),
    cells: [...cells.values()].sort((a, b) => a.weekday - b.weekday || a.hour - b.hour),
    unplaced,
  };
}
