import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { basename, join } from "node:path";
import { app, powerMonitor } from "electron";
import type { ParamsOf, ResultOf, StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../contract/gatewayMonitor";
import { type MonitorHistory, chartOf, emptyHistory, parseHistory } from "../gatewayMonitor/history";
import { Monitor, type MonitorSettings } from "../gatewayMonitor/monitor";
import { WindowsPinger } from "../gatewayMonitor/pinger";
import type { HandlerModule } from "../loadHandlers";
import { readJsonFile, writeJsonFile } from "../usage/jsonFile";

type Contract = typeof contract;
type Settings = StateOf<Contract, "gatewayMonitor.settings">;
type Current = NonNullable<StateOf<Contract, "gatewayMonitor.current">>;
type Log = StateOf<Contract, "gatewayMonitor.log">;

// [default, smallest, largest]. The user's own values live in gateway-monitor.json in the app's user-data folder; those
// after keepDays can only be changed there. The smallest interval is what keeps this from ever being a flood.
const RANGES = {
  intervalSeconds: [10, 5, 3600],
  lostInARow: [3, 2, 20],
  timeoutMs: [2000, 500, 5000],
  keepDays: [30, 1, 90],
  /** Outages kept, and as many pauses. */
  keepOutages: [1000, 10, 10_000],
  bucketMinutes: [5, 5, 15],
  networkCheckSeconds: [60, 10, 3600],
  traceMaxHops: [6, 2, 10],
  traceTimeoutMs: [1000, 500, 5000],
  recheckMinutes: [10, 5, 1440],
  lateSeconds: [30, 10, 600],
  /** Wait after the PC wakes, for its network to be back. */
  graceSeconds: [20, 0, 300],
  /** Wait after a failure of the pings themselves, unless the interval is longer. */
  retrySeconds: [60, 10, 3600],
} as const;

type FileSettings = MonitorSettings & Record<keyof typeof RANGES, number> & { readonly enabled: boolean };

function resolveSettings(given: Record<string, unknown>): FileSettings {
  const numbers = Object.entries(RANGES).map(([key, [fallback, min, max]]) => {
    const value = given[key];
    const usable = typeof value === "number" && Number.isFinite(value);
    return [key, usable ? Math.min(max, Math.max(min, Math.round(value))) : fallback];
  });
  return {
    ...(Object.fromEntries(numbers) as Record<keyof typeof RANGES, number>),
    enabled: given.enabled === true,
  };
}

function parseSettings(value: unknown): FileSettings {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Not settings.");
  return resolveSettings(value as Record<string, unknown>);
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** IPv4 only: Windows changes its temporary IPv6 addresses by itself. */
function presentAddresses(): string {
  return Object.entries(networkInterfaces())
    .flatMap(([name, all]) => (all ?? []).filter((a) => a.family === "IPv4").map((a) => `${name} ${a.address}`))
    .sort()
    .join(";");
}

/** Pings the gateway, the first ISP hop and the resolver every few seconds once the user turns it on. */
const register: HandlerModule = ({ host }) => {
  const dataDir = app.getPath("userData");
  const settingsFile = join(dataDir, "gateway-monitor.json");
  const historyFile = join(dataDir, "gateway-monitor-history.json");
  /** What is wrong, by what it is about; each stays until that works again. */
  const problems = new Map<"settings" | "history" | "damaged" | "pings", string>();
  const pinger = new WindowsPinger();
  let settings = resolveSettings({});
  let settingsBlocked = false;
  let historyBlocked = false;
  let damagedFile: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let asleep = false;
  /** The present run of rounds; one that finds another here has been overtaken. */
  let run: symbol | undefined;

  const loadSettings = (): void => {
    const file = readJsonFile(settingsFile, parseSettings);
    if (file.status === "ok") settings = file.value;
    else if (file.status === "damaged") {
      problems.set(
        "settings",
        `The gateway monitor's settings were damaged, so it is off again. The damaged file was kept as ${file.keptAs}.`,
      );
    } else if (file.status === "blocked") {
      settingsBlocked = true;
      problems.set(
        "settings",
        `The gateway monitor's settings could not be read, so it stays off and changes aren't saved. ${file.message}`,
      );
    }
  };

  const loadHistory = (): MonitorHistory => {
    const file = readJsonFile(historyFile, parseHistory);
    if (file.status === "ok") return file.value;
    if (file.status === "damaged") damagedFile = file.keptAs;
    else if (file.status === "blocked") {
      historyBlocked = true;
      problems.set("history", `The outage log could not be read, so nothing new is being saved. ${file.message}`);
    }
    return emptyHistory();
  };

  loadSettings();
  const history = loadHistory();

  const showLog = (): void => {
    host.setState("gatewayMonitor.log", { outages: [...history.outages], gaps: [...history.gaps] } satisfies Log);
  };

  const write = (): void => {
    if (historyBlocked) return;
    try {
      writeJsonFile(historyFile, history);
      problems.delete("history");
    } catch (error) {
      problems.set("history", `The outage log could not be saved. ${reason(error)}`);
    }
  };

  const save = (): void => {
    showLog();
    write();
  };

  const monitor = new Monitor({
    pinger,
    history,
    settings: () => settings,
    now: Date.now,
    elapsed: () => performance.now(),
    addresses: presentAddresses,
    save,
  });

  const current = (): Current => {
    const { path, hop, latest, paused } = monitor;
    const targets: Current["targets"] = [];
    const add = (id: Current["targets"][number]["id"], address: string): void => {
      targets.push({ id, address, answers: monitor.answers(id), lastMs: latest[id] });
    };
    if (path) {
      add("gateway", path.gateway);
      if (hop) add("isp", hop.address);
      if (["local", "inner", "vpn", "outside"].includes(path.resolver.kind)) add("resolver", path.resolver.address);
    }
    return {
      paused: paused?.why,
      readAt: history.lastAt,
      adapter: path?.adapter,
      targets,
      isp: monitor.ispState,
      behind: hop?.behind,
      resolver: path?.resolver.kind ?? "none",
      resolverAddress: path?.resolver.address ?? "",
      otherGateways: [...(path?.otherGateways ?? [])],
    };
  };

  const show = (): void => {
    if (damagedFile !== undefined && existsSync(damagedFile)) {
      problems.set(
        "damaged",
        `The outage log was damaged, so a new one was begun. The damaged file was kept as ${basename(damagedFile)} in ${dataDir}; this message goes when that file does.`,
      );
    } else problems.delete("damaged");
    const { enabled, intervalSeconds, lostInARow, timeoutMs, keepDays } = settings;
    host.setState("gatewayMonitor.settings", {
      enabled,
      intervalSeconds,
      lostInARow,
      timeoutMs,
      keepDays,
    } satisfies Settings);
    host.setState("gatewayMonitor.problems", [...problems.values()]);
    host.setState("gatewayMonitor.current", running ? current() : undefined);
  };

  const schedule = (mine: symbol, waitMs: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => void round(mine), Math.max(0, waitMs));
  };

  const round = async (mine: symbol): Promise<void> => {
    if (run !== mine) return;
    const began = performance.now();
    let waitMs = settings.intervalSeconds * 1000;
    try {
      await monitor.round();
      if (run !== mine) return;
      problems.delete("pings");
    } catch (error) {
      if (run !== mine) return;
      monitor.pause("problem", history.lastAt);
      problems.set("pings", `The gateway monitor could not ping. ${reason(error)}`);
      waitMs = Math.max(waitMs, settings.retrySeconds * 1000);
    }
    show();
    // The first round's look at the network and trace can take most of the interval; the floor holds after them too.
    schedule(mine, Math.max(began + waitMs - performance.now(), RANGES.intervalSeconds[1] * 1000));
  };

  const go = (waitMs: number): void => {
    run = Symbol("gateway monitor");
    schedule(run, waitMs);
  };

  const start = (why: "closed" | "off"): void => {
    // The check of the UI (npm run a11y) must send nothing.
    if (running || process.env.RUSNET_NO_SCAN) return;
    running = true;
    if (history.lastAt !== undefined && !monitor.paused) monitor.pause(why, history.lastAt);
    go(0);
  };

  const stop = (): void => {
    clearTimeout(timer);
    run = undefined;
    if (!running) return;
    running = false;
    monitor.pause("off");
    problems.delete("pings");
    pinger.stop();
  };

  show();
  showLog();

  host.mapMethod<ParamsOf<Contract, "gatewayMonitor.setSettings">, ResultOf<Contract, "gatewayMonitor.setSettings">>(
    "gatewayMonitor.setSettings",
    (patch) => {
      if (settingsBlocked) return { ok: false, message: problems.get("settings") };
      const next = resolveSettings({ ...settings, ...patch });
      try {
        writeJsonFile(settingsFile, next);
      } catch (error) {
        return { ok: false, message: `The gateway monitor's settings could not be saved. ${reason(error)}` };
      }
      const paceChanged = next.intervalSeconds !== settings.intervalSeconds;
      settings = next;
      problems.delete("settings");
      if (!next.enabled) stop();
      else if (!running) start("off");
      else if (paceChanged && !asleep) go(next.intervalSeconds * 1000);
      show();
      return { ok: true };
    },
  );

  host.mapMethod<Record<string, never>, ResultOf<Contract, "gatewayMonitor.findAgain">>(
    "gatewayMonitor.findAgain",
    () => {
      if (!running) return { ok: false };
      // The next round does it, so pings keep their pace.
      monitor.forget();
      show();
      return { ok: true };
    },
  );

  host.mapMethod<ParamsOf<Contract, "gatewayMonitor.chart">, ResultOf<Contract, "gatewayMonitor.chart">>(
    "gatewayMonitor.chart",
    ({ range }) => chartOf(history, range, Date.now()),
  );

  app.once("will-quit", () => {
    clearTimeout(timer);
    run = undefined;
    // The rounds since the last bucket; an outage still open is ended by the next start.
    if (running) write();
    pinger.stop();
  });
  void app.whenReady().then(() => {
    // A second RusNet is about to quit in favour of the first, whose history this is.
    if (!app.hasSingleInstanceLock()) return;
    powerMonitor.on("suspend", () => {
      asleep = true;
      clearTimeout(timer);
      run = undefined;
      if (running) monitor.pause("asleep");
      show();
    });
    powerMonitor.on("resume", () => {
      asleep = false;
      if (running) go(settings.graceSeconds * 1000);
    });
    if (settings.enabled) start("closed");
  });
};

export default register;
