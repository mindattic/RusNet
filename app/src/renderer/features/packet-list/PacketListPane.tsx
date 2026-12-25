import { EmptyState, createHostHooks } from "@mindattic/electron-react";
import contract from "../../../../contract/captureFiles";
import { columns } from "../../capture/registry";

const host = createHostHooks(contract);

/** The packet list's header, one cell for each registered column. The rows themselves come with RN-T82. */
export function PacketListPane() {
  const file = host.useHostState("capture.file");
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
      {file ? (
        <EmptyState
          title={`${file.name}: ${file.frames.toLocaleString()} ${file.frames === 1 ? "packet" : "packets"}`}
          description="The capture is open, but this version can't list its packets yet."
        />
      ) : (
        <EmptyState title="No capture open" description="Choose File > Open, or drop a capture file on the window." />
      )}
    </>
  );
}
