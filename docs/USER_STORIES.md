---
codex: 1
project: RusNet
code: RN
layer: stories
status: living
updated: 2026-10-25
---
<!-- GENERATED from MindAttic.Tickets/data/Tickets.db by `tickets db render`. Do not edit: this file is rewritten from the database; change stories and tickets with the tickets CLI. -->

# RusNet — User Stories
> ✅ done (shipped & tested) · 🟡 partial · ⬜ planned. Every ✅ cites the test.

## Priority backlog
_Nothing recorded yet._

## Tickets
> Permanent log of every change and fix — this repo's ticket system. Rows are append-only: never
> delete or reword one; only move its Status (open → closed / wont-do) and fill in Ref. Status is
> a word, not a glyph, so tickets don't count toward the story index. Keep this section last.

| ID | Date | Type | Status | Summary | Ref |
|---|---|---|---|---|---|
| RN-T1 | 2026-10-25 | docs | closed | Start the permanent ticket log in the ticket database | — |
| RN-T2 | 2026-10-25 | chore | closed | Scaffold RusNet: local-network inventory scanner (Python core, standardized JSON schema v1, self-contained interactive HTML viewer, Python + .NET WebView2 desktop hosts) | — |
| RN-T3 | 2026-10-25 | fix | closed | Fix 4 defects found by /bughunt: mDNS query missing the unicast-response (QU) bit so it returned nothing; OS donut slice/legend filtered every host out (wrong field); network-map leaked internal x/y onto host objects into Copy-as-JSON; dead gw placeholder in the psutil interface path | — |
| RN-T4 | 2026-10-25 | feature | closed | Add a Scan button to the shared viewer toolbar (and empty state) with a scanning overlay, wired through a new window.rusnet.setHostScan hook; the Python app scans in-process and the WPF app shells out to the Python scanner. Strip the WPF native chrome so both desktop apps are the identical web viewer. | — |
| RN-T5 | 2026-10-25 | feature | closed | Add install scripts (install.ps1 + install.sh) that set up a venv and install requirements.txt plus the rusnet CLI; fix requirements.txt which used extra== markers that never install under pip install -r | — |
| RN-T6 | 2026-10-25 | feature | closed | Add install.bat: a double-clickable Windows launcher that lets you choose to install the Python package, build/publish the Windows (.NET WebView2) app, or both; also accepts python\|windows\|both as an argument | — |
| RN-T7 | 2026-10-25 | feature | closed | Replace install.ps1/install.bat/install.sh with a single deploy.ps1/deploy.bat that auto-installs prerequisites via winget and deploys both desktop apps to C:\Apps\RusNet (Windows, Python, vendored rusnet source for the Scan button), cleaning stale output before each republish | deploy.ps1 -Force -Launch run |
| RN-T8 | 2026-10-25 | feature | closed | Default scan output and both desktop apps' Open dialogs to the user's real Downloads folder, resolved via SHGetKnownFolderPath (with registry fallback) instead of a naive USERPROFILE join so a relocated/OneDrive-redirected Downloads folder still resolves correctly | rusnet.paths.get_downloads_dir() |
| RN-T9 | 2026-10-25 | chore | closed | Bump RusNet version to 1.0.0 and adopt N.0.0 versioning going forward | docs/SCHEMA.md, pyproject.toml, rusnet/__init__.py, rusnet/model.py |
| RN-T10 | 2026-11-02 | docs | closed | Adopt MindAttic.Agency docs-site pipeline, publish README to GitHub Pages (HOUSE-LAW-14) | — |
| RN-T11 | 2026-11-02 | fix | closed | Bughunt sweep, two passes: find and fix real bugs across tracked source (user request 2026-11-02) | — |
| RN-T12 | 2026-11-02 | fix | closed | Fix the open items the 2026-11-02 bughunt left for decision (SMB host without ping/OS guess classified as Windows/file share, not NAS) | — |
| RN-T13 | 2026-11-10 | chore | closed | Crash recovery: commit the command-catalog sync (.agent/commands/*.md) and regenerated docs/USER_STORIES.md left uncommitted by the session crash | — |
| RN-T14 | 2026-11-10 | chore | closed | Crash recovery: commit the command-catalog sync (.agent/commands/*.md) and regenerated docs/USER_STORIES.md left uncommitted by the session crash | — |
| RN-T15 | 2026-11-10 | chore | closed | Crash recovery / fleet sync: commit the regenerated docs/USER_STORIES.md left uncommitted after other tickets closed elsewhere | — |
| RN-T16 | 2026-11-10 | chore | closed | Adopt the shared docs-site pipeline: turn on GitHub Pages | — |
| RN-T17 | 2026-11-17 | docs | closed | Update USER_STORIES.md | — |
| RN-T18 | 2026-11-24 | fix | wont-do | Hunt the whole repo for real bugs with no time limit and fix every confirmed one | portfolio reset: generic bughunt sweep |
| RN-T19 | 2026-11-25 | feature | wont-do | Replace RusNet run.ps1 (337 lines, deploys to C:\Apps\RusNet) with a wrapper over deploy-lib.ps1 whose override block covers the nested WPF viewer and the Python side; Redeploy fills R:\MindAttic\Apps\RusNet\{Debug,Release}, plus a generated run.bat. Outcome: Run Debug and Run Release each start the viewer with its Python side | duplicate of MAT-T293 (double-run filing by the planner, 2026-11-25) |
| RN-T20 | 2026-11-25 | feature | open | Replace RusNet run.ps1 (337 lines, deploys to C:\Apps\RusNet) with a wrapper over deploy-lib.ps1 whose override block covers the nested WPF viewer and the Python side; Redeploy fills R:\MindAttic\Apps\RusNet\{Debug,Release}, plus a generated run.bat. Outcome: Run Debug and Run Release each start the viewer with its Python side | — |
| RN-T21 | 2026-11-25 | chore | open | Delete the old C:\Apps\RusNet deploy now that R:\MindAttic\Apps\RusNet runs. Outcome: the folder is gone | — |
| RN-T22 | 2026-11-27 | feature | open | RusNet on the shared run menu on R:; the C: copy removed | — |
| RN-T23 | 2026-11-27 | feature | open | run.ps1 wraps deploy-lib.ps1 and deploys to R:\MindAttic\Apps\RusNet | — |
| RN-T24 | 2026-11-27 | feature | open | No C: copy of RusNet is left on the machine | — |
| RN-T25 | 2026-11-27 | feature | wont-do | MS-79 check #1 (exists) fails: Release deploy on R: | portfolio reset: covered by the milestone's own tasks; the check passes when they are done (steward does not re-propose a declined check ticket) |
| RN-T26 | 2026-11-29 | feature | closed | Replace the README-rendered GitHub Page with a marketing brochure (.github/brochure.json, shared Agency generator, MAT-T356) | e432bd8 |
| RN-T27 | 2026-11-29 | chore | closed | README.md becomes the standard short pointer to the repo's MindAttic docs wiki page; its full content moves to docs/overview.md, the wiki front page (MAT-T355) | — |
| RN-T28 | 2026-11-30 | feature | closed | Benign local discovery of every reachable device and what it is | built |
| RN-T29 | 2026-11-30 | feature | closed | Ping, ARP, SSDP, mDNS, ports, OUI, offline classification | built |
| RN-T30 | 2026-11-30 | feature | closed | A standard JSON map and a self-contained HTML report, viewed anywhere | built |
| RN-T31 | 2026-11-30 | feature | closed | Offline HTML report, pywebview and WPF viewers with Scan | built |
| RN-T32 | 2026-11-30 | feature | closed | Every scan writes network-map.json (schema v1) and one offline network-map.htm with the viewer and data inlined | built: rusnet/report.py, docs/SCHEMA.md, BIBLE RN-LAW-4 |
| RN-T33 | 2026-11-30 | feature | closed | One deploy script and N.0.0 versions | built |
| RN-T34 | 2026-11-30 | feature | closed | deploy.ps1 installs prerequisites; 1.0.0 | built |
| RN-T35 | 2026-12-01 | chore | closed | Built membrane (R13, R17): rusnet/cli.py and __main__.py join E1 (scan) and E2 (reports, viewer); tests/test_rusnet.py tests both | 414620d (rusnet/cli.py, rusnet/__main__.py, tests/test_rusnet.py) |
| RN-T36 | 2026-12-01 | chore | closed | Abstract and rebuild schema v1 reading: move cli._load_scan into model.py as Scan.from_dict, so the schema is read and written in one file | 6e1b46a |
| RN-T37 | 2026-12-01 | chore | closed | Abstract and rebuild the report head: drop the Google Fonts links (RN-LAW-4, nothing fetched at view time) and regenerate viewer.htm | 8c1cefa |
| RN-T38 | 2026-12-01 | feature | open | Membrane of RN-T22: the R: deploy (RN-T23) and the C: removal (RN-T24) meet at the viewer's path to its Python side; prove Scan from Run Release on R: with C: gone | — |
