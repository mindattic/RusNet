/// <reference types="electron" />
import { join } from "node:path";
import { type CaptureAddon, loadAddon } from "./addon";
import type { AddonState, WorkerEvent } from "./messages";
import { dissectors } from "./registry";
import { CaptureStoreService, type StorePort } from "./store/service";
import { loadStoreSettings } from "./store/settings";

/*
 * The capture worker: an Electron utility process that src/main/handlers/capture.ts starts and watches, with the app's
 * user-data folder as its argument. Its only way in is process.parentPort, which only the main process holds, and the
 * ports main attaches. It opens no interface by itself: it lists them, and a capture starts only when the user asks.
 */
const parent = process.parentPort;
const dataDir = process.argv[2];
if (dataDir === undefined) throw new Error("The capture worker needs the user-data folder as its argument.");

function post(event: WorkerEvent): void {
  parent.postMessage(event);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let addon: CaptureAddon | undefined;
let state: AddonState;
try {
  addon = loadAddon();
  state = { available: true };
} catch (error) {
  state = { available: false, message: messageOf(error) };
}

const store = new CaptureStoreService({
  post,
  indexDir: join(dataDir, "capture-index"),
  settings: loadStoreSettings(join(dataDir, "capture.json")),
  dissectors,
});

function sendInterfaces(): void {
  try {
    post({ type: "interfaces", interfaces: addon?.listInterfaces() ?? [] });
  } catch (error) {
    post({ type: "interfaces.error", message: messageOf(error) });
  }
}

/** Electron's port passes events, not messages, and can't transfer buffers, so they are copied. */
function storePort(port: Electron.MessagePortMain): StorePort {
  return {
    postMessage: (message) => {
      port.postMessage(message);
    },
    on: (event: "message" | "close", listener: (message?: unknown) => void) =>
      event === "message"
        ? port.on("message", ({ data }) => {
            listener(data);
          })
        : port.on("close", () => {
            listener();
          }),
  };
}

parent.on("message", ({ data, ports }) => {
  const type = typeof data === "object" && data !== null ? (data as { type?: unknown }).type : undefined;
  const [port] = ports;
  if (type === "attach" && port) {
    store.attach(storePort(port));
    port.start();
  } else if (type === "interfaces") sendInterfaces();
  else store.handleControl(data);
});

process.once("exit", () => {
  store.dispose();
});

post({ type: "ready", addon: state });
