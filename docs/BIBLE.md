---
layer: bible
status: living
---
# RusNet — Project Bible

> Single source of truth for what RusNet IS, is NOT, and the rules that keep it coherent.
> README says how to install and run it; this says how to think about it. The finish line lives in
> `docs/RELEASE.md`.

## 1. The one sentence {#RN-§1}
See the network you administer: every reachable device, what it is and how it connects, and the traffic it carries,
captured passively and analysed packet by packet in an accessible app.

## 2. The product promise {#RN-§2}
- Finds devices by ping sweep, ARP table and their own SSDP/mDNS advertisements.
- Identifies each as far as it will say: hostname, MAC vendor, OS guess, open common ports, device type.
- Any RusNet viewer loads any RusNet JSON; the HTML report is one file that works offline.
- The Python discovery core is stdlib only.
- Captures live traffic, and opens and saves pcap and pcapng, with Wireshark's tools for reading it: dissection,
  display filters, streams, statistics (RN-T57, being built; `docs/SPEC.md` E6 says what is done).
- Turns traffic into answers: which device or program talks to what, how much, what changed, what is exposed.
- Everything in the app works by keyboard and screen reader (RN-LAW-6).

## 3. What it is NOT {#RN-§3}
- Not an offensive tool: no logging in, exploiting, man-in-the-middle, spoofing, packet injection, credential
  extraction or cracking, evasion, or decrypting other people's traffic.
- Not for networks you do not administer or are not authorised to assess.
- Not a wrapper around Wireshark or tshark: the capture engine and the dissectors are RusNet's own.

## 4. Architecture canon {#RN-§4}
```
 discovery/ (interfaces, ping, arp, dns, ports, ssdp, mdns, oui)
        └─► scanner.py ─► model.py (Scan) ─► network-map.json (docs/SCHEMA.md, v1)
                               └─► classify.py         └─► report.py ─► network-map.htm
 HTML export (assets/ + vendored MindAttic.Components) opens in any browser
 app/ (Electron, MindAttic kit) ─► RusNet.Electron.exe: scanning (python -m rusnet), live connections, views, capture

 capture, inside app/ (docs/ARCHITECTURE-CAPTURE.md):
 Npcap ─► cap addon ─► capture worker: frame store (pcap/pcapng) ─► TypeScript dissectors and analyzers ─► Capture page
```
Python discovers devices; the app captures and analyses traffic. Neither does the other's job. On main so far: the frame
store, the registries and the Capture page's shell. The addon and the worker are RN-T65.
### 4.1 Modules
`rusnet/` Python package (CLI `python -m rusnet`), `app/` the RusNet app (Electron; scans run
`python -m rusnet scan` from the folder holding `rusnet\`), `tests/` stdlib unittest suite. Inside `app/src/`:
`capture/` (frame store, dissection), `renderer/features/` (one folder per feature), `renderer/a11y/` (RN-LAW-6).
### 4.2 Domain model
Scan, Interface, Host/Device (addresses, MAC, vendor, hostname, OS guess, services, device type) — see
`rusnet/model.py` and `docs/SCHEMA.md`. Capture: Frame, dissected Field with its byte range — see `app/src/capture/`.
### 4.3 Key services
Scanner (orchestrates discovery), classifier (offline heuristics), report builder (inlines CSS/JS, embeds data),
frame store (reads and writes capture files, indexes frames on disk).

## 5. The Laws {#RN-§5}
Inherits `MindAttic.HouseRules.md` by reference.
1. Passive capture and benign discovery only, on networks you administer. Never man-in-the-middle, spoofing, injection,
   credential extraction or cracking, evasion, or decryption of others' traffic. A secret seen in cleartext is reported
   as a finding with its value withheld. The QUIC Initial packet, whose key is public, may be read for its server name.
   An analysis feature that sends anything (a ping, a TLS handshake, a reverse lookup) is opt-in. {#RN-LAW-1}
2. `docs/SCHEMA.md` and `rusnet/model.py` change together. {#RN-LAW-2}
3. The Python discovery core uses the standard library only; extras (psutil) stay optional. Capture lives in the app's
   native addon, never in Python. {#RN-LAW-3}
4. Reports are self-contained: vendored components, nothing fetched at view time. {#RN-LAW-4}
5. A changed component is re-copied into `rusnet/assets/components/`. {#RN-LAW-5}
6. The app meets WCAG 2.2 AA: every action works by keyboard, every control and change is announced to a screen reader,
   contrast is checked in both themes, colour never carries meaning alone, every graph has a table alternative, and
   reduced motion is obeyed. `npm run a11y` in `app/` is the check. {#RN-LAW-6}

## 6. Verified state {#RN-§6}
1.0.0 (2da6032): scan, JSON + HTML report, both desktop viewers with Scan; parser and classification fixes
(ec6062c, 0da6305). One suite since RN-T49: `run.ps1` (the shared run menu) deploys the RusNet app with the Python side to
`<Release folder>\RusNet\` (R:\Apps\RusNet here); the .NET and pywebview viewers are retired.

## 7. Active frontier {#RN-§7}
`docs/RELEASE.md` — milestone MS-79 "RusNet 1.0 on R:".

## 8. Quality bar {#RN-§8}
The unittest suite passes; any schema change bumps the documented schema version; the HTML report opens offline
from a single file.

## 9. Glossary {#RN-§9}
- **Schema v1** — the report JSON format in `docs/SCHEMA.md`.
- **OUI** — the MAC prefix that names the vendor.
- **Viewer** — the HTML/JS report page, inlined into every HTML export.
- **Dissector** — a TypeScript module that turns one protocol's bytes into named fields.
- **Frame store** — the capture file plus its on-disk index; the app reads frames from it by number.
