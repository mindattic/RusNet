import { createHostHooks } from "@mindattic/electron-react";
import type { StateOf } from "@mindattic/electron-bridge/contract";
import contract from "../../../../contract/throughput";

export const host = createHostHooks(contract);

/** The Settings section this feature adds. */
export const SECTION_ID = "throughput";

/** Why there are no new speeds. The bridge sends a state without a value as null. */
export const useProblem = (): string | undefined => host.useHostState("throughput.problem") ?? undefined;

type Current = NonNullable<StateOf<typeof contract, "throughput.current">>;
export type Adapter = Current["adapters"][number];

const UNITS = [
  { short: "B/s", spoken: "bytes per second" },
  { short: "kB/s", spoken: "kilobytes per second" },
  { short: "MB/s", spoken: "megabytes per second" },
  { short: "GB/s", spoken: "gigabytes per second" },
] as const;

function scaled(bytesPerSecond: number, form: "short" | "spoken"): string {
  let value = bytesPerSecond;
  let unit = 0;
  // 999.5 would round to 1000 of the smaller unit.
  while (value >= 999.5 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const digits = unit > 0 && value < 99.95 ? 1 : 0;
  const number = value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${number} ${UNITS[unit]?.[form] ?? ""}`;
}

/** Such as "1.2 MB/s", in units of 1,000. */
export const speed = (bytesPerSecond: number): string => scaled(bytesPerSecond, "short");

/** What the sparkline shows, in words. */
export function historyText({ history }: Adapter, form: "short" | "spoken" = "short"): string {
  const latest = history.at(-1);
  if (latest === undefined) return "No speeds yet.";
  const [low, high] = [Math.min(...history), Math.max(...history)].map((value) => scaled(value, form));
  return `Down and up together, over the last ${String(history.length)} readings: from ${low ?? ""} to ${high ?? ""}, now ${scaled(latest, form)}.`;
}

/** The answer to "how fast is the network now?", for a screen reader. */
export function spokenSpeed(adapter: Adapter): string {
  if (!adapter.rate) return `${adapter.name}: no speed yet`;
  const { down, up } = adapter.rate;
  return `${adapter.name}: down ${scaled(down, "spoken")}, up ${scaled(up, "spoken")}. ${historyText(adapter, "spoken")}`;
}

let current: (() => void) | undefined;

/** Puts in place what the read-out command does. The status item, which is always mounted, provides it. */
export function provideReadOut(readOut: () => void): () => void {
  current = readOut;
  return () => {
    if (current === readOut) current = undefined;
  };
}

export function readOutSpeed(): void {
  current?.();
}
