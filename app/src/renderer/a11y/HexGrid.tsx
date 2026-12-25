import { useMemo, useRef } from "react";
import { cx, useVirtualRows } from "@mindattic/electron-react";
import { useActiveCell } from "./useActiveCell";

const hex = (value: number, digits: number) => value.toString(16).padStart(digits, "0");
const printable = (byte: number) => byte >= 0x20 && byte < 0x7f;

/**
 * Bytes as a labelled grid: a row header with the offset, a cell per byte and the same bytes as text. Moving reads
 * the byte, its character and its offset. Only the rows in view render, so a jumbo frame costs no more than a short one.
 */
export function HexGrid({
  bytes,
  offset,
  onOffsetChange,
  highlight,
  label,
  bytesPerRow = 16,
  rowHeight = 24,
}: {
  bytes: Uint8Array;
  /** The active byte. */
  offset: number;
  onOffsetChange: (offset: number) => void;
  /** The selected field's bytes, `end` not included. */
  highlight?: { readonly start: number; readonly end: number };
  label: string;
  bytesPerRow?: number;
  rowHeight?: number;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const rowCount = Math.ceil(bytes.length / bytesPerRow);
  const virtual = useVirtualRows({ count: rowCount, scrollRef: scroll, rowHeight });
  const at = Math.max(0, Math.min(bytes.length - 1, offset));
  const digits = useMemo(() => Math.max(4, bytes.length.toString(16).length), [bytes]);

  const { focused, cellId, gridProps } = useActiveCell({
    label,
    size: { rows: rowCount, cols: bytesPerRow, page: Math.max(1, virtual.pageSize), wrap: true },
    cell: { row: Math.floor(at / bytesPerRow), col: at % bytesPerRow },
    onMove: ({ row, col }) => {
      const next = Math.min(bytes.length - 1, row * bytesPerRow + col);
      virtual.scrollToIndex(Math.floor(next / bytesPerRow));
      onOffsetChange(next);
    },
  });

  return (
    <div
      {...gridProps}
      ref={scroll}
      aria-readonly
      aria-rowcount={rowCount}
      aria-colcount={bytesPerRow + 1}
      className={cx("rn-hex", focused && "is-focused")}
    >
      <div role="presentation" style={{ position: "relative", height: virtual.totalHeight }}>
        {virtual.rows.map(({ index: row, start, size }) => {
          const first = row * bytesPerRow;
          const values = [...bytes.subarray(first, first + bytesPerRow)];
          return (
            <div
              key={row}
              role="row"
              aria-rowindex={row + 1}
              className="rn-hex__row"
              style={{ transform: `translateY(${String(start)}px)`, height: size }}
            >
              <span role="rowheader" aria-colindex={1} className="rn-hex__offset">
                {hex(first, digits)}
              </span>
              {values.map((byte, col) => {
                const here = first + col;
                const marked = highlight !== undefined && here >= highlight.start && here < highlight.end;
                return (
                  <span
                    key={here}
                    id={cellId(row, col)}
                    role="gridcell"
                    tabIndex={-1}
                    aria-colindex={col + 2}
                    aria-selected={marked}
                    aria-label={`${hex(byte, 2)}${printable(byte) ? `, ${String.fromCharCode(byte)}` : ""}, offset ${String(here)}`}
                    className={cx("rn-hex__byte", marked && "is-marked", here === at && "is-active")}
                    onPointerDown={() => {
                      onOffsetChange(here);
                    }}
                  >
                    {hex(byte, 2)}
                  </span>
                );
              })}
              <span
                aria-hidden="true"
                className="rn-hex__text"
                style={{ marginLeft: `calc(${String(bytesPerRow - values.length)} * var(--rn-hex-byte))` }}
              >
                {values.map((byte) => (printable(byte) ? String.fromCharCode(byte) : ".")).join("")}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
