import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type NetworkReading, TRACE_V4, TRACE_V6 } from "./path";

export interface PingTarget {
  readonly address: string;
  /** Routers the ping may pass; the one it runs out at says who it is. Absent for an ordinary ping. */
  readonly ttl?: number;
}

export interface PingResult {
  /** `expired` and `unreachable` come from a router on the way; `unsent` means Windows never sent it. */
  readonly status: "reply" | "expired" | "unreachable" | "lost" | "unsent";
  /** Who answered. */
  readonly address?: string;
  /** Whole milliseconds; 0 is under one. For a reply only. */
  readonly ms?: number;
}

export interface Pinger {
  /** What Windows says about adapters, routes and resolvers. Sends nothing. */
  network(): Promise<NetworkReading>;
  /** One ping to each target, all at once; the answers are in the same order. */
  ping(targets: readonly PingTarget[], timeoutMs: number): Promise<PingResult[]>;
}

/**
 * Answers one JSON line for each JSON line it is sent, and ends when its input closes. Single quotes only: the whole
 * text is one command-line argument. .NET's Ping goes through Windows' own ICMP call, which needs no administrator.
 * The slow queries for routes and metrics run again only when the cheap .NET listing differs from the last one.
 */
const HELPER = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$payload = [Text.Encoding]::ASCII.GetBytes('RusNet gateway monitor ping 0001')
$listing = $null
$network = $null
$readAt = [Diagnostics.Stopwatch]::StartNew()
function Send-Pings($request) {
  $sent = @(foreach ($target in $request.targets) {
    $ping = [Net.NetworkInformation.Ping]::new()
    $ttl = if ($target.ttl) { [int]$target.ttl } else { 128 }
    $options = [Net.NetworkInformation.PingOptions]::new($ttl, $true)
    $task = try {
      $ping.SendPingAsync([Net.IPAddress]::Parse($target.address), [int]$request.timeoutMs, $payload, $options)
    } catch { $null }
    @{ ping = $ping; task = $task }
  })
  @{ results = @(foreach ($one in $sent) {
    try { [void]$one.task.Wait() } catch { }
    if ($one.task -and [string]$one.task.Status -eq 'RanToCompletion') {
      $reply = $one.task.Result
      @{ status = [string]$reply.Status; address = [string]$reply.Address; ms = $reply.RoundtripTime }
    } else { @{ status = 'Unsent' } }
    $one.ping.Dispose()
  }) }
}
function Read-Network($request) {
  $up = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object {
    [string]$_.OperationalStatus -eq 'Up' -and [string]$_.NetworkInterfaceType -ne 'Loopback'
  } | ForEach-Object {
    $p = $_.GetIPProperties()
    @{
      id = $_.Id
      dns = @($p.DnsAddresses | ForEach-Object { [string]$_ })
      gateways = @($p.GatewayAddresses | ForEach-Object { [string]$_.Address })
      own = @($p.UnicastAddresses | ForEach-Object { [string]$_.Address })
    }
  })
  $now = @($up | ForEach-Object {
    $_.id + '|' + ($_.dns -join ',') + '|' + ($_.gateways -join ',') + '|' + (@($_.own -notlike '*:*') -join ',')
  }) -join ';'
  if ($now -eq $script:listing -and ($script:network.routes.Count -or $readAt.Elapsed.TotalSeconds -lt 30)) {
    return $script:network
  }
  $adapters = @(Get-CimInstance -Namespace root/StandardCimv2 MSFT_NetAdapter | Where-Object { -not $_.Hidden })
  $metrics = @{}
  Get-NetIPInterface -ErrorAction SilentlyContinue | ForEach-Object {
    $metrics[[string]$_.InterfaceIndex + [string]$_.AddressFamily] = [int]$_.InterfaceMetric
  }
  $indexes = @{}
  $adapters | ForEach-Object { $indexes[$_.InterfaceGuid] = [int]$_.InterfaceIndex }
  $routes = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0', '::/0' -PolicyStore ActiveStore -ErrorAction SilentlyContinue |
    ForEach-Object {
      @{
        index = [int]$_.InterfaceIndex
        nextHop = [string]$_.NextHop
        metric = [int]$_.RouteMetric + $metrics[[string]$_.InterfaceIndex + [string]$_.AddressFamily]
      }
    })
  $dns = @(foreach ($one in $up) {
    if ($indexes.ContainsKey($one.id)) {
      foreach ($address in $one.dns) {
        $family = if ($address -like '*:*') { 'IPv6' } else { 'IPv4' }
        $index = $indexes[$one.id]
        @{ index = $index; address = $address; metric = [int]$metrics[[string]$index + $family] }
      }
    }
  })
  $ways = @{}
  foreach ($address in @(@($dns | ForEach-Object { $_.address }) + $request.ways | Select-Object -Unique)) {
    try {
      $way = Find-NetRoute -RemoteIPAddress ($address -replace '%.*') | Where-Object { $null -ne $_.NextHop } |
        Select-Object -First 1
      if ($way) { $ways[$address] = @{ index = [int]$way.InterfaceIndex; nextHop = [string]$way.NextHop } }
    } catch { }
  }
  $script:network = @{
    adapters = @($adapters | ForEach-Object {
      @{
        index = [int]$_.InterfaceIndex
        id = $_.InterfaceGuid
        name = $_.Name
        physical = [bool]$_.HardwareInterface -or $_.ComponentID -in 'vms_mp', 'ms_implat', 'ms_bridge'
        enabled = [int]$_.InterfaceAdminStatus -eq 1
        connected = [int]$_.MediaConnectState -ne 2
      }
    })
    routes = $routes
    dns = $dns
    own = @($up | ForEach-Object { $_.own })
    ways = $ways
  }
  $script:listing = $now
  $readAt.Restart()
  $script:network
}
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $request = ConvertFrom-Json $line
    $answer = if ($request.targets) { Send-Pings $request } else { Read-Network $request }
  } catch { $answer = @{ error = [string]$_ } }
  [Console]::Out.WriteLine((ConvertTo-Json $answer -Compress -Depth 5))
}
`;

/** Longest one answer may take, on a busy PC too, before the helper is stopped. */
const ANSWER_MS = 90_000;

interface Waiting {
  readonly resolve: (answer: Record<string, unknown>) => void;
  readonly reject: (error: Error) => void;
}

function toResult(raw: { status: string; address?: string; ms?: number }): PingResult {
  const address = raw.address === "" ? undefined : raw.address;
  switch (raw.status) {
    case "Success":
      return { status: "reply", address, ms: raw.ms ?? 0 };
    case "TtlExpired":
    case "TimeExceeded":
      return { status: "expired", address };
    case "TimedOut":
      return { status: "lost" };
    default:
      // What is left is a refusal from somewhere, or a failure inside Windows such as "general failure" (a number).
      return raw.status.startsWith("Destination") ? { status: "unreachable", address } : { status: "unsent" };
  }
}

/** Pings through one hidden PowerShell that stays while the monitor is on, so a ping starts no process. */
export class WindowsPinger implements Pinger {
  private helper: ChildProcessWithoutNullStreams | undefined;
  private waiting: Waiting[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  async network(): Promise<NetworkReading> {
    return (await this.ask({ ways: [TRACE_V4, TRACE_V6] })) as unknown as NetworkReading;
  }

  async ping(targets: readonly PingTarget[], timeoutMs: number): Promise<PingResult[]> {
    const { results } = await this.ask({ targets, timeoutMs });
    return (results as Parameters<typeof toResult>[0][]).map(toResult);
  }

  /** Ends the helper; the next request starts another. */
  stop(): void {
    this.end(new Error("The gateway monitor was stopped."));
  }

  private ask(request: object): Promise<Record<string, unknown>> {
    const helper = (this.helper ??= this.start());
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      this.watch();
      helper.stdin.write(`${JSON.stringify(request)}\n`);
    });
  }

  private start(): ChildProcessWithoutNullStreams {
    const powershell = join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    );
    const helper = spawn(powershell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", HELPER], {
      windowsHide: true,
    });
    let complaint = "";
    helper.stderr.on("data", (data: Buffer) => {
      complaint = `${complaint}${data.toString()}`.slice(-500);
    });
    const ended = (error: Error): void => {
      if (this.helper === helper) this.end(error);
    };
    helper.on("error", ended);
    helper.stdin.on("error", ended);
    helper.once("exit", (code) => {
      ended(new Error(`PowerShell stopped (exit code ${String(code)}). ${complaint}`.trim()));
    });
    createInterface({ input: helper.stdout }).on("line", (line) => {
      if (this.helper !== helper) return;
      const next = this.waiting.shift();
      this.watch();
      try {
        const answer = JSON.parse(line) as Record<string, unknown>;
        if (typeof answer.error === "string") next?.reject(new Error(answer.error));
        else next?.resolve(answer);
      } catch {
        next?.reject(new Error(`PowerShell gave no usable answer: ${line.slice(0, 200)}`));
      }
    });
    return helper;
  }

  private watch(): void {
    clearTimeout(this.timer);
    if (this.waiting.length === 0) return;
    this.timer = setTimeout(() => {
      this.end(new Error("Windows took too long to answer."));
    }, ANSWER_MS);
  }

  private end(error: Error): void {
    clearTimeout(this.timer);
    const { helper, waiting } = this;
    this.helper = undefined;
    this.waiting = [];
    helper?.kill();
    for (const { reject } of waiting) reject(error);
  }
}
