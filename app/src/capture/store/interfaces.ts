import { FLAG_NO_TIMESTAMP, type FrameRecord } from "./frameIndex";

/**
 * How a file's two 32-bit time fields become nanoseconds: `split` is pcap (seconds, then a fraction), `ticks` is
 * pcapng (one 64-bit count of 10^-exponent or 2^-exponent seconds, plus an offset in seconds).
 */
export type Clock =
  | { kind: "split"; nanosPerFraction: number }
  | { kind: "ticks"; binary: boolean; exponent: number; offsetSeconds: bigint };

export interface CaptureInterface {
  linkType: number;
  /** 0 means no limit. */
  snapLength: number;
  clock: Clock;
  name?: string;
  description?: string;
}

/** pcapng's default resolution: microseconds. */
export const MICROSECOND_TICKS: Clock = { kind: "ticks", binary: false, exponent: 6, offsetSeconds: 0n };
export const NANOSECOND_TICKS: Clock = { kind: "ticks", binary: false, exponent: 9, offsetSeconds: 0n };

const NANOS = 1_000_000_000n;

/** Nanoseconds since 1970, exact, or null when the file gave none. */
export function timestampOf(record: FrameRecord, clock: Clock): bigint | null {
  if (record.flags & FLAG_NO_TIMESTAMP) return null;
  if (clock.kind === "split") {
    return BigInt(record.timeHigh) * NANOS + BigInt(record.timeLow) * BigInt(clock.nanosPerFraction);
  }
  const ticks = (BigInt(record.timeHigh) << 32n) | BigInt(record.timeLow);
  const exponent = BigInt(clock.exponent);
  let nanos: bigint;
  if (clock.binary) nanos = (ticks * NANOS) >> exponent;
  else if (exponent <= 9n) nanos = ticks * 10n ** (9n - exponent);
  else nanos = ticks / 10n ** (exponent - 9n);
  return nanos + clock.offsetSeconds * NANOS;
}

const LINK_TYPES: Record<number, string> = {
  0: "Loopback",
  1: "Ethernet",
  101: "Raw IP",
  105: "802.11",
  108: "Loopback",
  113: "Linux cooked",
  127: "802.11 radiotap",
  228: "Raw IPv4",
  229: "Raw IPv6",
  249: "USBPcap",
  276: "Linux cooked v2",
};

export function linkTypeName(linkType: number): string {
  return LINK_TYPES[linkType] ?? `Link type ${String(linkType)}`;
}
