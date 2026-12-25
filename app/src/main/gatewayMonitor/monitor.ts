import { type GapReason, type HistoryLimits, type MonitorHistory, addRound, trim } from "./history";
import { Judge, type Part, type Round, type TargetId, type Verdict } from "./judge";
import { type IspHop, type Path, choosePath, findIspHop } from "./path";
import type { PingTarget, Pinger } from "./pinger";

export interface MonitorSettings extends HistoryLimits {
  readonly intervalSeconds: number;
  /** Lost pings in a row that make an outage. */
  readonly lostInARow: number;
  readonly timeoutMs: number;
  /** Time between two looks at the network settings while nothing seems to have changed. */
  readonly networkCheckSeconds: number;
  readonly traceMaxHops: number;
  readonly traceTimeoutMs: number;
  /** During an ISP outage that only one address tells of, time between two traces that look for another way out. */
  readonly recheckMinutes: number;
  /** A round this much later than planned means that the PC slept. */
  readonly lateSeconds: number;
}

export interface MonitorDeps {
  readonly pinger: Pinger;
  readonly history: MonitorHistory;
  readonly settings: () => MonitorSettings;
  /** Milliseconds since 1970. */
  readonly now: () => number;
  /** Milliseconds that no clock change touches, sleep included. */
  readonly elapsed: () => number;
  /** This PC's present addresses, as one text: another text means the network may have changed. */
  readonly addresses: () => string;
  /** Something worth keeping changed: an outage, a pause, the path, or a bucket was completed. */
  readonly save: () => void;
}

/** What the ISP hop is known to be. `vpn`: a VPN takes the traffic that would show it. */
export type IspState = "found" | "private" | "none" | "vpn" | "looking";

/** Pings the path's targets, one round at a time, and writes the history. The caller sets the pace. */
export class Monitor {
  path: Path | undefined;
  hop: IspHop | null | undefined;
  /** Why nothing is pinged now; undefined while it is. */
  paused: { readonly why: GapReason; readonly from: number } | undefined;
  /** The latest round's pings; empty before the first one on this network. */
  latest: Round = {};
  private judge = new Judge({ resolver: "none", ispIsSure: false, answered: [] });
  private seenAddresses = "";
  private networkAt = Number.NEGATIVE_INFINITY;
  private roundEnded: number | undefined;
  private traceAt = Number.NEGATIVE_INFINITY;
  private lastAdapterId: string | undefined;
  /** Raised by every pause, so a round that was under way when it came is dropped. */
  private stretch = 0;

  constructor(private readonly deps: MonitorDeps) {
    const { history } = deps;
    // An outage left open by a crash or a quit: when it ended, nobody saw.
    history.outages = history.outages.map((o) => (o.to === undefined ? { ...o, to: o.seenAt, endKnown: false } : o));
  }

  get ispState(): IspState {
    if (this.hop) return this.hop.private ? "private" : "found";
    if (this.path && this.path.traceTo === undefined) return "vpn";
    return this.hop === null ? "none" : "looking";
  }

  answers(id: TargetId): "yes" | "no" | "waiting" {
    return this.judge.answers(id, this.deps.settings().lostInARow);
  }

  /** Stops the count. The time until the next round goes in the history as a pause, never as an outage. */
  pause(why: GapReason, from: number = this.deps.now()): void {
    this.stretch += 1;
    this.closeOutage(undefined);
    this.judge.restart();
    this.latest = {};
    this.roundEnded = undefined;
    if (this.paused?.why === why) return;
    this.endPause(from);
    this.paused = { why, from };
    this.deps.save();
  }

  /** Looks at the network settings again in the next round, and for the ISP hop, unless an outage would hide it. */
  forget(): void {
    this.networkAt = Number.NEGATIVE_INFINITY;
    if (!this.openOutage) this.hop = undefined;
  }

