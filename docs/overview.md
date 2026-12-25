# RusNet

Scan the network you administer and get back everything it will tell you: every reachable device,
what each one is, and how they connect - as a standardized JSON map **and** a single self-contained
interactive HTML page you can open anywhere, with light/dark (sun/moon) themes. RusNet is also becoming a homebrew
Wireshark: passive capture and analysis of that network's traffic, in an interface that works by keyboard and
screen reader.

[![Stack](https://img.shields.io/badge/stack-Python%20%2B%20Electron%20%2B%20HTML%2FCSS%2FJS-blue)](#layout)
[![Deps](https://img.shields.io/badge/core-stdlib%20only-brightgreen)](#requirements)
[![UI](https://img.shields.io/badge/UI-MindAttic.Components-6ba3e8)](#the-viewer)
[![Status](https://img.shields.io/badge/status-1.0.0-success)](#status)

RusNet is one suite: the **RusNet app** (Electron) for scanning, live connections and views; the
**Python CLI** that does the scanning (`rusnet scan|report|viewer`); and the **HTML export**, a single
shareable file anyone can open in a browser. One install holds all three.

RusNet pairs a home/office **network inventory**, in the spirit of Fing or Angry IP Scanner, with
**packet capture and analysis**, in the spirit of Wireshark. It is for networks you administer. Discovery is
standard and benign, and capture is passive: RusNet does not log in to, exploit, intercept, spoof, inject into or
evade anything, does not extract credentials, and does not decrypt other people's traffic.

## Scope

The complete product, built or not, is written down in [SPEC.md](SPEC.md): every epic, feature and story, each marked built or with the milestone that delivers it, plus what is never in the product. The current finish line is [RELEASE.md](RELEASE.md).

## What it does

- **Finds every device** on your local subnet(s): an ICMP ping sweep, the ARP neighbour table, and
  the self-advertisements devices broadcast on purpose (SSDP/UPnP and mDNS/Bonjour).
- **Identifies each one** as far as it will reveal: hostname (reverse DNS / NetBIOS / mDNS), MAC
  vendor (IEEE OUI), a coarse OS guess (reply TTL), the common service ports it has open (a light TCP
  connect probe with a short banner), and a device-type guess (router, printer, NAS, camera, phone,
  TV, IoT, PC...).
- **Writes a standardized JSON map** (`network-map.json`, schema in [`docs/SCHEMA.md`](docs/SCHEMA.md)).
- **Writes a self-contained interactive report** (`network-map.htm`) - summary tiles, donut/bar
  charts, a radial network map, collapsible device groups, per-device detail, right-click context
  menus, live search, and a sun/moon light/dark toggle. One file, no server, works offline.

The JSON is the interchange format: **any RusNet viewer loads any RusNet JSON**. Send someone a
`.json` and they can render the whole report themselves.

## Capture and analysis (being built)

The app's Capture page is laid out, but **you can't capture or open packets yet**. On main today are the part that
reads, writes and indexes pcap and pcapng files, and the registries that new features plug into.

The plan is live capture through Npcap, protocol dissectors, Wireshark-style display filters, follow streams and
statistics, then what Wireshark doesn't do: traffic by device and program, alerts on change, and privacy, DNS and
latency reports. [SPEC.md](SPEC.md) (E6) lists every feature and marks what is built.

Capture runs in the app, in a native addon with RusNet's own TypeScript dissectors. Python stays the device scanner.
To add a protocol, pane or report, read [How to add a feature](ARCHITECTURE-CAPTURE.md#how-to-add-a-feature).

## Accessibility

The app is held to WCAG 2.2 AA. F6 moves between panes, the views work by keyboard, and a Motion setting stills the
animation. `npm run a11y` in `app\` checks lint rules, colour contrast and every page with axe-core.

## Install

**Windows:** double-click **`run.bat`** (or run **`run.ps1`** directly), the shared MindAttic run menu:
**1) Release** builds and deploys RusNet to `<Release folder>\RusNet` (R:\Apps\RusNet here; what `/release`
does), **2) Run** starts the deployed `RusNet.Electron.exe`, **3) Quit**; **12** is Release, then Run.

```powershell
.\run.ps1                       # the menu
.\run.ps1 -Redeploy             # Release
.\run.ps1 -Redeploy -RunRelease # Release, then Run
.\run.ps1 -Redeploy -DryRun     # print what would be built and launched
```

Release needs Node.js (npm) and Python 3.9+. Each half rebuilds only when its sources changed: the app
runs `npm ci` when `app\package.json`, the lockfile or `app\kit\` changed and the kit's `npm run release`
when anything in `app\` changed; the Python venv is reinstalled only when `rusnet\` or `pyproject.toml`
changed. The install is one flat folder:

- `<Release folder>\RusNet\RusNet.Electron.exe` — the RusNet app, with Electron's runtime files beside it.
  It asks for administrator rights on launch (capture and the fuller system reads need them).
- `<Release folder>\RusNet\rusnet\` — a copy of the Python package; the app runs `python -m rusnet` from
  the exe's folder.
- `<Release folder>\RusNet\Python\` — a venv with `rusnet` installed (interfaces extra), whose python the
  app prefers, plus `rusnet.bat`, the CLI launcher. A redeploy keeps it.

**macOS / Linux** (Python only — the app's deploy and `run.ps1` are Windows-only): the core is
stdlib-only, so `python -m rusnet ...` runs straight from the checkout; `pip install .[interfaces]` adds
psutil.

## Quick start

```powershell
# No dependencies for the core - just Python 3.9+.
python -m rusnet scan --open                 # scan auto-detected local networks, open the report
python -m rusnet scan -n 192.168.1.0/24      # scan one specific network
python -m rusnet scan --full-ports           # probe the full service-port list
python -m rusnet report network-map.json     # rebuild the HTML from an existing JSON
python -m rusnet viewer --open               # an empty viewer; drop any RusNet JSON onto it
```

Outputs default to `network-map.json` and `network-map.htm` (change with `-o`).

## One suite

| Part | What it does | Run |
|---|---|---|
| **RusNet app** | scanning, live connections and every view (`app\`, the MindAttic Electron kit) | `RusNet.Electron.exe` in the install, or `npm run dev` in `app\` against this checkout |
| **Python CLI** | scans and writes the JSON map and the HTML export | `rusnet.bat ...` in the install's `Python\`, or `python -m rusnet ...` |
| **HTML export** | one shareable `network-map.htm`; drag-drop or Open any RusNet `.json` into it | open it in any browser |

The HTML export keeps a small JS contract for whatever hosts it: `window.rusnet.load(objectOrJsonString)`
renders a report, `setHostOpen(fn)` / `setHostScan(fn)` let a host wire its own file dialog and scanner to
the toolbar buttons (registering `setHostScan` is what reveals the Scan button), and `setScanning(bool)`
toggles the scanning overlay.

## Layout

```
rusnet/
  scanner.py            orchestrates a full scan into a Scan model
  model.py              the data model (-> docs/SCHEMA.md)
  classify.py           device-type / OS heuristics (offline reasoning only)
  report.py             builds the self-contained HTML (inlines CSS/JS, embeds data)
  cli.py / __main__.py  `python -m rusnet ...`
  discovery/            interfaces, ping, arp, dns, ports, ssdp, mdns, oui
  data/oui.csv          bundled MAC-vendor prefixes (drop oui-full.txt for the full IEEE set)
  assets/               the viewer (rusnet-viewer.css/js) + vendored MindAttic.Components
app/                    the RusNet app: Electron on the MindAttic kit (src/main, src/preload, src/renderer)
  src/capture/          the capture engine: frame store, dissection
  src/renderer/features/  one folder per capture feature
  src/renderer/a11y/    keyboard, ARIA and contrast patterns
docs/SCHEMA.md          the report JSON format (v1)
docs/ARCHITECTURE-CAPTURE.md  how capture is built and how to add to it
tests/                  stdlib unittest suite
```

## The viewer's look

The report reuses **MindAttic.Components**: the Dark/Light themes, Button, Tag, Modal, Toolbar, and
the sun/moon `ThemeToggle`. Those sources are vendored under `rusnet/assets/components/` so a report
is fully self-contained. If you change a component upstream, re-copy it there.

## Requirements

- **Core (scan + JSON + HTML report):** Python 3.9+, standard library only.
- **RusNet app (build):** Node.js with npm; `npm ci` in `app\` installs the kit from `app\kit\*.tgz`.
- **Cleaner interface enumeration (optional):** `psutil` - without it, RusNet parses `ipconfig`/`ip`.

## Tests

```powershell
python -m unittest discover -s tests          # Python core
```

## Responsible use

Only scan or capture on networks you administer or have explicit permission to assess. RusNet is built for
visibility, not intrusion: no authentication attempts, exploitation, man-in-the-middle, spoofing, injection,
credential extraction or cracking, evasion, or decryption of others' traffic.

## Status

1.0.0 - working end to end: live scan, JSON map, self-contained report. Capture is being built. One suite since RN-T49: the
RusNet app replaces the retired .NET WebView2 and pywebview viewers.
Versioning: N.0.0, N incrementing by one each release.
