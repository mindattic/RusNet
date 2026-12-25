import { readFileSync } from "node:fs";

// Every tunable number of the frame store: [default, smallest, largest]. The user's own values live in a JSON file
// (capture.json in the app's user-data folder) that holds any subset of these keys; see loadStoreSettings.
const RANGES = {
  /** Bytes read from the capture file at a time while indexing. */
  readChunkBytes: [4 * 1024 * 1024, 64 * 1024, 64 * 1024 * 1024],
  /** Longest the indexer runs before it lets the worker answer waiting requests. */
  indexSliceMs: [12, 1, 1000],
  /** Shortest time between two progress events. */
  progressIntervalMs: [100, 10, 10_000],
  /** Index records held in memory before they are written to the index file. */
  indexBufferRecords: [32_768, 256, 1_048_576],
  /** Summary rows in one message. */
  rowBatchSize: [200, 1, 5000],
  /** Most rows one request can return; a longer range is cut to this. */
  maxRowsPerRequest: [10_000, 1, 1_000_000],
  /** Bytes read from the capture file at a time while building rows. */
  rowReadBytes: [256 * 1024, 64 * 1024, 16 * 1024 * 1024],
  /** Bytes of a frame that are dissected for its summary row. */
  summaryBytes: [2048, 64, 64 * 1024],
  /** Bytes of a frame that are returned and dissected for its detail; the rest is reported as omitted. */
  maxFrameBytes: [256 * 1024, 64 * 1024, 16 * 1024 * 1024],
  /** Interfaces accepted from one file. */
  maxInterfaces: [4096, 1, 65_536],
  /** Frames accepted from one file; each takes 32 bytes of index on disk. */
  maxFrames: [200_000_000, 1000, 4_000_000_000],
  /** Most bytes a gzip'd capture may unpack to; a larger one is refused. */
  maxUnpackedBytes: [16 * 1024 ** 3, 1024 * 1024, 16 * 1024 ** 4],
  /** Disk space that unpacking always leaves free. */
  minFreeDiskBytes: [2 * 1024 ** 3, 0, 1024 ** 4],
  /** Bytes read from a gzip file, and unpacked, at a time. */
  unpackChunkBytes: [1024 * 1024, 64 * 1024, 64 * 1024 * 1024],
  /** Protocol layers dissected in one frame. */
  maxLayers: [32, 1, 256],
  /** Nodes in one frame's tree. */
  maxTreeNodes: [5000, 100, 100_000],
  /** Bytes a file writer holds before it writes them. */
  writeBufferBytes: [1024 * 1024, 4096, 64 * 1024 * 1024],
} as const satisfies Record<string, readonly [number, number, number]>;

export type StoreSettings = { [K in keyof typeof RANGES]: number };

/** Fills in defaults and forces every value into its range, so a wrong setting can't break the store. */
export function resolveStoreSettings(values: unknown = {}): StoreSettings {
  const given = (typeof values === "object" && values !== null ? values : {}) as Record<string, unknown>;
  const entries = Object.entries(RANGES).map(([key, [fallback, min, max]]) => {
    const value = given[key];
    const usable = typeof value === "number" && Number.isFinite(value);
    return [key, usable ? Math.min(max, Math.max(min, Math.round(value))) : fallback];
  });
  return Object.fromEntries(entries) as StoreSettings;
}

/** Reads the settings file; a missing or unreadable file means the defaults. */
export function loadStoreSettings(file: string): StoreSettings {
  try {
    return resolveStoreSettings(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return resolveStoreSettings();
  }
}
