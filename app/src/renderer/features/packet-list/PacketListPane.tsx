import { EmptyState } from "@mindattic/electron-react";
import { columns } from "../../capture/registry";

/** The packet list's header, one cell for each registered column. No capture can be opened yet, so it has no rows. */
export function PacketListPane() {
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
      <EmptyState title="No packets" />
    </>
  );
}