  /** One ping to each target, and what follows from the answers. */
  async round(): Promise<void> {
    const { pinger, settings, now, elapsed } = this.deps;
    const { intervalSeconds, lateSeconds, networkCheckSeconds, timeoutMs, lostInARow } = settings();
    if (this.roundEnded !== undefined && elapsed() - this.roundEnded > (intervalSeconds + lateSeconds) * 1000) {
      // Nothing said that the PC would sleep. The network gets one interval to come back.
      this.pause("asleep", this.deps.history.lastAt);
      return;
    }
    const mine = this.stretch;
    const looked = elapsed() - this.networkAt < networkCheckSeconds * 1000;
    if (!looked || !this.path || this.deps.addresses() !== this.seenAddresses) await this.look();
    if (mine !== this.stretch || !this.path) return;
    if (this.hop === undefined && this.path.traceTo !== undefined) {
      const hop = await this.trace();
      if (mine !== this.stretch) return;
      this.setHop(hop ?? null);
    }

    const targets = this.targets(this.path);
    const at = now();
    const began = elapsed();
    const results = await pinger.ping(
      targets.map(([, target]) => target),
      timeoutMs,
    );
    if (mine !== this.stretch) return;
    if (elapsed() - began > timeoutMs + lateSeconds * 1000) {
      this.pause("asleep", this.deps.history.lastAt);
      return;
    }
    const round: Round = {};
    for (const [index, [id]] of targets.entries()) {
      const result = results[index];
      if (result && result.status !== "unsent") round[id] = result.status === "reply" ? (result.ms ?? 0) : null;
    }
    const missed = targets.some(([id]) => round[id] === undefined);
    if (missed || targets.some(([id]) => round[id] === null && this.answers(id) === "yes")) {
      // An adapter that went away or a new network explains lost pings; those aren't the old one's outage.
      const before = this.pathKey;
      await this.look();
      if (mine !== this.stretch || this.pathKey !== before) return;
    }
    if (Object.keys(round).length === 0) {
      this.pause("problem", at);
      throw new Error("Windows could not send the pings. A firewall or VPN on this PC may be blocking them.");
    }

    this.endPause(at);
    const resolverCame =
      this.latest.resolver === null && this.answers("resolver") !== "yes" && typeof round.resolver === "number";
    this.latest = round;
    const ispAnswered = this.answers("isp") === "yes";
    const verdict = this.judge.add(at, round, lostInARow);
    // Only targets that answer pings have losses worth keeping.
    const kept = Object.fromEntries(Object.entries(round).filter(([id]) => this.answers(id as TargetId) === "yes"));
    let worthSaving = addRound(this.deps.history, at, kept, settings());
    const confirmed = verdict && (await this.confirm(verdict));
    if (mine !== this.stretch) return;
    const cameBack = resolverCame || (this.openOutage !== undefined && !confirmed);
    worthSaving = this.keepOutage(at, confirmed) || worthSaving;
    if (ispAnswered && this.answers("isp") === "no" && !verdict && !this.tracedLately) {
      // Traffic gets through but this hop went quiet: the way out may have changed.
      const hop = await this.trace();
      if (mine !== this.stretch) return;
      if (hop && !hop.private) this.setHop(hop);
    } else if (cameBack && !this.openOutage && !verdict && (!this.hop || this.hop.private)) {
      // The trace may have been made while the way out was down.
      this.hop = undefined;
    }
    this.remember();
    this.roundEnded = elapsed();
    if (worthSaving) this.deps.save();
  }

  private get pathKey(): string | undefined {
    return this.path?.key;
  }

  private get openOutage() {
    const last = this.deps.history.outages.at(-1);
    return last?.to === undefined ? last : undefined;
  }

  private targets(path: Path): [TargetId, PingTarget][] {
    const targets: [TargetId, PingTarget][] = [["gateway", { address: path.gateway }]];
    const { address, kind } = path.resolver;
    const pingResolver = kind === "local" || kind === "inner" || kind === "vpn" || kind === "outside";
    if (this.hop && !(pingResolver && this.hop.address === address))
      targets.push(["isp", { address: this.hop.address }]);
    if (pingResolver) targets.push(["resolver", { address }]);
    return targets;
  }

