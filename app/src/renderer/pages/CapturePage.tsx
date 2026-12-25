import { ContextMenu, EmptyState, Splitter, Tabs } from "@mindattic/electron-react";
import { PageFrame } from "../a11y/PageFrame";
import { Pane } from "../a11y/panes";
import type { PaneSlot } from "../capture/feature";
import { contextMenu, panes } from "../capture/registry";
import { selection, useCaptureSelection } from "../capture/selection";
import "../capture/capture.css";

const SLOTS: Readonly<Record<PaneSlot, string>> = {
  list: "Packet list",
  details: "Packet details",
  bytes: "Packet bytes",
};

/** One of the page's three panes: the panes features registered for it, as tabs when there are several. */
function Slot({ slot }: { readonly slot: PaneSlot }) {
  const label = SLOTS[slot];
  const [first, ...others] = panes.filter((pane) => pane.slot === slot);
  return (
    <Pane label={label} main={slot === "list"} className="rn-capture__pane">
      {!first ? (
        <EmptyState title={`${label}: nothing to show yet`} />
      ) : others.length === 0 ? (
        <first.component />
      ) : (
        <Tabs
          label={label}
          keepMounted
          items={[first, ...others].map((pane) => ({ key: pane.id, label: pane.title, content: <pane.component /> }))}
        />
      )}
    </Pane>
  );
}

function menuItems() {
  const selected = selection.read();
  const items = contextMenu.filter((item) => item.when(selected));
  if (items.length === 0) return [{ id: "none", label: "No actions for this selection", enabled: false }];
  return items.map((item) => ({
    id: item.id,
    label: item.label,
    onSelect: () => {
      item.run(selected);
    },
  }));
}

/**
 * The Capture page's shell: a packet list above its details and bytes. Everything in it comes from features/, through
 * capture/registry.ts, so adding a pane, column or menu item never changes this file.
 */
export function CapturePage() {
  const { frame } = useCaptureSelection();
  return (
    <PageFrame title="Capture" summary={frame === undefined ? "No packet selected" : `Packet ${String(frame + 1)} selected`}>
      <ContextMenu className="rn-capture" label="Packet actions" items={menuItems} disabled={contextMenu.length === 0}>
        <Splitter orientation="vertical" defaultSize={55} persistKey="capture.list" handleLabel="Resize the packet list">
          <Slot slot="list" />
          <Splitter defaultSize={55} persistKey="capture.details" handleLabel="Resize the packet details">
            <Slot slot="details" />
            <Slot slot="bytes" />
          </Splitter>
        </Splitter>
      </ContextMenu>
    </PageFrame>
  );
}
