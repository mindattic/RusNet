import { readFileSync } from "node:fs";

// The main process's capture numbers: [default, smallest, largest]. The user's own values
// live in capture.json in the app's user-data folder, beside the frame store's (src/capture/store/settings.ts).
const RANGES = {
  /** Wait before the first restart; it doubles with every further exit in the window. */
  workerRestartDelayMs: [500, 50, 60_000],
  workerRestartMaxDelayMs: [10_000, 50, 600_000],
  /** Exits within the window after which the worker stays down until the user restarts it. */
  workerMaxExits: [5, 1, 100],
  workerExitWindowMs: [60_000, 1000, 3_600_000],
  /** Longest a new worker may take to report ready before it is stopped, which counts as an exit. */
  workerReadyTimeoutMs: [15_000, 1000, 300_000],
  /** Capture files remembered for File > Open Recent; 0 remembers none. */
  recentCaptures: [10, 0, 50],
} as const satisfies Record<string, readonly [number, number, number]>;

export type CaptureSettings = { [K in keyof typeof RANGES]: number };

/** Reads the settings file; whatever is missing, unreadable or out of range falls back to a usable value. */
export function loadCaptureSettings(file: string): CaptureSettings {
  let given: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (typeof parsed === "object" && parsed !== null) given = parsed as Record<string, unknown>;
  } catch {
    // No file yet, or not JSON: the defaults.
  }
  const entries = Object.entries(RANGES).map(([key, [fallback, min, max]]) => {
    const value = given[key];
    const usable = typeof value === "number" && Number.isFinite(value);
    return [key, usable ? Math.min(max, Math.max(min, Math.round(value))) : fallback];
  });
  return Object.fromEntries(entries) as CaptureSettings;
}
