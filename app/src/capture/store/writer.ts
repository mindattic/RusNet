import { closeSync, openSync, writeSync } from "node:fs";

const LARGEST_U32 = 0xffff_ffff;
const NANOS = 1_000_000_000n;

export interface WriterOptions {
  bufferBytes: number;
  /** Replace an existing file; without it, creating one that exists fails. */
  overwrite?: boolean;
}

export interface FrameToWrite {
  /** Nanoseconds since 1970. */
  timestampNs: bigint;
  data: Uint8Array;
  /** The frame's length on the wire, when only part of it was captured. */
  originalLength?: number;
}

/** Appends to a new file through a buffer, and knows the file position of everything it was given. */
class BufferedFile {
  position = 0;
  private readonly fd: number;
  private readonly buffer: Buffer;
  private used = 0;
  private failure: unknown;
  private closed = false;

  constructor(path: string, options: WriterOptions) {
    this.fd = openSync(path, options.overwrite ? "w" : "wx");
    this.buffer = Buffer.allocUnsafeSlow(options.bufferBytes);
  }

  append(bytes: Uint8Array): void {
    if (this.used + bytes.length > this.buffer.length) this.flush();
    if (bytes.length > this.buffer.length) this.write(bytes);
    else {
      this.buffer.set(bytes, this.used);
      this.used += bytes.length;
    }
    this.position += bytes.length;
  }

  flush(): void {
    const { used } = this;
    this.used = 0;
    this.write(this.buffer.subarray(0, used));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      if (this.failure === undefined) this.flush();
    } finally {
      closeSync(this.fd);
    }
  }

  private write(bytes: Uint8Array): void {
    // After a failed write the file's contents and `position` no longer agree, so nothing more may follow.
    if (this.failure !== undefined)
      throw new Error("The capture file can't be written any more.", { cause: this.failure });
    try {
      for (let done = 0; done < bytes.length;) done += writeSync(this.fd, bytes, done, bytes.length - done);
    } catch (error) {
      this.failure = error;
      throw error;
    }
  }
}

function originalLengthOf(frame: FrameToWrite): number {
  const original = frame.originalLength ?? frame.data.length;
  if (!Number.isInteger(original) || original < frame.data.length || original > LARGEST_U32) {
    throw new RangeError(
      `A frame of ${String(frame.data.length)} captured bytes can't have been ${String(original)} bytes long.`,
    );
  }
  return original;
}

/** Writes a pcap file: one link type, little-endian, timestamps in microseconds or nanoseconds. */
export class PcapWriter {
  private readonly file: BufferedFile;
  private readonly header = Buffer.alloc(16);
  private readonly nanosPerFraction: bigint;

  constructor(
    path: string,
    options: WriterOptions & { linkType: number; snapLength?: number; precision?: "micro" | "nano" },
  ) {
    const nano = options.precision === "nano";
    this.nanosPerFraction = nano ? 1n : 1000n;
    const header = Buffer.alloc(24);
    header.writeUInt32LE(nano ? 0xa1b23c4d : 0xa1b2c3d4, 0);
    header.writeUInt16LE(2, 4);
    header.writeUInt16LE(4, 6);
    header.writeUInt32LE(options.snapLength ?? 262_144, 16);
    header.writeUInt32LE(options.linkType, 20);
    this.file = new BufferedFile(path, options);
    this.file.append(header);
  }

  /** Returns where the frame's bytes start in the file. */
  write(frame: FrameToWrite): number {
    const original = originalLengthOf(frame);
    const seconds = frame.timestampNs / NANOS;
    if (frame.timestampNs < 0n || seconds > BigInt(LARGEST_U32)) {
      throw new RangeError("pcap can't hold a time before 1970 or after 2106.");
    }
    this.header.writeUInt32LE(Number(seconds), 0);
    this.header.writeUInt32LE(Number((frame.timestampNs % NANOS) / this.nanosPerFraction), 4);
    this.header.writeUInt32LE(frame.data.length, 8);
    this.header.writeUInt32LE(original, 12);
    this.file.append(this.header);
    const offset = this.file.position;
    this.file.append(frame.data);
    return offset;
  }

