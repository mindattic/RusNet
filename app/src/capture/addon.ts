import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { CaptureInterface } from "./messages";

/**
 * The capture library, as the rest of RusNet sees it. This file is the only one that knows it is the npm package
 * `cap`, so another binding of Npcap can replace it here.
 *
 * Load it only in the capture utility process: cap runs its packet callbacks on uv_default_loop(), which in a
 * worker_thread is the main thread's loop.
 */
export interface CaptureAddon {
  listInterfaces(): CaptureInterface[];
}

/** The part of cap 0.2.1 used here; the package ships no types. */
interface CapModule {
  Cap: {
    deviceList(): { name: string; description?: string; flags?: string; addresses?: { addr?: string }[] }[];
  };
}

/** Loads the library. Throws an Error whose message tells the user what to do. */
export function loadAddon(): CaptureAddon {
  let cap: CapModule;
  try {
    cap = createRequire(import.meta.url)("cap") as CapModule;
  } catch (error) {
    throw new Error(loadFailure(error), { cause: error });
  }
  return {
    listInterfaces: () =>
      cap.Cap.deviceList().map(({ name, description, flags, addresses }) => ({
        name,
        description: description ?? "",
        addresses: (addresses ?? []).flatMap(({ addr }) => (addr ? [addr] : [])),
        loopback: flags === "PCAP_IF_LOOPBACK",
      })),
  };
}

/** Why the library didn't load. On Windows it links to System32\wpcap.dll, which only Npcap's WinPcap mode installs. */
function loadFailure(error: unknown): string {
  if (process.platform === "win32") {
    const system32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
    if (!existsSync(join(system32, "wpcap.dll"))) {
      return existsSync(join(system32, "Npcap", "wpcap.dll"))
        ? 'Npcap is installed without WinPcap compatibility, which live capture needs. Run the Npcap installer again and tick "Install Npcap in WinPcap API-compatible Mode".'
        : 'Live capture needs Npcap, which is not installed. Install it from https://npcap.com and tick "Install Npcap in WinPcap API-compatible Mode".';
    }
  }
  return `The capture library did not load: ${error instanceof Error ? error.message : String(error)}`;
}
