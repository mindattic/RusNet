import { closeSync, fstatSync, openSync, readSync, rmSync } from "node:fs";
import type { Dispatcher } from "../dissect/dispatcher";
import type { FrameMeta } from "../dissect/dissector";
import { FileWindow } from "./fileWindow";
import { FrameIndex, type FrameRecord } from "./frameIndex";
import { NANOSECOND_TICKS, timestampOf, type CaptureInterface } from "./interfaces";
import type { FrameDetail, FrameRow } from "./messages";
import { CaptureScanner, type CaptureFormat, type CaptureIssue } from "./scanner";
import type { StoreSettings } from "./settings";
import { PcapngWriter, type FrameToWrite, type InterfaceToWrite } from "./writer";

export interface StoreOptions {
  settings: StoreSettings;
  dispatcher: Dispatcher;
  /** Where the temporary index goes; the file must not exist yet. */
  indexPath: string;
}

/** Where a compressed capture was unpacked to. The store deletes that file when it closes. */
export interface Unpacked {
  path: string;
  /** Why only part of it could be unpacked. */
  issue?: CaptureIssue;
}

/**
 * The frames of one capture file, found through an index on disk. The capture file stays the only copy of the bytes:
 * rows and details are read from it and dissected when they are asked for.
 */
export class FrameStore {
  private closed = false;
  private readonly rowWindow: FileWindow;

  private constructor(
    readonly path: string,
    readonly format: CaptureFormat,
    private readonly fd: number,
    private readonly index: FrameIndex,
    private readonly interfaces: CaptureInterface[],
    private readonly options: StoreOptions,
    private readonly source: { scanner: CaptureScanner; bytes: number } | { writer: PcapngWriter },
    private readonly unpacked?: Unpacked,
  ) {
    this.rowWindow = new FileWindow(fd, 0, options.settings.rowReadBytes);
  }

