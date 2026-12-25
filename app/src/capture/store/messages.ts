import type { FrameSummary, TreeNode } from "../dissect/dissector";
import type { CaptureFormat, CaptureIssue } from "./scanner";

/** One line of the frame list. */
export interface FrameRow extends FrameSummary {
  /** Counts from 0. */
  index: number;
  /** Nanoseconds since 1970, or null when the file gave none. */
  timestampNs: bigint | null;
  interfaceId: number;
  capturedLength: number;
  originalLength: number;
}

/** Main to worker. Opening and closing are only possible here, so a renderer's port can't name a file to open. */
export type StoreControl =
  | { type: "store.open"; id: number; path: string }
  /** Gives up the "store.open" with this id while its file is unpacked; that open then ends in a "store.error". */
  | { type: "store.cancel"; id: number }
  | { type: "store.close"; id: number; storeId: number };

/** Worker to main, and to every attached port. */
export type StoreEvent =
  /** A gzip'd file is being unpacked, before it is opened. `bytesDone` and `bytesTotal` count compressed bytes. */
  | { type: "store.unpacking"; id?: number; bytesDone: number; bytesTotal: number }
  | { type: "store.opened"; id?: number; storeId: number; path: string; format: CaptureFormat; fileBytes: number }
  | { type: "store.progress"; storeId: number; frames: number; bytesDone: number; bytesTotal: number }
  | { type: "store.done"; storeId: number; frames: number; skippedBlocks: number; issue?: CaptureIssue }
  | { type: "store.closed"; id?: number; storeId: number }
  | StoreError;

export interface StoreError {
  type: "store.error";
  /** The request that failed, when one did. */
  id?: number;
  storeId?: number;
  message: string;
}

/** Over an attached port. A second request may be sent before the first is answered; `id` tells them apart. */
export type StoreRequest =
  | { type: "rows"; id: number; storeId: number; start: number; count: number }
  /** Ends a "rows" request early; its last batch then still arrives, marked `last`. */
  | { type: "cancel"; id: number }
  | { type: "frame"; id: number; storeId: number; index: number };

export type StoreReply =
  /** A range past the last frame, or longer than maxRowsPerRequest, is cut; `last` always marks the end. */
  | { type: "rows.batch"; id: number; storeId: number; start: number; rows: FrameRow[]; last: boolean }
  | ({ type: "frame.detail"; id: number; storeId: number } & FrameDetail)
  | StoreError;

export interface FrameDetail {
  row: FrameRow;
  tree: TreeNode[];
  bytes: Uint8Array<ArrayBuffer>;
  /** Captured bytes left out of `bytes` because the frame is larger than maxFrameBytes. */
  bytesOmitted: number;
}
