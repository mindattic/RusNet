---
layer: release
status: living
---
# RusNet — Release charter

> The one finish line this repo is working toward. Every open ticket in this repo sits under one of the epics
> below, and every epic is part of the milestone. Work that does not fit is out of scope until this milestone is
> reached (owner, 2026-11-27, MAT-T319).

## 1. What this is
A tool for seeing the network you administer: a scanner (Python, stdlib core) that maps its devices to a standard JSON
file (schema v1) and a self-contained interactive HTML report, and passive capture and analysis of its traffic in the
app (RN-T57, being built). One suite: the RusNet app (Electron, `app\`) for
scanning, live connections, capture and views, the Python CLI that scans, and the HTML report as a shareable export.

## 2. The milestone: RusNet 1.0, on R: {#milestone}
- **Milestone:** MS-79, "RusNet 1.0 on the shared run menu, deployed only from R:"
- **Published means:** internal tool on `<Release folder>\RusNet\` (one flat Release deploy) via `run.ps1`; the Python
  core also runs straight from the checkout.
- **The natural stopping point:** 1.0 already scans, classifies and reports. What is left is moving its custom
  337-line `run.ps1` (already deploying to the Release folder, MAT-T550) onto the shared run menu, and removing the old C: copy, then finishing the one suite (RN-T46) and capture and analysis (RN-T57).

## 3. Done when (acceptance checks)
1. exists — `<Release folder>\RusNet\` holds `RusNet.Electron.exe`, `rusnet\` and `Python\` (venv, `rusnet.bat`),
   and `C:\Apps\RusNet` does not exist.
2. signoff — the owner opens Run Release (`RusNet.Electron.exe`), scans, and the network renders.

## 4. Epics, in priority order
| Priority | Epic (ticket) | What it delivers | Features |
|---|---|---|---|
| 1000 | RN-T46 One RusNet suite | One app, one install, one repo: scanning and every view in the RusNet app | RN-T47 Flow app moves into RusNet, RN-T48 Inventory page, RN-T49 One RusNet install, RN-T50 RusNet.Flow retired, RN-T51 Live capture, RN-T52 Edge and device interaction, RN-T53 Visual polish |
| 1000 | RN-T57 RusNet is a homebrew Wireshark | Passive capture and analysis of networks you administer, in a WCAG 2.2 AA interface (RN-T46 sits under it in the tree) | RN-T60 Capture foundation, RN-T70 Live capture and files, RN-T80 Packet panes, RN-T90 Display filters, RN-T97 Protocol dissectors, RN-T117 Analysis tools, RN-T129 Statistics windows and graphs, RN-T140 Know your devices, RN-T153 Where bandwidth goes, RN-T166 Watch for change, RN-T179 Privacy and posture reports, RN-T192 DNS and naming insight, RN-T205 Latency and performance |
| 900 | RN-T22 R: cutover | Shared run menu on R:; C: copy removed | RN-T23 Shared run menu on R: (990), RN-T24 Remove the C: deploy (980) |

## 5. Out of scope (not before this milestone)
- Anything offensive, and any network you do not administer (BIBLE §3, RN-LAW-1). This one is permanent.
- Schema v2, scheduled/diff scans, a macOS/Linux installer.
- Generic sweeps: exhaustive bughunts.

## 6. Current verified state
- 1.0.0 (2da6032, RN-T9): scan, JSON + HTML report, both desktop viewers with Scan (3a3c7f6, RN-T4).
- Bughunt parser fixes (ec6062c, RN-T11); SMB host classification (0da6305, RN-T12).
- One install (RN-T49): `run.ps1` builds the RusNet app (`app\`, the kit's `npm run release`) and deploys it flat into
  `<Release folder>\RusNet\` beside `rusnet\` and `Python\`; the .NET WebView2 viewer (`dotnet\`) and the pywebview
  viewer (`rusnet/desktop.py`, `rusnet-desktop.bat`) are retired.
- Capture, on main but not usable yet: the pcap/pcapng frame store (1326b74, RN-T66), the feature registries and the
  Capture page's shell (c762027, RN-T64). No packet is captured or shown until RN-T65 and the features after it.
- Accessibility: keyboard and ARIA patterns on Network and Inventory (5e9b6a6, RN-T68), `npm run a11y` (2d571fc, RN-T69).

## 7. Decision record
- 2026-11-27 — charter drafted from README/AGENTS/code/tickets; Legion vote: Approve, unanimous among voters that answered (plurality quorum reached), no dissent (6 of 9 voters answered).
- Triage: 3 open → done 0, duplicate 0, wont-do 1, kept 2 (RN-T20, RN-T21), new 0.
- 2026-11-30 — MAT-T360 consolidation (MAT-T394): 5 open → done 0, superseded 0, wont-do 0, kept 5. Spec: built 8, active 2, next milestones 0 — MS-79 is the finished product. Permanent rejections moved to docs/SPEC.md §2.2.
- 2026-12-14 — the owner: "RusNet is supposed to be a homebrew version of Wireshark; it needs to do everything Wireshark
  can do and more ... in a WCAG interface." RN-T57 joins the charter, which reverses its limits on monitoring and on new
  discovery methods. Engine (Legion, 8 of 8): the native `cap` addon and TypeScript dissectors, not scapy, tshark or .NET.
  Written into the docs 2026-12-25 (RN-T63).
