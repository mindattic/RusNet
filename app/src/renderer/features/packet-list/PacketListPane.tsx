import { Button, EmptyState, Spinner, createHostHooks } from "@mindattic/electron-react";
import contract from "../../../../contract/captureFiles";
import { columns } from "../../capture/registry";
import { runAction } from "../open-capture/actions";

const host = createHostHooks(contract);

/** The packet list's header, one cell for each registered column. The rows themselves come with RN-T82. */
export function PacketListPane() {
  const file = host.useHostState("capture.file");
  const opening = host.useHostState("capture.opening");
  return (
    <>
      <table className="rn-packets">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.id} scope="col" data-align={column.align ?? "start"}>
                {column.title}
              </th>
            ))}
          </tr>
        </thead>
      </table>
      {opening ? (
        <EmptyState
          icon={<Spinner />}
          title={`Opening ${opening.name}…`}
          description="Its progress, and Cancel, are in the status bar."
        />
      ) : file ? (
        <EmptyState
          title={`${file.name}: ${file.frames.toLocaleString()} ${file.frames === 1 ? "packet" : "packets"}`}
          description="The capture is open, but this version can't list its packets yet."
        />
      ) : (
        <EmptyState
          title="No capture open"
          description="The packets of a capture file show here. Open one, or drop it on the window."
          actions={
            <Button
              onClick={() => {
                runAction("choose");
              }}
            >
              Open a capture file…
            </Button>
          }
        />
      )}
    </>
  );
}
