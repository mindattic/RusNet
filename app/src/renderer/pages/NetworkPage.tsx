import { useEffect, useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button, Chip, TabStrip, tabIds } from "@mindattic/electron-react";
import { cssVar } from "@mindattic/electron-tokens";
import { host } from "../host";
import { announce, announceNow } from "../a11y/announcer";
import { PageFrame } from "../a11y/PageFrame";
import { Pane, focusMainPane } from "../a11y/panes";
import type { Connection, Device } from "../graph-shared";
import { NervefieldView } from "../views/NervefieldView";
import { FlowView } from "../views/FlowView";
import { MatrixView } from "../views/MatrixView";
import { SankeyView } from "../views/SankeyView";
import { PulseView } from "../views/PulseView";
import { TrafficBar } from "../views/TrafficBar";
import { TrafficState } from "../views/TrafficState";
import { NO_FILTER, filterTraffic, isFiltering, type TrafficFilter } from "../views/trafficFilter";
import { TunePanel } from "./TunePanel";

// Stable fallbacks: a fresh [] each render would read as new traffic each time.
const NO_DEVICES: Device[] = [];
const NO_CONNECTIONS: Connection[] = [];

const COLOR = {
  text: cssVar("MaText"),
};

const VIEWS = [
  { id: "nervefield", label: "Nervefield" },
  { id: "flow", label: "Flow" },
  { id: "matrix", label: "Matrix" },
  { id: "sankey", label: "Sankey" },
  { id: "pulse", label: "Pulse" },
] as const;

type ViewId = (typeof VIEWS)[number]["id"];

export function NetworkPage() {
  const devices = host.useHostState("network.devices", NO_DEVICES);
  const connections = host.useHostState("network.connections", NO_CONNECTIONS);
  const status = host.useHostState("network.status");

  const scan = host.useHostCall("network.scan");
  const refreshConnections = host.useHostCall("network.refreshConnections");

  const [view, setView] = useState<ViewId>("nervefield");
  const [filter, setFilter] = useState<TrafficFilter>(NO_FILTER);
  const shown = useMemo(() => filterTraffic(devices, connections, filter), [devices, connections, filter]);
  const filtering = isFiltering(filter);

  // Said when the filter changes, not when the traffic does.
  const saidFor = useRef(filter);
  useEffect(() => {
    if (saidFor.current === filter) return;
    saidFor.current = filter;
    if (filtering)
      announce(`${String(shown.connections.length)} of ${String(connections.length)} connections shown`, {
        key: "filter",
      });
  }, [filter, filtering, shown, connections]);

  const clearFilter = () => {
    // The pressed button must be gone first, or focus goes back to it and is lost with it.
    flushSync(() => {
      setFilter(NO_FILTER);
    });
    announceNow("Filter cleared", { key: "filter" });
    focusMainPane();
  };

  const problem = status?.connectionsProblem;
  const viewProps = {
    ...shown,
    empty: (
      <TrafficState
        status={status}
        filtering={filtering && connections.length > 0}
        onClearFilter={clearFilter}
        onRetry={() => void refreshConnections.call({})}
      />
    ),
  };
  const views: Record<ViewId, React.ReactNode> = {
    nervefield: <NervefieldView {...viewProps} unread={problem !== undefined && connections.length === 0} />,
    flow: <FlowView {...viewProps} />,
    matrix: <MatrixView {...viewProps} />,
    sankey: <SankeyView {...viewProps} />,
    pulse: <PulseView {...viewProps} devices={devices} connections={connections} filter={filter} />,
  };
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
        <div style={{ flex: 1 }} />
        <Button disabled={scan.loading} onClick={() => void scan.call({})}>
          {scan.loading ? "Scanning…" : "Rescan network"}
        </Button>
        <Button disabled={refreshConnections.loading} onClick={() => void refreshConnections.call({})}>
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
        <TrafficBar
          filter={filter}
          onFilterChange={setFilter}
          onClear={clearFilter}
          shown={shown.connections.length}
          total={connections.length}
        />
      </Pane>
      {status?.error ? <p className="rn-traffic-problem">The scan failed: {status.error}</p> : null}
      {problem && connections.length > 0 ? (
        <p className="rn-traffic-problem">
          The connections shown are from {new Date(status.lastConnectionsAt ?? "").toLocaleTimeString()}, because the
          last reading failed: {problem.message}
        </p>
      ) : null}
      <div
        id={ids.panel}
        role="tabpanel"
        aria-labelledby={ids.tab}
        style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
      >
        {views[view]}
      </div>
    </PageFrame>
  );
}
