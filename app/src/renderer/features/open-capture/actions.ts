/** What the File menu's commands do. OpenCaptureStatus, which is always mounted and can call the host, provides it. */
export interface OpenCaptureActions {
  readonly choose: () => void;
  readonly showRecent: () => void;
  readonly close: () => void;
}

let current: OpenCaptureActions | undefined;

/** Puts the actions in place; returns what takes them away again. */
export function provideActions(actions: OpenCaptureActions): () => void {
  current = actions;
  return () => {
    if (current === actions) current = undefined;
  };
}

export function runAction(name: keyof OpenCaptureActions): void {
  current?.[name]();
}
