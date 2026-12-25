import { useSyncExternalStore } from "react";

/** Bytes of the selected frame, counted from its start. */
export interface ByteRange {
  readonly offset: number;
  readonly length: number;
}

/** One line of the selected frame's details, and the bytes it describes. */
export interface FieldRef extends ByteRange {
  /** Which line it is, the same for the same frame every time. */
  readonly id: string;
  /** The field's filter name, such as "ip.src", when it has one. */
  readonly name?: string;
  readonly value?: string;
}

export interface CaptureSelection {
  /** The open capture the frame is in. */
  readonly storeId?: number;
  /** The frame's index, from 0. */
  readonly frame?: number;
  readonly field?: FieldRef;
  readonly bytes?: ByteRange;
}

let current: CaptureSelection = {};
const listeners = new Set<() => void>();

function publish(next: CaptureSelection): void {
  current = next;
  for (const listener of [...listeners]) listener();
}

/**
 * The selection bus: what is selected in the open capture. Panes publish here and follow it, so none knows another.
 * Selecting a frame drops the field and bytes of the one before; selecting a field selects its bytes.
 */
export const selection = {
  read: (): CaptureSelection => current,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  selectFrame(storeId: number, frame: number): void {
    if (current.storeId === storeId && current.frame === frame) return;
    publish({ storeId, frame });
  },
  selectField(field: FieldRef): void {
    publish({ ...current, field, bytes: { offset: field.offset, length: field.length } });
  },
  /** Bytes no field was found for; a pane that knows the field calls selectField. */
  selectBytes(bytes: ByteRange): void {
    publish({ ...current, field: undefined, bytes });
  },
  clear(): void {
    publish({});
  },
};

/** The selection, re-rendering when it changes. */
export function useCaptureSelection(): CaptureSelection {
  return useSyncExternalStore(selection.subscribe, selection.read);
}
