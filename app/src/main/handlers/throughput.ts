import { join } from "node:path";
import { BrowserWindow, app, powerMonitor } from "electron";
import type { ParamsOf, ResultOf, StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../contract/throughput";
import type { HandlerModule } from "../loadHandlers";
import { adapterCounters } from "../usage/adapterCounters";
import { readJsonFile, writeJsonFile } from "../usage/jsonFile";
import { ThroughputRates } from "../throughputRates";

type Contract = typeof contract;
type Settings = StateOf<Contract, "throughput.settings">;
type Current = StateOf<Contract, "throughput.current">;

// [default, smallest, largest]. The user's own values live in throughput.json in the app's user-data folder; retryMs
// can only be changed there.
const RANGES = {
  intervalMs: [1000, 500, 60_000],
  historyReadings: [60, 10, 600],
  /** Wait after a reading that failed, unless the interval is longer: each try may start a new helper process. */
  retryMs: [15_000, 1000, 600_000],
} as const;

type FileSettings = Settings & { readonly retryMs: number };

function resolveSettings(given: Record<string, unknown>): FileSettings {
  const numbers = Object.entries(RANGES).map(([key, [fallback, min, max]]) => {
    const value = given[key];
    const usable = typeof value === "number" && Number.isFinite(value);
    return [key, usable ? Math.min(max, Math.max(min, Math.round(value))) : fallback];
  });
  return {
    ...(Object.fromEntries(numbers) as Record<keyof typeof RANGES, number>),
    enabled: given.enabled !== false,
    adapterId: typeof given.adapterId === "string" ? given.adapterId : "",
  };
}

function parseSettings(value: unknown): FileSettings {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Not settings.");
  return resolveSettings(value as Record<string, unknown>);
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Reads Windows' network counters every second or so while a window can be seen, and shows each adapter's speed. The
 * readings come from the process the data cap uses too; it ends itself once nothing asks. The capture worker has no
 * part in this.
 */
const register: HandlerModule = ({ host }) => {
  const settingsFile = join(app.getPath("userData"), "throughput.json");
  const file = readJsonFile(settingsFile, parseSettings);
  let settings = file.status === "ok" ? file.value : resolveSettings({});
  const rates = new ThroughputRates();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The present stretch of readings; undefined while stopped. An answer to an earlier one is dropped. */
  let run: symbol | undefined;

  const showSettings = (): void => {
    const { enabled, intervalMs, historyReadings, adapterId } = settings;
    host.setState("throughput.settings", { enabled, intervalMs, historyReadings, adapterId } satisfies Settings);
  };
  const showCurrent = (current: Current): void => {
    host.setState("throughput.current", current);
  };
  const showProblem = (problem: string | undefined): void => {
    host.setState("throughput.problem", problem);
  };

  const read = async (mine: symbol, first: boolean): Promise<void> => {
    const asked = performance.now();
    let wait: number = settings.intervalMs;
    let warmUp = false;
    try {
      const { adapters } = await adapterCounters.read();
      if (run !== mine) return;
      const answered = performance.now();
      // While the helper starts, nobody knows when in that time it read the counters.
      warmUp = first && answered - asked > settings.intervalMs;
      if (!warmUp) {
        const { intervalMs, historyReadings: keep, adapterId } = settings;
        const measured = rates.add(adapters, { asked, answered }, { lateMs: intervalMs / 2, keep });
        showCurrent({ shownId: rates.shown(measured, adapterId), adapters: measured });
      }
      showProblem(undefined);
    } catch (error) {
      if (run !== mine) return;
      rates.clear();
      showCurrent(undefined);
      showProblem(`Windows' network counters could not be read. ${reason(error)}`);
      wait = Math.max(wait, settings.retryMs);
    }
    schedule(mine, warmUp ? 0 : asked + wait - performance.now());
  };

  const schedule = (mine: symbol, wait: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => void read(mine, false), Math.max(0, wait));
  };

  const stop = (): void => {
    clearTimeout(timer);
    run = undefined;
    rates.clear();
    showCurrent(undefined);
  };

  const start = (): void => {
    stop();
    const mine = Symbol("throughput");
    run = mine;
    void read(mine, true);
  };

  /** Runs only while turned on and a window can be seen. */
  const update = (): void => {
    const seen = BrowserWindow.getAllWindows().some(
      (window) => !window.isDestroyed() && window.isVisible() && !window.isMinimized(),
    );
    if (settings.enabled && seen) {
      if (!run) start();
    } else if (run) stop();
  };

  showSettings();
  showCurrent(undefined);
  showProblem(undefined);

  host.mapMethod<ParamsOf<Contract, "throughput.setSettings">, ResultOf<Contract, "throughput.setSettings">>(
    "throughput.setSettings",
    (patch) => {
      if (file.status === "blocked") {
        return { ok: false, message: `The speed settings could not be read, so changes aren't saved. ${file.message}` };
      }
      const next = resolveSettings({ ...settings, ...patch });
      try {
        writeJsonFile(settingsFile, next);
      } catch (error) {
        return { ok: false, message: `The speed settings could not be saved. ${reason(error)}` };
      }
      const restart = next.intervalMs !== settings.intervalMs && run !== undefined;
      settings = next;
      showSettings();
      if (!next.enabled) showProblem(undefined);
      if (restart && next.enabled) start();
      else update();
      return { ok: true };
    },
  );

  app.on("browser-window-created", (_event, window) => {
    window.on("show", update);
    window.on("hide", update);
    window.on("minimize", update);
    window.on("restore", update);
    window.on("closed", update);
    update();
  });
  app.once("will-quit", () => {
    clearTimeout(timer);
    run = undefined;
  });
  void app.whenReady().then(() => {
    // What passed while the PC slept is not a speed.
    powerMonitor.on("resume", () => {
      if (run) start();
    });
  });
};

export default register;
