import { readFileSync, writeFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { app } from "electron";
import type { ParamsOf, ResultOf, StateOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../contract/captureFiles";
import { loadCaptureSettings } from "../captureSettings";
import type { HandlerModule } from "../loadHandlers";
import { onCaptureWorker, sendToCaptureWorker } from "./capture";

type Contract = typeof contract;
type Opening = NonNullable<StateOf<Contract, "capture.opening">>;
type OpenFile = NonNullable<StateOf<Contract, "capture.file">>;

/** \\.\ and \\?\ name devices and pipes as well as files. */
const DEVICE_PATH = /^[\\/]{2}[.?][\\/]/;

function readRecent(file: string): string[] {
  try {
    const paths: unknown = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(paths) ? paths.filter((path): path is string => typeof path === "string") : [];
  } catch {
    // No file yet, or not JSON.
    return [];
  }
}

/**
 * Opens and closes capture files in the worker for the window, and remembers which were opened. The window may name any
 * path, but a path is only ever read by the worker, which refuses whatever isn't a capture.
 */
const register: HandlerModule = ({ host }) => {
  const dataDir = app.getPath("userData");
  const recentFile = join(dataDir, "recent-captures.json");
  const { recentCaptures } = loadCaptureSettings(join(dataDir, "capture.json"));
  let recent = readRecent(recentFile).slice(0, recentCaptures);
  let lastId = 0;
  let pending: { id: number; path: string } | undefined;
  let current: OpenFile | undefined;

  const setOpening = (opening: Opening | undefined): void => {
    host.setState("capture.opening", opening);
  };
  const setCurrent = (file: OpenFile | undefined): void => {
    current = file;
    host.setState("capture.file", file);
  };
  const showRecent = (): void => {
    host.setState(
      "capture.recent",
      recent.map((path) => ({ path, name: basename(path), folder: dirname(path) })) satisfies StateOf<
        Contract,
        "capture.recent"
      >,
    );
  };
  const setRecent = (paths: string[]): void => {
    recent = paths.slice(0, recentCaptures);
    showRecent();
    try {
      writeFileSync(recentFile, JSON.stringify(recent, null, 2), "utf8");
    } catch (error) {
      console.error("The recent capture files could not be saved.", error);
    }
  };
  const recentWithout = (path: string): string[] =>
    recent.filter((other) => other.toLowerCase() !== path.toLowerCase());

  const failOpening = (message: string): void => {
    if (!pending) return;
    host.emit("capture.openFailed", { name: basename(pending.path), message });
    pending = undefined;
    setOpening(undefined);
  };
  const cancelOpening = (): boolean => {
    if (!pending) return false;
    sendToCaptureWorker({ type: "store.cancel", id: pending.id });
    pending = undefined;
    setOpening(undefined);
    return true;
  };

  onCaptureWorker((news) => {
    switch (news.type) {
      case "store.unpacking":
        if (pending && news.id === pending.id) {
          const { bytesDone, bytesTotal } = news;
          setOpening({ name: basename(pending.path), bytesDone, bytesTotal });
        }
        break;
      case "store.opened": {
        const { id, storeId, path, fileBytes } = news;
        if (id === undefined) break;
        if (id !== pending?.id) {
          // Cancelled just as the worker finished opening it.
          sendToCaptureWorker({ type: "store.close", id: ++lastId, storeId });
          break;
        }
        pending = undefined;
        if (current) sendToCaptureWorker({ type: "store.close", id: ++lastId, storeId: current.storeId });
        setCurrent({
          storeId,
          name: basename(path),
          path,
          reading: true,
          frames: 0,
          bytesDone: 0,
          bytesTotal: fileBytes,
        });
        setOpening(undefined);
        setRecent([path, ...recentWithout(path)]);
        break;
      }
      case "store.progress":
        if (current?.storeId === news.storeId) {
          const { frames, bytesDone, bytesTotal } = news;
          setCurrent({ ...current, frames, bytesDone, bytesTotal });
        }
        break;
      case "store.done":
        if (current?.storeId === news.storeId) {
          const { frames, skippedBlocks, issue } = news;
          const skipped =
            skippedBlocks > 0
              ? `${String(skippedBlocks)} damaged ${skippedBlocks === 1 ? "block was" : "blocks were"} skipped.`
              : undefined;
          setCurrent({
            ...current,
            reading: false,
            frames,
            bytesDone: current.bytesTotal,
            issue: [issue?.message, skipped].filter(Boolean).join(" ") || undefined,
          });
        }
        break;
      case "store.closed":
        if (current?.storeId === news.storeId) setCurrent(undefined);
        break;
      case "store.error":
        if (news.id !== undefined && news.id === pending?.id) failOpening(news.message);
        else if (current && news.storeId === current.storeId) {
          setCurrent({ ...current, reading: false, issue: news.message });
        }
        break;
      case "stopped":
        failOpening("The capture worker stopped while it was opening the file.");
        if (current) {
          host.emit("capture.openFailed", {
            name: current.name,
            message: "The capture worker stopped, so the capture was closed.",
          });
          setCurrent(undefined);
        }
        break;
    }
  });

  setOpening(undefined);
  setCurrent(undefined);
  showRecent();

  type OpenResult = ResultOf<Contract, "capture.openFile">;
  host.mapMethod<ParamsOf<Contract, "capture.openFile">, OpenResult>("capture.openFile", async ({ path }) => {
    if (typeof path !== "string" || !isAbsolute(path) || DEVICE_PATH.test(path)) {
      return { ok: false, message: "That is not the path of a file." };
    }
    cancelOpening();
    const id = ++lastId;
    pending = { id, path };
    const stillPending = (): boolean => pending?.id === id;
    setOpening({ name: basename(path), bytesDone: 0, bytesTotal: 0 });

    let problem: string | undefined;
    try {
      if (!(await stat(path)).isFile()) problem = "That is not a file.";
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
      problem = missing ? "The file is no longer there." : error instanceof Error ? error.message : String(error);
      if (missing && recentWithout(path).length < recent.length) setRecent(recentWithout(path));
    }
    // Cancelled, or another file was opened meanwhile.
    if (!stillPending()) return { ok: true };
    if (problem === undefined && !sendToCaptureWorker({ type: "store.open", id, path })) {
      problem = "The capture worker isn't running; Settings > Capture says why.";
    }
    if (problem === undefined) return { ok: true };
    pending = undefined;
    setOpening(undefined);
    return { ok: false, message: problem };
  });

  host.mapMethod<Record<string, never>, ResultOf<Contract, "capture.closeFile">>("capture.closeFile", () => {
    if (cancelOpening()) return { ok: true };
    if (!current) return { ok: false };
    return { ok: sendToCaptureWorker({ type: "store.close", id: ++lastId, storeId: current.storeId }) };
  });

  host.mapMethod<Record<string, never>, ResultOf<Contract, "capture.clearRecent">>("capture.clearRecent", () => {
    setRecent([]);
    return { ok: true };
  });
};

export default register;
