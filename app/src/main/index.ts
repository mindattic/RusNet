import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { app } from "electron";
import { createNodeHost } from "@mindattic/electron-bridge/node";
import type { ParamsOf, ResultOf, StateOf } from "@mindattic/electron-bridge/contract";
import { createApp } from "@mindattic/electron-main";
import type contract from "../../contract";
import { loadHandlers } from "./loadHandlers";

// `python -m rusnet` finds the package through the cwd (`-m` puts it on sys.path), so scans run from
// the folder that holds rusnet\. In dev that is the repo root, the parent of app\. Packaged, run.ps1's
// layout applies: <Release>\RusNet\ holds the exe, a copy of the package in rusnet\, and a venv with
// it installed in Python\.venv\, whose python is used when present.
const RUSNET_DIR = app.isPackaged ? dirname(process.execPath) : resolve(app.getAppPath(), "..");
const VENV_PYTHON = join(RUSNET_DIR, "Python", ".venv", "Scripts", "python.exe");
const PYTHON = existsSync(VENV_PYTHON) ? VENV_PYTHON : "python";

type Contract = typeof contract;
const execFileAsync = promisify(execFile);

const host = createNodeHost({ name: "RusNet.NodeHost" });

type Status = StateOf<Contract, "network.status">;
type Device = StateOf<Contract, "network.devices">[number];
type Connection = StateOf<Contract, "network.connections">[number];
type Listening = NonNullable<StateOf<Contract, "network.listening">>;
type GraphSettings = StateOf<Contract, "settings.current">;

const SETTINGS_DEFAULTS: GraphSettings = {
  magnetism: 3200,
  spring: 0.012,
  curve: 1,
  damping: 0.82,
  speed: 1,
  maxAnimatedTraffic: 18,
};
const SETTINGS_FILE = join(app.getPath("userData"), "settings.json");

async function loadSettings(): Promise<GraphSettings> {
  try {
    const raw = JSON.parse(await readFile(SETTINGS_FILE, "utf8")) as Partial<GraphSettings>;
    return { ...SETTINGS_DEFAULTS, ...raw };
  } catch {
    return SETTINGS_DEFAULTS;
  }
}

async function saveSettings(settings: GraphSettings): Promise<void> {
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2), "utf8");
}

