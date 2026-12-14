# MindAttic project agent entrypoint

Read the shared protocol at `..\mindattic-agent-standard\AGENTS.md` and this project's own
documentation (`README.md`, `docs/SCHEMA.md`). Common prompt commands are implemented by the shared
runner; do not add a second copy under a provider-specific command folder.

## Project-specific context

RusNet is a local-network inventory scanner: it maps the network you administer and writes a
standardized JSON report (`docs/SCHEMA.md`, schema v1) plus a self-contained interactive HTML export.
It is one suite: the RusNet app (`app/`, Electron on the MindAttic kit, `RusNet.Electron.exe`) for scanning,
live connections and views; the Python CLI (`rusnet/`) that scans; and the HTML export. `run.ps1` deploys
all of it to `<Release folder>\RusNet\`.

- Scope is deliberately local and benign: ping sweep, ARP read, reverse DNS/NetBIOS, SSDP/mDNS
  self-advertisements, and light TCP connect probes to identify devices. No authentication,
  exploitation, or evasion - keep it that way.
- The HTML viewer reuses MindAttic.Components (themes, Button, Tag, Modal, Toolbar, and the sun/moon
  ThemeToggle). The component sources are vendored under `rusnet/assets/components/` so reports stay
  self-contained; if you change a component upstream, re-copy it here.
- The single source of truth for the report shape is `docs/SCHEMA.md` and `rusnet/model.py`; keep
  them in step.
