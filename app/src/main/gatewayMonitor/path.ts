import type { Pinger } from "./pinger";

export interface NetworkReading {
  readonly adapters: readonly {
    readonly index: number;
    /** The adapter's GUID. */
    readonly id: string;
    readonly name: string;
    /** Hardware, or Windows' own switch, team or bridge on top of it; false for a VPN. */
    readonly physical: boolean;
    readonly enabled: boolean;
    /** False with the cable out or no Wi-Fi network. */
    readonly connected: boolean;
  }[];
  /** Default routes, with the route's and the interface's metric added up. */
  readonly routes: readonly { readonly index: number; readonly nextHop: string; readonly metric: number }[];
  readonly dns: readonly { readonly index: number; readonly address: string; readonly metric: number }[];
  /** This PC's own addresses. */
  readonly own: readonly string[];
  /** The route Windows would take to an address; one without a route is absent. */
  readonly ways: Readonly<Record<string, { readonly index: number; readonly nextHop: string }>>;
}

/**
 * Where a trace goes when the resolver can't show the way out: addresses reserved for documentation (RFC 5737 and
 * 3849), which nobody has. Routers pass them on like any other, and the pings expire within a few hops.
 */
export const TRACE_V4 = "192.0.2.1";
export const TRACE_V6 = "2001:db8::1";

/**
 * What the resolver is. `self`: this PC. `gateway`: the gateway too. `local`: on the same network. `inner`: a private
 * address past the gateway. `vpn`: reached through a VPN or virtual adapter. `outside`: on the internet. `none`: none
 * is set, or there is no route to it.
 */
export type ResolverKind = "self" | "gateway" | "local" | "inner" | "vpn" | "outside" | "none";

export interface Path {
  /** The same as long as the network is. */
  readonly key: string;
  readonly adapterId: string;
  readonly adapter: string;
  readonly gateway: string;
  /** Gateways Windows would use only without this one, or that belong to a VPN. They aren't pinged. */
  readonly otherGateways: readonly { readonly address: string; readonly adapter: string }[];
  readonly resolver: { readonly address: string; readonly kind: ResolverKind };
  /** Where the trace for the first ISP hop goes; undefined when a VPN takes that traffic, or nothing does. */
  readonly traceTo?: string;
  readonly own: readonly string[];
}

/** Why there is nothing to ping. */
export type NoPath = "adapterOff" | "disconnected" | "noGateway";

const isV6 = (address: string): boolean => address.includes(":");
const bare = (address: string): string => address.replace(/%.*/, "").toLowerCase();
const onLink = (nextHop: string): boolean => nextHop === "0.0.0.0" || nextHop === "::" || nextHop === "";

/** An address that home and office networks use inside; carrier-grade NAT's 100.64.0.0/10 is the provider's. */
export function isPrivate(address: string): boolean {
  if (isV6(address)) return /^(fe[89ab]|f[cd])/i.test(address);
  const [a = 0, b = 0] = address.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/** The gateway and resolver Windows uses now, with VPNs looked past. `lastAdapterId` is the adapter used before. */
export function choosePath(network: NetworkReading, lastAdapterId?: string): Path | NoPath {
  const adapters = new Map(network.adapters.map((adapter) => [adapter.index, adapter]));
  const nameOf = (index: number): string => adapters.get(index)?.name ?? "another adapter";
  const gateways = network.routes
    .filter(({ nextHop }) => !onLink(nextHop))
    .sort((a, b) => Number(isV6(a.nextHop)) - Number(isV6(b.nextHop)) || a.metric - b.metric)
    // A link-local gateway means nothing without its interface.
    .map(({ index, nextHop }) => ({
      index,
      address: /^fe[89ab]/i.test(nextHop) ? `${bare(nextHop)}%${String(index)}` : nextHop,
    }));
  const chosen = gateways.find(({ index }) => adapters.get(index)?.physical);
  const adapter = chosen && adapters.get(chosen.index);
  if (!chosen || !adapter) {
    const real = network.adapters.filter(({ physical }) => physical);
    const before = real.filter(({ id }) => id === lastAdapterId);
    const asked = before.length > 0 ? before : real;
    if (asked.some(({ enabled, connected }) => enabled && connected)) return "noGateway";
    return asked.some(({ enabled }) => enabled) ? "disconnected" : "adapterOff";
  }

  const v6 = isV6(chosen.address);
  const [resolver] = network.dns
    // Placeholders Windows lists where no IPv6 resolver is set.
    .filter(({ address }) => !/^fec0:/i.test(address))
    .sort((a, b) => Number(isV6(a.address) !== v6) - Number(isV6(b.address) !== v6) || a.metric - b.metric);
  const kindOf = (address: string): ResolverKind => {
    if (/^127\.|^::1$/.test(address) || network.own.some((own) => bare(own) === bare(address))) return "self";
    if (bare(address) === bare(chosen.address)) return "gateway";
    const way = network.ways[address];
    if (!way) return "none";
    if (way.index !== chosen.index && !adapters.get(way.index)?.physical) return "vpn";
    if (onLink(way.nextHop)) return "local";
    return isPrivate(address) ? "inner" : "outside";
  };
  const kind = resolver ? kindOf(resolver.address) : "none";
  const address = resolver?.address ?? "";
  const traceTo = kind === "outside" && isV6(address) === v6 ? address : v6 ? TRACE_V6 : TRACE_V4;
  const direct = network.ways[traceTo]?.index === chosen.index;
  return {
    key: [adapter.id, chosen.address, address, kind, direct ? "direct" : "vpn"].join(" "),
    adapterId: adapter.id,
    adapter: adapter.name,
    gateway: chosen.address,
    otherGateways: gateways
      .filter((other) => other !== chosen)
      .map((other) => ({ address: other.address, adapter: nameOf(other.index) })),
    resolver: { address, kind },
    traceTo: direct ? traceTo : undefined,
    own: network.own,
  };
}

/** The first router past the gateway that says who it is. */
export interface IspHop {
  readonly address: string;
  /** How many routers away it is; the gateway is 1. */
  readonly ttl: number;
  /** Its address is private and no public one was found, so it may be a second router of the user's own. */
  readonly private: boolean;
  /** A router with a private address before it: double NAT, or the provider's own private network. */
  readonly behind?: string;
}

export interface TraceOptions {
  readonly maxHops: number;
  readonly timeoutMs: number;
}

/** One short trace: a ping at a time that may pass 2, 3... routers, until the first one outside the user's network. */
export async function findIspHop(pinger: Pinger, path: Path, options: TraceOptions): Promise<IspHop | undefined> {
  const { traceTo } = path;
  if (traceTo === undefined) return undefined;
  let inner: IspHop | undefined;
  for (let ttl = 2; ttl <= options.maxHops; ttl += 1) {
    const send = async () => (await pinger.ping([{ address: traceTo, ttl }], options.timeoutMs))[0];
    let answer = await send();
    if (answer?.status === "lost") answer = await send();
    if (!answer || answer.status === "reply" || answer.status === "unsent") break;
    // A router that doesn't say so when a ping runs out there: the next one may.
    const { address } = answer;
    if (address === undefined) continue;
    if (path.own.some((own) => bare(own) === bare(address))) break;
    if (bare(address) !== bare(path.gateway)) {
      if (!isPrivate(address)) return { address, ttl, private: false, behind: inner?.address };
      inner ??= { address, ttl, private: true };
    }
    // This router has nowhere to send it, so nothing further on will answer.
    if (answer.status === "unreachable") break;
  }
  return inner;
}
