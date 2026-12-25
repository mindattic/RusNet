import type { Feature } from "../../capture/feature";
import { PacketListPane } from "./PacketListPane";

/** The time of day in UTC, to the millisecond. */
function clock(timestampNs: bigint | null): string {
  return timestampNs === null ? "" : new Date(Number(timestampNs / 1_000_000n)).toISOString().slice(11, -1);
}

/** The packet list pane and its standard columns. */
const feature: Feature = {
  panes: [{ id: "packet-list", slot: "list", title: "Packets", component: PacketListPane }],
  columns: [
    { id: "number", order: 10, title: "No.", align: "end", text: (row) => String(row.index + 1) },
    { id: "time", order: 20, title: "Time", text: (row) => clock(row.timestampNs) },
    { id: "source", order: 30, title: "Source", text: (row) => row.source },
    { id: "destination", order: 40, title: "Destination", text: (row) => row.destination },
    { id: "protocol", order: 50, title: "Protocol", text: (row) => row.protocol },
    { id: "length", order: 60, title: "Length", align: "end", text: (row) => String(row.originalLength) },
    { id: "info", order: 70, title: "Info", text: (row) => row.info },
  ],
};

export default feature;
