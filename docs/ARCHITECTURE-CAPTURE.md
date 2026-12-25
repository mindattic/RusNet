# Capture architecture

How RusNet captures, stores, dissects and shows packets, and where the code for each part goes. Every RN-T57 task builds
on this. Where a ticket's text differs from this file (several still say `worker_thread`), this file wins.

**Built** means the code is on main. **Planned** means the design is decided and no code exists. Paths starting with `src/` or
`contract/` are under `app/`.

| | Built | Not built yet |
|---|---|---|
| 1. Engine | The worker, its supervision, listing interfaces | Live capture (RN-T215, then RN-T72 and RN-T73) |
| 2. Files | Opening pcap and pcapng, gzip'd or not; writing both | Saving, comments, ring buffers |
| 3. Frame store | The on-disk index; rows and frames on demand | Marks, filter results, sorting |
| 4. Messages | The store's row and frame requests, the worker's link to main | The window's port (RN-T216), filters, stats, analyzer events |
| 5. Dissectors | Dispatch, bounds checks, plain-data fallback | Named fields, heuristics, masking (RN-T217); reassembly; every protocol |
| 6. Analyzers | The type and the registry | Running them, storage |
| 7. Layout | The registries and the Capture page shell | |
| 8. Shared services | Selection bus, name-provider chain, announcer | Feature settings, alerts, profiles, scan identity in the worker |

## The processes, and who may do what

RusNet's own engine captures and dissects: a native libpcap binding over Npcap, and dissectors in TypeScript. It does
not use scapy, tshark or a .NET sidecar (Legion panel, 8 of 8, 2026-12-14). Dissecting beside the capture avoids
serializing every packet between processes, and one file per protocol lets many agents work at once. The Python package
keeps device discovery (`rusnet scan`) and its stdlib law (RN-LAW-3).

| Process | Rights | Does |
|---|---|---|
| Renderer | Sandboxed, context-isolated, no Node | Shows the UI; asks for rows, frames and actions |
| Main | Full Node; elevated, because the packaged exe requires administrator | Owns windows, dialogs, settings and the worker; decides which files open and when capture starts |
| Capture worker | Full Node, not sandboxed, elevated like main | The only process that loads the native binding, opens interfaces or parses capture files |

- **Renderer to main:** only the typed contract.
- **Main to worker:** `process.parentPort`, which only main holds. Only main can open or close a capture.
- **Renderer to worker (planned):** a port that main gives to the app's own window. It takes only `rows`, `cancel` and
  `frame`, so its holder can't name a file or start anything. It can read every open capture, so main gives it to
  nothing else.
- **The worker's environment** holds only `SystemRoot`.
- **Capture files and packets are untrusted.** Every length is checked before use, and a dissector that throws costs one
  frame's subtree. The separate process is for stability; it is not a security sandbox. The worker has main's rights, so
  a memory-safety bug in the binding or Npcap would have them too.

**Capture starts only when the user asks.** The worker starts with the app, loads the binding and lists interfaces, but
opens none. Live capture will start only from the user's own action, through a contract method. Nothing starts it at
launch, no feature or analyzer may start it, and a restarted worker does not resume it.

## 1. Engine

**Decision: npm `cap`, pinned at 0.2.1, in an Electron `utilityProcess`.** The Legion decision and the tickets say
`worker_thread`. The coordinator session changed that on 2026-12-25, and **the owner may still choose otherwise**. The
reasons:

- **`cap` belongs to the main thread's loop.** It attaches its packet callback to `uv_default_loop()`, which in a
  `worker_thread` is the main thread's loop, and in a utility process is the worker's own. This comes from reading
  `cap`'s `src/binding.cc`; no live capture was run to show it.
