import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { Dispatcher } from "../dissect/dispatcher";
import type { Dissector } from "../dissect/dissector";
import { FrameStore, type Unpacked } from "./frameStore";
import { gunzipTo, isGzip } from "./gunzip";
import type { StoreEvent, StoreReply } from "./messages";
import { resolveStoreSettings, type StoreSettings } from "./settings";
import type { FrameToWrite, InterfaceToWrite } from "./writer";

/** The part of a MessagePort the service uses; worker.ts makes one of Electron's MessagePortMain. */
export interface StorePort {
  postMessage(message: StoreEvent | StoreReply, transfer?: ArrayBuffer[]): void;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "close", listener: () => void): unknown;
}

export interface StoreServiceOptions {
  /** Sends an event to the main process. */
  post: (event: StoreEvent) => void;
  /** Folder for the temporary files, indexes and unpacked captures; created when missing. */
  indexDir: string;
  /** Any subset of StoreSettings; see settings.ts. */
  settings?: unknown;
  dissectors?: Iterable<Dissector>;
}

export interface LiveStore {
  storeId: number;
  append(frame: FrameToWrite & { interfaceId: number }): void;
}

const TEMPORARY_FILE = /^rusnet-(\d+)-[0-9a-f-]+\.(?:idx|unpacked)$/;
const CONTROLS: readonly unknown[] = ["store.open", "store.cancel", "store.close"];

/**
 * The frame store as the capture worker offers it: open captures on one side, attached ports asking for rows and
 * frames on the other. Indexing runs in short slices, so requests are answered while a large file is still being read.
 * Nothing here throws because of a message or a file; failures are answered with "store.error".
 */
export class CaptureStoreService {
  readonly settings: StoreSettings;
  private readonly dispatcher: Dispatcher;
  private readonly stores = new Map<number, FrameStore>();
  private readonly ports = new Set<StorePort>();
  private readonly opening = new Set<{ id: number | undefined; abort: AbortController }>();
  private lastStoreId = 0;

  constructor(private readonly options: StoreServiceOptions) {
    this.settings = resolveStoreSettings(options.settings);
    this.dispatcher = new Dispatcher(this.settings, options.dissectors);
    mkdirSync(options.indexDir, { recursive: true });
    this.deleteStaleFiles();
  }

  /** Handles a message from the main process; returns false when it isn't one of the store's. */
  handleControl(message: unknown): boolean {
    if (!isRecord(message) || !CONTROLS.includes(message.type)) return false;
    const id = asCount(message.id);
    const fail = (error: unknown): void => {
      this.broadcast({ type: "store.error", id, message: messageOf(error) });
    };
    try {
      if (message.type === "store.close") this.close(asCount(message.storeId) ?? -1, id);
      else if (message.type === "store.cancel") this.cancelOpen(id);
      else if (typeof message.path === "string") this.open(message.path, id).catch(fail);
      else throw new TypeError("store.open needs a path.");
    } catch (error) {
      fail(error);
    }
    return true;
  }

  /** Answers rows, cancel and frame requests that arrive on the port, until it closes. */
  attach(port: StorePort): void {
    this.ports.add(port);
    const running = new Map<number, { cancelled: boolean }>();
    port.on("message", (message) => {
      if (!isRecord(message)) return;
      const id = asCount(message.id);
      if (id === undefined) {
        port.postMessage({ type: "store.error", message: "A request needs an id." });
        return;
      }
      if (message.type === "cancel") {
        const job = running.get(id);
        if (job) job.cancelled = true;
        return;
      }
      const fail = (error: unknown): void => {
        port.postMessage({ type: "store.error", id, storeId: asCount(message.storeId), message: messageOf(error) });
      };
      if (message.type === "frame") {
        try {
          this.sendFrame(port, id, message);
        } catch (error) {
          fail(error);
        }
      } else if (message.type === "rows") {
        if (running.has(id)) {
          fail(new Error(`Request ${String(id)} is still running.`));
          return;
        }
        const job = { cancelled: false };
        running.set(id, job);
        void this.sendRows(port, id, message, job)
          .catch(fail)
          .finally(() => running.delete(id));
      } else fail(new Error("Unknown request."));
    });
    port.on("close", () => {
      this.ports.delete(port);
      for (const job of running.values()) job.cancelled = true;
    });
  }

  /**
   * Opens a capture file, unpacking it first when it is gzip'd, and starts indexing it. Rejects when it can't be opened,
   * isn't a capture, or is given up with cancelOpen(id).
   */
  async open(path: string, id?: number): Promise<number> {
    const job = { id, abort: new AbortController() };
    this.opening.add(job);
    try {
      const { signal } = job.abort;
      const unpacked = (await isGzip(path)) ? await this.unpack(path, id, signal) : undefined;
      let store: FrameStore;
      try {
        signal.throwIfAborted();
        store = FrameStore.open(path, this.storeOptions(), unpacked);
      } catch (error) {
        if (unpacked) rmSync(unpacked.path, { force: true });
        throw error;
      }
      const storeId = this.add(store, id);
      void this.index(storeId, store);
      return storeId;
    } finally {
      this.opening.delete(job);
    }
  }

  /** Gives up every open() with this id that hasn't finished. */
  cancelOpen(id: number | undefined): void {
    for (const job of this.opening) if (job.id === id) job.abort.abort();
  }

