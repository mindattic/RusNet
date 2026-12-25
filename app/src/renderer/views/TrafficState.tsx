import { useEffect } from "react";
import { Button, EmptyState, Spinner } from "@mindattic/electron-react";
import type { StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../contract";
import { announce } from "../a11y/announcer";
import "./traffic.css";

export type NetworkStatus = StateOf<typeof contract, "network.status">;

/** Whether administrator rights would help: Windows denied the reading, and RusNet has none. */
export function needsElevation(status: NetworkStatus | undefined): boolean {
  return status?.connectionsProblem?.refused === true && !status.elevated;
}

/** Why a Network view has nothing to draw, and what to do about it. */
export function TrafficState({
  status,
  filtering,
  onClearFilter,
  onRetry,
}: {
  readonly status: NetworkStatus | undefined;
  /** There are connections, and the filter hides them all. */
  readonly filtering: boolean;
  readonly onClearFilter: () => void;
  readonly onRetry: () => void;
}) {
  const state = (() => {
    if (needsElevation(status))
      return {
        title: "Windows didn't let RusNet list this PC's connections",
        description:
          "This Windows account needs administrator rights for that. Scanning, Inventory, opening capture files and the data use pages work without them. To see connections here, close RusNet and start it with Run as administrator.",
        actions: <Button onClick={onRetry}>Try again</Button>,
      };
    if (status?.connectionsProblem)
      return {
        title: "This PC's connections could not be read",
        description: `${status.connectionsProblem.message} RusNet tries again every few seconds.`,
        actions: <Button onClick={onRetry}>Try again now</Button>,
      };
    if (status?.lastConnectionsAt === undefined)
      return { title: "Reading this PC's connections…", description: "This takes a few seconds.", icon: <Spinner /> };
    if (filtering)
      return {
        title: "No connection matches the filter",
        description: "There are live connections, but not of the chosen kinds or with that text.",
        actions: <Button onClick={onClearFilter}>Clear filter</Button>,
      };
    return {
      title: "No live connections",
      description:
        "No program on this PC has a TCP connection open now. RusNet looks every few seconds, and shows the next one here.",
    };
  })();
  const { title } = state;
  useEffect(() => {
    announce(title, { key: "traffic-state" });
  }, [title]);
  return (
    <div className="rn-traffic-state">
      <EmptyState {...state} />
    </div>
  );
}
