import type { StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../contract/dataCap";
import { Calendar, addDays, billingMonth, type Day } from "./calendar";
import type { CounterReading } from "./adapterCounters";
import type { KnownAdapter, UsageEntry, UsageLedger } from "./usageLedger";

type Contract = typeof contract;
export type CapUsage = NonNullable<StateOf<Contract, "dataCap.usage">>;
export type CapSettings = StateOf<Contract, "dataCap.settings">;

/** Whether an adapter counts: as the user chose, or else when it is hardware. */
export function isCounted(settings: Pick<CapSettings, "counted">, id: string, { hardware }: KnownAdapter): boolean {
  return settings.counted[id] ?? hardware;
}

/** The traffic of these adapters together. */
export function trafficOf(
  { traffic, restarted }: Pick<UsageEntry, "traffic" | "restarted">,
  ids: readonly string[],
): { received: number; sent: number; atLeast: boolean } {
  return {
    received: ids.reduce((bytes, id) => bytes + (traffic[id]?.[0] ?? 0), 0),
    sent: ids.reduce((bytes, id) => bytes + (traffic[id]?.[1] ?? 0), 0),
    atLeast: restarted.some((id) => ids.includes(id)),
  };
}

/** The ledger's present billing month against the cap, as of the reading just recorded in it. */
export function capUsage(ledger: UsageLedger, now: CounterReading, settings: CapSettings): CapUsage {
  const calendar = new Calendar(now.at, now.utcOffsetMinutes);
  const today = calendar.dayOf(now.at);
  const { from, next } = billingMonth(today, settings.startDay);
  const inMonth = (day: Day): boolean => day >= from && day < next;

  const adapters = Object.entries(ledger.adapters).map(([id, adapter]) => ({
    ...adapter,
    id,
    counted: isCounted(settings, id, adapter),
    readable: now.adapters.some((other) => other.id === id && other.counters !== undefined),
    received: 0,
    sent: 0,
  }));
  const counted = adapters.filter((adapter) => adapter.counted).map(({ id }) => id);
  const total = (entry: UsageEntry): ReturnType<typeof trafficOf> => trafficOf(entry, counted);

  const spans = ledger.spans
    .filter((span) => span.to >= from && span.from < next)
    .map((span) => ({ span, included: inMonth(span.from) && inMonth(span.to) }));
  const included = [
    ...Object.entries(ledger.days).flatMap(([day, entry]) => (inMonth(day) ? [entry] : [])),
    ...spans.flatMap((item) => (item.included ? [item.span] : [])),
  ];
  let [received, sent, atLeast, measuredMs] = [0, 0, false, 0];
  for (const entry of included) {
    const part = total(entry);
    received += part.received;
    sent += part.sent;
    atLeast ||= part.atLeast;
    measuredMs += entry.measuredMs;
    for (const adapter of adapters) {
      adapter.received += entry.traffic[adapter.id]?.[0] ?? 0;
      adapter.sent += entry.traffic[adapter.id]?.[1] ?? 0;
    }
  }

  const monthStart = calendar.startOf(from);
  const elapsedMs = now.at - monthStart;
  measuredMs = Math.min(measuredMs, elapsedMs);
  const enough = measuredMs >= settings.forecastMinHours * 3_600_000;
  // The measured rate over the whole month, so time that wasn't measured is taken to be like the rest.
  const forecastBytes = enough ? ((received + sent) / measuredMs) * (calendar.startOf(next) - monthStart) : undefined;

  const days: CapUsage["days"] = [];
  const began = calendar.dayOf(ledger.startedAt);
  for (let day = began > from && began <= today ? began : from; day <= today; day = addDays(day, 1)) {
    const entry = ledger.days[day];
    const length = Math.min(now.at, calendar.startOf(addDays(day, 1))) - calendar.startOf(day);
    const measured = Math.min(entry?.measuredMs ?? 0, length);
    days.push({
      day,
      ...(entry ? total(entry) : { received: 0, sent: 0, atLeast: false }),
      measuredMs: measured,
      unmeasuredMs: length - measured,
    });
  }

  return {
    from,
    to: addDays(next, -1),
    readAt: now.at,
    startedAt: ledger.startedAt,
    received,
    sent,
    atLeast,
    capBytes: settings.capGB * 1e9,
    measuredMs,
    unmeasuredMs: elapsedMs - measuredMs,
    forecastBytes,
    adapters,
    days,
    spans: spans.map((item) => ({
      from: item.span.from,
      to: item.span.to,
      ...total(item.span),
      included: item.included,
    })),
  };
}
