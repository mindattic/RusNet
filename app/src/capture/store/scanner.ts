import type { FileWindow } from "./fileWindow";
import { FLAG_NO_TIMESTAMP, type FrameIndex } from "./frameIndex";
import { MICROSECOND_TICKS, type CaptureInterface, type Clock } from "./interfaces";
import type { StoreSettings } from "./settings";

export type CaptureFormat = "pcap" | "pcapng";

/** Why indexing stopped before the end of the file, or what it had to skip. The frames before it stay usable. */
export interface CaptureIssue {
  kind: "truncated" | "damaged" | "limit";
  /** Position in the file. */
  offset: number;
  message: string;
}

/** The file isn't a capture this reader knows. */
export class CaptureFormatError extends Error {}

const SECTION_HEADER = 0x0a0d0d0a;
const BYTE_ORDER_MAGIC = 0x1a2b3c4d;
const INTERFACE_DESCRIPTION = 1;
const OBSOLETE_PACKET = 2;
const SIMPLE_PACKET = 3;
const ENHANCED_PACKET = 6;

const PCAP_HEADER_BYTES = 24;
const LONGEST_NAME = 256;

const PCAP_MAGICS: Record<number, { nanosPerFraction: number; recordBytes: number }> = {
  0xa1b2c3d4: { nanosPerFraction: 1000, recordBytes: 16 },
  0xa1b23c4d: { nanosPerFraction: 1, recordBytes: 16 },
  // The patched libpcap of old Linux distributions: eight more bytes in each record header.
  0xa1b2cd34: { nanosPerFraction: 1000, recordBytes: 24 },
};

/**
 * Walks a pcap or pcapng file once, front to back, and adds a record to the index for every frame. The file is
 * untrusted: each length is checked against the file's size before it is used, every step moves forward by at least
 * the size of a header, and nothing is allocated from a length the file gives.
 */
export class CaptureScanner {
  readonly format: CaptureFormat;
  position = 0;
  issue: CaptureIssue | undefined;
  /** pcapng blocks that were passed over because their contents made no sense. */
  skippedBlocks = 0;
  private littleEndian = true;
  private recordBytes = 16;
  private longestRecord = 0;
  private sectionStart = 0;
  private done = false;

  constructor(
    private readonly window: FileWindow,
    private readonly index: FrameIndex,
    private readonly interfaces: CaptureInterface[],
    private readonly settings: StoreSettings,
  ) {
    const at = window.ensure(0, 4);
    if (at < 0) throw new CaptureFormatError("The file is empty or too short to be a capture.");
    const magic = window.view.getUint32(at, true);
    if (magic === SECTION_HEADER) {
      this.format = "pcapng";
      if (window.ensure(0, 28) < 0) throw new CaptureFormatError("The pcapng file ends inside its first header.");
      const order = window.view.getUint32(window.ensure(8, 4), true);
      if (order !== BYTE_ORDER_MAGIC && order !== swap(BYTE_ORDER_MAGIC)) {
        throw new CaptureFormatError("The pcapng header has no valid byte-order mark.");
      }
      return;
    }
    this.format = "pcap";
    if ((magic & 0xffff) === 0x8b1f) {
      throw new CaptureFormatError("The file is gzip-compressed twice; unpack it once first.");
    }
    this.littleEndian = PCAP_MAGICS[magic] !== undefined;
    const variant = PCAP_MAGICS[this.littleEndian ? magic : swap(magic)];
    if (!variant) throw new CaptureFormatError("The file is not a pcap or pcapng capture.");
    const header = window.ensure(0, PCAP_HEADER_BYTES);
    if (header < 0) throw new CaptureFormatError("The pcap file ends inside its header.");
    const snapLength = this.u32(header + 16);
    this.recordBytes = variant.recordBytes;
    this.longestRecord = Math.max(snapLength, settings.maxFrameBytes);
    interfaces.push({
      // The upper bits can hold the length of the frame check sequence.
      linkType: this.u32(header + 20) & 0xffff,
      snapLength,
      clock: { kind: "split", nanosPerFraction: variant.nanosPerFraction },
    });
    this.position = PCAP_HEADER_BYTES;
  }

  /** Indexes until `deadline` (performance.now() time) or the end; returns true when there is nothing left to do. */
  run(deadline: number): boolean {
    let steps = 0;
    let refills = this.window.refills;
    while (!this.done) {
      if (this.position >= this.window.limit) this.done = true;
      else if (this.index.count >= this.settings.maxFrames) {
        this.stop(
          "limit",
          `Only the first ${String(this.settings.maxFrames)} frames were read (the maxFrames setting).`,
        );
      } else if (this.format === "pcap") this.readRecord();
      else this.readBlock();
      if ((++steps & 1023) === 0 || refills !== this.window.refills) {
        refills = this.window.refills;
        if (performance.now() >= deadline) break;
      }
    }
    return this.done;
  }

  private readRecord(): void {
    const at = this.window.ensure(this.position, this.recordBytes);
    if (at < 0) {
      this.stop("truncated", "The file ends inside a frame's header.");
      return;
    }
    const seconds = this.u32(at);
    const fraction = this.u32(at + 4);
    const captured = this.u32(at + 8);
    const original = this.u32(at + 12);
    if (captured > this.longestRecord) {
      this.stop("damaged", `A frame claims ${String(captured)} bytes, more than this file allows.`);
      return;
    }
    const data = this.position + this.recordBytes;
    if (data + captured > this.window.limit) {
      this.stop("truncated", "The file ends inside a frame.");
      return;
    }
    this.index.add(data, seconds, fraction, captured, original, 0, 0);
    this.position = data + captured;
  }