  /** Reads the network settings; pauses when there is nothing to ping, starts afresh on another network. */
  private async look(): Promise<void> {
    const mine = this.stretch;
    const addresses = this.deps.addresses();
    const reading = await this.deps.pinger.network();
    if (mine !== this.stretch) return;
    this.networkAt = this.deps.elapsed();
    this.seenAddresses = addresses;
    const path = choosePath(reading, this.lastAdapterId);
    if (typeof path === "string") {
      this.path = undefined;
      this.pause(path);
      return;
    }
    this.lastAdapterId = path.adapterId;
    const { known } = this.deps.history;
    if (this.path?.key === path.key) {
      this.path = path;
      return;
    }
    this.closeOutage(undefined);
    this.path = path;
    this.latest = {};
    const same = known?.key === path.key ? known : undefined;
    this.hop = same?.isp ?? undefined;
    this.startJudge(same?.answered ?? []);
  }

  private startJudge(answered: readonly TargetId[]): void {
    this.judge = new Judge({
      resolver: this.path?.resolver.kind ?? "none",
      ispIsSure: this.hop ? !this.hop.private : false,
      answered,
    });
  }

  private setHop(hop: IspHop | null): void {
    const same = hop?.address === this.hop?.address;
    this.hop = hop;
    if (!same || hop === null) this.startJudge(this.judge.answered.filter((id) => id !== "isp"));
    else this.startJudge(this.judge.answered);
    this.remember();
    this.deps.save();
  }

  private remember(): void {
    if (this.path) {
      this.deps.history.known = { key: this.path.key, isp: this.hop ?? null, answered: this.judge.answered };
    }
  }

  private get tracedLately(): boolean {
    return this.deps.elapsed() - this.traceAt < this.deps.settings().recheckMinutes * 60_000;
  }

  private async trace(): Promise<IspHop | undefined> {
    if (!this.path) return undefined;
    const { traceMaxHops: maxHops, traceTimeoutMs: timeoutMs } = this.deps.settings();
    this.traceAt = this.deps.elapsed();
    return findIspHop(this.deps.pinger, this.path, { maxHops, timeoutMs });
  }

  /**
   * With no resolver on the internet to compare with, one silent router looks like an ISP outage. So before that is
   * logged, and now and then while it lasts, a trace looks whether routers out there still answer.
   */
  private async confirm(verdict: Verdict): Promise<Verdict | undefined> {
    const { hop } = this;
    if (verdict.target !== "isp" || !hop || this.judge.ispHasWitness) return verdict;
    if (this.openOutage && this.tracedLately) return verdict;
    const mine = this.stretch;
    const found = await this.trace();
    if (mine !== this.stretch || !found || found.ttl < hop.ttl || (found.private && !hop.private)) return verdict;
    if (found.address === hop.address) this.judge.silence("isp");
    else this.setHop(found);
    return undefined;
  }

  /** Opens, extends or ends the outage. True when the log changed. */
  private keepOutage(at: number, verdict: Verdict | undefined): boolean {
    const { outages } = this.deps.history;
    const open = this.openOutage;
    if (!verdict) {
      if (open) this.closeOutage(at);
      return open !== undefined;
    }
    if (open?.part === verdict.part) {
      outages[outages.length - 1] = { ...open, seenAt: Math.max(open.seenAt, at) };
      return false;
    }
    // Another part now: it failed later than the outage began, or it shows because a nearer part came back.
    const from = open && verdict.since <= open.from ? at : verdict.since;
    if (open) this.closeOutage(from);
    this.openAs(verdict.part, Math.max(from, outages.at(-1)?.to ?? 0), at);
    return true;
  }

  private openAs(part: Part, from: number, at: number): void {
    // After the clock was set back, the last outage can seem to end later than now.
    this.deps.history.outages.push({ part, from: Math.min(from, at), seenAt: at });
    trim(this.deps.history, this.deps.settings());
  }

  /** Ends the open outage at that time; undefined when nobody saw it end. */
  private closeOutage(to: number | undefined): void {
    const { outages } = this.deps.history;
    const open = this.openOutage;
    if (!open) return;
    const end = Math.max(open.from, to ?? open.seenAt);
    outages[outages.length - 1] = { ...open, to: end, endKnown: to !== undefined };
  }

  private endPause(to: number): void {
    const { paused } = this;
    this.paused = undefined;
    if (!paused || to <= paused.from) return;
    // A look at the network that took a moment is not worth a line.
    if (to - paused.from < Math.max(60, this.deps.settings().intervalSeconds * 2) * 1000) return;
    this.deps.history.gaps.push({ ...paused, to });
    trim(this.deps.history, this.deps.settings());
    this.deps.save();
  }
}
