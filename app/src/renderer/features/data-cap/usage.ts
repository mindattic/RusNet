import { createHostHooks } from "@mindattic/electron-react";
import type { StateOf } from "@mindattic/electron-bridge/contract";
import contract from "../../../../contract/dataCap";

export const host = createHostHooks(contract);
export type Usage = NonNullable<StateOf<typeof contract, "dataCap.usage">>;

export const PATH = "/data-cap";
/** The Settings section this feature adds. */
export const SECTION_ID = "data-cap";

/** Decimal units, as internet providers count. */
export function formatBytes(bytes: number): string {
  const units = ["bytes", "KB", "MB", "GB", "TB", "PB"];
  let value = bytes;
  let unit = 0;
  while (value >= 999.95 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toLocaleString(undefined, { maximumFractionDigits: digits })} ${units[unit] ?? ""}`;
}

export function formatPercent(part: number, whole: number): string {
  const percent = (part / whole) * 100;
  if (percent > 0 && percent < 1) return "under 1%";
  // Never "100%" of a cap that isn't reached.
  return `${(percent < 100 ? Math.floor(percent) : Math.round(percent)).toLocaleString()}%`;
}

export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60)];
  const say = (count: number, unit: string) => `${String(count)} ${unit}${count === 1 ? "" : "s"}`;
  if (days > 0) return hours > 0 ? `${say(days, "day")} ${say(hours, "hour")}` : say(days, "day");
  if (hours > 0) return minutes % 60 > 0 ? `${say(hours, "hour")} ${say(minutes % 60, "minute")}` : say(hours, "hour");
  return say(minutes, "minute");
}

/** A yyyy-mm-dd day in the user's own form. */
export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function used(usage: { received: number; sent: number }): number {
  return usage.received + usage.sent;
}

/** What has been used, in words: "at least" when a counter restarted and some is missing. */
export function usedText(usage: Usage): string {
  const amount = `${usage.atLeast ? "at least " : ""}${formatBytes(used(usage))}`;
  return usage.capBytes > 0
    ? `${amount} of ${formatBytes(usage.capBytes)} (${formatPercent(used(usage), usage.capBytes)})`
    : amount;
}

/** The month-end forecast in words, or why there is none. */
export function forecastText(usage: Usage, minHours: number): string {
  if (usage.forecastBytes === undefined) {
    return `No forecast yet: ${formatDuration(usage.measuredMs)} measured this billing month, and it needs ${formatDuration(minHours * 3_600_000)}.`;
  }
  const share = usage.capBytes > 0 ? `, ${formatPercent(usage.forecastBytes, usage.capBytes)} of the cap` : "";
  return `About ${formatBytes(usage.forecastBytes)} by the end of ${formatDay(usage.to)}${share}.`;
}

/** How the month stands against the cap; undefined without one. */
export function capTone(usage: Usage, warnPercent: number): "good" | "warn" | "bad" | undefined {
  if (usage.capBytes <= 0) return undefined;
  if (used(usage) >= usage.capBytes) return "bad";
  const most = Math.max(used(usage), usage.forecastBytes ?? 0);
  return most >= (usage.capBytes * warnPercent) / 100 ? "warn" : "good";
}

/** The same in words, since a colour alone says nothing to some; undefined while all is well. */
export function capWarning(usage: Usage, warnPercent: number): string | undefined {
  const tone = capTone(usage, warnPercent);
  if (tone === "bad") return "cap reached";
  if (tone !== "warn") return undefined;
  return (usage.forecastBytes ?? 0) >= usage.capBytes ? "heading over the cap" : "close to the cap";
}