  private readBlock(): void {
    const start = this.position;
    let at = this.window.ensure(start, 12);
    if (at < 0) {
      this.stop("truncated", "The file ends inside a block's header.");
      return;
    }
    const type = this.u32(at);
    if (type === SECTION_HEADER) {
      const order = this.window.view.getUint32(at + 8, true);
      if (order === BYTE_ORDER_MAGIC) this.littleEndian = true;
      else if (order === swap(BYTE_ORDER_MAGIC)) this.littleEndian = false;
      else {
        this.stop("damaged", "A section header has no valid byte-order mark.");
        return;
      }
    }
    const length = this.u32(at + 4);
    if (length < 12 || length % 4 !== 0) {
      this.stop("damaged", `A block has the impossible length ${String(length)}.`);
      return;
    }
    const end = start + length;
    if (end > this.window.limit) {
      this.stop("truncated", "The file ends inside a block.");
      return;
    }

    // The frame's fields are read before the trailer, whose read can move the window.
    let dataOffset = -1;
    let high = 0;
    let low = 0;
    let captured = 0;
    let original = 0;
    let interfaceId = this.sectionStart;
    let flags = 0;
    if (type === ENHANCED_PACKET || type === OBSOLETE_PACKET) {
      if (length < 32) this.skippedBlocks++;
      else {
        at = this.window.ensure(start, 28);
        if (at < 0) {
          this.stop("truncated", "The file could not be read to its end.");
          return;
        }
        interfaceId += type === ENHANCED_PACKET ? this.u32(at + 8) : this.u16(at + 8);
        high = this.u32(at + 12);
        low = this.u32(at + 16);
        captured = this.u32(at + 20);
        original = this.u32(at + 24);
        if (captured > length - 32 || interfaceId >= this.interfaces.length) this.skippedBlocks++;
        else dataOffset = start + 28;
      }
    } else if (type === SIMPLE_PACKET) {
      const source = this.interfaces[interfaceId];
      if (length < 16 || !source) this.skippedBlocks++;
      else {
        original = this.u32(at + 8);
        captured = Math.min(original, source.snapLength || Infinity, length - 16);
        flags = FLAG_NO_TIMESTAMP;
        dataOffset = start + 12;
      }
    } else if (type === SECTION_HEADER) {
      if (length < 28) {
        this.stop("damaged", "A section header is too short.");
        return;
      }
      at = this.window.ensure(start, 16);
      if (at < 0) {
        this.stop("truncated", "The file could not be read to its end.");
        return;
      }
      const major = this.u16(at + 12);
      if (major !== 1) {
        this.stop("damaged", `pcapng version ${String(major)} is not supported.`);
        return;
      }
      this.sectionStart = this.interfaces.length;
    } else if (type === INTERFACE_DESCRIPTION) {
      if (length < 20) {
        this.stop("damaged", "An interface description is too short.");
        return;
      }
      if (this.interfaces.length >= this.settings.maxInterfaces) {
        this.stop("limit", `The file has more than ${String(this.settings.maxInterfaces)} interfaces.`);
        return;
      }
      const size = Math.min(length, this.window.buffer.length);
      at = this.window.ensure(start, size);
      if (at < 0) {
        this.stop("truncated", "The file could not be read to its end.");
        return;
      }
      this.interfaces.push(this.readInterface(at, Math.min(size, length - 4)));
    }

    const trailer = this.window.ensure(end - 4, 4);
    if (trailer < 0) {
      this.stop("truncated", "The file could not be read to its end.");
      return;
    }
    if (this.u32(trailer) !== length) {
      this.stop("damaged", "A block's two lengths differ.");
      return;
    }
    if (dataOffset >= 0) this.index.add(dataOffset, high, low, captured, original, interfaceId, flags);
    this.position = end;
  }

  /** `size` is how much of the block, from its start, is in the window and before the trailer. */
  private readInterface(at: number, size: number): CaptureInterface {
    const found: CaptureInterface = {
      linkType: this.u16(at + 8),
      snapLength: this.u32(at + 12),
      clock: MICROSECOND_TICKS,
    };
    let binary = false;
    let exponent = 6;
    let offsetSeconds = 0n;
    const end = at + size;
    for (let option = at + 16; option + 4 <= end;) {
      const code = this.u16(option);
      const length = this.u16(option + 2);
      const value = option + 4;
      if (code === 0 || value + length > end) break;
      if (code === 2) found.name = this.text(value, length);
      else if (code === 3) found.description = this.text(value, length);
      else if (code === 9 && length >= 1) {
        const resolution = this.window.view.getUint8(value);
        binary = (resolution & 0x80) !== 0;
        exponent = resolution & 0x7f;
      } else if (code === 14 && length >= 8) offsetSeconds = this.window.view.getBigInt64(value, this.littleEndian);
      option = value + length + ((4 - (length % 4)) % 4);
    }
    const clock: Clock = { kind: "ticks", binary, exponent, offsetSeconds };
    return { ...found, clock };
  }

  private stop(kind: CaptureIssue["kind"], message: string): void {
    this.issue = { kind, offset: this.position, message };
    this.done = true;
  }

  private u16(at: number): number {
    return this.window.view.getUint16(at, this.littleEndian);
  }

  private u32(at: number): number {
    return this.window.view.getUint32(at, this.littleEndian);
  }

  private text(at: number, length: number): string {
    return this.window.buffer.toString("utf8", at, at + Math.min(length, LONGEST_NAME)).replace(/\0.*$/s, "");
  }
}

function swap(value: number): number {
  return (((value & 0xff) << 24) | ((value & 0xff00) << 8) | ((value >>> 8) & 0xff00) | ((value >>> 24) & 0xff)) >>> 0;
}