  flush(): void {
    this.file.flush();
  }

  close(): void {
    this.file.close();
  }
}

export interface InterfaceToWrite {
  linkType: number;
  snapLength?: number;
  name?: string;
  description?: string;
}

/** Writes a pcapng file: one little-endian section, any number of interfaces, timestamps in nanoseconds. */
export class PcapngWriter {
  private readonly file: BufferedFile;
  private readonly header = Buffer.alloc(28);
  private readonly tail = Buffer.alloc(7);
  private interfaceCount = 0;

  constructor(path: string, options: WriterOptions & { application?: string }) {
    this.file = new BufferedFile(path, options);
    const fixed = Buffer.alloc(16);
    fixed.writeUInt32LE(0x1a2b3c4d, 0);
    fixed.writeUInt16LE(1, 4);
    // Section length -1: not stated.
    fixed.writeBigInt64LE(-1n, 8);
    this.block(0x0a0d0d0a, fixed, [[4, Buffer.from(options.application ?? "RusNet")]]);
  }

  /** Returns the id that frames of this interface are written with. */
  addInterface(source: InterfaceToWrite): number {
    const fixed = Buffer.alloc(8);
    fixed.writeUInt16LE(source.linkType, 0);
    fixed.writeUInt32LE(source.snapLength ?? 0, 4);
    const options: [number, Buffer][] = [];
    if (source.name) options.push([2, Buffer.from(source.name)]);
    if (source.description) options.push([3, Buffer.from(source.description)]);
    // if_tsresol 9: nanoseconds.
    options.push([9, Buffer.from([9])]);
    this.block(1, fixed, options);
    return this.interfaceCount++;
  }

  /** Returns where the frame's bytes start in the file. */
  write(frame: FrameToWrite & { interfaceId: number }): number {
    const original = originalLengthOf(frame);
    if (!Number.isInteger(frame.interfaceId) || frame.interfaceId < 0 || frame.interfaceId >= this.interfaceCount) {
      throw new RangeError(`There is no interface ${String(frame.interfaceId)} in this file.`);
    }
    if (frame.timestampNs < 0n || frame.timestampNs >= 1n << 64n) {
      throw new RangeError("The frame's time doesn't fit a pcapng file.");
    }
    const padding = (4 - (frame.data.length % 4)) % 4;
    const length = 32 + frame.data.length + padding;
    this.header.writeUInt32LE(6, 0);
    this.header.writeUInt32LE(length, 4);
    this.header.writeUInt32LE(frame.interfaceId, 8);
    this.header.writeUInt32LE(Number(frame.timestampNs >> 32n), 12);
    this.header.writeUInt32LE(Number(frame.timestampNs & 0xffff_ffffn), 16);
    this.header.writeUInt32LE(frame.data.length, 20);
    this.header.writeUInt32LE(original, 24);
    this.file.append(this.header);
    const offset = this.file.position;
    this.file.append(frame.data);
    this.tail.fill(0);
    this.tail.writeUInt32LE(length, padding);
    this.file.append(this.tail.subarray(0, padding + 4));
    return offset;
  }

  /** Bytes given to the file so far, written or not. */
  get size(): number {
    return this.file.position;
  }

  flush(): void {
    this.file.flush();
  }

  close(): void {
    this.file.close();
  }

  private block(type: number, fixed: Buffer, options: [number, Buffer][]): void {
    const parts: Buffer[] = [fixed];
    for (const [code, value] of options) {
      const kept = value.subarray(0, 0xffff);
      const option = Buffer.alloc(4 + kept.length + ((4 - (kept.length % 4)) % 4));
      option.writeUInt16LE(code, 0);
      option.writeUInt16LE(kept.length, 2);
      option.set(kept, 4);
      parts.push(option);
    }
    // The end-of-options mark.
    parts.push(Buffer.alloc(4));
    const body = Buffer.concat(parts);
    const block = Buffer.alloc(12 + body.length);
    block.writeUInt32LE(type, 0);
    block.writeUInt32LE(block.length, 4);
    block.set(body, 8);
    block.writeUInt32LE(block.length, block.length - 4);
    this.file.append(block);
  }
}
