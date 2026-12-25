import type { CounterReading, OffPeriod } from "./adapterCounters";
import { Calendar, type Day, type HourPart } from "./calendar";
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

/** One day's use by local hour. Its hours and `unplaced` together are the traffic of the same day in `days`. */
export interface DayHours {
  /** By hour, "0" to "23"; an hour nothing is known of is absent. */
  readonly hours: Readonly<Record<string, UsageEntry>>;
  /** Traffic of this day from stretches too long to say in which hour it was. */
  readonly unplaced: UsageEntry;
}

export interface HourlyUsage {
  /** When hours began to be kept. Traffic before that is in `days` and `spans` only. */
  readonly since: number;
  readonly days: Readonly<Record<Day, DayHours>>;
}

/** How much every adapter carried on every day. Never changed in place. */
export interface UsageLedger {
  readonly version: 1;
  readonly startedAt: number;
  readonly last: LastReading;
  readonly adapters: Readonly<Record<string, KnownAdapter>>;
  readonly days: Readonly<Record<Day, UsageEntry>>;
  readonly spans: readonly UsageSpan[];
  /** Absent in a ledger from before hours were kept, until its next reading. */
  readonly hours?: HourlyUsage;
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

/** The traffic cut in proportion to the parts' time; the pieces add up to it exactly. */
function divide(traffic: TrafficById, parts: readonly HourPart[]): TrafficById[] {
  const total = parts.reduce((ms, part) => ms + part.ms, 0);
  let before = 0;
  return parts.map(({ ms }) => {
    const [start, end] = [before / total, (before + ms) / total];
    before += ms;
    const piece = (bytes: number): number => Math.round(bytes * end) - Math.round(bytes * start);
    return Object.fromEntries(
      Object.entries(traffic).map(([id, [received, sent]]) => [id, [piece(received), piece(sent)]]),
    );
  });
}

export interface RecordOptions {
  /**
   * Traffic from a stretch up to this long that crosses midnight goes to the day with the larger part. From a longer
   * one it is kept as a sum over those days.
   */
  readonly toleranceMs: number;
  /** Days, and spans, kept; the oldest go first. */
  readonly keepDays: number;
  /**
   * Traffic from a stretch up to this long is divided over the hours it touches by time. From a longer one, unless it
   * is all within one hour, it is kept as the day's `unplaced`.
   */
  readonly hourToleranceMs: number;
  /** Days whose hours are kept; the oldest go first. */
  readonly keepHourDays: number;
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
    hours: { since: now.at, days: {} },
    replaced,
  };
}

/** The newest entries, by number and not by date, so that a clock set years ahead for a moment doesn't empty them. */
function newest<T>(days: Readonly<Record<Day, T>>, keep: number): Record<Day, T> {
  return Object.fromEntries(
    Object.entries(days)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(-keep),
  );
}

/** The hours with one more interval, whose traffic the ledger gave to `day`, or to a span when that is undefined. */
function recordHours(
  hourly: HourlyUsage,
  { traffic, restarted, on, off }: Interval,
  day: Day | undefined,
  calendar: Calendar,
  { hourToleranceMs, keepHourDays }: RecordOptions,
): HourlyUsage {
  const days: Record<Day, DayHours> = { ...hourly.days };
  const addToHour = ({ day: of, hour, ms }: HourPart, more: Partial<UsageEntry>): void => {
    const was = days[of] ?? { hours: {}, unplaced: EMPTY };
    const entry = add(was.hours[hour] ?? EMPTY, { ...EMPTY, measuredMs: ms, ...more });
    days[of] = { ...was, hours: { ...was.hours, [hour]: entry } };
  };
  const split = (periods: readonly OffPeriod[]): HourPart[] =>
    periods.flatMap(({ from, to }) => calendar.splitHours(from, to));

  for (const part of split(off)) addToHour(part, {});
  if (day !== undefined) {
    const parts = split(on);
    const measuredMs = parts.reduce((total, { ms }) => total + ms, 0);
    const oneHour = new Set(parts.map((part) => `${part.day} ${String(part.hour)}`)).size === 1;
    // Only hours of the day that got the traffic share in it, so that a day's hours add up to the day.
    const sharing = parts.filter((part) => part.day === day);
    if (sharing.length > 0 && (oneHour || measuredMs <= hourToleranceMs)) {
      for (const part of parts) if (part.day !== day) addToHour(part, {});
      const pieces = divide(traffic, sharing);
      sharing.forEach((part, index) => {
        addToHour(part, { traffic: pieces[index] ?? {}, restarted });
      });
    } else {
      const was = days[day] ?? { hours: {}, unplaced: EMPTY };
      days[day] = { ...was, unplaced: add(was.unplaced, { traffic, measuredMs, restarted }) };
    }
  }
  return { ...hourly, days: newest(days, keepHourDays) };
}

/** The ledger with the traffic since its last reading. */
export function record(
  ledger: UsageLedger,
  now: CounterReading,
  offPeriods: readonly OffPeriod[],
  options: RecordOptions,
): UsageLedger {
  const { toleranceMs, keepDays } = options;
  const calendar = new Calendar(now.at, now.utcOffsetMinutes);
  const interval = measure(ledger.last, now, offPeriods);
  const { traffic, restarted, on, off } = interval;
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
  let trafficDay: Day | undefined;
  if (first === last || measuredMs <= toleranceMs) {
    addTime(on);
    const [most] = [...onDays].sort((a, b) => b[1] - a[1]);
    trafficDay = most?.[0] ?? first;
    addToDay(trafficDay, { traffic, restarted });
  } else {
    spans.push({ from: first, to: last, traffic, measuredMs, restarted });
  }

  return {
    ...ledger,
    last: toLast(now, ledger.last),
    adapters: { ...ledger.adapters, ...describe(now) },
    days: newest(days, keepDays),
    spans: spans.slice(-keepDays),
    // A ledger from before hours were kept gets them from this reading on.
    hours: ledger.hours
      ? recordHours(ledger.hours, interval, trafficDay, calendar, options)
      : { since: now.at, days: {} },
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
  if (ledger.hours !== undefined) {
    const hourly = fields(ledger.hours);
    check(isAmount(hourly.since), "start of the hours");
    for (const [day, value] of Object.entries(fields(hourly.days))) {
      const { hours, unplaced } = fields(value);
      check(isDay(day), "day of hours");
      checkEntry(unplaced);
      for (const [hour, entry] of Object.entries(fields(hours))) {
        check(/^(1?\d|2[0-3])$/.test(hour), "hour");
        checkEntry(entry);
      }
    }
  }
  return value as UsageLedger;
}
