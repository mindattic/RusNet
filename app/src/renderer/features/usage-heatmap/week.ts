import { createHostHooks } from "@mindattic/electron-react";
import type { StateOf } from "@mindattic/electron-bridge/contract";
import contract from "../../../../contract/usageHeatmap";
import { formatBytes, used } from "../data-cap/usage";

export const host = createHostHooks(contract);
export type Usage = NonNullable<StateOf<typeof contract, "usageHeatmap.usage">>;
type Cell = Usage["cells"][number];

/** One hour of the week; `known` is undefined when nothing was measured in it, which is not the same as no use. */
export interface WeekHour {
  readonly weekday: number;
  readonly hour: number;
  readonly known?: Cell;
}

export const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
/** Monday first. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
/** Less measured time than this, without traffic, says nothing about an hour. */
const LEAST_MS = 60_000;

/** The hours of the week, by weekday (0 is Sunday) and then hour. */
export function weekHours(usage: Usage): WeekHour[][] {
  return Array.from({ length: 7 }, (_, weekday) =>
    HOURS.map((hour) => {
      const cell = usage.cells.find((other) => other.weekday === weekday && other.hour === hour);
      return { weekday, hour, known: cell && (cell.measuredMs >= LEAST_MS || used(cell) > 0) ? cell : undefined };
    }),
  );
}

/** The hour with the most traffic, the earliest in the week of equals; undefined while there was none. */
export function busiestOf(usage: Usage): Cell | undefined {
  const inOrder = WEEKDAYS.flatMap((weekday) => usage.cells.filter((cell) => cell.weekday === weekday));
  return inOrder.reduce<Cell | undefined>(
    (most, cell) => (used(cell) > (most ? used(most) : 0) ? cell : most),
    undefined,
  );
}

export function dayName(weekday: number, style: "long" | "short"): string {
  // 1 January 2023 was a Sunday.
  return new Date(Date.UTC(2023, 0, 1 + weekday)).toLocaleDateString(undefined, { timeZone: "UTC", weekday: style });
}

/** An hour of the day in the user's own form, such as "14:00" or "2 PM". */
export function hourName(hour: number): string {
  const at = new Date(Date.UTC(2023, 0, 1, hour));
  const { hourCycle } = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions();
  const twelve = hourCycle === "h12" || hourCycle === "h11";
  return at.toLocaleTimeString(undefined, {
    timeZone: "UTC",
    hour: "numeric",
    ...(twelve ? {} : { minute: "2-digit" }),
  });
}

export function valueText(known: Cell | undefined): string {
  if (!known) return "no data";
  return `${known.atLeast ? "≥ " : ""}${formatBytes(used(known))}`;
}
