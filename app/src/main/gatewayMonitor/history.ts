import { ForeignFileError } from "../usage/jsonFile";
import { type Part, type Round, TARGET_IDS, type TargetId } from "./judge";
import type { IspHop } from "./path";

export const GAP_REASONS = ["closed", "off", "asleep", "adapterOff", "disconnected", "noGateway", "problem"] as const;
export type GapReason = (typeof GAP_REASONS)[number];

export interface Outage {
  readonly part: Part;
  readonly from: number;
  /** The last lost ping so far. */
  readonly seenAt: number;
  /** Absent while it lasts. */
  readonly to?: number;
  /** False when RusNet stopped looking before it was over, so `to` is the last time it was seen. */
  readonly endKnown?: boolean;
}

/** A stretch without pings, which is no outage. */
export interface Gap {
  readonly why: GapReason;
  readonly from: number;
  readonly to: number;
}

/** Pings of one target in one stretch: sent, lost, sum and largest of the replies' milliseconds. */
type Cell = readonly [sent: number, lost: number, sumMs: number, maxMs: number];
type Row<T> = [at: number, gateway: T | null, isp: T | null, resolver: T | null];

export interface MonitorHistory {
  readonly version: 1;
  /** When the last round was. */
  lastAt?: number;
  /** What was learned about the network with this key, so a restart doesn't trace again. */
  known?: { readonly key: string; readonly isp: IspHop | null; readonly answered: readonly TargetId[] };
  /** Every round of the last hour: milliseconds, or -1 for a lost ping. */
  recent: Row<number>[];
  /** Sums over bucketMinutes, oldest first. */
  buckets: Row<Cell>[];
  outages: Outage[];
  gaps: Gap[];
}

export interface HistoryLimits {
  readonly keepDays: number;
  readonly keepOutages: number;
  readonly bucketMinutes: number;
}

const HOUR = 3_600_000;

export const emptyHistory = (): MonitorHistory => ({ version: 1, recent: [], buckets: [], outages: [], gaps: [] });

function add(cell: Cell | null, more: Cell): Cell {
  if (!cell) return more;
  return [cell[0] + more[0], cell[1] + more[1], cell[2] + more[2], Math.max(cell[3], more[3])];
}

const cellOf = (ms: number): Cell => (ms < 0 ? [1, 1, 0, 0] : [1, 0, ms, ms]);

/** Adds one round. True when it began a new bucket, so the one before is complete. */
export function addRound(history: MonitorHistory, at: number, round: Round, limits: HistoryLimits): boolean {
  history.lastAt = at;
  const values = TARGET_IDS.map((id) => (round[id] === undefined ? null : (round[id] ?? -1)));
  history.recent.push([at, ...values] as Row<number>);
  // A clock set back leaves rounds from later than now; they go too.
  history.recent = history.recent.filter(([when]) => when > at - HOUR && when <= at);

  const size = limits.bucketMinutes * 60_000;
  const start = Math.floor(at / size) * size;
  let bucket = history.buckets.at(-1);
  const began = bucket?.[0] !== start;
  if (!bucket || began) {
    bucket = [start, null, null, null];
    history.buckets.push(bucket);
  }
  for (const [index, ms] of values.entries()) {
    const slot = (index + 1) as 1 | 2 | 3;
    if (ms !== null) bucket[slot] = add(bucket[slot], cellOf(ms));
  }
  trim(history, limits);
  return began;
}

/** Keeps the newest by number and not by date, so that a clock set years ahead for a moment doesn't empty them. */
export function trim(history: MonitorHistory, { keepDays, keepOutages, bucketMinutes }: HistoryLimits): void {
  const most = Math.ceil((keepDays * 1440) / bucketMinutes);
  if (history.buckets.length > most) history.buckets = history.buckets.slice(-most);
  if (history.outages.length > keepOutages) history.outages = history.outages.slice(-keepOutages);
  if (history.gaps.length > keepOutages) history.gaps = history.gaps.slice(-keepOutages);
}

export const RANGES = {
  hour: { ms: HOUR, stepMs: 60_000 },
  day: { ms: 24 * HOUR, stepMs: HOUR / 4 },
  week: { ms: 7 * 24 * HOUR, stepMs: 2 * HOUR },
  month: { ms: 30 * 24 * HOUR, stepMs: 8 * HOUR },
} as const;

