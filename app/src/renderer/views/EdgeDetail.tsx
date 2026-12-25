import { useEffect } from "react";
import { useShortcut } from "@mindattic/electron-react";
import { announceNow } from "../a11y/announcer";
import { CATEGORY_CUE, CategoryTag } from "../a11y/category";
import { Pane, focusMainPane } from "../a11y/panes";
import { DEEPSEA, type Device, type FlowEdge } from "../graph-shared";

/** "p:123:chrome.exe" is process 123. */
const from = (edge: FlowEdge) => edge.fromId.slice(edge.fromId.indexOf(":", 2) + 1);
const to = (edge: FlowEdge) => (edge.toId === "d:internet" ? "the internet" : edge.toId.slice(2));
const count = (n: number) => `${String(n)} ${n === 1 ? "connection" : "connections"}`;

/** An edge as one spoken line; it starts with the process, so typing a process name finds it. */
export function edgeLabel(edge: FlowEdge, devices: readonly Device[]): string {
  const device = devices.find((d) => `d:${d.ip}` === edge.toId);
  return `${from(edge)} to ${(device?.hostname ?? "") || to(edge)}, ${CATEGORY_CUE[edge.cat].name}, ${count(edge.weight)}`;
}

/** The pane beside a graph with its selected edge. Escape or Close puts it away and goes back to the graph. */
export function EdgeDetail({ title, edge, onClose }: { title: string; edge: FlowEdge; onClose: () => void }) {
  useEffect(() => {
    announceNow(`${title} open. F6 goes to it.`);
  }, [title, edge.id]);

  const close = () => {
    onClose();
    focusMainPane();
  };
  useShortcut("Escape", close);

  return (
    <Pane
      label={title}
      style={{
        position: "relative",
        width: 280,
        overflow: "auto",
        padding: "20px 22px",
        background: DEEPSEA.abyss,
        borderLeft: `1px solid ${DEEPSEA.inkDim}`,
        color: DEEPSEA.ink,
        fontFamily: "'IBM Plex Mono', monospace",
      }}
    >
      <button
        type="button"
        aria-label={`Close ${title.toLowerCase()}`}
        className="rn-target"
        onClick={close}
        style={{
          position: "absolute",
          top: 14,
          right: 14,
          background: "none",
          border: "none",
          color: DEEPSEA.inkDim,
          cursor: "pointer",
          fontSize: 16,
        }}
      >
        ×
      </button>
      <h2
        style={{
          margin: "0 24px 6px 0",
          fontFamily: "'Instrument Serif', serif",
          fontStyle: "italic",
          fontWeight: 400,
          fontSize: 20,
        }}
      >
        {title}
      </h2>
      <div style={{ fontSize: 11, marginBottom: 14 }}>
        <CategoryTag cat={edge.cat} />
      </div>
      <div style={{ fontSize: 13, lineHeight: 1.8 }}>
        <div>{from(edge)}</div>
        <div style={{ color: DEEPSEA.inkDim }}>→</div>
        <div>{to(edge)}</div>
        <div style={{ marginTop: 10, color: DEEPSEA.inkDim }}>{count(edge.weight)}</div>
      </div>
    </Pane>
  );
}
