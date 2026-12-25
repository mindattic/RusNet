import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type JsonFile<T> =
  | { readonly status: "missing" }
  | { readonly status: "ok"; readonly value: T }
  /** It can't be used and was renamed to `keptAs`. */
  | { readonly status: "damaged"; readonly keptAs: string }
  /** It can't be read or set aside, so it must not be written over. */
  | { readonly status: "blocked"; readonly message: string };

/** Thrown by a parser for a file that is sound but not for this version, so it is left where it is. */
export class ForeignFileError extends Error {}

/** Reads a JSON file. One that isn't JSON, or that `parse` throws on, is kept under another name. */
export function readJsonFile<T>(file: string, parse: (value: unknown) => T): JsonFile<T> {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "missing" };
    return { status: "blocked", message: String(error) };
  }
  try {
    return { status: "ok", value: parse(JSON.parse(text)) };
  } catch (error) {
    if (error instanceof ForeignFileError) return { status: "blocked", message: error.message };
  }
  const keptAs = `${file.replace(/\.json$/, "")}.damaged-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  try {
    renameSync(file, keptAs);
    return { status: "damaged", keptAs };
  } catch (error) {
    return { status: "blocked", message: `It is damaged and could not be set aside: ${String(error)}` };
  }
}

/** Replaces a JSON file in one step: whatever goes wrong, the file is the old one or the new one, never half of one. */
export function writeJsonFile(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  const handle = openSync(temporary, "w");
  try {
    writeFileSync(handle, JSON.stringify(value), "utf8");
    // Without this a power cut can leave the new name on an empty file.
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
  renameSync(temporary, file);
}