  /**
   * Opens a pcap or pcapng file. Nothing is indexed until indexSome() is called. With `unpacked`, the frames come from
   * that file and `path` is the compressed one it was made from; when this throws, the caller still owns `unpacked`.
   */
  static open(path: string, options: StoreOptions, unpacked?: Unpacked): FrameStore {
    const fd = openSync(unpacked?.path ?? path, "r");
    let index: FrameIndex | undefined;
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile()) throw new Error("That is not a file.");
      const { settings } = options;
      index = new FrameIndex(options.indexPath, settings.indexBufferRecords);
      const interfaces: CaptureInterface[] = [];
      const window = new FileWindow(fd, stat.size, settings.readChunkBytes);
      const scanner = new CaptureScanner(window, index, interfaces, settings);
      const source = { scanner, bytes: stat.size };
      return new FrameStore(path, scanner.format, fd, index, interfaces, options, source, unpacked);
    } catch (error) {
      index?.close();
      closeSync(fd);
      throw error;
    }
  }

  /** Starts a new pcapng file that append() adds to; its frames can be read back while it grows. */
  static create(path: string, interfaces: readonly InterfaceToWrite[], options: StoreOptions): FrameStore {
    const writer = new PcapngWriter(path, { bufferBytes: options.settings.writeBufferBytes });
    let fd: number | undefined;
    try {
      for (const source of interfaces) writer.addInterface(source);
      fd = openSync(path, "r");
      const index = new FrameIndex(options.indexPath, options.settings.indexBufferRecords);
      const known = interfaces.map((source) => ({
        ...source,
        snapLength: source.snapLength ?? 0,
        clock: NANOSECOND_TICKS,
      }));
      return new FrameStore(path, "pcapng", fd, index, known, options, { writer });
    } catch (error) {
      if (fd !== undefined) closeSync(fd);
      writer.close();
      throw error;
    }
  }

  get frames(): number {
    return this.index.count;
  }

  get bytesTotal(): number {
    return "scanner" in this.source ? this.source.bytes : this.source.writer.size;
  }

  get bytesDone(): number {
    return "scanner" in this.source ? this.source.scanner.position : this.source.writer.size;
  }

  get issue(): CaptureIssue | undefined {
    return this.unpacked?.issue ?? ("scanner" in this.source ? this.source.scanner.issue : undefined);
  }

  get skippedBlocks(): number {
    return "scanner" in this.source ? this.source.scanner.skippedBlocks : 0;
  }

  /** Indexes for about one slice of time; returns true once the whole file is done. */
  indexSome(): boolean {
    if (!("scanner" in this.source)) return true;
    return this.source.scanner.run(performance.now() + this.options.settings.indexSliceMs);
  }

  append(frame: FrameToWrite & { interfaceId: number }): void {
    if (!("writer" in this.source)) throw new Error("Frames can only be added to a capture that is being recorded.");
    const offset = this.source.writer.write(frame);
    const high = Number(frame.timestampNs >> 32n);
    const low = Number(frame.timestampNs & 0xffff_ffffn);
    const original = frame.originalLength ?? frame.data.length;
    this.index.add(offset, high, low, frame.data.length, original, frame.interfaceId, 0);
  }

  /** The caller bounds `count`; a range past the last frame is cut. */
  readRows(start: number, count: number): FrameRow[] {
    this.syncReader();
    const { dispatcher, settings } = this.options;
    return this.index.read(start, count).map((record, position) => {
      const meta = this.describe(start + position, record);
      const wanted = Math.min(record.capturedLength, settings.summaryBytes);
      const at = this.rowWindow.ensure(record.dataOffset, wanted);
      if (at < 0) {
        const info = "[The file no longer holds this frame]";
        return rowOf(meta, { protocol: "", source: "", destination: "", info });
      }
      return rowOf(meta, dispatcher.summarize(meta, this.rowWindow.buffer.subarray(at, at + wanted)));
    });
  }

  readFrame(index: number): FrameDetail {
    this.syncReader();
    const [record] = this.index.read(index, 1);
    if (!record) throw new RangeError(`There is no frame ${String(index)}.`);
    const length = Math.min(record.capturedLength, this.options.settings.maxFrameBytes);
    const bytes = new Uint8Array(length);
    for (let done = 0; done < length;) {
      const read = readSync(this.fd, bytes, done, length - done, record.dataOffset + done);
      if (read === 0) throw new Error("The file no longer holds this frame; it was changed after it was opened.");
      done += read;
    }
    const meta = this.describe(index, record);
    const { summary, tree } = this.options.dispatcher.dissect(meta, bytes);
    return { row: rowOf(meta, summary), tree, bytes, bytesOmitted: record.capturedLength - length };
  }

  /** Closes the files and deletes the index and the unpacked copy. The capture file stays. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      if ("writer" in this.source) this.source.writer.close();
    } finally {
      closeSync(this.fd);
      this.index.close();
      if (this.unpacked) rmSync(this.unpacked.path, { force: true });
    }
  }

  /** Frames still in the writer's buffer must reach the file before they can be read from it. */
  private syncReader(): void {
    if ("writer" in this.source && this.rowWindow.limit < this.source.writer.size) this.source.writer.flush();
    this.rowWindow.limit = this.bytesTotal;
  }

  private describe(index: number, record: FrameRecord): FrameMeta {
    const source = this.interfaces[record.interfaceId];
    if (!source) throw new Error(`Frame ${String(index)} names an unknown interface.`);
    return {
      index,
      linkType: source.linkType,
      timestampNs: timestampOf(record, source.clock),
      interfaceId: record.interfaceId,
      capturedLength: record.capturedLength,
      originalLength: record.originalLength,
    };
  }
}

function rowOf(meta: FrameMeta, summary: Pick<FrameRow, "protocol" | "source" | "destination" | "info">): FrameRow {
  return {
    index: meta.index,
    timestampNs: meta.timestampNs,
    interfaceId: meta.interfaceId,
    capturedLength: meta.capturedLength,
    originalLength: meta.originalLength,
    ...summary,
  };
}