export interface ChartCell {
  sent: number;
  lost: number;
  /** Absent when every ping was lost. */
  avgMs?: number;
  maxMs?: number;
}
export type ChartPoint = { at: number } & Partial<Record<TargetId, ChartCell>>;

export interface Chart {
  from: number;
  to: number;
  stepMs: number;
  /** Steps with a ping in them, oldest first. */
  points: ChartPoint[];
}

export function chartOf(history: MonitorHistory, range: keyof typeof RANGES, now: number): Chart {
  const { ms, stepMs } = RANGES[range];
  const from = Math.floor((now - ms) / stepMs) * stepMs + stepMs;
  const steps = new Map<number, [Cell | null, Cell | null, Cell | null]>();
  const rows: Row<Cell>[] =
    range === "hour"
      ? history.recent.map(
          ([at, ...values]) => [at, ...values.map((v) => (v === null ? null : cellOf(v)))] as Row<Cell>,
        )
      : history.buckets;
  for (const [at, ...cells] of rows) {
    if (at < from || at > now) continue;
    const step = Math.floor(at / stepMs) * stepMs;
    const sums = steps.get(step) ?? [null, null, null];
    steps.set(step, sums);
    for (const [index, cell] of cells.entries()) {
      if (cell) sums[index as 0 | 1 | 2] = add(sums[index as 0 | 1 | 2], cell);
    }
  }
  const points = [...steps]
    .sort(([a], [b]) => a - b)
    .map(([at, cells]): ChartPoint => {
      const point: ChartPoint = { at };
      for (const [index, id] of TARGET_IDS.entries()) {
        const cell = cells[index];
        if (!cell) continue;
        const [sent, lost, sumMs, maxMs] = cell;
        point[id] = sent > lost ? { sent, lost, avgMs: sumMs / (sent - lost), maxMs } : { sent, lost };
      }
      return point;
    })
    .filter((point) => TARGET_IDS.some((id) => point[id]));
  return { from, to: from + ms, stepMs, points };
}

function check(sound: boolean, what: string): void {
  if (!sound) throw new Error(`The history has a wrong ${what}.`);
}

const isTime = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value) && value >= 0;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** A history read from its file. Throws when any part of it can't be trusted. */
export function parseHistory(value: unknown): MonitorHistory {
  if (!isObject(value)) throw new Error("Not a history.");
  if (typeof value.version === "number" && value.version > 1) {
    throw new ForeignFileError("It was made by a newer version of RusNet.");
  }
  check(value.version === 1, "version");
  check(value.lastAt === undefined || isTime(value.lastAt), "last round");
  const isCell = (cell: unknown): boolean => Array.isArray(cell) && cell.length === 4 && cell.every(isTime);
  const isMs = (ms: unknown): boolean => ms === -1 || isTime(ms);
  const areRows = (rows: unknown, sound: (cell: unknown) => boolean): boolean =>
    Array.isArray(rows) &&
    rows.every(
      (row) =>
        Array.isArray(row) && row.length === 4 && isTime(row[0]) && row.slice(1).every((c) => c === null || sound(c)),
    );
  check(areRows(value.recent, isMs), "round");
  check(areRows(value.buckets, isCell), "sum");
  const { outages, gaps, known } = value;
  const parts: unknown[] = ["network", "isp", "resolver", "unclear"] satisfies Part[];
  check(
    Array.isArray(outages) &&
      outages.every(
        (o) =>
          isObject(o) &&
          parts.includes(o.part) &&
          isTime(o.from) &&
          isTime(o.seenAt) &&
          (o.to === undefined || isTime(o.to)),
      ),
    "outage",
  );
  const reasons: readonly unknown[] = GAP_REASONS;
  check(
    Array.isArray(gaps) && gaps.every((g) => isObject(g) && reasons.includes(g.why) && isTime(g.from) && isTime(g.to)),
    "pause",
  );
  if (known !== undefined) {
    check(isObject(known) && typeof known.key === "string" && Array.isArray(known.answered), "network");
    const isp = (known as Record<string, unknown>).isp;
    check(isp === null || (isObject(isp) && typeof isp.address === "string" && isTime(isp.ttl)), "hop");
  }
  return value as unknown as MonitorHistory;
}
