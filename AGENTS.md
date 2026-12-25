# MindAttic project agent entrypoint

Read the shared protocol at `..\mindattic-agent-standard\AGENTS.md` and this project's own
documentation (`docs/overview.md`, `docs/BIBLE.md`, `docs/SPEC.md`, `docs/SCHEMA.md`). Common prompt commands are implemented by the shared
runner; do not add a second copy under a provider-specific command folder.

## Project-specific context

RusNet shows you the network you administer. It maps every device to a standardized JSON report
(`docs/SCHEMA.md`, schema v1) plus a self-contained interactive HTML export, and it is gaining passive
capture and analysis of that network's traffic, a homebrew Wireshark (epic RN-T57, `docs/SPEC.md` E6).
It is one suite: the RusNet app (`app/`, Electron on the MindAttic kit, `RusNet.Electron.exe`) for scanning,
live connections, capture and views; the Python CLI (`rusnet/`) that scans; and the HTML export. `run.ps1` deploys
all of it to `<Release folder>\RusNet\`.

- Scope is passive capture and benign discovery on networks you administer (RN-LAW-1). Discovery is ping
  sweep, ARP read, reverse DNS/NetBIOS, SSDP/mDNS self-advertisements and light TCP connect probes. Never
  authentication, exploitation, man-in-the-middle, spoofing, injection, credential extraction or cracking,
  evasion, or decryption of others' traffic - keep it that way.
- Capture lives in the app: a native addon and TypeScript dissectors in a worker. The Python package only
  discovers devices and stays on the standard library (RN-LAW-3). Before adding a capture feature, read
  `docs/ARCHITECTURE-CAPTURE.md`; a feature goes in its own files.
- The app meets WCAG 2.2 AA (RN-LAW-6). Use the patterns in `app/src/renderer/a11y/`; `npm run a11y` is the check.
- The HTML viewer reuses MindAttic.Components (themes, Button, Tag, Modal, Toolbar, and the sun/moon
  ThemeToggle). The component sources are vendored under `rusnet/assets/components/` so reports stay
  self-contained; if you change a component upstream, re-copy it here.
- The single source of truth for the report shape is `docs/SCHEMA.md` and `rusnet/model.py`; keep
  them in step.
