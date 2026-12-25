import { closeSync, openSync, readSync, rmSync, writeSync } from "node:fs";

const RECORD_BYTES = 32;

/** Set when the file gave the frame no timestamp (a pcapng simple packet block). */
export const FLAG_NO_TIMESTAMP = 1;

/** Where one frame is in its capture file. The timestamp stays in the file's own units; see interfaces.ts. */
export interface FrameRecord {
  dataOffset: number;
  timeHigh: number;
  timeLow: number;
  capturedLength: number;
  originalLength: number;
  interfaceId: number;
  flags: number;
}

/**
 * One 32-byte record per frame, in a file, so a capture of many millions of frames costs disk instead of memory.
 * Only the newest records are buffered. The file is temporary: close() deletes it.
 */
export class FrameIndex {
  private readonly fd: number;
  private readonly pending: Buffer;
  private readonly view: DataView;
  private pendingCount = 0;
  private storedCount = 0;
  private closed = false;

  constructor(
    private readonly path: string,
    bufferRecords: number,
  ) {
    this.fd = openSync(path, "wx+");
    this.pending = Buffer.allocUnsafeSlow(bufferRecords * RECORD_BYTES);
    this.view = new DataView(this.pending.buffer, this.pending.byteOffset, this.pending.length);
  }

  get count(): number {
    return this.storedCount + this.pendingCount;
  }

  add(
    dataOffset: number,
    timeHigh: number,
    timeLow: number,
    capturedLength: number,
    originalLength: number,
    interfaceId: number,
    flags: number,
  ): void {
    if ((this.pendingCount + 1) * RECORD_BYTES > this.pending.length) this.flush();
    const at = this.pendingCount * RECORD_BYTES;
    this.view.setFloat64(at, dataOffset, true);
    this.view.setUint32(at + 8, timeHigh, true);
    this.view.setUint32(at + 12, timeLow, true);
    this.view.setUint32(at + 16, capturedLength, true);
    this.view.setUint32(at + 20, originalLength, true);
    this.view.setUint32(at + 24, interfaceId, true);
    this.view.setUint32(at + 28, flags, true);
    this.pendingCount++;
  }

  /** Records `start` up to `start + count`, cut to what exists. The caller bounds `count`. */
  read(start: number, count: number): FrameRecord[] {
    const available = Math.max(0, Math.min(count, this.count - start));
    if (available === 0) return [];
    if (start + available > this.storedCount) this.flush();
    const bytes = Buffer.allocUnsafe(available * RECORD_BYTES);
    let done = 0;
    while (done < bytes.length) {
      const read = readSync(this.fd, bytes, done, bytes.length - done, start * RECORD_BYTES + done);
      if (read === 0) throw new Error("The frame index file is shorter than expected.");
      done += read;
    }
    const records: FrameRecord[] = [];
    for (let at = 0; at < bytes.length; at += RECORD_BYTES) {
      records.push({
        dataOffset: bytes.readDoubleLE(at),
        timeHigh: bytes.readUInt32LE(at + 8),
        timeLow: bytes.readUInt32LE(at + 12),
        capturedLength: bytes.readUInt32LE(at + 16),
        originalLength: bytes.readUInt32LE(at + 20),
        interfaceId: bytes.readUInt32LE(at + 24),
        flags: bytes.readUInt32LE(at + 28),
      });
    }
    return records;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    closeSync(this.fd);
    rmSync(this.path, { force: true });
  }

  private flush(): void {
    const length = this.pendingCount * RECORD_BYTES;
    let done = 0;
    // Rewriting from the same position is safe if a write fails half way (a full disk) and is tried again.
    while (done < length) {
      done += writeSync(this.fd, this.pending, done, length - done, this.storedCount * RECORD_BYTES + done);
    }
    this.storedCount += this.pendingCount;
    this.pendingCount = 0;
  }
}
