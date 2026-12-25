import type { ResolverKind } from "./path";

export const TARGET_IDS = ["gateway", "isp", "resolver"] as const;
export type TargetId = (typeof TARGET_IDS)[number];

/** Which part failed. `unclear`: past the gateway, or before it, with no answering target in between to tell. */
export type Part = "network" | "isp" | "resolver" | "unclear";

/** Milliseconds of a reply, null for a lost ping; a target that wasn't pinged is absent. */
export type Round = Partial<Record<TargetId, number | null>>;

export interface Verdict {
  readonly part: Part;
  readonly target: TargetId;
  /** When the first of the lost pings was sent. */
  readonly since: number;
}

interface Track {
  answered: boolean;
  /** Pings without a reply before the first one. */
  unanswered: number;
  /** Lost in a row with nothing to explain them but a failure. */
  lost: number;
  firstLost: number;
  /** Lost in a row while something past it replied. */
  passed: number;
}

export interface JudgeOptions {
  readonly resolver: ResolverKind;
  /** The hop is known to be outside the user's network. */
  readonly ispIsSure: boolean;
  /** Targets that have answered before, on this same network. */
  readonly answered: readonly TargetId[];
}

/**
 * Tells an outage from a lost ping. A target that never replied can't fail. A reply from further on proves the nearer
 * parts work, and a ping lost behind a nearer lost one says nothing about its own target.
 */
export class Judge {
  private readonly tracks: Record<TargetId, Track>;

  constructor(private readonly options: JudgeOptions) {
    const track = (id: TargetId): Track => ({
      answered: options.answered.includes(id),
      unanswered: 0,
      lost: 0,
      firstLost: 0,
      passed: 0,
    });
    this.tracks = { gateway: track("gateway"), isp: track("isp"), resolver: track("resolver") };
  }

  get answered(): TargetId[] {
    return TARGET_IDS.filter((id) => this.tracks[id].answered);
  }

  /** `waiting` until it has replied, or had `inARow` chances to. */
  answers(id: TargetId, inARow: number): "yes" | "no" | "waiting" {
    const { answered, unanswered } = this.tracks[id];
    if (answered) return "yes";
    return unanswered >= inARow ? "no" : "waiting";
  }

  /** The target answers its neighbours but not pings, whatever it did before. */
  silence(id: TargetId): void {
    Object.assign(this.tracks[id], { answered: false, unanswered: Number.MAX_SAFE_INTEGER, lost: 0, passed: 0 });
  }

  /** Forgets lost pings, not who answers: what came before a pause isn't in a row with what comes after. */
  restart(): void {
    for (const id of TARGET_IDS) Object.assign(this.tracks[id], { lost: 0, passed: 0 });
  }

  /** Whether something past the ISP hop can show that the way through it works. */
  get ispHasWitness(): boolean {
    return this.options.resolver === "outside" && this.tracks.resolver.answered;
  }

  private beyond(id: TargetId): TargetId[] {
    const { resolver } = this.options;
    if (id === "gateway") return resolver === "outside" || resolver === "inner" ? ["isp", "resolver"] : ["isp"];
    return id === "isp" && resolver === "outside" ? ["resolver"] : [];
  }

  private nearer(id: TargetId): TargetId[] {
    const { resolver } = this.options;
    if (id === "gateway") return [];
    return id === "resolver" && (resolver === "outside" || resolver === "vpn") ? ["gateway", "isp"] : ["gateway"];
  }

  add(at: number, round: Round, inARow: number): Verdict | undefined {
    const replied = (id: TargetId): boolean => typeof round[id] === "number";
    const failing = TARGET_IDS.filter((id) => round[id] === null && this.tracks[id].answered);
    for (const id of TARGET_IDS) {
      const track = this.tracks[id];
      if (round[id] === undefined) continue;
      if (replied(id)) Object.assign(track, { answered: true, unanswered: 0, lost: 0, passed: 0 });
      else if (!track.answered) track.unanswered = Math.min(track.unanswered + 1, Number.MAX_SAFE_INTEGER);
      else if (this.beyond(id).some(replied)) {
        track.lost = 0;
        track.passed += 1;
        if (track.passed >= inARow) this.silence(id);
      } else if (!this.nearer(id).some((other) => failing.includes(other))) {
        if (track.lost === 0) track.firstLost = at;
        track.lost += 1;
      }
    }
    const target = TARGET_IDS.find((id) => this.tracks[id].lost >= inARow);
    return target && { target, part: this.partOf(target), since: this.tracks[target].firstLost };
  }

  private partOf(id: TargetId): Part {
    const { gateway, isp } = this.tracks;
    const { resolver, ispIsSure } = this.options;
    if (id === "gateway") return "network";
    if (id === "isp") return gateway.answered && ispIsSure ? "isp" : "unclear";
    const between = isp.answered && ispIsSure;
    if (resolver === "outside" || resolver === "vpn") return between ? "resolver" : "unclear";
    return between || gateway.answered ? "resolver" : "unclear";
  }
}
