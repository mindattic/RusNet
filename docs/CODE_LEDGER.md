# Code ledger: RusNet

Every tracked source file and the ticket in this repo's tree that accounts for it (MAT-T484; method:
`mindattic-agent-standard/docs/build-up.md`). Regenerate with
`tickets ledger RusNet`. Rows marked `assigned`
are written by agents and kept on regeneration; a folder row (ending in `/`) covers every file under it.

**Accounted: 39 of 39 files (100%).** Unseated: 0. Unaccounted: 0.

## Assigned

| Path | Ticket | How | Note |
|---|---|---|---|
| `dotnet/RusNet.Viewer.Tests/ViewerScriptTests.cs` | RN-T31 | assigned | tests of ViewerScript |
| `dotnet/RusNet.Viewer/App.xaml` | RN-T31 | assigned | WPF host app |
| `dotnet/RusNet.Viewer/App.xaml.cs` | RN-T31 | assigned | WPF host: startup report path |
| `dotnet/RusNet.Viewer/Assets/viewer.htm` | RN-T31 | assigned | generated: `python -m rusnet viewer` (RN-LAW-5); checked in sync with the current assets |
| `dotnet/RusNet.Viewer/KnownFolders.cs` | RN-T8 | assigned | Downloads for the .NET Open dialog (a cross-language port of paths.py, not R14 duplication) |
| `dotnet/RusNet.Viewer/MainWindow.xaml` | RN-T31 | assigned | WPF host window (WebView2 only) |
| `dotnet/RusNet.Viewer/MainWindow.xaml.cs` | RN-T31 | assigned | WPF host: WebView2, open dialog, Scan subprocess bridge |
| `dotnet/RusNet.Viewer/ViewerScript.cs` | RN-T31 | assigned | safe window.rusnet.load call encoding |
| `run.ps1` | RN-T20 | assigned | RN-T7's built deploy script (C:\Apps\RusNet, own winget prerequisite install); RN-T20 rebuilds it as a wrapper over deploy-lib.ps1 |
| `rusnet/assets/components/` | RN-T31 | assigned | vendor: MindAttic.Components web themes and components, byte-identical to the owner repo on 2026-12-01 |
| `rusnet/assets/rusnet-viewer.css` | RN-T31 | assigned | the viewer's layout over the Components tokens |
| `rusnet/assets/rusnet-viewer.js` | RN-T31 | assigned | the viewer page: load API, host hooks, charts, map, cards, detail (R1) |
| `rusnet/classify.py` | RN-T29 | assigned | offline device type and OS guess; RN-T12's SMB rule is one branch |
| `rusnet/cli.py` | RN-T35 | assigned | command surface joining E1 (scan) and E2 (report, viewer, Downloads default): built membrane (R17); its schema parsing moved to `Scan.from_dict` (RN-T36, closed) |
| `rusnet/desktop.py` | RN-T31 | assigned | pywebview host: open dialog (RN-T8) and Scan bridge (RN-T4), one feature (R1) |
| `rusnet/discovery/` | RN-T29 | assigned | ping, ARP, SSDP, mDNS, DNS/NetBIOS, ports, OUI, interfaces: one module per discovery method |
| `rusnet/model.py` | RN-T2 | assigned | schema v1 dataclasses, to_dict and from_dict (the standard map, read and written here since RN-T36); history credit RN-T9 was the version bump only |
| `rusnet/paths.py` | RN-T8 | assigned | real Downloads folder (SHGetKnownFolderPath, registry fallback) |
| `rusnet/report.py` | RN-T32 | assigned | self-contained report and empty viewer; history credit RN-T4 was the Scan button; its Google Fonts link was removed (RN-T37, closed): the report fetches nothing |
| `rusnet/scanner.py` | RN-T29 | assigned | orchestrates every discovery step and classification (R1) |
| `rusnet/__init__.py` | RN-T9 | assigned | package docstring and __version__ |
| `rusnet/__main__.py` | RN-T35 | assigned | `python -m rusnet` entry to the CLI |
| `tests/test_rusnet.py` | RN-T35 | assigned | one suite over both epics (model, classify, discovery parsers, report) |

