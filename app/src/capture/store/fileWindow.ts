import { readSync } from "node:fs";

/** A fixed-size buffer over part of a file. Reads never go past `limit`, and never allocate. */
export class FileWindow {
  readonly buffer: Buffer;
  readonly view: DataView;
  /** Counts reads from disk. */
  refills = 0;
  private start = 0;
  private filled = 0;

  constructor(
    private readonly fd: number,
    /** The file's size; raise it when the file grows. */
    public limit: number,
    size: number,
  ) {
    this.buffer = Buffer.allocUnsafeSlow(size);
    this.view = new DataView(this.buffer.buffer, this.buffer.byteOffset, size);
  }

  /**
   * Makes `length` bytes at file position `offset` available and returns where they start in `buffer`, or -1 when the
   * file doesn't hold that many. The answer is valid until the next call.
   */
  ensure(offset: number, length: number): number {
    if (offset >= this.start && offset + length <= this.start + this.filled) return offset - this.start;
    if (length > this.buffer.length) throw new RangeError(`${String(length)} bytes don't fit the read window`);
    if (offset < 0 || offset + length > this.limit) return -1;
    const wanted = Math.min(this.buffer.length, this.limit - offset);
    this.start = offset;
    this.filled = 0;
    this.refills++;
    while (this.filled < length) {
      const read = readSync(this.fd, this.buffer, this.filled, wanted - this.filled, offset + this.filled);
      if (read === 0) return -1;
      this.filled += read;
    }
    return 0;
  }
}
