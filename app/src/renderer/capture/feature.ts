import type { ComponentType } from "react";
import type { Contributions, PageProps } from "@mindattic/electron-shell";
import type { CaptureSelection } from "./selection";

/** What every capture contribution has: an id unique in its kind, and an order (lowest first, then folder name). */
interface Item {
  readonly id: string;
  readonly order?: number;
}

/** The Capture page's three places for panes. */
export type PaneSlot = "list" | "details" | "bytes";

/** A pane of the Capture page. Several in one slot show as tabs. */
export interface CapturePane extends Item {
  readonly slot: PaneSlot;
  readonly title: string;
  readonly component: ComponentType;
}

/** A statistics view: a page at /statistics/<id>, opened by the command "Statistics: <title>". */
export interface StatsView extends Item {
  readonly title: string;
  /** The command's default shortcut, e.g. "CmdOrCtrl+Shift+E". */
  readonly accelerator?: string;
  readonly component: ComponentType<PageProps>;
}

/** One row of the packet list, as the capture worker sends it. */
export interface PacketRow {
  /** From 0. */
  readonly index: number;
  /** Nanoseconds since 1970, or null when the file gave none. */
  readonly timestampNs: bigint | null;
  readonly interfaceId: number;
  readonly capturedLength: number;
  readonly originalLength: number;
  readonly protocol: string;
  readonly source: string;
  readonly destination: string;
  readonly info: string;
}

export interface PacketColumn extends Item {
  readonly title: string;
  /** Default "start". */
  readonly align?: "start" | "end";
  readonly text: (row: PacketRow) => string;
}

/** An item of the Capture page's context menu. */
export interface CaptureMenuItem extends Item {
  readonly label: string;
  /** Whether it applies to what is selected. */
  readonly when: (selection: CaptureSelection) => boolean;
  readonly run: (selection: CaptureSelection) => void;
}

/** Names addresses. The first provider in order that knows one wins. */
export interface NameProvider extends Item {
  /** `kind` says what `value` is, such as "ip" or "mac". */
  readonly resolve: (kind: string, value: string) => string | undefined;
}

/**
 * The default export of features/<name>/index.ts(x). Pages, commands (with their shortcuts), settings sections, menus
 * and status items are the kit's own contributions; the rest belong to the Capture page.
 */
export interface Feature extends Contributions {
  readonly panes?: readonly CapturePane[];
  readonly statsViews?: readonly StatsView[];
  readonly columns?: readonly PacketColumn[];
  readonly contextMenu?: readonly CaptureMenuItem[];
  readonly nameProviders?: readonly NameProvider[];
}
