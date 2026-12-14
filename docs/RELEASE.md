---
layer: release
status: living
---
# RusNet — Release charter

> The one finish line this repo is working toward. Every open ticket in this repo sits under one of the epics
> below, and every epic is part of the milestone. Work that does not fit is out of scope until this milestone is
> reached (owner, 2026-11-27, MAT-T319).

## 1. What this is
A local-network inventory scanner (Python, stdlib core) that maps the network you administer to a standard JSON
file (schema v1) and a self-contained interactive HTML report. One suite: the RusNet app (Electron, `app\`) for
scanning, live connections and views, the Python CLI that scans, and the HTML report as a shareable export.

## 2. The milestone: RusNet 1.0, on R: {#milestone}
- **Milestone:** MS-79, "RusNet 1.0 on the shared run menu, deployed only from R:"
- **Published means:** internal tool on `<Release folder>\RusNet\` (one flat Release deploy) via `run.ps1`; the Python
  core also runs straight from the checkout.
- **The natural stopping point:** 1.0 already scans, classifies and reports. What is left is moving its custom
  337-line `run.ps1` (already deploying to the Release folder, MAT-T550) onto the shared run menu, and removing the old C: copy. Then it is done.

## 3. Done when (acceptance checks)
1. exists — `<Release folder>\RusNet\` holds `RusNet.Electron.exe`, `rusnet\` and `Python\` (venv, `rusnet.bat`),
   and `C:\Apps\RusNet` does not exist.
2. signoff — the owner opens Run Release (`RusNet.Electron.exe`), scans, and the network renders.

## 4. Epics, in priority order
| Priority | Epic (ticket) | What it delivers | Features |
|---|---|---|---|
| 1000 | RN-T46 One RusNet suite | One app, one install, one repo: scanning and every view in the RusNet app | RN-T47 Flow app moves into RusNet, RN-T48 Inventory page, RN-T49 One RusNet install, RN-T50 RusNet.Flow retired, RN-T51 Live capture, RN-T52 Edge and device interaction, RN-T53 Visual polish |
| 900 | RN-T22 R: cutover | Shared run menu on R:; C: copy removed | RN-T23 Shared run menu on R: (990), RN-T24 Remove the C: deploy (980) |

## 5. Out of scope (not before this milestone)
- New discovery methods, schema v2, scheduled/diff scans, a macOS/Linux installer.
- Generic sweeps: exhaustive bughunts.

## 6. Current verified state
- 1.0.0 (2da6032, RN-T9): scan, JSON + HTML report, both desktop viewers with Scan (3a3c7f6, RN-T4).
- Bughunt parser fixes (ec6062c, RN-T11); SMB host classification (0da6305, RN-T12).
- One install (RN-T49): `run.ps1` builds the RusNet app (`app\`, the kit's `npm run release`) and deploys it flat into
  `<Release folder>\RusNet\` beside `rusnet\` and `Python\`; the .NET WebView2 viewer (`dotnet\`) and the pywebview
  viewer (`rusnet/desktop.py`, `rusnet-desktop.bat`) are retired.

## 7. Decision record
- 2026-11-27 — charter drafted from README/AGENTS/code/tickets; Legion vote: Approve, unanimous among voters that answered (plurality quorum reached), no dissent (6 of 9 voters answered).
- Triage: 3 open → done 0, duplicate 0, wont-do 1, kept 2 (RN-T20, RN-T21), new 0.
- 2026-11-30 — MAT-T360 consolidation (MAT-T394): 5 open → done 0, superseded 0, wont-do 0, kept 5. Spec: built 8, active 2, next milestones 0 — MS-79 is the finished product. Permanent rejections moved to docs/SPEC.md §2.2.
