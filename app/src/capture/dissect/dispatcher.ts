import {
  BoundsError,
  ByteReader,
  clamp,
  NodeBuilder,
  type Dissector,
  type DissectorKey,
  type FrameMeta,
  type FrameSummary,
  type NextLayer,
  type NodeBudget,
  type TreeNode,
} from "./dissector";
import { linkTypeName } from "../store/interfaces";

export interface DissectLimits {
  maxLayers: number;
  maxTreeNodes: number;
}

/** Walks a frame's layers, handing each payload to the dissector that claims it and showing the rest as plain data. */
export class Dispatcher {
  private readonly claimed = new Map<string, Dissector>();

  constructor(
    private readonly limits: DissectLimits,
    dissectors: Iterable<Dissector> = [],
  ) {
    for (const dissector of dissectors) this.register(dissector);
  }

  register(dissector: Dissector): void {
    for (const claim of dissector.claims) {
      const holder = this.claimed.get(keyOf(claim));
      if (holder) throw new Error(`${dissector.name} and ${holder.name} both claim ${keyOf(claim)}.`);
    }
    for (const claim of dissector.claims) this.claimed.set(keyOf(claim), dissector);
  }

  /** `bytes` may be only the start of the frame. */
  summarize(frame: FrameMeta, bytes: Uint8Array): FrameSummary {
    return this.walk(frame, bytes, undefined);
  }

  /** The tree's top level: the frame itself, then one node for each layer. */
  dissect(frame: FrameMeta, bytes: Uint8Array): { summary: FrameSummary; tree: TreeNode[] } {
    const tree: TreeNode[] = [describeFrame(frame, bytes.length)];
    return { summary: this.walk(frame, bytes, tree), tree };
  }

  private walk(frame: FrameMeta, bytes: Uint8Array, tree: TreeNode[] | undefined): FrameSummary {
    const summary: FrameSummary = {
      protocol: linkTypeName(frame.linkType),
      source: "",
      destination: "",
      info: `${String(frame.originalLength)} bytes`,
    };
    const budget: NodeBudget = { left: this.limits.maxTreeNodes };
    const facts = new Map<string, unknown>();
    const layers: string[] = [];
    let next: NextLayer | undefined = { table: "link", key: frame.linkType, offset: 0 };
    let start = 0;
    let end = bytes.length;
    while (next) {
      const from: number = clamp(next.offset, 0, end - start);
      const length: number = clamp(next.length ?? Infinity, 0, end - start - from);
      start += from;
      end = start + length;
      const dissector: Dissector | undefined =
        layers.length < this.limits.maxLayers ? this.claimed.get(keyOf(next)) : undefined;
      if (!dissector) {
        if (end > start)
          tree?.push({ label: `Data (${String(end - start)} bytes)`, offset: start, length: end - start });
        break;
      }
      const node: TreeNode | undefined = tree && { label: dissector.name, offset: start, length: end - start };
      if (node) tree?.push(node);
      const builder = new NodeBuilder(node, start, end - start, budget);
      summary.protocol = dissector.name;
      try {
        next = dissector.dissect({
          data: new ByteReader(bytes.subarray(start, end)),
          frame,
          node: builder,
          summary,
          layers,
          facts,
        });
      } catch (error) {
        // A dissector's own bug must not cost the reader the frame either, so every error ends up in the tree.
        const reason = error instanceof Error ? error.message : String(error);
        const cut = error instanceof BoundsError && bytes.length < frame.originalLength;
        const label = cut ? `Not all of this frame is here: ${reason}` : `Malformed ${dissector.name}: ${reason}`;
        if (node) (node.children ??= []).push({ label, offset: start, length: end - start });
        if (!cut) summary.info = `[Malformed ${dissector.name}]`;
        break;
      }
      layers.push(dissector.name);
    }
    return summary;
  }
}

function keyOf(claim: DissectorKey): string {
  return `${claim.table}:${String(claim.key)}`;
}

function describeFrame(frame: FrameMeta, available: number): TreeNode {
  const lines = [
    `Time: ${formatTimestamp(frame.timestampNs)}`,
    `Interface: ${String(frame.interfaceId)}`,
    `Link type: ${linkTypeName(frame.linkType)} (${String(frame.linkType)})`,
    `Length on the wire: ${String(frame.originalLength)} bytes`,
    `Captured: ${String(frame.capturedLength)} bytes`,
  ];
  return {
    label: `Frame ${String(frame.index + 1)}: ${String(frame.originalLength)} bytes on the wire, ${String(frame.capturedLength)} captured`,
    offset: 0,
    length: available,
    children: lines.map((label) => ({ label, offset: 0, length: 0 })),
  };
}

/** ISO 8601 in UTC with all nine decimals. */
export function formatTimestamp(timestampNs: bigint | null): string {
  if (timestampNs === null) return "not recorded";
  const fraction = ((timestampNs % 1_000_000_000n) + 1_000_000_000n) % 1_000_000_000n;
  const date = new Date(Number((timestampNs - fraction) / 1_000_000n));
  // A damaged file can hold a time no calendar reaches.
  if (Number.isNaN(date.getTime())) return `${String(timestampNs)} ns since 1970`;
  return `${date.toISOString().slice(0, -5)}.${fraction.toString().padStart(9, "0")}Z`;
}
