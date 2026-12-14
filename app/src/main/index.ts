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

interface RawPort {
  number: number;
  service?: string;
  banner?: string;
}
interface RawHost {
  ip: string;
  mac?: string;
  vendor?: string;
  hostname?: string;
  sources?: string[];
  is_up?: boolean;
  is_self?: boolean;
  is_gateway?: boolean;
  device_type?: string;
  ports?: RawPort[];
}
interface RawScan {
  hosts?: RawHost[];
}

host.mapMethod<Record<string, never>, ResultOf<Contract, "network.scan">>(
  "network.scan",
  async () => {
    patchStatus({ scanning: true, error: undefined });
    const basename = join(tmpdir(), `rusnet-scan-${String(Date.now())}`);
    try {
      // Reuses RusNet's own CLI and schema v1 (docs/SCHEMA.md) for device identity instead of re-scanning ourselves.
      await execFileAsync(PYTHON, ["-m", "rusnet", "scan", "-o", basename], {
        timeout: 120_000,
        windowsHide: true,
        cwd: RUSNET_DIR,
      });
      const raw = JSON.parse(await readFile(`${basename}.json`, "utf8")) as RawScan;
      const devices: Device[] = (raw.hosts ?? []).map((h) => ({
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
      patchStatus({ scanning: false, lastScanAt: new Date().toISOString(), error: undefined });
      return { deviceCount: devices.length };
    } catch (error) {
      patchStatus({ scanning: false, error: error instanceof Error ? error.message : String(error) });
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
$rows = @(Get-NetTCPConnection -State Established | ForEach-Object {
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
$rows | ConvertTo-Json -Compress
`;

host.mapMethod<Record<string, never>, ResultOf<Contract, "network.refreshConnections">>(
  "network.refreshConnections",
  async () => {
    try {
      const { stdout } = await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", CONNECTIONS_SCRIPT],
        { timeout: 20_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      );
      const text = stdout.trim();
      const parsed: unknown = text ? JSON.parse(text) : [];
      const rows = (Array.isArray(parsed) ? parsed : [parsed]) as (Connection | null)[];
      const connections = rows.filter(
        (row): row is Connection => row !== null && typeof row.id === "string" && Boolean(row.processName),
      );
      host.setState("network.connections", connections);
      patchStatus({ lastConnectionsAt: new Date().toISOString(), error: undefined });
      return { count: connections.length };
    } catch (error) {
      patchStatus({ error: error instanceof Error ? error.message : String(error) });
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

void createApp({
  name: "rusnet",
  title: "RusNet",
  protocol: "rusnet",
  logName: "RusNet",
  bridgeEndpoint: host.endpoint(),
});