## Every file

| Path | Status | Ticket | From | Other tickets in its history |
|---|---|---|---|---|
| `dotnet/RusNet.Viewer.Tests/ViewerScriptTests.cs` | accounted | RN-T31 | assigned |  |
| `dotnet/RusNet.Viewer/App.xaml` | accounted | RN-T31 | assigned |  |
| `dotnet/RusNet.Viewer/App.xaml.cs` | accounted | RN-T31 | assigned |  |
| `dotnet/RusNet.Viewer/Assets/viewer.htm` | accounted | RN-T31 | assigned |  |
| `dotnet/RusNet.Viewer/KnownFolders.cs` | accounted | RN-T8 | assigned |  |
| `dotnet/RusNet.Viewer/MainWindow.xaml` | accounted | RN-T31 | assigned |  |
| `dotnet/RusNet.Viewer/MainWindow.xaml.cs` | accounted | RN-T31 | assigned |  |
| `dotnet/RusNet.Viewer/ViewerScript.cs` | accounted | RN-T31 | assigned |  |
| `run.ps1` | accounted | RN-T20 | assigned |  |
| `rusnet/assets/components/button.css` | accounted | RN-T31 | assigned |  |
| `rusnet/assets/components/dark.css` | accounted | RN-T31 | assigned |  |
| `rusnet/assets/components/icon-button.css` | accounted | RN-T31 | assigned |  |
| `rusnet/assets/components/light.css` | accounted | RN-T31 | assigned |  |
| `rusnet/assets/components/modal.css` | accounted | RN-T31 | assigned |  |
| `rusnet/assets/components/tag.css` | accounted | RN-T31 | assigned |  |
| `rusnet/assets/components/theme-toggle.css` | accounted | RN-T31 | assigned |  |
| `rusnet/assets/components/theme-toggle.js` | accounted | RN-T31 | assigned |  |
| `rusnet/assets/components/toolbar.css` | accounted | RN-T31 | assigned |  |
| `rusnet/assets/rusnet-viewer.css` | accounted | RN-T31 | assigned |  |
| `rusnet/assets/rusnet-viewer.js` | accounted | RN-T31 | assigned |  |
| `rusnet/classify.py` | accounted | RN-T29 | assigned |  |
| `rusnet/cli.py` | accounted | RN-T35 | assigned |  |
| `rusnet/desktop.py` | accounted | RN-T31 | assigned |  |
| `rusnet/discovery/arp.py` | accounted | RN-T29 | assigned |  |
| `rusnet/discovery/dns.py` | accounted | RN-T29 | assigned |  |
| `rusnet/discovery/interfaces.py` | accounted | RN-T29 | assigned |  |
| `rusnet/discovery/mdns.py` | accounted | RN-T29 | assigned |  |
| `rusnet/discovery/oui.py` | accounted | RN-T29 | assigned |  |
| `rusnet/discovery/ping.py` | accounted | RN-T29 | assigned |  |
| `rusnet/discovery/ports.py` | accounted | RN-T29 | assigned |  |
| `rusnet/discovery/ssdp.py` | accounted | RN-T29 | assigned |  |
| `rusnet/discovery/__init__.py` | accounted | RN-T29 | assigned |  |
| `rusnet/model.py` | accounted | RN-T2 | assigned |  |
| `rusnet/paths.py` | accounted | RN-T8 | assigned |  |
| `rusnet/report.py` | accounted | RN-T32 | assigned |  |
| `rusnet/scanner.py` | accounted | RN-T29 | assigned |  |
| `rusnet/__init__.py` | accounted | RN-T9 | assigned |  |
| `rusnet/__main__.py` | accounted | RN-T35 | assigned |  |
| `tests/test_rusnet.py` | accounted | RN-T35 | assigned |  |
