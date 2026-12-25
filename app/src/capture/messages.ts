import type { StoreControl, StoreEvent } from "./store/messages";

/** A network interface as the capture library names it. */
export interface CaptureInterface {
  /** The library's own name for it, e.g. \Device\NPF_{...}. Unique. */
  name: string;
  /** What people know it by; empty when the system gives none. */
  description: string;
  addresses: string[];
  loopback: boolean;
}

/** Whether live capture can work in this worker. Without it, the worker still runs for everything else. */
export type AddonState = { available: true } | { available: false; message: string };

/** Main to worker. "attach" carries one MessagePort, whose holder can then read frames; see store/messages.ts. */
export type WorkerRequest = { type: "interfaces" } | { type: "attach" } | StoreControl;

/** Worker to main. "ready" comes once, first. The store's events also go to every attached port. */
export type WorkerEvent =
  | { type: "ready"; addon: AddonState }
  | { type: "interfaces"; interfaces: CaptureInterface[] }
  | { type: "interfaces.error"; message: string }
  | StoreEvent;
