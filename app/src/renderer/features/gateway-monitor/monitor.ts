import { createHostHooks } from "@mindattic/electron-react";
import type { ResultOf, StateOf } from "@mindattic/electron-bridge/contract";
import contract from "../../../../contract/gatewayMonitor";

export const host = createHostHooks(contract);
type Contract = typeof contract;
export type Current = NonNullable<StateOf<Contract, "gatewayMonitor.current">>;
export type Target = Current["targets"][number];
export type TargetId = Target["id"];
export type Log = StateOf<Contract, "gatewayMonitor.log">;
export type Outage = Log["outages"][number];
export type Pause = Log["gaps"][number]["why"];
export type Chart = ResultOf<Contract, "gatewayMonitor.chart">;

export const PATH = "/gateway-monitor";
/** The Settings section this feature adds. */
export const SECTION_ID = "gateway-monitor";

export const TARGETS: readonly { id: TargetId; name: string; short: string }[] = [
  { id: "gateway", name: "Your gateway", short: "Gateway" },
  { id: "isp", name: "First ISP hop", short: "ISP" },
  { id: "resolver", name: "DNS resolver", short: "DNS" },
];

export const PART: Record<Outage["part"], string> = {
  network: "Your network",
  isp: "The ISP",
  resolver: "The DNS resolver",
  unclear: "Not clear which",
};

export const PAUSE: Record<Pause, string> = {
  closed: "RusNet wasn't running",
  off: "The monitor was turned off",
  asleep: "The PC was asleep",
  adapterOff: "The network adapter was turned off",
  disconnected: "This PC wasn't connected: no cable or no Wi-Fi network",
  noGateway: "Windows had no gateway to use",
  problem: "The pings could not be sent",
};

export const PAUSED_NOW: Record<Pause, string> = {
  closed: "Starting",
  off: "Off",
  asleep: "Waiting for the network after sleep",
  adapterOff: "Paused: the network adapter is turned off",
  disconnected: "Paused: this PC isn't connected, no cable or no Wi-Fi network",
  noGateway: "Paused: Windows has no gateway to use. A VPN's own gateway isn't pinged",
  problem: "Paused: the pings could not be sent",
};

export function formatMs(ms: number): string {
  if (ms < 1) return "under 1 ms";
  return `${ms.toLocaleString(undefined, { maximumFractionDigits: ms < 10 ? 1 : 0 })} ms`;
}

export function formatLoss(sent: number, lost: number): string {
  const percent = (lost / sent) * 100;
  if (percent > 0 && percent < 1) return "under 1%";
  return `${(percent < 100 ? Math.floor(percent) : 100).toLocaleString()}%`;
}

export function formatLength(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const [days, hours, minutes] = [
    Math.floor(seconds / 86_400),
    Math.floor(seconds / 3600) % 24,
    Math.floor(seconds / 60) % 60,
  ];
  if (days > 0) return `${String(days)} d ${String(hours)} h`;
  if (hours > 0) return `${String(hours)} h ${String(minutes)} min`;
  if (minutes > 0) return `${String(minutes)} min ${String(seconds % 60)} s`;
  return `${String(seconds)} s`;
}

/** The latest ping of a target, in words. */
export function targetText({ answers, lastMs }: Target): string {
  if (answers === "no") return "doesn't answer pings";
  if (lastMs === undefined || (lastMs === null && answers === "waiting")) return "waiting for a reply";
  return lastMs === null ? "no reply to the last ping" : formatMs(lastMs);
}

export function openOutage(log: Log | undefined): Outage | undefined {
  const last = log?.outages.at(-1);
  return last?.to === undefined ? last : undefined;
}

export function outageText({ part, from }: Outage): string {
  const since = new Date(from).toLocaleTimeString();
  if (part === "network") return `Outage since ${since}: your gateway doesn't answer`;
  if (part === "isp") return `Outage since ${since}: the ISP doesn't answer`;
  if (part === "resolver") return `Outage since ${since}: the DNS resolver doesn't answer`;
  return `Outage since ${since}: it isn't clear which part failed`;
}
