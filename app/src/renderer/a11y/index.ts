/*
 * The accessibility layer every page and pane builds on (WCAG 2.2 AA).
 *
 * - A page is a PageFrame holding side-by-side Panes, one of them `main`. That gives it F6, the skip button, the live
 *   regions, Alt+S and the shortcut list. A new key goes in shortcuts.ts.
 * - Records are the kit's DataGrid (it sets aria-rowcount and aria-rowindex for virtual rows), a dissection is its
 *   TreeView, a filter bar its Combo. Bytes are HexGrid. Marks in a graph use useActiveOptions, cells useActiveCell.
 * - Nothing speaks except through announce (throttled), announceNow (the user asked) and announceAlert (interrupts).
 *   Live capture never announces packets: it puts its numbers in PageFrame's `summary`.
 * - Anything that moves on its own asks usePrefersReducedMotion.
 * - A traffic colour is CATEGORY_COLOR (a kit token, named in TRAFFIC_TOKENS) and always comes with its CATEGORY_CUE; a
 *   new graph colour gets a row in viewPairs.
 * - Pointer targets are at least 24 by 24 px (2.5.8), and whatever dragging does a button does too (2.5.7).
 * - Elevation and any other sign-in is left to Windows' own prompt; never ask for a password or a puzzle (3.3.8).
 */
export { PageFrame, type PageFrameProps } from "./PageFrame";
export { Pane, focusMainPane, focusPane, type PaneProps } from "./panes";
export { announce, announceAlert, announceNow, type AnnounceOptions } from "./announcer";
export { useActiveOptions, type ActiveOption } from "./useActiveOptions";
export { useActiveCell, type Cell, type GridSize } from "./useActiveCell";
export { HexGrid } from "./HexGrid";
export { CATEGORY_CUE, CategoryTag } from "./category";
export { usePrefersReducedMotion } from "./motion";
export { useA11ySettings, A11Y_DEFAULTS, type A11ySettings } from "./settings";
export { SHORTCUTS } from "./shortcuts";
