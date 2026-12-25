/** One line of a frame's tree. `offset` and `length` say which of the frame's bytes it describes. */
export interface TreeNode {
  label: string;
  offset: number;
  length: number;
  children?: TreeNode[];
}

export interface FrameSummary {
  protocol: string;
  source: string;
  destination: string;
  info: string;
}

/** What is known of a frame before any of its bytes are read. */
export interface FrameMeta {
  index: number;
  linkType: number;
  timestampNs: bigint | null;
  interfaceId: number;
  capturedLength: number;
  originalLength: number;
}

/** Names a payload: a table such as "link", "ethertype" or "ip.protocol", and a value in it. */
export interface DissectorKey {
  table: string;
  key: number | string;
}

/** The payload a layer carries. Offsets count from the start of that layer; without a length it runs to the end. */
export interface NextLayer extends DissectorKey {
  offset: number;
  length?: number;
}

export interface DissectContext {
  /** This layer's bytes, and nothing outside them. */
  data: ByteReader;
  frame: FrameMeta;
  /** This layer's line in the tree; fields are added under it. */
  node: NodeBuilder;
  /** Filled in by each layer in turn, so the innermost one that sets a value wins. */
  summary: FrameSummary;
  /** Names of the layers around this one, outermost first. */
  layers: readonly string[];
  /** What outer layers left for inner ones, such as addresses. */
  facts: Map<string, unknown>;
}

/**
 * One protocol. Reading outside `data` throws, and the dispatcher turns that into a "malformed" line, so a dissector
 * needs no bounds checks of its own; it must only make sure its loops always move forward.
 */
export interface Dissector {
  name: string;
  claims: readonly DissectorKey[];
  /** Returns the payload to dissect next, or nothing when this layer is the last. */
  dissect(context: DissectContext): NextLayer | undefined;
}

export class BoundsError extends Error {}

/** Reads one layer's bytes; every offset is checked. */
export class ByteReader {
  private readonly view: DataView;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get length(): number {
    return this.bytes.length;
  }

  u8(offset: number): number {
    return this.view.getUint8(this.check(offset, 1));
  }

  u16(offset: number, littleEndian = false): number {
    return this.view.getUint16(this.check(offset, 2), littleEndian);
  }

  u32(offset: number, littleEndian = false): number {
    return this.view.getUint32(this.check(offset, 4), littleEndian);
  }

  u64(offset: number, littleEndian = false): bigint {
    return this.view.getBigUint64(this.check(offset, 8), littleEndian);
  }

  /** A view of the bytes, not a copy; copy it to keep it. */
  slice(offset: number, length: number): Uint8Array {
    this.check(offset, length);
    return this.bytes.subarray(offset, offset + length);
  }

  private check(offset: number, length: number): number {
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0) {
      throw new BoundsError(`Invalid position ${String(offset)} (${String(length)} bytes)`);
    }
    if (offset + length > this.bytes.length) {
      throw new BoundsError(`Needs ${String(offset + length)} bytes, has ${String(this.bytes.length)}`);
    }
    return offset;
  }
}

/** The number of nodes a frame's tree may still grow by; shared by all its builders. */
export interface NodeBudget {
  left: number;
}

/** Adds lines to the tree. Offsets count from the start of the layer, and are cut to its bytes. */
export class NodeBuilder {
  constructor(
    /** Absent while only a summary is wanted; adding is then free. */
    readonly node: TreeNode | undefined,
    private readonly layerStart: number,
    private readonly layerLength: number,
    private readonly budget: NodeBudget,
  ) {}

  /** Adds a line and returns it, for adding lines under that one. */
  add(label: string, offset: number, length: number): NodeBuilder {
    if (!this.node || this.budget.left <= 0) return this.with(undefined);
    this.budget.left--;
    const from = clamp(offset, 0, this.layerLength);
    const child: TreeNode = {
      label,
      offset: this.layerStart + from,
      length: clamp(length, 0, this.layerLength - from),
    };
    (this.node.children ??= []).push(child);
    return this.with(child);
  }

  /** Replaces this line's text, once the layer knows more than its name. */
  setLabel(label: string): void {
    if (this.node) this.node.label = label;
  }

  private with(node: TreeNode | undefined): NodeBuilder {
    return new NodeBuilder(node, this.layerStart, this.layerLength, this.budget);
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Number.isNaN(value) ? min : Math.min(max, Math.max(min, Math.trunc(value)));
}
