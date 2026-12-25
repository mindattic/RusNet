import { useEffect, useId, useRef, useState } from "react";
import { Button, Chip, TabStrip, tabIds } from "@mindattic/electron-react";
import { cssVar } from "@mindattic/electron-tokens";
import { host } from "../host";
import { PageFrame } from "../a11y/PageFrame";
import { Pane } from "../a11y/panes";
import { NervefieldView } from "../views/NervefieldView";
import { FlowView } from "../views/FlowView";
import { MatrixView } from "../views/MatrixView";
import { SankeyView } from "../views/SankeyView";
import { PulseView } from "../views/PulseView";
import { TunePanel } from "./TunePanel";

const COLOR = {
  text: cssVar("MaText"),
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
  // The 4-second reading has its own call: sharing the button's would disable the button, and take its focus, each time.
  const poll = host.useHostCall("network.refreshConnections");

  const [view, setView] = useState<ViewId>("nervefield");
  const prefix = useId();
  const ids = tabIds(prefix, view);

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
    void poll.call({});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once the bridge is confirmed live; deps below don't need to retrigger it
  }, [status]);

  useEffect(() => {
    const timer = setInterval(() => {
      void poll.call({});
    }, 4000);
    return () => {
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- interval re-reads via closure, doesn't need to reset
  }, []);

  return (
    <PageFrame
      title="Network"
      summary={`${String(devices.length)} devices, ${String(connections.length)} live connections${status?.scanning ? ", scanning now" : ""}`}
    >
      <Pane
        label="Network actions"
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
        {/* busy hides the label, and the name with it, so the name is given apart. */}
        <Button
          aria-label="Refresh connections"
          busy={refreshConnections.loading}
          onClick={() => void refreshConnections.call({})}
        >
          Refresh connections
        </Button>
        <TunePanel />
      </Pane>
      <Pane label="Network views" style={{ background: cssVar("MaChrome") }}>
        <TabStrip
          label="Network views"
          idPrefix={prefix}
          controlsPanels
          items={VIEWS.map((v) => ({ key: v.id, label: v.label }))}
          selectedKey={view}
          onSelectedKeyChange={(key) => {
            setView(VIEWS.find((v) => v.id === key)?.id ?? "nervefield");
          }}
        />
      </Pane>
      {status?.error ? (
        <div style={{ padding: "6px 16px", color: cssVar("MaBad"), fontSize: 12 }}>{status.error}</div>
      ) : null}
      <div
        id={ids.panel}
        role="tabpanel"
        aria-labelledby={ids.tab}
        style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
      >
        {VIEWS.find((v) => v.id === view)?.render()}
      </div>
    </PageFrame>
  );
}
