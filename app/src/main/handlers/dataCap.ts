import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { app, powerMonitor } from "electron";
import type { ParamsOf, ResultOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../contract/dataCap";
import type { HandlerModule } from "../loadHandlers";
import { type CounterReading, adapterCounters } from "../usage/adapterCounters";
import { Calendar } from "../usage/calendar";
import { type CapSettings, capUsage } from "../usage/capUsage";
import { readJsonFile, writeJsonFile } from "../usage/jsonFile";
import { usageHeatmap } from "../usage/usageHeatmap";
import { type UsageLedger, lastReadingAt, parseLedger, record, startLedger } from "../usage/usageLedger";

type Contract = typeof contract;

// [default, smallest, largest]. The user's own values live in data-cap.json in the app's user-data folder; those of
// FILE_RANGES can only be changed there.
const RANGES = {
  capGB: [0, 0, 1_000_000],
  startDay: [1, 1, 31],
  pollSeconds: [300, 10, 3600],
  forecastMinHours: [24, 1, 744],
  warnPercent: [80, 1, 100],
} as const;
const FILE_RANGES = {
  /** RecordOptions.toleranceMs, in minutes. Two readings' time at least, whatever is set. */
  midnightToleranceMinutes: [10, 0, 120],
  /** RecordOptions.keepDays. */
  keepDays: [1100, 62, 10_000],
  /** RecordOptions.hourToleranceMs, in minutes. One interval between readings at least, whatever is set. */
  hourToleranceMinutes: [15, 0, 60],
  /** Weeks of hours kept for the usage heatmap; whole weeks, so every day of the week counts as often. */
  keepHourWeeks: [8, 1, 104],
} as const;
const ALL_RANGES = { ...RANGES, ...FILE_RANGES };

type FileSettings = CapSettings & Record<keyof typeof FILE_RANGES, number>;

function resolveSettings(given: Record<string, unknown>): FileSettings {
  const numbers = Object.entries(ALL_RANGES).map(([key, [fallback, min, max]]) => {
    const value = given[key];
    if (typeof value !== "number" || !Number.isFinite(value)) return [key, fallback] as const;
    const inRange = Math.min(max, Math.max(min, value));
    return [key, key === "capGB" ? inRange : Math.round(inRange)] as const;
  });
  const { counted } = given;
  const choices = typeof counted === "object" && counted !== null ? Object.entries(counted) : [];
  return {
    ...Object.fromEntries(numbers),
    counted: Object.fromEntries(choices.filter(([, value]) => typeof value === "boolean")),
  } as FileSettings;
}

function parseSettings(value: unknown): FileSettings {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Not settings.");
  return resolveSettings(value as Record<string, unknown>);
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Reads Windows' network counters every few minutes into the usage ledger, and shows the month against the cap. */
const register: HandlerModule = ({ host }) => {
  const dataDir = app.getPath("userData");
  const settingsFile = join(dataDir, "data-cap.json");
  const ledgerFile = join(dataDir, "usage-ledger.json");
  /** What is wrong, by what it is about; each stays until that works again. */
  const problems = new Map<"settings" | "ledger" | "damaged" | "reading" | "power", string>();
  let settings = resolveSettings({});
  let settingsBlocked = false;
  let ledger: UsageLedger | undefined;
  let replaced: string | undefined;
  let latest: CounterReading | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let polling: Promise<boolean> | undefined;
  let quitting = false;

  const show = (): void => {
    host.setState("dataCap.problems", [...problems.values()]);
    const { capGB, startDay, pollSeconds, forecastMinHours, warnPercent, counted } = settings;
    const shown: CapSettings = { capGB, startDay, pollSeconds, forecastMinHours, warnPercent, counted };
    host.setState("dataCap.settings", shown);
    host.setState("dataCap.usage", ledger && latest ? capUsage(ledger, latest, settings) : undefined);
    host.setState(
      "usageHeatmap.usage",
      ledger && latest ? usageHeatmap(ledger, latest, settings, settings.keepHourWeeks) : undefined,
    );
  };

  const loadSettings = (): void => {
    const file = readJsonFile(settingsFile, parseSettings);
    if (file.status === "ok") settings = file.value;
    else if (file.status === "damaged") {
      problems.set(
        "settings",
        `The data cap settings were damaged, so they are back to the defaults. The damaged file was kept as ${file.keptAs}.`,
      );
    } else if (file.status === "blocked") {
      settingsBlocked = true;
      problems.set("settings", `The data cap settings could not be read, so changes aren't saved. ${file.message}`);
    }
  };

  /** False when there is a ledger that can't be used now; nothing may be written over it. */
  const loadLedger = (): boolean => {
    if (ledger) return true;
    const file = readJsonFile(ledgerFile, parseLedger);
    if (file.status === "blocked") {
      problems.set("ledger", `The usage ledger could not be read, so nothing is being counted. ${file.message}`);
      return false;
    }
    problems.delete("ledger");
    if (file.status === "ok") {
      ledger = file.value;
      replaced = ledger.replaced;
    } else if (file.status === "damaged") replaced = file.keptAs;
    return true;
  };

  const read = async (): Promise<boolean> => {
    try {
      if (!loadLedger()) return false;
      const now = await adapterCounters.read();
      const toleranceMs = Math.max(settings.midnightToleranceMinutes * 60_000, settings.pollSeconds * 2000);
      if (ledger) {
        const since = lastReadingAt(ledger.last, now);
        // Between ordinary readings there is nothing to look up.
        const long = now.at - since > toleranceMs || now.bootId !== ledger.last.bootId;
        let off: Awaited<ReturnType<typeof adapterCounters.offPeriods>> = [];
        try {
          if (long) off = await adapterCounters.offPeriods(since);
          problems.delete("power");
        } catch (error) {
          problems.set(
            "power",
            `Windows' event log could not be read, so time the PC was off shows as not measured. ${reason(error)}`,
          );
        }
        ledger = record(ledger, now, off, {
          toleranceMs,
          keepDays: settings.keepDays,
          hourToleranceMs: Math.max(settings.hourToleranceMinutes * 60_000, settings.pollSeconds * 1000 + 60_000),
          keepHourDays: settings.keepHourWeeks * 7,
        });
      } else {
        ledger = startLedger(now, replaced);
      }
      latest = now;
      problems.delete("reading");
    } catch (error) {
      // The counters keep counting, so the next reading that works makes up for this one.
      problems.set("reading", `Windows' network counters could not be read. ${reason(error)}`);
      return false;
    }
    try {
      writeJsonFile(ledgerFile, ledger);
    } catch (error) {
      problems.set("ledger", `The usage ledger could not be saved. ${reason(error)}`);
      return false;
    }
    problems.delete("ledger");
    return true;
  };

  /** The next reading: after the interval, or just after the hour if that is sooner, so hours and days are kept apart. */
  const schedule = (): void => {
    clearTimeout(timer);
    if (quitting) return;
    const now = Date.now();
    const calendar = new Calendar(now, latest?.utcOffsetMinutes ?? -new Date(now).getTimezoneOffset());
    const toNextHour = calendar.nextHour(now) - now + 250;
    timer = setTimeout(() => void poll(), Math.min(settings.pollSeconds * 1000, Math.max(1000, toNextHour)));
  };

  const poll = (): Promise<boolean> => {
    polling ??= read().finally(() => {
      polling = undefined;
      if (replaced !== undefined && existsSync(replaced)) {
        problems.set(
          "damaged",
          `The usage ledger was damaged, so counting began again. The damaged file was kept as ${basename(replaced)} in ${dataDir}; this message goes when that file does.`,
        );
      } else problems.delete("damaged");
      show();
      schedule();
    });
    return polling;
  };

  loadSettings();
  show();

  host.mapMethod<ParamsOf<Contract, "dataCap.setSettings">, ResultOf<Contract, "dataCap.setSettings">>(
    "dataCap.setSettings",
    (patch) => {
      if (settingsBlocked) return { ok: false, message: problems.get("settings") };
      const next = resolveSettings({ ...settings, ...patch, counted: { ...settings.counted, ...patch.counted } });
      try {
        writeJsonFile(settingsFile, next);
      } catch (error) {
        return { ok: false, message: `The data cap settings could not be saved. ${reason(error)}` };
      }
      settings = next;
      problems.delete("settings");
      show();
      if (!polling) schedule();
      return { ok: true };
    },
  );

  host.mapMethod<Record<string, never>, ResultOf<Contract, "dataCap.refresh">>("dataCap.refresh", async () => ({
    ok: await poll(),
  }));

  app.once("will-quit", () => {
    quitting = true;
    clearTimeout(timer);
    adapterCounters.stop();
  });
  void app.whenReady().then(() => {
    // A second RusNet is about to quit in favour of the first, whose ledger this is.
    if (!app.hasSingleInstanceLock()) return;
    powerMonitor.on("resume", () => void poll());
    void poll();
  });
};

export default register;
