import type { AdapterReading, Counters } from "./usage/adapterCounters";

/** Bytes a second. */
export interface Rate {
  readonly down: number;
  readonly up: number;
}

export interface AdapterRate {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly hardware: boolean;
  readonly rate?: Rate;
  /** Down and up together, oldest first. */
  readonly history: number[];
}

/** When a reading was asked for and when it came, in ms by a clock that never jumps. */
export interface ReadingTimes {
  readonly asked: number;
  readonly answered: number;
}

interface Track {
  /** The counters the next rate is measured from, and when they were read. */
  readonly from?: { readonly at: number; readonly counters: Counters };
  readonly rate?: Rate;
  readonly history: number[];
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/**
 * Turns the adapters' running totals into speeds. An adapter has a speed only when this reading and the one before both
 * have counters for it and neither total went down, so one that appears, returns or restarts its counters begins again
 * instead of showing its whole total as one burst.
 */
export class ThroughputRates {
  private tracks = new Map<string, Track>();
  private automaticId: string | undefined;

  /** Forgets everything, for when readings stop. */
  clear(): void {
    this.tracks.clear();
  }

  /** `lateMs`: an answer that took longer may hold counters from any moment since it was asked for. */
  add(
    adapters: readonly AdapterReading[],
    { asked, answered }: ReadingTimes,
    { lateMs, keep }: { lateMs: number; keep: number },
  ): AdapterRate[] {
    // Too long a time gives too low a speed for one reading; too short a time would give a spike.
    const at = answered - asked > lateMs ? answered : asked;
    const tracks = new Map<string, Track>();
    const rates = adapters.map(({ id, name, description, hardware, counters }): AdapterRate => {
      const before = this.tracks.get(id);
      const rate = counters && before?.from && rateBetween(before.from, { at, counters });
      const history = rate ? [...before.history, rate.down + rate.up].slice(-keep) : [];
      tracks.set(id, { from: counters && { at: asked, counters }, rate, history });
      return { id, name, description, hardware, rate, history };
    });
    // An adapter that is gone is dropped with its history.
    this.tracks = tracks;
    return rates;
  }

  /** The adapter to show: the wanted one, else the hardware one with the most traffic lately, else any with a speed. */
  shown(rates: readonly AdapterRate[], wantedId: string): string | undefined {
    if (rates.some(({ id }) => id === wantedId)) return wantedId;
    const measured = rates.filter(({ rate }) => rate);
    const hardware = measured.filter((adapter) => adapter.hardware);
    const candidates = hardware.length > 0 ? hardware : measured;
    // On a tie the one already shown stays.
    let best = candidates.find(({ id }) => id === this.automaticId) ?? candidates[0];
    for (const adapter of candidates) {
      if (best && sum(adapter.history) > sum(best.history)) best = adapter;
    }
    this.automaticId = best?.id ?? this.automaticId;
    return best?.id;
  }
}

function rateBetween(
  from: { readonly at: number; readonly counters: Counters },
  to: { readonly at: number; readonly counters: Counters },
): Rate | undefined {
  const seconds = (to.at - from.at) / 1000;
  const received = to.counters.received - from.counters.received;
  const sent = to.counters.sent - from.counters.sent;
  if (seconds <= 0 || received < 0n || sent < 0n) return undefined;
  return { down: Number(received) / seconds, up: Number(sent) / seconds };
}
