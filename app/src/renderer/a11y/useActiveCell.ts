import { useId, useState, type KeyboardEvent } from "react";

export interface Cell {
  readonly row: number;
  readonly col: number;
}

export interface GridSize {
  readonly rows: number;
  readonly cols: number;
  /** Rows PageUp and PageDown move. */
  readonly page: number;
  /** Left and Right run on into the next row, as bytes do. */
  readonly wrap?: boolean;
}

/** The cell a WAI-ARIA grid key moves to from `at`, or undefined for any other key. */
export function moveCell(
  key: string,
  ctrl: boolean,
  at: Cell,
  { rows, cols, page, wrap = false }: GridSize,
): Cell | undefined {
  const lastRow = rows - 1;
  const lastCol = cols - 1;
  const clampRow = (row: number) => Math.max(0, Math.min(lastRow, row));
  switch (key) {
    case "ArrowUp":
      return { row: clampRow(at.row - 1), col: at.col };
    case "ArrowDown":
      return { row: clampRow(at.row + 1), col: at.col };
    case "PageUp":
      return { row: clampRow(at.row - page), col: at.col };
    case "PageDown":
      return { row: clampRow(at.row + page), col: at.col };
    case "ArrowLeft":
      if (at.col > 0) return { row: at.row, col: at.col - 1 };
      return wrap && at.row > 0 ? { row: at.row - 1, col: lastCol } : at;
    case "ArrowRight":
      if (at.col < lastCol) return { row: at.row, col: at.col + 1 };
      return wrap && at.row < lastRow ? { row: at.row + 1, col: 0 } : at;
    case "Home":
      return { row: ctrl ? 0 : at.row, col: 0 };
    case "End":
      return { row: ctrl ? lastRow : at.row, col: lastCol };
    default:
      return undefined;
  }
}

/**
 * Keyboard and ARIA for a grid drawn by the app (the traffic matrix, the hex pane): one tab stop that points at the
 * active cell. Tables of records use the kit's DataGrid and trees its TreeView, which already do this.
 */
export function useActiveCell({
  size,
  cell,
  label,
  onMove,
  onActivate,
}: {
  size: GridSize;
  cell: Cell;
  label: string;
  onMove: (cell: Cell) => void;
  onActivate?: (cell: Cell) => void;
}) {
  const prefix = useId();
  const [focused, setFocused] = useState(false);
  const cellId = (row: number, col: number) => `${prefix}-${String(row)}-${String(col)}`;
  const filled = size.rows > 0 && size.cols > 0;

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.shiftKey || !filled) return;
    if (onActivate && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      onActivate(cell);
      return;
    }
    const next = moveCell(event.key, event.ctrlKey, cell, size);
    if (!next) return;
    event.preventDefault();
    onMove(next);
  };

  return {
    focused,
    cellId,
    gridProps: {
      role: filled ? "grid" : "group",
      "aria-label": label,
      "aria-activedescendant": filled ? cellId(cell.row, cell.col) : undefined,
      tabIndex: 0,
      onKeyDown,
      onFocus: () => {
        setFocused(true);
      },
      onBlur: () => {
        setFocused(false);
      },
    },
  };
}
