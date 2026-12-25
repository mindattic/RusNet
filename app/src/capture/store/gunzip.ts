import { createReadStream } from "node:fs";
import { open, rm, statfs } from "node:fs/promises";
import { dirname } from "node:path";
import { createGunzip } from "node:zlib";
import type { CaptureIssue } from "./scanner";
import type { StoreSettings } from "./settings";

export interface GunzipOptions {
  settings: StoreSettings;
  signal: AbortSignal;
  /** Called at most once every progressIntervalMs with the compressed bytes read so far. */
  onProgress: (bytesDone: number) => void;
}

/** Whether the file starts as gzip does. */
export async function isGzip(path: string): Promise<boolean> {
  const file = await open(path, "r");
  try {
    if (!(await file.stat()).isFile()) throw new Error("That is not a file.");
    const { buffer, bytesRead } = await file.read(Buffer.alloc(2), 0, 2, 0);
    return bytesRead === 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  } finally {
    await file.close();
  }
}

/**
 * Unpacks a gzip file into `target`, which must not exist yet. The file is untrusted: what it may grow to is capped by
 * maxUnpackedBytes, and by the disk space that minFreeDiskBytes keeps free. A damaged or cut-off file keeps what
 * unpacked before the problem, and the returned issue says so. When this throws, `target` is gone.
 */
export async function gunzipTo(
  source: string,
  target: string,
  { settings, signal, onProgress }: GunzipOptions,
): Promise<CaptureIssue | undefined> {
  const { maxUnpackedBytes, minFreeDiskBytes, progressIntervalMs, unpackChunkBytes } = settings;
  const output = await open(target, "wx");
  const input = createReadStream(source, { highWaterMark: unpackChunkBytes, signal });
  const gunzip = createGunzip({ chunkSize: unpackChunkBytes });
  input.on("error", (error) => gunzip.destroy(error));
  input.pipe(gunzip);
  let written = 0;
  let checkedAt = Number.NEGATIVE_INFINITY;
  let finished = false;
  try {
    try {
      for await (const chunk of gunzip as AsyncIterable<Buffer>) {
        signal.throwIfAborted();
        if (written + chunk.length > maxUnpackedBytes) {
          throw new Error(
            `The file unpacks to more than ${String(maxUnpackedBytes)} bytes (the maxUnpackedBytes setting).`,
          );
        }
        if (performance.now() - checkedAt >= progressIntervalMs) {
          checkedAt = performance.now();
          onProgress(input.bytesRead);
          const { bavail, bsize } = await statfs(dirname(target));
          if (bavail * bsize < minFreeDiskBytes + chunk.length) {
            throw new Error("There is not enough free disk space to unpack the file (the minFreeDiskBytes setting).");
          }
        }
        for (let done = 0; done < chunk.length;) {
          done += (await output.write(chunk, done, chunk.length - done)).bytesWritten;
        }
        written += chunk.length;
      }
    } catch (error) {
      const kind = damageOf(error);
      if (!kind || written === 0)
        throw kind ? new Error("The gzip file is damaged; nothing in it could be read.") : error;
      finished = true;
      return {
        kind,
        offset: input.bytesRead,
        message:
          kind === "truncated"
            ? "The gzip file ends early; the packets before that point were read."
            : "The gzip file is damaged; the packets before the damage were read.",
      };
    }
    signal.throwIfAborted();
    finished = true;
    return undefined;
  } finally {
    input.destroy();
    gunzip.destroy();
    await output.close();
    if (!finished) await rm(target, { force: true });
  }
}

/** What zlib's error says about the file, or undefined for any other error. */
function damageOf(error: unknown): "truncated" | "damaged" | undefined {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "Z_BUF_ERROR") return "truncated";
  return code === "Z_DATA_ERROR" ? "damaged" : undefined;
}
