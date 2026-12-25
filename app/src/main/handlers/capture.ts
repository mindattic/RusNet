import { join } from "node:path";
import { type MessagePortMain, type UtilityProcess, app, utilityProcess } from "electron";
import type { ResultOf, StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../contract/capture";
import type { WorkerEvent, WorkerRequest } from "../../capture/messages";
import { loadCaptureSettings } from "../captureSettings";
import type { HandlerModule } from "../loadHandlers";

type Contract = typeof contract;
type WorkerState = StateOf<Contract, "capture.worker">;
type Interfaces = StateOf<Contract, "capture.interfaces">;

/** Built beside this file's bundle by the capture-worker entry in mindattic-electron.config.js. */
const WORKER = join(import.meta.dirname, "capture-worker.js");

/** The running worker, once it is ready. */
let ready: UtilityProcess | undefined;

/**
 * Sends the worker a request, for the main process's other handlers; false when no worker is ready to take it. Whoever
 * holds the port of an "attach" can read every open capture, so give one only to the app's own window.
 */
export function sendToCaptureWorker(request: WorkerRequest, ports: MessagePortMain[] = []): boolean {
  ready?.postMessage(request, ports);
  return ready !== undefined;
}

/** What the worker sends, and "stopped" when it ended, with everything it had open. */
export type CaptureWorkerNews = WorkerEvent | { type: "stopped" };

const listeners = new Set<(news: CaptureWorkerNews) => void>();

/** Calls `listener` with everything the running worker sends, for the main process's other handlers. */
export function onCaptureWorker(listener: (news: CaptureWorkerNews) => void): void {
  listeners.add(listener);
}

function tell(news: CaptureWorkerNews): void {
  for (const listener of listeners) listener(news);
}

/** What the worker gets of the app's environment: enough for Windows to load DLLs, and nothing private. */
function workerEnv(): Record<string, string> {
  const { SystemRoot } = process.env;
  return SystemRoot ? { SystemRoot } : {};
}

/** Starts the capture worker with the app, and starts it again when it stops, until it stops too often. */
const register: HandlerModule = ({ host }) => {
  const dataDir = app.getPath("userData");
  const settings = loadCaptureSettings(join(dataDir, "capture.json"));
  let worker: UtilityProcess | undefined;
  let exits: number[] = [];
  let restarts = 0;
  let quitting = false;

  const setWorker = (state: Omit<WorkerState, "restarts">): void => {
    host.setState("capture.worker", { ...state, restarts } satisfies WorkerState);
  };
  const setInterfaces = (interfaces: Interfaces): void => {
    host.setState("capture.interfaces", interfaces);
  };

  const start = (): void => {
    if (quitting) return;
    setWorker({ status: "starting", canCapture: false });
    const child = utilityProcess.fork(WORKER, [dataDir], {
      serviceName: "RusNet Capture",
      env: workerEnv(),
      cwd: import.meta.dirname.includes(".asar") ? process.resourcesPath : import.meta.dirname,
    });
    worker = child;
    const readyTimer = setTimeout(() => child.kill(), settings.workerReadyTimeoutMs);
    child.on("message", (event: WorkerEvent) => {
      // One still on its way when the worker stopped must not make it look alive.
      if (worker !== child) return;
      if (event.type === "ready") {
        clearTimeout(readyTimer);
        const { addon } = event;
        ready = child;
        setWorker({
          status: "ready",
          pid: child.pid,
          canCapture: addon.available,
          message: addon.available ? undefined : addon.message,
        });
        if (addon.available) sendToCaptureWorker({ type: "interfaces" });
      } else if (event.type === "interfaces") {
        setInterfaces(event.interfaces);
        setWorker({ status: "ready", pid: child.pid, canCapture: true });
      } else if (event.type === "interfaces.error") {
        setInterfaces([]);
        setWorker({
          status: "ready",
          pid: child.pid,
          canCapture: true,
          message: `The interfaces could not be listed: ${event.message}`,
        });
      }
      tell(event);
    });
    child.once("exit", (code) => {
      clearTimeout(readyTimer);
      worker = ready = undefined;
      setInterfaces([]);
      tell({ type: "stopped" });
      if (!quitting) restartLater(code);
    });
  };

  const restartLater = (code: number): void => {
    const now = Date.now();
    exits = [...exits.filter((at) => now - at < settings.workerExitWindowMs), now];
    if (exits.length >= settings.workerMaxExits) {
      setWorker({
        status: "failed",
        canCapture: false,
        message: `The capture worker stopped ${String(exits.length)} times in a short while (last exit code ${String(code)}), so it was not started again.`,
      });
      return;
    }
    restarts += 1;
    setWorker({
      status: "restarting",
      canCapture: false,
      message: `The capture worker stopped (exit code ${String(code)}).`,
    });
    const delay = settings.workerRestartDelayMs * 2 ** (exits.length - 1);
    setTimeout(start, Math.min(delay, settings.workerRestartMaxDelayMs));
  };

  setWorker({ status: "starting", canCapture: false });
  setInterfaces([]);

  host.mapMethod<Record<string, never>, ResultOf<Contract, "capture.refreshInterfaces">>(
    "capture.refreshInterfaces",
    () => ({ ok: sendToCaptureWorker({ type: "interfaces" }) }),
  );

  host.mapMethod<Record<string, never>, ResultOf<Contract, "capture.restartWorker">>("capture.restartWorker", () => {
    if (host.getState<WorkerState>("capture.worker")?.status !== "failed") return { ok: false };
    exits = [];
    start();
    return { ok: true };
  });

  app.once("will-quit", () => {
    quitting = true;
    worker?.kill();
  });
  void app.whenReady().then(start);
};

export default register;
