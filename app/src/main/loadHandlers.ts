/// <reference types="vite/types/importMeta.d.ts" />
import type { NodeHost } from "@mindattic/electron-bridge/node";
import { defaultExports } from "../shared/modules";

/** What a handler module gets at startup. */
export interface HandlerContext {
  readonly host: NodeHost;
}

/** The default export of a file in handlers/: maps its methods and sets its first state on the host. */
export type HandlerModule = (context: HandlerContext) => void;

/** Runs every module in handlers/, in file-name order. A throw stops startup. */
export function loadHandlers(context: HandlerContext): void {
  for (const { value: register } of defaultExports<HandlerModule>(import.meta.glob("./handlers/*.ts", { eager: true }))) {
    register(context);
  }
}
