---
layer: bible
status: living
---
# RusNet — Project Bible

> Single source of truth for what RusNet IS, is NOT, and the rules that keep it coherent.
> README says how to install and run it; this says how to think about it. The finish line lives in
> `docs/RELEASE.md`.

## 1. The one sentence {#RN-§1}
Scan the network you administer and get every reachable device, what it is and how it connects, as a standard
JSON map and a self-contained interactive HTML report.

## 2. The product promise {#RN-§2}
- Finds devices by ping sweep, ARP table and their own SSDP/mDNS advertisements.
- Identifies each as far as it will say: hostname, MAC vendor, OS guess, open common ports, device type.
- Any RusNet viewer loads any RusNet JSON; the HTML report is one file that works offline.
- The core is Python stdlib only.

## 3. What it is NOT {#RN-§3}
- Not a penetration tool: no logging in, exploiting or evading anything — benign discovery only.
- Not for networks you do not own or are not authorised to assess.
- Not a monitoring service: one scan, one report.

## 4. Architecture canon {#RN-§4}
```
 discovery/ (interfaces, ping, arp, dns, ports, ssdp, mdns, oui)
        └─► scanner.py ─► model.py (Scan) ─► network-map.json (docs/SCHEMA.md, v1)
                               └─► classify.py         └─► report.py ─► network-map.htm
 viewer (assets/ + vendored MindAttic.Components) hosted by:
   browser  |  rusnet/desktop.py (pywebview)  |  dotnet/RusNet.Viewer (WPF + WebView2)
```
### 4.1 Modules
`rusnet/` Python package (CLI `python -m rusnet`), `dotnet/RusNet.Viewer` .NET host (no network code; Scan runs
`python -m rusnet scan`), `tests/` stdlib unittest suite.
### 4.2 Domain model
Scan, Interface, Host/Device (addresses, MAC, vendor, hostname, OS guess, services, device type) — see
`rusnet/model.py` and `docs/SCHEMA.md`.
### 4.3 Key services
Scanner (orchestrates discovery), classifier (offline heuristics), report builder (inlines CSS/JS, embeds data).

## 5. The Laws {#RN-§5}
Inherits `MindAttic.HouseRules.md` by reference.
1. Discovery stays local and benign (§3). {#RN-LAW-1}
2. `docs/SCHEMA.md` and `rusnet/model.py` change together. {#RN-LAW-2}
3. The core uses the standard library only; extras (pywebview) stay optional. {#RN-LAW-3}
4. Reports are self-contained: vendored components, nothing fetched at view time. {#RN-LAW-4}
5. A changed component is re-copied and the embedded .NET `viewer.htm` regenerated. {#RN-LAW-5}

## 6. Verified state {#RN-§6}
1.0.0 (2da6032): scan, JSON + HTML report, both desktop viewers with Scan; parser and classification fixes
(ec6062c, 0da6305). Deploys to `<Release folder>\RusNet\` (R:\Apps\RusNet here) with its own 337-line `run.ps1` (MAT-T550).

## 7. Active frontier {#RN-§7}
`docs/RELEASE.md` — milestone MS-79 "RusNet 1.0 on R:".

## 8. Quality bar {#RN-§8}
The unittest suite passes; any schema change bumps the documented schema version; the HTML report opens offline
from a single file.

## 9. Glossary {#RN-§9}
- **Schema v1** — the report JSON format in `docs/SCHEMA.md`.
- **OUI** — the MAC prefix that names the vendor.
- **Viewer** — the one HTML/JS app every surface hosts.
