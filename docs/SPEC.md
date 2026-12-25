---
layer: spec
status: living
---
# RusNet — Product specification

> The complete product, written down before it is built (owner, 2026-11-30, MAT-T360). Every epic, feature and
> story the finished product will have is listed here, built or not. The ticket tree mirrors this file one to one:
> every ID below is a ticket. Nothing gets built unless it is here, and anything taken out of here is closed wont-do
> in the tree. `docs/RELEASE.md` says which part of this the current milestone delivers.

## 1. Product definition
In `docs/ECOSYSTEM.md` RusNet is a **product** (an app): it uses the platform for UI and shipping and owns none of those concerns.

RusNet scans the network you administer and gives you every reachable device, what it is and how it connects, as a
standard JSON map (schema v1) and one self-contained interactive HTML report. It also captures that network's traffic
passively and analyses it the way Wireshark does, and further (E6, being built). It is one suite: the **RusNet app**
(`app\`, Electron on the MindAttic kit; `RusNet.Electron.exe`) for scanning, live connections, capture and every view, the
**Python CLI** (`rusnet scan|report|viewer`, stdlib-only core) that does the scanning, and the **HTML export**, a
single shareable file that opens in any browser. One install, `<Release folder>\RusNet\`, holds all three.

## 2. Scope boundary
### 2.1 In the product
- Benign discovery: ping sweep, ARP table, SSDP and mDNS advertisements, common ports, OUI vendors.
- Offline classification (hostname, vendor, OS guess, device type).
- The JSON map, the offline HTML report (a shareable export) and the RusNet app with scanning, live connections and views.
- Passive capture on networks you administer, by the app's own native engine: live and from pcap and pcapng files, with
  dissection, filters, streams, statistics and expert info.
- Analysis and monitoring of that traffic: devices, bandwidth, alerts on change, privacy, DNS and latency.
- A WCAG 2.2 AA interface for all of it.

### 2.2 Never in the product
- Anything offensive: logging in, exploiting, man-in-the-middle, spoofing, injection, credential extraction or cracking,
  evasion, or decrypting others' traffic (BIBLE §3, RN-LAW-1).
- Scanning or capturing on networks the user does not administer or is not authorised to assess.
- Capture in Python, or through Wireshark, tshark or scapy.
- Scheduled or diff scans, schema v2, macOS or Linux installers (RELEASE §5).

## 3. Users and roles
- **The owner** (or any network admin) scans their own network and reads the report, and captures its traffic
  to find out what is talking, to whom and why. They may work by keyboard or screen reader alone.

## 4. Requirements

### E1. Scan and identify — RN-T28 — built
#### F1.1 Discovery and classification — RN-T29 — built
- **S1.1.1 Scan to a standard map** — RN-T2 — built
- **S1.1.2 Discovery that answers** — RN-T3 — built
- **S1.1.3 SMB hosts classified** — RN-T12 — built
  Evidence: 0da6305.
- **S1.0.1 CLI joins scan and report** (membrane, built) — RN-T35 — built
  The `rusnet` CLI and `python -m rusnet` drive E1 and hand its Scan to E2; the test suite covers both. Joins E1 and E2
  (R17). Evidence: 414620d.

### E2. Reports and viewers — RN-T30 — built
#### F2.1 Report and viewers — RN-T31 — built
- **S2.1.1 Self-contained report** — RN-T32 — built
  As the owner, I want one report file that works offline, so that I can keep or share a scan.
  Acceptance: Given a scan, when it finishes, then `network-map.json` (schema v1) and one `network-map.htm` with the
  viewer and data inlined are written. Evidence: `rusnet/report.py`, `docs/SCHEMA.md`.
- **S2.1.2 Scan from the viewer** — RN-T4 — built
  The pywebview and .NET WebView2 hosts that carried the Scan button were retired by RN-T49; the RusNet app scans now.
- **S2.1.3 Reports default to Downloads** — RN-T8 — built
- **S2.1.4 Schema v1 read in one place** (debt) — RN-T36 — built
  Acceptance: Given an existing `network-map.json`, when `rusnet report` runs, then the same `.htm` is written, schema v1 is
  parsed only in `model.py` (`Scan.from_dict`), and `cli.py` holds no schema field names. Evidence: `Scan.from_dict` with
  `Host`/`Interface`/`Port.from_dict` in `rusnet/model.py`; a report from one JSON was byte-identical before and after.
- **S2.1.5 Report fetches nothing** (debt) — RN-T37 — built
  Acceptance: Given a written report, when opened offline and online, then it renders the same and requests nothing outside
  the file (RN-LAW-4); `viewer.htm` regenerated. Evidence: the Google Fonts links are gone from `_TEMPLATE`; a measured
  render (headless Edge, R15) of a report and of `viewer.htm` made one request each (the file itself), no console errors,
  and identical screenshots online and offline; the font stack falls back to an installed Outfit, else system-ui.

### E3. Install and versioning — RN-T33 — built
#### F3.1 Deploy script and 1.0.0 — RN-T34 — built
- **S3.1.1 One deploy script** — RN-T7 — built
- **S3.1.2 Version 1.0.0** — RN-T9 — built
  Evidence: 2da6032.

### E4. R: cutover — RN-T22 — MS-79
#### F4.1 Shared run menu on R: — RN-T23 — MS-79
- **run.ps1 over deploy-lib.ps1** — RN-T20 — MS-79
  As the owner, I want RusNet on the shared run menu, so that it installs like every other MindAttic app.
  Acceptance: Given Redeploy, when it runs, then `<Release folder>\RusNet\` holds the app and its
  Python side, and Run Release starts the app.
#### F4.2 No C: copy left — RN-T24 — MS-79
- **Delete the old deploy** — RN-T21 — MS-79
  Acceptance: `C:\Apps\RusNet` does not exist, and Scan in Run Release renders a report.

### E5. One RusNet suite — RN-T46 — MS-79
In the tree this epic sits under E6 (RN-T57).
#### F5.1 One RusNet install — RN-T49 — built
  As the owner, I want one RusNet install, so that the app, the scanner and the CLI deploy and run together.
  Acceptance: Given Redeploy, when it runs, then `<Release folder>\RusNet\` holds `RusNet.Electron.exe` and Electron's
  runtime beside it, `rusnet\` and `Python\` (venv and `rusnet.bat`); Run Release starts `RusNet.Electron.exe`; no
  `Windows\RusNet.Viewer.exe` or `Python\rusnet-desktop.bat` is left; `dotnet\` and `rusnet/desktop.py` are gone.

### E6. Capture and analysis — RN-T57 — MS-79
RusNet does what Wireshark does on networks you administer (live capture, dissection, capture and display filters,
follow streams, statistics, pcap and pcapng files, expert info, coloring rules) and goes further on devices,
bandwidth, change, privacy, DNS and latency, in a WCAG 2.2 AA interface. Design: `docs/ARCHITECTURE-CAPTURE.md`. A
task is marked built when its ticket closes. The Capture page so far shows its column headers and no packets.

#### F6.1 Capture foundation — RN-T60 — MS-79
The capture engine (native cap/Npcap addon, TypeScript dissectors in a worker), plug-in registries and WCAG 2.2 AA
base every RN-T57 feature builds on. Acceptance: docs/ARCHITECTURE-CAPTURE.md exists, a pcapng opens through the
frame store and npm run a11y passes.
- **S6.1.1 Capture architecture** — RN-T61 — MS-79
  One documented design plus the scaffolding that lets many agents add capture features in their own files.
  Acceptance: the doc and auto-discovering registries are in place.
  Tasks: Capture architecture decision (RN-T62), Charter rewrite for capture (RN-T63), Auto-discovery registries
  scaffold (RN-T64, built), Native capture addon and worker (RN-T65), Frame store and file reading (RN-T66, built).
- **S6.1.2 WCAG 2.2 AA foundation** — RN-T67 — MS-79
  Shared accessibility layer and its automated check, used by every capture UI. Acceptance: keyboard-only and
  screen-reader use of the Capture page works and npm run a11y passes.
  Tasks: WCAG foundation layer (RN-T68, built), Accessibility check script (RN-T69).

#### F6.2 Live capture and files — RN-T70 — MS-79
Capture live from any interface with capture filters and ring buffers, and open, save and export pcap/pcapng like
Wireshark. Acceptance: a filtered live capture saves as pcapng and reopens identical.
- **S6.2.1 Live capture** — RN-T71 — MS-79
  Capture from this machine's interfaces through Npcap. Acceptance: pick an interface, set a BPF filter, start and
  stop by keyboard.
  Tasks: Interface picker and options (RN-T72), Capture filters (BPF) (RN-T73), Ring buffers and autostop (RN-T74).
- **S6.2.2 Capture files** — RN-T75 — MS-79
  Open, save and export capture files. Acceptance: pcap, pcapng and gzip'd files open and save round-trip.
  Tasks: Open capture files (RN-T76), Save and export packets (RN-T77), Export packet dissections (RN-T78), Export
  HTTP objects (RN-T79).

#### F6.3 Packet panes — RN-T80 — MS-79
Wireshark's packet list, details tree and bytes panes, keyboard and screen-reader complete. Acceptance: a capture
can be fully read with NVDA and no mouse.
- **S6.3.1 Three panes** — RN-T81 — MS-79
  Packet list, details tree and bytes pane linked by the selection bus. Acceptance: selecting in any pane follows in
  the other two.
  Tasks: Virtualized packet list (RN-T82), Packet details tree (RN-T83), Packet bytes pane (RN-T84), Custom packet
  columns (RN-T85).
- **S6.3.2 Navigating and marking packets** — RN-T86 — MS-79
  Time formats, references, marks, ignores, comments, go-to and find. Acceptance: each works from menu and shortcut.
  Tasks: Time formats and references (RN-T87), Mark, ignore, comment packets (RN-T88), Go to and find packet
  (RN-T89).

#### F6.4 Display filters — RN-T90 — MS-79
Wireshark's display filter language with autocomplete and live validation. Acceptance: the Wireshark display-filter
reference examples parse and filter correctly.
- **S6.4.1 Filter language** — RN-T91 — MS-79
  Parser and evaluator over the frame store. Acceptance: core and advanced syntax evaluate correctly at speed.
  Tasks: Display filter engine core (RN-T92), Display filter advanced syntax (RN-T93).
- **S6.4.2 Filter toolbar** — RN-T94 — MS-79
  The filter bar and filter-from-selection actions. Acceptance: a filter can be built and applied without typing a
  field name.
  Tasks: Filter bar with autocomplete (RN-T95), Filter from selection (RN-T96).

#### F6.5 Protocol dissectors — RN-T97 — MS-79
Rich dissectors, one TypeScript module per protocol in app/src/capture/dissectors/, auto-discovered. Acceptance:
each sample capture decodes to full field trees with byte ranges.
- **S6.5.1 Link and network layers** — RN-T98 — MS-79
  Ethernet, VLAN, ARP, IP, ICMP, LLDP/CDP and Wi-Fi. Acceptance: samples decode with correct byte ranges.
  Tasks: Ethernet, VLAN and ARP (RN-T99), IPv4, IPv6 and ICMP (RN-T100), LLDP and CDP (RN-T101), Wi-Fi radiotap and
  802.11 (RN-T102).
- **S6.5.2 Transport layer** — RN-T103 — MS-79
  TCP and UDP with sequence analysis and reassembly. Acceptance: tcp.analysis.* matches Wireshark on a lossy sample.
  Tasks: TCP and UDP headers (RN-T104), TCP sequence analysis (RN-T105), TCP stream reassembly (RN-T106).
- **S6.5.3 Application protocols** — RN-T107 — MS-79
  DNS, DHCP, NTP, SSDP, NetBIOS, HTTP/1.1, HTTP/2, TLS, QUIC, SMB, SNMP. Acceptance: each sample decodes and its key
  fields filter.
  Tasks: DNS, mDNS and LLMNR (RN-T108), DHCP, DHCPv6 and NTP (RN-T109), SSDP and NetBIOS (RN-T110), HTTP/1.1
  dissector (RN-T111), HTTP/2 frames and headers (RN-T112), TLS handshake metadata (RN-T113), QUIC Initial
  (RN-T114), SMB and SMB2 headers (RN-T115), SNMP dissector (RN-T116).

#### F6.6 Analysis tools — RN-T117 — MS-79
Follow streams, coloring rules, expert info, name resolution, offline GeoIP and profiles. Acceptance: each works as
Wireshark's does, by keyboard.
- **S6.6.1 Follow streams** — RN-T118 — MS-79
  Follow TCP, UDP and HTTP streams. Acceptance: a conversation reads in one dialog.
  Tasks: Follow TCP stream (RN-T119), Follow UDP and HTTP stream (RN-T120).
- **S6.6.2 Coloring and expert info** — RN-T121 — MS-79
  Coloring rules and the expert info system. Acceptance: Wireshark colorfilters import and expert items list.
  Tasks: Coloring rules (RN-T122), Expert info (RN-T123).
- **S6.6.3 Names and places** — RN-T124 — MS-79
  Name resolution and offline GeoIP. Acceptance: addresses read as names and places.
  Tasks: Name resolution (RN-T125), Offline GeoIP (RN-T126).
- **S6.6.4 Configuration profiles** — RN-T127 — MS-79
  Configuration profiles. Acceptance: switching profile swaps the whole setup.
  Tasks: Profiles for columns and coloring (RN-T128).

#### F6.7 Statistics windows and graphs — RN-T129 — MS-79
Conversations, endpoints, protocol hierarchy, I/O graphs, flow graph and TCP stream graphs, each with a table
alternative. Acceptance: numbers match a filter count on samples.
- **S6.7.1 Statistics tables** — RN-T130 — MS-79
  Conversation tracking and its tables. Acceptance: totals reconcile with the capture.
  Tasks: Conversation tracker (RN-T131), Conversations window (RN-T132), Endpoints window (RN-T133), Protocol
  hierarchy (RN-T134), Capture properties and counters (RN-T135).
- **S6.7.2 Statistics graphs** — RN-T136 — MS-79
  I/O, flow and TCP stream graphs. Acceptance: each graph has a keyboard-readable data table.
  Tasks: I/O graphs (RN-T137), Flow graph (RN-T138), TCP stream graphs (RN-T139).

#### F6.8 Know your devices — RN-T140 — MS-79
Every packet tied to a device and a process, from RusNet scans and passive identity. Acceptance: traffic reads as
process and device names, not just addresses.
- **S6.8.1 Flows to processes** — RN-T141 — MS-79
  Local flows attributed to the processes that own them. Acceptance: the Process column fills during live capture.
  Tasks: Process-attributed flows (RN-T142), Process tree for flows (RN-T143), Executable publisher details
  (RN-T144).
- **S6.8.2 Device identity** — RN-T145 — MS-79
  Addresses become known, typed, nicknamed devices. Acceptance: a device reads by its name everywhere.
  Tasks: Scan identity overlay (RN-T146), Live device roster (RN-T147), Passive device fingerprinting (RN-T148),
  Private MAC detection (RN-T149), Device nicknames and tags (RN-T150), Device activity timeline (RN-T151), Scan and
  traffic reconciliation (RN-T152).

#### F6.9 Where bandwidth goes — RN-T153 — MS-79
Bandwidth by device, app, service and category, live and over time. Acceptance: the top consumer of any period is
one glance away.
- **S6.9.1 Live usage** — RN-T154 — MS-79
  Who and what is using the link right now. Acceptance: a download shows up by device, app and service within
  seconds.
  Tasks: Top talkers by device (RN-T155), Bandwidth by application (RN-T156), Bandwidth by service (RN-T157),
  Traffic categories (RN-T158), Idle-time traffic report (RN-T159), Status bar throughput meter (RN-T160).
- **S6.9.2 Usage over time** — RN-T161 — MS-79
  Ledgers, caps, quotas and surges. Acceptance: monthly use and forecast show without a capture running.
  Tasks: Data cap tracker (RN-T162), Per-device usage quotas (RN-T163), Usage heatmap (RN-T164), Upload surge
  detector (RN-T165).

#### F6.10 Watch for change — RN-T166 — MS-79
Alerts, baselines and hazard detectors for your own network, detection only. Acceptance: new devices, odd behaviour
and LAN hazards raise alerts in one center.
- **S6.10.1 Alerts and baselines** — RN-T167 — MS-79
  One alert center and learned baselines. Acceptance: deviations and newcomers alert once with a reason.
  Tasks: Alert center (RN-T168), Traffic baseline learner (RN-T169), Baseline deviation alerts (RN-T170), New device
  alert (RN-T171), New destination alert (RN-T172).
- **S6.10.2 Network hazard detectors** — RN-T173 — MS-79
  Detectors for ARP conflicts, rogue DHCP, beaconing, probes and storms. Acceptance: each sample hazard alerts.
  Tasks: ARP and IP conflict watch (RN-T174), Rogue DHCP detector (RN-T175), Beaconing detector (RN-T176), Port
  probe detector (RN-T177), Storm and loop detector (RN-T178).

#### F6.11 Privacy and posture reports — RN-T179 — MS-79
Warning reports on cleartext, phone-home, trackers, weak TLS, certificates and exposure; no secret is ever
extracted. Acceptance: each report lists its findings with the evidence packets.
- **S6.11.1 Privacy reports** — RN-T180 — MS-79
  What leaks and who calls home. Acceptance: cleartext, phone-home, tracker and DNS privacy findings list per
  device.
  Tasks: Cleartext login warnings (RN-T181), Unencrypted traffic share (RN-T182), IoT phone-home report (RN-T183),
  Tracker and telemetry report (RN-T184), DNS privacy report (RN-T185).
- **S6.11.2 Encryption and exposure** — RN-T186 — MS-79
  TLS strength, certificates and what is open to the internet. Acceptance: weak TLS, expiring certs and inbound
  exposure list.
  Tasks: Weak TLS report (RN-T187), Certificate expiry watcher (RN-T188), Self-signed LAN services (RN-T189), UPnP
  port mapping audit (RN-T190), Inbound exposure report (RN-T191).

#### F6.12 DNS and naming insight — RN-T192 — MS-79
DNS as a first-class view: passive DNS map, timelines, resolver health and naming reports. Acceptance: every flow
can be explained by the name that started it.
- **S6.12.1 DNS views** — RN-T193 — MS-79
  Passive DNS, timelines, latency, domain tree and CNAME chains. Acceptance: a name's whole story is visible.
  Tasks: Passive DNS map (RN-T194), DNS query timeline (RN-T195), Resolver latency (RN-T196), Domain tree browser
  (RN-T197), CNAME chain and CDN view (RN-T198).
- **S6.12.2 Naming reports** — RN-T199 — MS-79
  Service directory, exports and DNS problem reports. Acceptance: each report fills from a sample.
  Tasks: Service directory (RN-T200), Learned names export (RN-T201), Failed lookup report (RN-T202), Chatty DNS
  clients (RN-T203), Resolver disagreement (RN-T204).

#### F6.13 Latency and performance — RN-T205 — MS-79
Latency heatmaps, connection health, media quality, waterfalls and Wi-Fi signal. Acceptance: a slow connection's
cause is named in words.
- **S6.13.1 Latency views** — RN-T206 — MS-79
  Heatmaps, monitors, bufferbloat, leaderboards and signal. Acceptance: latency per host, device and time is
  visible.
  Tasks: Latency heatmap (RN-T207), Gateway and ISP monitor (RN-T208), Bufferbloat detector (RN-T209), Device
  latency leaderboard (RN-T210).

## 5. Non-functional requirements
- Python 3.9+, stdlib core; psutil optional (RN-LAW-3).
- Passive capture and benign discovery only (RN-LAW-1).
- The app meets WCAG 2.2 AA; `npm run a11y` passes (RN-LAW-6).
- Capture sustains 100k packets/s to disk without blocking the UI (RN-T62).
- Reports are self-contained, nothing fetched at view time (RN-LAW-4).
- `docs/SCHEMA.md` and `rusnet/model.py` change together (RN-LAW-2).

## 6. Interfaces and dependencies
Platform concerns it uses (`docs/ECOSYSTEM.md`): UI controls — **MindAttic.Components** (vendored viewer components); shipping — the shared run menu (`run.ps1` over `deploy-lib.ps1`, to R:).
- **MindAttic.Components** (vendored viewer components), the shared run menu (`deploy-lib.ps1`).
- **Npcap** (installed separately) and the `cap` Node addon, for live capture (RN-T65).
- No MindAttic repo consumes RusNet.

## 7. Release sequence
1. **MS-79 — RusNet 1.0 on the shared run menu, deployed only from R:** (active, `docs/RELEASE.md`): E4, E5 and
   E6. The finished product. The charter puts E5 and E6 here; in the ticket database MS-79 still holds only E4's
   tickets, so `tickets spec check` reports the others as not on it until the owner adds them.

## 8. Change log
| Date | Change to scope | Ticket |
|---|---|---|
| 2026-11-30 | Specification written from BIBLE, RELEASE, the code and the ticket history; MS-79 confirmed as the finished product | MAT-T394 |
| 2026-11-30 | MAT-T462 single-source pass: 1 renamed, 0 buckets, 0 requires added, 2 cross-repo tasks re-seated (RN-T20 from MAT-T293, RN-T21 from MAT-T261, related links kept) | MAT-T465 |
| 2026-12-01 | Build-up plan phase (comb): built membrane S1.0.1 (RN-T35) recorded under E1; debt S2.1.4 (RN-T36) and S2.1.5 (RN-T37) filed under F2.1 without reopening it (R13) | RN-T36 |
| 2026-12-01 | Build: debt S2.1.4 built, schema v1 read only in `model.py` (`Scan.from_dict`); `cli._load_scan` only opens the file | RN-T36 |
| 2026-12-01 | Build: debt S2.1.5 built, report head fetches nothing (Google Fonts links dropped, system font stack kept), `viewer.htm` regenerated | RN-T37 |
| 2026-12-14 | One suite: the RusNet app (Electron) is the one UI; the .NET WebView2 and pywebview viewers retired; run.ps1 deploys the app with the Python side | RN-T49 |
| 2026-12-25 | Capture and analysis join the product (owner, 2026-12-14): E6 added with its 13 features; monitoring, alerts and new discovery methods leave the never list; the offensive exclusions are spelled out; WCAG 2.2 AA required | RN-T63 |
