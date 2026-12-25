/** A local date, yyyy-mm-dd. These sort and compare as text. */
export type Day = string;

const DAY_MS = 86_400_000;
const text = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);
const utc = (day: Day): number => Date.parse(`${day}T00:00:00Z`);

export function addDays(day: Day, count: number): Day {
  return text(utc(day) + count * DAY_MS);
}

/** Local days of a time zone that is `utcOffsetMinutes` from UTC at the moment `at`. */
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
    const offset = this.zoneKnown ? -new Date(ms).getTimezoneOffset() : this.utcOffsetMinutes;
    return text(ms + offset * 60_000);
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
