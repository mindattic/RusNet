import { useEffect, useRef, useState } from "react";
import { Button, Chip } from "@mindattic/electron-react";
import { cssVar } from "@mindattic/electron-tokens";
import { host } from "../host";
import { DEEPSEA, SETTINGS_DEFAULTS, SETTINGS_SLIDERS } from "../graph-shared";
import { NervefieldView } from "../views/NervefieldView";
import { FlowView } from "../views/FlowView";
import { MatrixView } from "../views/MatrixView";
import { SankeyView } from "../views/SankeyView";
import { PulseView } from "../views/PulseView";

const COLOR = {
  text: cssVar("MaText"),
  muted: cssVar("MaMuted"),
};

const VIEWS = [
  { id: "nervefield", label: "Nervefield", render: () => <NervefieldView /> },
  { id: "flow", label: "Flow", render: () => <FlowView /> },
  { id: "matrix", label: "Matrix", render: () => <MatrixView /> },
  { id: "sankey", label: "Sankey", render: () => <SankeyView /> },
  { id: "pulse", label: "Pulse", render: () => <PulseView /> },
] as const;

type ViewId = (typeof VIEWS)[number]["id"];

export function NetworkPage() {
  const devices = host.useHostState("network.devices", []);
  const connections = host.useHostState("network.connections", []);
  const status = host.useHostState("network.status");

  const scan = host.useHostCall("network.scan");
  const refreshConnections = host.useHostCall("network.refreshConnections");

  const settings = host.useHostState("settings.current", SETTINGS_DEFAULTS);
  const setSettings = host.useHostCall("settings.set");
  const resetSettings = host.useHostCall("settings.reset");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [view, setView] = useState<ViewId>("nervefield");

  // kick off a first scan + connection read as soon as the backend is up — lives here, not in a
  // view, so switching tabs never re-triggers a scan. Gated on `status` actually having arrived:
  // firing scan.call() unconditionally on mount races the bridge's own connect handshake — a call
  // sent before the socket is open is silently dropped, not queued or retried, so a bare `useEffect(
  // ..., [])` loses the very first scan forever. Unlike refreshConnections (which runs again every
  // 4s regardless, masking the same race), scan only ever gets this one shot.
  const firedRef = useRef(false);
  useEffect(() => {
    if (firedRef.current || status === undefined) return;
    firedRef.current = true;
    void scan.call({});
    void refreshConnections.call({});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once the bridge is confirmed live; deps below don't need to retrigger it
  }, [status]);

  useEffect(() => {
    const timer = setInterval(() => {
      void refreshConnections.call({});
    }, 4000);
    return () => {
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- interval re-reads via closure, doesn't need to reset
  }, []);

  return (
    <div style={{ position: "relative", height: "100%", display: "flex", flexDirection: "column" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "10px 16px",
          borderBottom: `1px solid ${cssVar("MaChromeBorder")}`,
          background: cssVar("MaChrome"),
        }}
      >
        <strong style={{ color: COLOR.text }}>RusNet</strong>
        <Chip>{devices.length} devices</Chip>
        <Chip>{connections.length} live connections</Chip>
        <Chip>{status?.elevated ? "elevated" : "not elevated"}</Chip>
        <div style={{ flex: 1 }} />
        <Button disabled={scan.loading} onClick={() => void scan.call({})}>
          {scan.loading ? "Scanning…" : "Rescan network"}
        </Button>
        <Button disabled={refreshConnections.loading} onClick={() => void refreshConnections.call({})}>
          Refresh connections
        </Button>
        <div style={{ position: "relative" }}>
          <Button onClick={() => {
            setSettingsOpen((v) => !v);
          }}>Tune ⚙</Button>
          {settingsOpen ? (
            <div
              style={{
                position: "absolute",
                top: "calc(100% + 8px)",
                right: 0,
                width: 280,
                padding: "16px 18px",
                display: "flex",
                flexDirection: "column",
                gap: 12,
                background: "rgba(8, 11, 18, 0.92)",
                backdropFilter: "blur(16px)",
                border: "1px solid rgba(43, 233, 200, 0.18)",
                borderRadius: 12,
                color: DEEPSEA.ink,
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 12,
                zIndex: 5,
                boxShadow: "0 16px 40px rgba(0,0,0,0.4)",
              }}
            >
              <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: DEEPSEA.inkDim }}>
                Dial it in
              </div>
              {SETTINGS_SLIDERS.map(({ key, label, min, max, step }) => (
                <label key={key} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ display: "flex", justifyContent: "space-between", color: DEEPSEA.inkDim }}>
                    <span>{label}</span>
                    <span style={{ color: DEEPSEA.ink }}>{settings[key].toFixed(key === "spring" ? 3 : 2)}</span>
                  </span>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={settings[key]}
                    onChange={(ev) => void setSettings.call({ patch: { [key]: Number(ev.target.value) } })}
                  />
                </label>
              ))}
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ color: DEEPSEA.inkDim }}>Animated traffic nerves</span>
                <select
                  value={settings.maxAnimatedTraffic}
                  onChange={(ev) => void setSettings.call({ patch: { maxAnimatedTraffic: Number(ev.target.value) } })}
                  style={{
                    background: "rgba(255,255,255,0.05)",
                    color: DEEPSEA.ink,
                    border: "1px solid rgba(255,255,255,0.15)",
                    borderRadius: 6,
                    padding: "4px 6px",
                  }}
                >
                  {[6, 12, 18, 32, 64, 999].map((n) => (
                    <option key={n} value={n}>
                      {n === 999 ? "All" : n}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => void resetSettings.call({})}
                style={{ background: "none", border: "none", color: DEEPSEA.cyan, textDecoration: "underline", cursor: "pointer", alignSelf: "flex-start", padding: 0 }}
              >
                Reset to defaults
              </button>
              <div style={{ fontSize: 10, color: DEEPSEA.inkDim, lineHeight: 1.5 }}>
                Saved to disk in this app&apos;s user-data folder — remembered next launch.
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          gap: 4,
          padding: "8px 16px",
          borderBottom: `1px solid ${cssVar("MaChromeBorder")}`,
          background: cssVar("MaChrome"),
        }}
      >
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => {
              setView(v.id);
            }}
            style={{
              padding: "5px 14px",
              borderRadius: 999,
              border: `1px solid ${view === v.id ? DEEPSEA.cyan : "rgba(255,255,255,0.15)"}`,
              background: view === v.id ? "rgba(43,233,200,0.12)" : "transparent",
              color: view === v.id ? DEEPSEA.cyan : COLOR.muted,
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {v.label}
          </button>
        ))}
      </div>
      {status?.error ? (
        <div style={{ padding: "6px 16px", color: cssVar("MaBad"), fontSize: 12 }}>{status.error}</div>
      ) : null}
      {VIEWS.find((v) => v.id === view)?.render()}
    </div>
  );
}
