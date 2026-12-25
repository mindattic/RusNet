/** A local date, yyyy-mm-dd. These sort and compare as text. */
export type Day = string;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const text = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);
const utc = (day: Day): number => Date.parse(`${day}T00:00:00Z`);

export function addDays(day: Day, count: number): Day {
  return text(utc(day) + count * DAY_MS);
}

/** A stretch of time within one local hour. */
export interface HourPart {
  readonly day: Day;
  /** 0 to 23, as the clock shows it. */
  readonly hour: number;
  readonly ms: number;
}

/** Local days and hours of a time zone that is `utcOffsetMinutes` from UTC at the moment `at`. */
export class Calendar {
  private readonly zoneKnown: boolean;

  constructor(
    at: number,
    private readonly utcOffsetMinutes: number,
  ) {
    // Only Node's own zone knows when summer time starts. It can lag behind when the user changes the zone, and then
    // the present offset has to do.
    this.zoneKnown = -new Date(at).getTimezoneOffset() === utcOffsetMinutes;
  }

  dayOf(ms: number): Day {
    return text(this.local(ms));
  }

  /** The day of the week a day is, 0 for Sunday. */
  static weekdayOf(day: Day): number {
    return new Date(utc(day)).getUTCDay();
  }

  /** The moment the next local hour starts. */
  nextHour(ms: number): number {
    return ms + HOUR_MS - (this.local(ms) % HOUR_MS);
  }

  /**
   * A stretch of time cut at every local hour, in order. The hour that repeats when summer time ends comes twice, and
   * the one that is skipped when it starts not at all.
   */
  splitHours(from: number, to: number): HourPart[] {
    const parts: HourPart[] = [];
    for (let at = from; at < to;) {
      const next = Math.min(to, this.nextHour(at));
      const local = this.local(at);
      parts.push({ day: text(local), hour: Math.floor((local % DAY_MS) / HOUR_MS), ms: next - at });
      at = next;
    }
    return parts;
  }

  /** The local clock at a moment, as if it were UTC. */
  private local(ms: number): number {
    const offset = this.zoneKnown ? -new Date(ms).getTimezoneOffset() : this.utcOffsetMinutes;
    return ms + offset * 60_000;
  }

  /** The moment a day starts. */
  startOf(day: Day): number {
    if (!this.zoneKnown) return utc(day) - this.utcOffsetMinutes * 60_000;
    const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
    return new Date(year, month - 1, date).getTime();
  }

  /** A stretch of time cut at midnights, as the time in each day. */
  split(from: number, to: number): Map<Day, number> {
    const parts = new Map<Day, number>();
    for (let at = from; at < to;) {
      const day = this.dayOf(at);
      const next = Math.min(to, Math.max(at + 1, this.startOf(addDays(day, 1))));
      parts.set(day, (parts.get(day) ?? 0) + next - at);
      at = next;
    }
    return parts;
  }
}

/** The billing month `day` is in: its first day, and the first day of the next one. */
export function billingMonth(day: Day, startDay: number): { from: Day; next: Day } {
  const start = (year: number, month: number): Day => {
    const lastDate = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return text(Date.UTC(year, month, Math.min(startDay, lastDate)));
  };
  const [year = 0, month = 1] = day.split("-").map(Number);
  const thisMonth = start(year, month - 1);
  return day >= thisMonth
    ? { from: thisMonth, next: start(year, month) }
    : { from: start(year, month - 2), next: thisMonth };
}
