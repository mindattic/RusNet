/*
 * The one place the app speaks to a screen reader from. Each channel says its first message at once, then holds
 * whatever arrives within the interval and says it together, newest per key, so live capture can call announce() for
 * every packet and the user still hears one line. PageFrame renders the live regions.
 */

export interface AnnounceOptions {
  /** Messages with the same key replace each other while they wait. Default: one shared key. */
  readonly key?: string;
}

class Channel {
  text = "";
  private readonly pending = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastAt = Number.NEGATIVE_INFINITY;

  post(message: string, key: string, intervalMs: number): void {
    this.pending.delete(key);
    this.pending.set(key, message);
    this.timer ??= setTimeout(
      () => {
        this.flush();
      },
      Math.max(0, this.lastAt + intervalMs - performance.now()),
    );
  }

  /** Says everything waiting, now. */
  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.pending.size === 0) return;
    const next = [...this.pending.values()].join(". ");
    this.pending.clear();
    this.lastAt = performance.now();
    // A live region speaks when its text changes, so a repeat needs a difference nobody hears.
    this.text = next === this.text ? `${next}\u00A0` : next;
    for (const listener of this.listeners) listener();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly read = (): string => this.text;
}

export const politeChannel = new Channel();
export const assertiveChannel = new Channel();

let interval = 0;

/** The throttle, from the announceIntervalMs setting; PageFrame keeps it current. */
export function setAnnounceInterval(ms: number): void {
  interval = ms;
}

/** Says `message` when the screen reader is next free, at most once an interval. */
export function announce(message: string, { key = "" }: AnnounceOptions = {}): void {
  politeChannel.post(message, key, interval);
}

/** Says `message` without waiting for the interval: the answer to something the user just asked for. */
export function announceNow(message: string, { key = "" }: AnnounceOptions = {}): void {
  politeChannel.post(message, key, 0);
  politeChannel.flush();
}

/** Interrupts to say `message`. For alerts only; a burst of them is said together. */
export function announceAlert(message: string, { key = message }: AnnounceOptions = {}): void {
  assertiveChannel.post(message, key, interval);
}