- **A native crash ends the worker, not the app.**
- **The window can talk to it directly.** Electron's
  [process model](https://www.electronjs.org/docs/latest/tutorial/process-model) says a utility process can open a
  channel to a renderer, and [`child.postMessage`](https://www.electronjs.org/docs/latest/api/utility-process) transfers
  `MessagePortMain` objects. Electron documents no way to pass one to a `worker_thread`. Its
  [multithreading page](https://www.electronjs.org/docs/latest/tutorial/multithreading) says its built-in modules can't
  be used in threads, and advises against loading native modules in Web Workers.

The cost is a process boundary: what crosses it is copied, and there is no `SharedArrayBuffer`. Only the rows and frames
on screen cross it, never the whole packet stream.

**Fallback: `koffi` calling `wpcap.dll`.** Only `src/capture/addon.ts` knows which library is used, so a replacement
changes that file and the packaging.

**`cap` 0.2.1 can list interfaces but isn't fit to record.** Its last release was in 2019. In `src/binding.cc`:

- The snapshot length is fixed at 65,535 and promiscuous mode is always on. There is no monitor mode.
- The packet event carries only the copied length and whether it was cut. The driver's timestamp and the length on the
  wire are lost.
- There are no drop counts (`pcap_stats`).
- It exports `send()`, which transmits packets.

So the binding must change before RN-T72 can be met (RN-T215). **Recommended:** a patched copy of `cap` that passes the
timestamp and wire length, takes the missing options, reports drops, and has no `send`. That keeps the panel's choice
and a native packet loop. If the patch proves costly, use `koffi`. Either way `addon.ts` keeps its shape and never
offers a way to transmit (section 9).

**Capture options** (RN-T72, RN-T73): interface, snapshot length, promiscuous mode, kernel buffer size, monitor mode
where the adapter and Npcap allow it, and a BPF filter. `pcap_compile` checks the filter before capture starts, and the
user sees its message.

**Supervision** (`src/main/handlers/capture.ts`). Main starts the worker with the app and restarts it when it
exits, doubling the wait each time. After `workerMaxExits` exits within `workerExitWindowMs` it stays down, with status
`failed`, until the user restarts it. These numbers are in `capture.json` in the user-data folder.

**When capture isn't possible.** The worker still runs, so files can be read, and `capture.worker` carries a
message for the user. `cap` links to `System32\wpcap.dll`, so Npcap must be installed in WinPcap API-compatible mode;
the message tells "not installed" from "installed without that mode". The packaged exe always asks for elevation. In a
development run without it, RN-T72 shows the error that opening the interface gives.

**Packaging.** `cap` is the app's only runtime dependency. electron-builder rebuilds it for the app's Electron
version and leaves it outside the asar, because a native module can't load from inside one. `run.ps1` deploys the
result. `npm install` and `npm ci` compile `cap` too, so they need Python and Visual Studio's C++ tools.

**Spike, 2026-12-25:** `cap` 0.2.1, built for Electron 45.4.1 (ABI 150), loaded in a `utilityProcess` and listed 12
devices, and did so again in a second process after the first was killed. No device was opened. RN-T65 then
repeated it with the kit's release output, built in a scratch folder and not deployed: the packaged app showed the worker
ready with 12 interfaces, restarted it after each of four kills, gave up at the fifth, and started it again on request. A
dissector dropped into `src/capture/dissectors/` ran in the bundled worker.

**Target: 100,000 packets/s sustained to disk, with the UI never blocked.** Nothing has measured this. RN-T72 measures
it in the packaged app and reports the drops. The design serves it by writing through a buffer, dissecting only what is
asked for, and keeping that work out of main and the renderer.

## 2. Files

**Decision: record in pcapng, support pcap, and read and write both in TypeScript** (`src/capture/store/scanner.ts` and
`writer.ts`).

Built:

- **Reading:** pcap in both byte orders, with microsecond or nanosecond time, and the old patched-libpcap header. pcapng
  with several sections and interfaces, each interface with its own link type and clock. A truncated or damaged file
  keeps the frames before the problem, and `store.done` carries the reason and the file position.
- **Opening** (`contract/captureFiles.ts`, `src/main/handlers/captureFiles.ts`, `features/open-capture/`): File > Open,
  File > Open Recent, or a file dropped on the window. One capture is open at a time, and the one before stays until the
  next has opened. The status bar shows progress with a Cancel button. The window may name any path, but only the worker
  reads it, and it refuses whatever isn't a capture. Main refuses device paths.
- **gzip:** unpacked as a stream to a temporary file, which is then opened, because the index needs positions it can
  seek to. `maxUnpackedBytes` caps what a file may grow to, and `minFreeDiskBytes` is left free on the disk. A damaged or
  cut-off file keeps the packets before the problem. The copy is deleted when the capture closes, or at the next start
  if RusNet ended first.
- **Writing:** pcapng with several interfaces and nanosecond time; pcap with one link type.

Planned:

- **Comments (RN-T88, RN-T77):** a flag in the index marks a frame that has one, and the text is read from the file on
  demand. Saving as pcapng writes packet and section comments. pcap can't hold them, so saving as pcap warns first.
- **Ring buffers (RN-T74):** each file is a complete pcapng and a store of its own. The live view follows the newest,
  and the older files are listed beside it.

## 3. Frame store

**Decision: the capture file is the only copy of the packets, and a temporary index on disk finds them**
(`src/capture/store/`).

Built:

- **The index** takes 32 bytes a frame: file position, time, captured and original length, interface and flags. Ten
  million frames take 320 MB of disk. Only the newest records are held in memory, so memory use doesn't grow with the
  frame count.
- **Rows and frames are dissected when asked for.** The index holds no summary text, so indexing stays quick and a
  changed dissector needs no new index. A row dissects at most `summaryBytes` of its frame, and a detail `maxFrameBytes`.
- **Indexing runs in slices** (`indexSliceMs`), so requests are answered while a file is still being read.
- **Live frames use the same store:** `openLive()` appends to a new pcapng file and its index. Nothing calls it yet.
- **The index is deleted** when the capture closes, or at the next start after a crash.

Every number is a setting with a range (`src/capture/store/settings.ts`), read from `capture.json`.

Measured on 2026-12-25 (RN-T66): a synthetic 1.0 GiB pcapng of 1.6 million frames was indexed in 0.93 s, and one
frame's tree and bytes came back in at most 30.3 ms. That was one run in a Node `worker_thread`, outside Electron, with
no dissectors, and with the file probably in the system's cache. It says nothing about live capture.

Planned:

- **Marked and ignored** are bits in the index's flags, kept while the capture is open (RN-T88).
- **Filter results** are a bitset in the worker, one bit a frame, with running counts to find the n-th shown frame
  quickly. Ten million frames take 1.25 MB (RN-T92).
- **Sorting** by a column writes a file of frame numbers beside the index (RN-T82).
- **One pass over all frames** feeds the filter and the analyzers together, in slices like indexing.

No memory is shared or transferred. Electron's ports transfer only other ports, so frame bytes are copied.

## 4. Messages

**Decision: state and actions go through the contract; rows and frames go over a MessagePort straight between the window
and the worker.** The contract suits small state that is replaced whole. Rows are too many to relay through main.

| Path | Carries | Types |
|---|---|---|
| Renderer and main | Worker status, interfaces, the open file, actions | `contract/capture.ts`, `contract/captureFiles.ts` (built) |
| Main and worker | `interfaces`, `attach`, `store.open`, `store.cancel`, `store.close`, and events | `src/capture/messages.ts` (built) |
| Renderer and worker | `rows`, `cancel`, `frame`, and replies | `src/capture/store/messages.ts` (built) |

Nobody hands the window its port yet (RN-T216). Main will create the channel, send one end to the worker with `attach`
and the other to its window, and the preload will pass it to the page. A new worker or a reloaded page gets a new port.

- **The renderer pulls.** The virtualized list asks for the index range it shows and a little more, and drops the rows
  that scroll away. It never holds them all.
- **Batches:** `rows` is answered in messages of `rowBatchSize` rows, cut at `maxRowsPerRequest`, and the worker does
  other waiting work between them. Progress is sent at most once every `progressIntervalMs`.
- **Backpressure:** no packets are sent unasked, so a slow window just asks less often. The list keeps one `rows`
  request running and cancels it when the user scrolls past.
- **A frame** comes back as its row, tree and bytes in one reply.

Planned on the same port, each with an `id` like the requests above:

- **`filter`:** takes the text; answers with a count, or an error and its position. `rows` can then name the filtered
  view.
- **`stats`:** a named table, over a filter.
- **`subscribe`:** an analyzer's topic. It sends the latest value at most once every `progressIntervalMs`, so a busy
  analyzer can't flood the window.

## 5. Dissectors

**Decision: one file per protocol in `src/capture/dissectors/`, default-exporting a `Dissector`**
(`src/capture/dissect/dissector.ts`).

Built:

- **`claims`** names the payloads a protocol takes, each a table and a key. The tables are `link`, `ethertype`,
  `ip.protocol`, `tcp.port` and `udp.port`. When two dissectors claim the same key, the worker fails to start and the
  error names both.
- **`dissect(context)`** reads the layer, fills in the summary, adds tree lines and returns the next payload. It sees
  only its own layer's bytes; `facts` passes values such as addresses inward.
- **Errors are contained.** A dissector that throws or reads out of bounds gets a "Malformed" line, or "Not all of this
  frame is here" when the capture was cut short. Unclaimed bytes show as plain data. Layers and tree lines are capped.
- **Every line has a byte range**, cut to its layer.

Planned in RN-T217, which comes before the protocol tasks:

- **Fields.** A dissector lists its `fields`: filter name (`tcp.flags.syn`), type, label, plain-language help and an RFC
  reference for the glossary. A tree line then names its field and value. Filters, columns and autocomplete read the same
  list. A line today has only a label and a range.
- **Ports.** A layer can return several next keys, tried in order: TCP and UDP give the lower port, then the other.
- **Heuristics.** An optional `matches(data)`, tried in file-name order when no key is claimed.
- **Expert items.** `context.expert(severity, group, text)`, attached to the line it is about. RN-T123 shows them.
- **Secrets.** A password, token or community string is masked by its dissector: the line says that one is there, never
  what it is. The dissector marks the bytes, and the worker blanks them in what it returns, so no row, tree, bytes pane,
  followed stream or text export shows them. The capture file keeps the original bytes, and so does a packet export,
  which must say so.

Planned in RN-T106:

- **Reassembly.** A dissector over TCP can answer that it needs `n` more bytes, or everything up to the end of the
  stream. It is called again with the joined bytes, on the frame that completes them.

## 6. Analyzers

**Decision: one file per analyzer in `src/capture/analyzers/`, default-exporting an `Analyzer`**
(`src/capture/analyzer.ts`), run in the capture worker.

The type and the registry are built: `start(context)` returns a run that is given every frame once, in order, and
`publish(topic, value)` replaces the topic's last value. **Nothing runs an analyzer yet.** The pass in section 3 will,
and the context grows to offer:

- **`flow`:** the conversation a frame belongs to (RN-T131).
- **`field`:** a value added to a frame, such as `tcp.analysis.retransmission`, declared like a dissector's field.
- **`table`:** rows for a statistics view, read with `stats`.
- **`name`:** a name learned for an address. A name provider in the renderer reads them.
- **`alert`:** see section 8.

**What outlives a capture** (baselines, known devices) goes in one `node:sqlite` database, `analysis.sqlite` in
the user-data folder, which only the worker opens. Each analyzer's tables start with its name. Electron 45.4.1 includes
`node:sqlite`, so this adds no second native module. Packet contents are never stored there.

## 7. Layout for parallel work

**Decision: a feature is new files only, found by `import.meta.glob`.** Built in RN-T64. "How to add a feature" below
says where each kind of module goes and lists the files a feature never edits.

- **Contract parts are merged.** `contract/index.ts` joins `contract.ts` and every part into the contract the app
  mounts, so no generic `capture.call` channel is needed. A name used twice stops startup.
- **The filter's** parser and evaluator go in `src/capture/filter/`, and its functions in `filter/functions/`.
- **A change to a shared file** gets its own ticket.

A feature that needs every part looks like this. Most need only the first two files.

```text
app/
  src/renderer/features/top-talkers/index.ts        the Feature
  src/renderer/features/top-talkers/TopTalkers.tsx  its component
  src/capture/analyzers/top_talkers.ts              its work across frames
  contract/topTalkers.ts                            its methods and state
  src/main/handlers/topTalkers.ts                   the main process's side of those
```

## 8. Shared services

| Service | Decision | State |
|---|---|---|
| Selection | The bus in `src/renderer/capture/selection.ts`. Panes publish there and never call each other | Built |
| Names | `nameProviders` in a feature; the first in `order` that knows the address wins | Built, with no provider yet |
| Speaking | `announce`, `announceNow` and `announceAlert` in `src/renderer/a11y/`. Live capture never announces packets | Built |
| Settings | One contract method and state for all features, keyed `<feature>.<key>`, in one user-data file. The worker's own numbers stay in `capture.json` | Planned |
| Alerts | `context.alert({ key, severity, title, reason, frame })`. Main keeps them; the same `key` again updates the alert | Planned (RN-T168) |
| Profiles | A named set of the feature settings that opt in, such as columns and colours | Planned (RN-T128) |
| Device identity | Main holds the current scan as `report.current`. A name provider reads that state (RN-T146). Main also sends the hosts to the worker when it is ready and when they change | State built, the rest planned |

Every page and pane follows the accessibility layer (`src/renderer/a11y/index.ts`, RN-LAW-6).

### Usage without a capture

`src/main/usage/` measures this PC's traffic from Windows' own counters (RN-T162). It runs in main and needs no capture.

- **`adapterCounters`** is the app's one reader. `read()` gives every adapter's 64-bit totals, and `offPeriods(since)`
  when the PC was off or asleep, from the System event log. One hidden PowerShell answers every request. It ends after
  90 seconds without one, so reading each second starts no new process and slow polling keeps none.
- **`usageLedger`** is pure. `measure` compares two readings, and `record` adds the result to a local day. Traffic it
  can't place on one day is kept as a span of days. A counter that restarted, and time nobody measured, are marked and
  never filled in.
- **The files** are `usage-ledger.json` and `data-cap.json` in the user-data folder, not `analysis.sqlite`, because the
  worker isn't part of this. `jsonFile` replaces a file in one step and keeps a damaged one under another name.
- **Only hardware adapters count toward the cap** unless the user chooses otherwise, because VPN and virtual adapters
  carry traffic that a hardware adapter counts too.
- **The status bar's speed** (RN-T160, `features/throughput-meter/`) asks the same reader every `intervalMs`, only while a
  window can be seen. `src/main/throughputRates.ts` turns the totals into speeds: an adapter that appears, returns or
  restarts its counters begins again, with no spike. Alt+R reads the speed out; nothing else speaks it. Its settings are
  in `throughput.json`.

- **Hours** (RN-T164) are in the same ledger under `hours`, kept from `hours.since` on for `keepHourWeeks` weeks. An older
  ledger loads as it is, and its earlier days get no hours. A reading comes just after every hour, and traffic between
  two readings is divided over the hours by time. From a stretch longer than `hourToleranceMinutes` that crosses an hour
  it goes to the day's `unplaced` instead. A day's hours and `unplaced` add up to that day in `days`. Hours are as the
  clock shows them: the one that repeats when summer time ends is one entry, and the one that is skipped has none.
  `usageHeatmap` adds them up by day of the week for the Usage heatmap page (`features/usage-heatmap/`).

### Gateway and ISP monitor

`src/main/gatewayMonitor/` and `features/gateway-monitor/` ping the gateway, the first ISP hop and the resolver (RN-T208).
It is off until the user turns it on, and needs no capture and no administrator.

- **`pinger`** keeps one hidden PowerShell while the monitor is on, so a ping starts no process. It uses .NET's `Ping`, which
  is Windows' own ICMP call. One 32-byte ping goes to each target per round, and rounds are at least 5 seconds apart.
- **`path`** picks the gateway of a hardware adapter (a VPN's is listed, never pinged) and says what the resolver is. The trace
  sends one ping at a time from hop 2 on, until a hop outside the private ranges says who it is. Where the resolver can't
  show the way out it is addressed to 192.0.2.1 or 2001:db8::1, which nobody has. A new trace is made when the network
  changes, when the hop goes quiet, and before an ISP outage is logged that no other target can confirm.
- **`judge`** is pure and decides what failed. A target that never replied can't fail, a reply from further on clears the nearer
  parts, and a loss behind a nearer loss isn't counted. `unclear` is logged when no target in between can tell.
- **`monitor`** runs the rounds. Sleep, a closed app, a turned-off adapter and a PC without a connection are pauses in
  the history, not outages.
- **The files** are `gateway-monitor.json` (settings; the rarer ones can only be changed there) and
  `gateway-monitor-history.json`: rounds of the last hour, sums of 5 minutes for `keepDays`, outages and pauses.

## 9. Safety canon

RN-LAW-1 (`docs/BIBLE.md`) is the law. For capture code it means:

- Capture is passive, and only on networks you administer.
- RusNet sends only benign probes: the scan's own, and those the user opts in to, such as a TLS handshake to their own
  LAN services, a repeating ping or a reverse lookup.
- **No packet is crafted or injected.** `cap` can transmit, so `addon.ts` never offers it, and the binding used for live
  capture must not contain it (RN-T215).
- No man-in-the-middle, spoofing, evasion or decryption of others' traffic. Reading a QUIC Initial packet is allowed,
  because its key is public by design (RFC 9001).
- No credential extraction. A report may say that a login crossed in the clear, with its protocol, endpoints and time,
  and never the secret.
- Detectors watch and report. None answers or blocks.

## How to add a feature

Add files; edit none of the shared ones. Every registry finds its modules by folder with `import.meta.glob`, takes each
file's default export, and fails at startup, naming the file or the id, when an export is missing or an id is used twice.

| To add | Create (under `app/`) | Default export |
|---|---|---|
| Anything in the UI | `src/renderer/features/<name>/index.ts` or `index.tsx` | a `Feature` (`src/renderer/capture/feature.ts`) |
| A main-process method or state | `src/main/handlers/<name>.ts` | a `HandlerModule` (`src/main/loadHandlers.ts`) |
| The types of that method or state | `contract/<name>.ts` | `defineContract({ name: "<Name>", methods, state, events })` |
| A protocol | `src/capture/dissectors/<name>.ts` | a `Dissector` (`src/capture/dissect/dissector.ts`) |
| Work across frames | `src/capture/analyzers/<name>.ts` | an `Analyzer` (`src/capture/analyzer.ts`) |
| A display-filter function | `src/capture/filter/functions/<name>.ts` | a `FilterFunction` (`src/capture/registry.ts`) |

Only `index` files are found in `features/`; the other folders hold one module per file, so put helpers elsewhere.

**A feature** lists what it adds: the kit's own contributions (`pages`, `commands` with an `accelerator`, `settings`,
`menus`, `statusItems`) and the Capture page's:

- `panes`: a component for the `list`, `details` or `bytes` slot. Several in one slot show as tabs.
- `statsViews`: a page at `/statistics/<id>` with a command of its own in the palette.
- `columns`: a packet list column.
- `contextMenu`: an item of the Capture page's menu, shown when its `when` accepts the selection.
- `nameProviders`: names for addresses; read them with `resolveName(kind, value)`, first provider in `order` wins.

`features/packet-list/` is the working example.

**Contract parts.** `contract/index.ts` merges `contract.ts` and every part into the contract the app mounts. A part keeps
its own types: the feature calls `createHostHooks(part)`, and the handler types its methods with
`ParamsOf<typeof part, "area.verb">` and `ResultOf<...>`.

**The selection bus** (`src/renderer/capture/selection.ts`) is how panes follow each other. Publish with
`selection.selectFrame`, `selectField` or `selectBytes`; follow with `useCaptureSelection()`.

**The capture worker** takes its modules from `src/capture/registry.ts`: `dissectors` so far. Nothing uses
`analyzers` or `filterFunctions` yet.

Files a feature never edits: `contract.ts`, `contract/index.ts`, `src/main/index.ts`, `src/main/loadHandlers.ts`,
`src/renderer/main.tsx`, `src/renderer/pages/CapturePage.tsx`, `src/renderer/capture/*`, `src/capture/registry.ts`,
`src/capture/worker.ts` and `src/shared/modules.ts`.

## The accessibility check

Every UI change must pass `npm run a11y` (run in `app/`). It runs ESLint with the jsx-a11y rules, checks the contrast
of the MaPalette tokens and the graph colours (4.5:1 text, 3:1 non-text), builds the app, and runs axe-core (WCAG 2.2 A
and AA, plus a level-one heading) in the dark and light themes. It takes the page list from the registry at run time, so
a feature's pages are covered as they are added. A page state that needs clicks to reach goes in `STATES` in
`scripts/a11y.mjs`. Every page wraps its content in `PageFrame`, whose `title` is the page's heading.

Fix a kit gap in MindAttic.Components, not here: file the ticket and list it in `KNOWN_GAPS`.
`npm run a11y -- --seed` adds an unlabelled button to each state, to show the check still fails on one.
