import type { CounterReading, OffPeriod } from "./adapterCounters";
import { Calendar, type Day } from "./calendar";
import { ForeignFileError } from "./jsonFile";

/** Bytes received and sent. */
export type Traffic = readonly [received: number, sent: number];
export type TrafficById = Readonly<Record<string, Traffic>>;

export interface UsageEntry {
  readonly traffic: TrafficById;
  /** Time the readings cover; a PC that was off or asleep counts, because it used nothing. */
  readonly measuredMs: number;
  /** Adapters whose counter restarted between two readings, so that some of their traffic is missing. */
  readonly restarted: readonly string[];
}

/** Traffic known only as one sum over several days. */
export interface UsageSpan extends UsageEntry {
  readonly from: Day;
  readonly to: Day;
}

interface LastReading {
  readonly at: number;
  readonly uptimeMs: number;
  readonly bootId: string;
  readonly adapters: Readonly<
    Record<string, { readonly received: string; readonly sent: string; readonly absent?: boolean }>
  >;
}

export interface KnownAdapter {
  readonly name: string;
  readonly description: string;
  readonly hardware: boolean;
}

/** How much every adapter carried on every day. Never changed in place. */
export interface UsageLedger {
  readonly version: 1;
  readonly startedAt: number;
  readonly last: LastReading;
  readonly adapters: Readonly<Record<string, KnownAdapter>>;
  readonly days: Readonly<Record<Day, UsageEntry>>;
  readonly spans: readonly UsageSpan[];
  /** Where the damaged ledger that this one took the place of was kept. */
  readonly replaced?: string;
}

/** What went through each adapter between two readings, and when it can have. */
export interface Interval {
  readonly traffic: TrafficById;
  readonly restarted: readonly string[];
  /** The stretches the traffic is from, with the PC on. */
  readonly on: readonly OffPeriod[];
  /** The stretches the PC was off or asleep. */
  readonly off: readonly OffPeriod[];
}

const EMPTY: UsageEntry = { traffic: {}, measuredMs: 0, restarted: [] };

/** Whether Windows has run without a restart since the last reading. */
function sameBoot(last: LastReading, now: CounterReading): boolean {
  return last.bootId === now.bootId && now.uptimeMs >= last.uptimeMs;
}

/** When the last reading was, by the clock as it is set now. */
export function lastReadingAt(last: LastReading, now: CounterReading): number {
  // Uptime doesn't change with the clock, so within one run of Windows it says how long ago that really was.
  return sameBoot(last, now) ? now.at - (now.uptimeMs - last.uptimeMs) : Math.min(last.at, now.at - now.uptimeMs);
}

/** The parts of from..to outside the periods. */
function without(from: number, to: number, periods: readonly OffPeriod[]): OffPeriod[] {
  const rest: OffPeriod[] = [];
  let at = from;
  for (const period of periods) {
    if (period.from > at) rest.push({ from: at, to: period.from });
    at = Math.max(at, period.to);
  }
  if (to > at) rest.push({ from: at, to });
  return rest;
}

/** Compares two readings. After a restart of Windows, only the time since it started is measured. */
export function measure(last: LastReading, now: CounterReading, offPeriods: readonly OffPeriod[]): Interval {
  const same = sameBoot(last, now);
  const begin = lastReadingAt(last, now);
  const off = offPeriods
    .map(({ from, to }) => ({ from: Math.max(from, begin), to: Math.min(to, now.at) }))
    .filter(({ from, to }) => to > from)
    .sort((a, b) => a.from - b.from);
  const traffic: Record<string, Traffic> = {};
  const restarted: string[] = [];
  for (const { id, counters } of now.adapters) {
    if (!counters) continue;
    const before = last.adapters[id];
    let { received, sent } = counters;
    // A counter that wasn't there, or that a restart of Windows set to zero, counted everything since then.
    if (same && before) {
      const [lastReceived, lastSent] = [BigInt(before.received), BigInt(before.sent)];
      if (received >= lastReceived && sent >= lastSent) {
        received -= lastReceived;
        sent -= lastSent;
        // It went away and came back, so it may have restarted and passed its old value: this is the least it can be.
        if (before.absent) restarted.push(id);
      } else {
        restarted.push(id);
      }
    }
    if (received > 0n || sent > 0n) traffic[id] = [Number(received), Number(sent)];
  }
  return { traffic, restarted, off, on: without(same ? begin : now.at - now.uptimeMs, now.at, off) };
}

function sum(a: Traffic | undefined, b: Traffic): Traffic {
  return a ? [a[0] + b[0], a[1] + b[1]] : b;
}

function add(entry: UsageEntry, more: UsageEntry): UsageEntry {
  const traffic: Record<string, Traffic> = { ...entry.traffic };
  for (const [id, bytes] of Object.entries(more.traffic)) traffic[id] = sum(traffic[id], bytes);
  return {
    traffic,
    measuredMs: entry.measuredMs + more.measuredMs,
    restarted: [...new Set([...entry.restarted, ...more.restarted])],
  };
}

export interface RecordOptions {
  /**
   * Traffic from a stretch up to this long that crosses midnight goes to the day with the larger part. From a longer
   * one it is kept as a sum over those days.
   */
  readonly toleranceMs: number;
  /** Days, and spans, kept; the oldest go first. */
  readonly keepDays: number;
}

