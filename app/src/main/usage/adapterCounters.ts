import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { uptime } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

/** An adapter's totals since its counters last started from zero. 64-bit, so bigint. */
export interface Counters {
  readonly received: bigint;
  readonly sent: bigint;
}

export interface AdapterReading {
  /** The adapter's GUID, which outlives renames and restarts. */
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** False for VPN, virtual switch and other software adapters, whose traffic passes a hardware one too. */
  readonly hardware: boolean;
  /** Absent when Windows gives none: the adapter is disabled, or its driver has no counters. */
  readonly counters?: Counters;
}

export interface CounterReading {
  /** Milliseconds since 1970, by the clock as it is set now. */
  readonly at: number;
  /** Milliseconds since Windows started, sleep included. Setting the clock doesn't change it. */
  readonly uptimeMs: number;
  /** The same for as long as Windows runs, and different after a restart. */
  readonly bootId: string;
  /** The time zone's present offset from UTC. */
  readonly utcOffsetMinutes: number;
  readonly adapters: readonly AdapterReading[];
}

/** A stretch in which the PC was shut down or asleep, in milliseconds since 1970. */
export interface OffPeriod {
  readonly from: number;
  readonly to: number;
}

/**
 * Answers one JSON line for each line it is sent, and ends when its input closes. Single quotes only: the whole text
 * is one command-line argument. Counters come from the class behind Get-NetAdapterStatistics; .NET fills in the
 * adapters whose driver that class leaves out.
 */
const HELPER = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$cim = 'root/StandardCimv2'
$boot = $null
$adapters = $null
$listedAt = [Diagnostics.Stopwatch]::StartNew()
function Read-Counters {
  if (-not $script:boot) {
    $script:boot = [string](Get-CimInstance Win32_Process -Filter 'ProcessId=4').CreationDate.ToUniversalTime().Ticks
  }
  $found = @{}
  Get-CimInstance -Namespace $cim MSFT_NetAdapterStatisticsSettingData | ForEach-Object {
    $found[$_.InstanceID] = @([string]$_.ReceivedBytes, [string]$_.SentBytes)
  }
  $new = @($found.Keys | Where-Object { -not $script:adapters -or -not $script:adapters.ContainsKey($_) })
  if ($new.Count -or -not $script:adapters -or $listedAt.Elapsed.TotalMinutes -gt 5) {
    $script:adapters = @{}
    Get-CimInstance -Namespace $cim MSFT_NetAdapter | Where-Object { -not $_.Hidden } | ForEach-Object {
      $script:adapters[$_.InterfaceGuid] = $_
    }
    $listedAt.Restart()
  }
  if (@($script:adapters.Keys | Where-Object { -not $found.ContainsKey($_) }).Count) {
    [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | ForEach-Object {
      if (-not $found.ContainsKey($_.Id)) {
        try {
          $s = $_.GetIPStatistics()
          $found[$_.Id] = @([string]$s.BytesReceived, [string]$s.BytesSent)
        } catch { }
      }
    }
  }
  [TimeZoneInfo]::ClearCachedData()
  @{
    bootId = $script:boot
    utcOffsetMinutes = [int][TimeZoneInfo]::Local.GetUtcOffset([DateTime]::UtcNow).TotalMinutes
    adapters = @($script:adapters.Values | ForEach-Object {
      @{
        id = $_.InterfaceGuid
        name = $_.Name
        description = $_.InterfaceDescription
        hardware = [bool]$_.HardwareInterface
        counters = $found[$_.InterfaceGuid]
      }
    })
  }
}
function Read-PowerEvents([long]$since) {
  $from = [DateTimeOffset]::FromUnixTimeMilliseconds($since).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
  $kernel = 'Provider[@Name=''Microsoft-Windows-Kernel-'
  $query = '*[System[((' + $kernel + 'Power''] and (EventID=42 or EventID=107)) or (' +
    $kernel + 'General''] and (EventID=12 or EventID=13)) or (' + $kernel + 'Boot''] and EventID=27))' +
    ' and TimeCreated[@SystemTime>=''' + $from + ''']]]'
  $events = @(try { Get-WinEvent -LogName System -FilterXPath $query } catch {
    if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { throw }
  })
  @{
    events = @($events | Where-Object { $_ } | ForEach-Object {
      @{ at = ([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds(); stop = ($_.Id -eq 42 -or $_.Id -eq 13) }
    })
  }
}
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $answer = if ($line -eq 'counters') { Read-Counters } else { Read-PowerEvents ([long]$line) }
  } catch { $answer = @{ error = [string]$_ } }
  [Console]::Out.WriteLine((ConvertTo-Json $answer -Compress -Depth 4))
}
`;

/** The helper ends itself after this long without a request, so slow polling doesn't keep 90 MB in use. */
const IDLE_MS = 90_000;
/** Longest one answer may take before the helper is stopped. */
const ANSWER_MS = 60_000;

interface Waiting {
  readonly resolve: (answer: Record<string, unknown>) => void;
  readonly reject: (error: Error) => void;
}

/**
 * Reads Windows' own network counters, without capturing anything. One hidden PowerShell answers every request: it
 * stays while requests keep coming, so reading every second starts no new process, and ends when they stop.
 */
class AdapterCounters {
  private helper: ChildProcessWithoutNullStreams | undefined;
  private waiting: Waiting[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  async read(): Promise<CounterReading> {
    const answer = await this.ask("counters");
    const { bootId, utcOffsetMinutes, adapters } = answer as {
      bootId: string;
      utcOffsetMinutes: number;
      adapters: (Omit<AdapterReading, "counters"> & { counters: [string, string] | null })[];
    };
    // None at all is a failed query, not a PC that lost every adapter.
    if (adapters.length === 0) throw new Error("Windows listed no network adapters.");
    return {
      at: Date.now(),
      uptimeMs: Math.round(uptime() * 1000),
      bootId,
      utcOffsetMinutes,
      adapters: adapters.map(({ counters, ...adapter }) => ({
        ...adapter,
        counters: counters ? { received: BigInt(counters[0]), sent: BigInt(counters[1]) } : undefined,
      })),
    };
  }

  /** When the PC was shut down or asleep since then, from the System event log. A crash leaves no record of when. */
  async offPeriods(since: number): Promise<OffPeriod[]> {
    const { events } = (await this.ask(String(Math.floor(since)))) as { events: { at: number; stop: boolean }[] };
    const periods: OffPeriod[] = [];
    let stoppedAt: number | undefined;
    for (const { at, stop } of events.sort((a, b) => a.at - b.at)) {
      if (stop) stoppedAt = at;
      else if (stoppedAt !== undefined) {
        periods.push({ from: stoppedAt, to: at });
        stoppedAt = undefined;
      }
    }
    return periods;
  }

  /** Ends the helper; the next request starts another. */
  stop(): void {
    this.end(new Error("Reading the network counters was stopped."));
  }

  private ask(request: string): Promise<Record<string, unknown>> {
    const helper = (this.helper ??= this.start());
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      this.watch();
      helper.stdin.write(`${request}\n`);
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

  /** One timer: the longest wait for an answer, or for the next request. */
  private watch(): void {
    clearTimeout(this.timer);
    const busy = this.waiting.length > 0;
    this.timer = setTimeout(
      () => {
        this.end(new Error("Windows took too long to give the network counters."));
      },
      busy ? ANSWER_MS : IDLE_MS,
    );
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

/** The app's one reader, so every feature shares its process. */
export const adapterCounters = new AdapterCounters();