  /** Starts recording to a new pcapng file. Throws when the file exists already. */
  openLive(target: { path: string; interfaces: readonly InterfaceToWrite[] }): LiveStore {
    const store = FrameStore.create(target.path, target.interfaces, this.storeOptions());
    const storeId = this.add(store);
    let announced = performance.now();
    return {
      storeId,
      append: (frame) => {
        store.append(frame);
        const now = performance.now();
        if (now - announced < this.settings.progressIntervalMs) return;
        announced = now;
        this.announceProgress(storeId, store);
      },
    };
  }

  /** Closes one store. A recorded capture is complete on disk when this returns. */
  close(storeId: number, id?: number): void {
    const store = this.storeFor(storeId);
    this.stores.delete(storeId);
    store.close();
    this.broadcast({ type: "store.closed", id, storeId });
  }

  dispose(): void {
    for (const { abort } of this.opening) abort.abort();
    for (const store of this.stores.values()) {
      try {
        store.close();
      } catch (error) {
        this.broadcast({ type: "store.error", message: messageOf(error) });
      }
    }
    this.stores.clear();
  }

  private async unpack(path: string, id: number | undefined, signal: AbortSignal): Promise<Unpacked> {
    const bytesTotal = statSync(path).size;
    const target = this.temporaryPath("unpacked");
    const onProgress = (bytesDone: number): void => {
      this.broadcast({ type: "store.unpacking", id, bytesDone, bytesTotal });
    };
    const issue = await gunzipTo(path, target, { settings: this.settings, signal, onProgress });
    return { path: target, issue };
  }

  private add(store: FrameStore, id?: number): number {
    const storeId = ++this.lastStoreId;
    this.stores.set(storeId, store);
    const { path, format, bytesTotal: fileBytes } = store;
    this.broadcast({ type: "store.opened", id, storeId, path, format, fileBytes });
    return storeId;
  }

  private async index(storeId: number, store: FrameStore): Promise<void> {
    try {
      let announced = performance.now();
      while (this.stores.get(storeId) === store && !store.indexSome()) {
        if (performance.now() - announced >= this.settings.progressIntervalMs) {
          announced = performance.now();
          this.announceProgress(storeId, store);
        }
        await nextTurn();
      }
      if (this.stores.get(storeId) !== store) return;
      const { frames, skippedBlocks, issue } = store;
      this.broadcast({ type: "store.done", storeId, frames, skippedBlocks, issue });
    } catch (error) {
      // Such as a full disk. The frames indexed so far stay readable.
      this.broadcast({ type: "store.error", storeId, message: messageOf(error) });
    }
  }

  private async sendRows(
    port: StorePort,
    id: number,
    request: Record<string, unknown>,
    job: { cancelled: boolean },
  ): Promise<void> {
    const start = asCount(request.start);
    const count = asCount(request.count);
    if (start === undefined || count === undefined) throw new TypeError("rows needs a start and a count.");
    const storeId = asCount(request.storeId) ?? -1;
    const end = Math.min(start + Math.min(count, this.settings.maxRowsPerRequest), this.storeFor(storeId).frames);
    for (let from = start; ;) {
      const size = job.cancelled ? 0 : Math.max(0, Math.min(this.settings.rowBatchSize, end - from));
      const rows = size === 0 ? [] : this.storeFor(storeId).readRows(from, size);
      const last = size === 0 || from + size >= end;
      port.postMessage({ type: "rows.batch", id, storeId, start: from, rows, last });
      if (last) return;
      from += size;
      await nextTurn();
    }
  }

  private sendFrame(port: StorePort, id: number, request: Record<string, unknown>): void {
    const index = asCount(request.index);
    if (index === undefined) throw new TypeError("frame needs an index.");
    const storeId = asCount(request.storeId) ?? -1;
    const detail = this.storeFor(storeId).readFrame(index);
    port.postMessage({ type: "frame.detail", id, storeId, ...detail }, [detail.bytes.buffer]);
  }

  private storeFor(storeId: number): FrameStore {
    const store = this.stores.get(storeId);
    if (!store) throw new Error("That capture is not open.");
    return store;
  }

  private announceProgress(storeId: number, store: FrameStore): void {
    const { frames, bytesDone, bytesTotal } = store;
    this.broadcast({ type: "store.progress", storeId, frames, bytesDone, bytesTotal });
  }

  private broadcast(event: StoreEvent): void {
    this.options.post(event);
    for (const port of this.ports) port.postMessage(event);
  }

  private storeOptions(): { settings: StoreSettings; dispatcher: Dispatcher; indexPath: string } {
    return { settings: this.settings, dispatcher: this.dispatcher, indexPath: this.temporaryPath("idx") };
  }

  private temporaryPath(extension: "idx" | "unpacked"): string {
    return join(this.options.indexDir, `rusnet-${String(process.pid)}-${randomUUID()}.${extension}`);
  }

  /** Removes files left behind by a RusNet process that ended without closing its captures. */
  private deleteStaleFiles(): void {
    for (const name of readdirSync(this.options.indexDir)) {
      const pid = Number(TEMPORARY_FILE.exec(name)?.[1] ?? process.pid);
      if (pid === process.pid || isRunning(pid)) continue;
      try {
        rmSync(join(this.options.indexDir, name), { force: true });
      } catch {
        // Still held open by something; the next start tries again.
      }
    }
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A whole number from 0 up, or undefined for anything else. */
function asCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