function toLast(now: CounterReading, before: LastReading | undefined): LastReading {
  const present = now.adapters.flatMap(({ id, counters }) =>
    counters ? [[id, { received: String(counters.received), sent: String(counters.sent) }] as const] : [],
  );
  const gone = Object.entries(before?.adapters ?? {}).map(([id, was]) => [id, { ...was, absent: true }] as const);
  const { at, uptimeMs, bootId } = now;
  return { at, uptimeMs, bootId, adapters: Object.fromEntries([...gone, ...present]) };
}

function describe(now: CounterReading): Record<string, KnownAdapter> {
  return Object.fromEntries(
    now.adapters.map(({ id, name, description, hardware }) => [id, { name, description, hardware }]),
  );
}

/** A ledger that counts from this reading on: what the counters held before is of unknown days. */
export function startLedger(now: CounterReading, replaced?: string): UsageLedger {
  return {
    version: 1,
    startedAt: now.at,
    last: toLast(now, undefined),
    adapters: describe(now),
    days: {},
    spans: [],
    replaced,
  };
}

/** The ledger with the traffic since its last reading. */
export function record(
  ledger: UsageLedger,
  now: CounterReading,
  offPeriods: readonly OffPeriod[],
  { toleranceMs, keepDays }: RecordOptions,
): UsageLedger {
  const calendar = new Calendar(now.at, now.utcOffsetMinutes);
  const { traffic, restarted, on, off } = measure(ledger.last, now, offPeriods);
  const days: Record<Day, UsageEntry> = { ...ledger.days };
  const spans = [...ledger.spans];
  const addToDay = (day: Day, more: Partial<UsageEntry>): void => {
    days[day] = add(days[day] ?? EMPTY, { ...EMPTY, ...more });
  };
  const addTime = (periods: readonly OffPeriod[]): void => {
    for (const { from, to } of periods) {
      for (const [day, measuredMs] of calendar.split(from, to)) addToDay(day, { measuredMs });
    }
  };

  addTime(off);
  const onDays = new Map<Day, number>();
  for (const { from, to } of on) {
    for (const [day, ms] of calendar.split(from, to)) onDays.set(day, (onDays.get(day) ?? 0) + ms);
  }
  const measuredMs = [...onDays.values()].reduce((total, ms) => total + ms, 0);
  const inOrder = [...onDays.keys()].sort();
  const [first = calendar.dayOf(now.at)] = inOrder;
  const last = inOrder.at(-1) ?? first;
  if (first === last || measuredMs <= toleranceMs) {
    addTime(on);
    const [most] = [...onDays].sort((a, b) => b[1] - a[1]);
    addToDay(most?.[0] ?? first, { traffic, restarted });
  } else {
    spans.push({ from: first, to: last, traffic, measuredMs, restarted });
  }

  return {
    ...ledger,
    last: toLast(now, ledger.last),
    adapters: { ...ledger.adapters, ...describe(now) },
    // By number and not by date, so that a clock set years ahead for a moment doesn't empty the ledger.
    days: Object.fromEntries(
      Object.entries(days)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .slice(-keepDays),
    ),
    spans: spans.slice(-keepDays),
  };
}

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Not an object.");
  return value as Fields;
}

function check(sound: boolean, what: string): void {
  if (!sound) throw new Error(`The ledger has a wrong ${what}.`);
}

const isAmount = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value) && value >= 0;
const isDay = (value: unknown): boolean => typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value);
const isCounter = (value: unknown): boolean => typeof value === "string" && /^\d{1,20}$/.test(value);

function checkEntry(value: unknown): Fields {
  const entry = fields(value);
  check(isAmount(entry.measuredMs), "measured time");
  check(Array.isArray(entry.restarted) && entry.restarted.every((id) => typeof id === "string"), "restart list");
  for (const bytes of Object.values(fields(entry.traffic))) {
    check(Array.isArray(bytes) && bytes.length === 2 && bytes.every(isAmount), "byte count");
  }
  return entry;
}

/** A ledger read from its file. Throws when any part of it can't be trusted. */
export function parseLedger(value: unknown): UsageLedger {
  const ledger = fields(value);
  if (typeof ledger.version === "number" && ledger.version > 1) {
    throw new ForeignFileError("It was made by a newer version of RusNet.");
  }
  check(ledger.version === 1, "version");
  check(isAmount(ledger.startedAt), "start");
  check(ledger.replaced === undefined || typeof ledger.replaced === "string", "name for the ledger before it");
  const last = fields(ledger.last);
  check(isAmount(last.at) && isAmount(last.uptimeMs) && typeof last.bootId === "string", "last reading");
  for (const adapter of Object.values(fields(last.adapters)).map(fields)) {
    check(isCounter(adapter.received) && isCounter(adapter.sent), "last counter");
  }
  for (const adapter of Object.values(fields(ledger.adapters)).map(fields)) {
    const named = typeof adapter.name === "string" && typeof adapter.description === "string";
    check(named && typeof adapter.hardware === "boolean", "adapter");
  }
  for (const [day, entry] of Object.entries(fields(ledger.days))) {
    check(isDay(day), "day");
    checkEntry(entry);
  }
  check(Array.isArray(ledger.spans), "list of spans");
  for (const span of (ledger.spans as unknown[]).map(checkEntry)) check(isDay(span.from) && isDay(span.to), "span");
  return value as UsageLedger;
}