function isElevated(): boolean {
  try {
    // `net session` only succeeds for an elevated process on Windows; it prints to stderr otherwise.
    execFileSync("net", ["session"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

host.setState("network.status", {
  scanning: false,
  elevated: isElevated(),
} satisfies Status);
host.setState("network.devices", [] satisfies Device[]);
host.setState("network.connections", [] satisfies Connection[]);
host.setState("network.listening", undefined satisfies Listening | undefined);
host.setState("settings.current", SETTINGS_DEFAULTS);
void loadSettings().then((settings) => {
  host.setState("settings.current", settings);
});

host.mapMethod<ParamsOf<Contract, "settings.set">, ResultOf<Contract, "settings.set">>(
  "settings.set",
  async ({ patch }) => {
    const next = { ...(host.getState<GraphSettings>("settings.current") ?? SETTINGS_DEFAULTS), ...patch };
    host.setState("settings.current", next);
    await saveSettings(next);
    return { ok: true };
  },
);

host.mapMethod<Record<string, never>, ResultOf<Contract, "settings.reset">>(
  "settings.reset",
  async () => {
    host.setState("settings.current", SETTINGS_DEFAULTS);
    await saveSettings(SETTINGS_DEFAULTS);
    return { ok: true };
  },
);

function patchStatus(change: Partial<Status>): void {
  host.updateState<Status>("network.status", (current) => ({
    scanning: false,
    elevated: isElevated(),
    ...current,
    ...change,
  }));
}

type Report = NonNullable<StateOf<Contract, "report.current">>;
type ReportHost = Report["hosts"][number];

function text(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}
function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
function flag(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}
function texts(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : undefined;
}
function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
/** A scalar as text; objects and missing values give undefined. */
function scalar(value: unknown): string | undefined {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : undefined;
}
function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(record) : [];
}

function normaliseHost(raw: Record<string, unknown>): ReportHost {
  const details: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(record(raw.details))) {
    const list = (Array.isArray(value) ? value.map(scalar) : [scalar(value)]).filter((v): v is string => v !== undefined);
    if (list.length) details[key] = list;
  }
  return {
    ip: String(raw.ip),
    mac: text(raw.mac),
    vendor: text(raw.vendor),
    hostname: text(raw.hostname),
    sources: texts(raw.sources),
    is_up: flag(raw.is_up),
    is_self: flag(raw.is_self),
    is_gateway: flag(raw.is_gateway),
    rtt_ms: finite(raw.rtt_ms),
    ttl: finite(raw.ttl),
    os_guess: text(raw.os_guess),
    device_type: text(raw.device_type),
    model: text(raw.model),
    ports: records(raw.ports)
      .filter((p) => finite(p.number) !== undefined)
      .map((p) => ({ number: Number(p.number), service: text(p.service), banner: text(p.banner) })),
    details: Object.keys(details).length ? details : undefined,
  };
}

/** Any schema-v1 RusNet report (docs/SCHEMA.md) in the contract's shape; only `hosts` is required. */
function normaliseReport(parsed: unknown): Report {
  const raw = record(parsed);
  if (!Array.isArray(raw.hosts)) throw new Error("Not a RusNet report: it has no hosts list.");
  const stats: Record<string, number> = {};
  for (const [key, value] of Object.entries(record(raw.stats))) {
    const n = finite(value);
    if (n !== undefined) stats[key] = n;
  }
  return {
    tool: text(raw.tool),
    version: text(raw.version),
    scanner_host: text(raw.scanner_host),
    started_at: text(raw.started_at),
    finished_at: text(raw.finished_at),
    networks: texts(raw.networks),
    stats,
    interfaces: records(raw.interfaces).map((i) => ({
      name: text(i.name),
      ip: text(i.ip),
      mac: text(i.mac),
      netmask: text(i.netmask),
      cidr: text(i.cidr),
      gateway: text(i.gateway),
      dns: texts(i.dns),
      dhcp: scalar(i.dhcp),
    })),
    hosts: records(raw.hosts)
      .filter((h) => typeof h.ip === "string" && h.ip !== "")
      .map(normaliseHost),
  };
}

host.setState("report.current", undefined satisfies Report | undefined);

host.mapMethod<ParamsOf<Contract, "report.load">, ResultOf<Contract, "report.load">>(
  "report.load",
  async ({ path, text: json }) => {
    const source = path ? await readFile(path, "utf8") : json;
    if (source === undefined) throw new Error("report.load needs a path or text.");
    return { report: normaliseReport(JSON.parse(source.replace(/^\uFEFF/, ""))) };
  },
);

/** Why a command failed, without the command line that Node puts in the message: the last line it wrote says it best. */
function commandFailure(error: unknown, program: string): string {
  const { code, killed, stderr } = error as { code?: unknown; killed?: boolean; stderr?: string };
  if (code === "ENOENT") return `${program} was not found on this PC.`;
  if (killed) return `${program} took too long and was stopped.`;
  const said = stderr?.trim().split(/\r?\n/).at(-1);
  if (said) return said;
  if (typeof code === "number") return `${program} stopped with exit code ${String(code)}.`;
  return error instanceof Error ? error.message : String(error);
}

host.mapMethod<Record<string, never>, ResultOf<Contract, "network.scan">>(
  "network.scan",
  async () => {
    // Set by npm run a11y, which starts the app to read its UI and must not sweep the network.
    if (process.env.RUSNET_NO_SCAN) return { deviceCount: 0 };
    patchStatus({ scanning: true, error: undefined });
    const basename = join(tmpdir(), `rusnet-scan-${String(Date.now())}`);
    try {
      // Reuses RusNet's own CLI and schema v1 (docs/SCHEMA.md) for device identity instead of re-scanning ourselves.
      await execFileAsync(PYTHON, ["-m", "rusnet", "scan", "-o", basename], {
        timeout: 120_000,
        windowsHide: true,
        cwd: RUSNET_DIR,
      });
      const report = normaliseReport(JSON.parse(await readFile(`${basename}.json`, "utf8")));
      const devices: Device[] = report.hosts.map((h) => ({
        ip: h.ip,
        mac: h.mac ?? "",
        vendor: h.vendor ?? "",
        hostname: h.hostname ?? "",
        deviceType: h.device_type ?? "Unknown device",
        isSelf: h.is_self ?? false,
        isGateway: h.is_gateway ?? false,
        isUp: h.is_up ?? true,
        sources: h.sources ?? [],
        ports: (h.ports ?? []).map((p) => ({ number: p.number, service: p.service ?? "", banner: p.banner })),
      }));
      host.setState("network.devices", devices);
      host.setState("report.current", report);
      patchStatus({ scanning: false, lastScanAt: new Date().toISOString(), error: undefined });
      return { deviceCount: devices.length };
    } catch (error) {
      patchStatus({ scanning: false, error: commandFailure(error, "Python") });
      throw error;
    } finally {
      void rm(`${basename}.json`, { force: true });
      void rm(`${basename}.htm`, { force: true });
    }
  },
);

const CONNECTIONS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$procsById = @{}
Get-Process | ForEach-Object { $procsById[$_.Id] = $_.ProcessName }
$problems = @()
$rows = @(Get-NetTCPConnection -State Established -ErrorVariable problems | ForEach-Object {
  [PSCustomObject]@{
    id = "$($_.LocalPort)-$($_.RemoteAddress)-$($_.RemotePort)"
    processName = $procsById[[int]$_.OwningProcess]
    pid = [int]$_.OwningProcess
    localPort = [int]$_.LocalPort
    remoteIp = $_.RemoteAddress
    remotePort = [int]$_.RemotePort
    state = $_.State.ToString()
  }
})
# Finding none is an error of its own to this cmdlet, and not a failure.
$problem = $problems | Where-Object { $_.CategoryInfo.Category -ne 'ObjectNotFound' } | Select-Object -First 1
$answer = @{ rows = $rows }
if ($problem -and $rows.Count -eq 0) {
  $answer.problem = [string]$problem
  $answer.refused = "$($problem.CategoryInfo.Category)" -eq 'PermissionDenied' -or
    $problem.Exception -is [UnauthorizedAccessException] -or "$($problem.Exception.NativeErrorCode)" -eq 'AccessDenied'
}
$answer | ConvertTo-Json -Compress -Depth 4
`;

/** Windows gave no list of connections, and said why. */
class ConnectionsUnread extends Error {
  constructor(
    message: string,
    readonly refused: boolean,
  ) {
    super(message);
  }
}

host.mapMethod<Record<string, never>, ResultOf<Contract, "network.refreshConnections">>(
  "network.refreshConnections",
  async () => {
    try {
      const { stdout } = await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", CONNECTIONS_SCRIPT],
        { timeout: 20_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      );
      const { rows, problem, refused } = JSON.parse(stdout) as {
        rows: (Connection | null)[];
        problem?: string;
        refused?: boolean;
      };
      if (problem !== undefined) throw new ConnectionsUnread(problem, refused === true);
      const connections = rows.filter(
        (row): row is Connection => row !== null && typeof row.id === "string" && Boolean(row.processName),
      );
      host.setState("network.connections", connections);
      patchStatus({ lastConnectionsAt: new Date().toISOString(), connectionsProblem: undefined });
      return { count: connections.length };
    } catch (error) {
      patchStatus({
        connectionsProblem:
          error instanceof ConnectionsUnread
            ? { message: error.message, refused: error.refused }
            : { message: commandFailure(error, "PowerShell"), refused: false },
      });
      throw error;
    }
  },
);

let listenTimer: ReturnType<typeof setInterval> | undefined;

function stopListeningInternal(): void {
  if (listenTimer) clearInterval(listenTimer);
  listenTimer = undefined;
  host.setState("network.listening", undefined satisfies Listening | undefined);
}

host.mapMethod<ParamsOf<Contract, "network.startListening">, ResultOf<Contract, "network.startListening">>(
  "network.startListening",
  ({ connectionId }) => {
    const connections = host.getState<Connection[]>("network.connections") ?? [];
    const target = connections.find((c) => c.id === connectionId);
    if (!target) return { ok: false };

    stopListeningInternal();
    host.setState("network.listening", { connectionId, processName: target.processName, samples: [] } satisfies Listening);

    const sampleOnce = async () => {
      try {
        const script = `
$ErrorActionPreference = 'SilentlyContinue'
$inst = (Get-Counter '\\Process(*)\\ID Process').CounterSamples | Where-Object { $_.CookedValue -eq ${String(target.pid)} } | Select-Object -First 1
if ($inst) {
  $v = (Get-Counter "\\Process($($inst.InstanceName))\\IO Data Bytes/sec").CounterSamples[0].CookedValue
  Write-Output $v
} else {
  Write-Output 0
}
`;
        const { stdout } = await execFileAsync(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
          { timeout: 5_000, windowsHide: true },
        );
        const value = Number.parseFloat(stdout.trim()) || 0;
        host.updateState<Listening | undefined>("network.listening", (current) => {
          if (current?.connectionId !== connectionId) return current;
          const samples = [...current.samples, { at: new Date().toISOString(), ioBytesPerSec: value }].slice(-30);
          return { ...current, samples };
        });
      } catch {
        // a sampling hiccup just skips this tick
      }
    };

    void sampleOnce();
    listenTimer = setInterval(() => {
      void sampleOnce();
    }, 1000);
    return { ok: true };
  },
);

host.mapMethod<Record<string, never>, ResultOf<Contract, "network.stopListening">>(
  "network.stopListening",
  () => {
    stopListeningInternal();
    return { ok: true };
  },
);

loadHandlers({ host });

void createApp({
  name: "rusnet",
  title: "RusNet",
  protocol: "rusnet",
  logName: "RusNet",
  bridgeEndpoint: host.endpoint(),
  menus: {},
});
