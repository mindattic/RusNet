/// <reference types="vite/types/importMeta.d.ts" />
import { byId, defaultExports } from "../shared/modules";
import type { Analyzer } from "./analyzer";
import type { Dissector } from "./dissect/dissector";

function named<T extends { readonly name: string }>(
  kind: string,
  modules: Readonly<Record<string, { readonly default?: T }>>,
): readonly T[] {
  const items = defaultExports(modules).map(({ value }) => value);
  byId(kind, items, (item) => item.name);
  return items;
}

/** Every dissector in dissectors/, for CaptureStoreService's `dissectors` option. */
export const dissectors = named<Dissector>("dissectors", import.meta.glob("./dissectors/*.ts", { eager: true }));

/** Every analyzer in analyzers/. */
export const analyzers = named<Analyzer>("analyzers", import.meta.glob("./analyzers/*.ts", { eager: true }));

/** A function the display filter can call on a field's value, such as len or lower. */
export interface FilterFunction {
  name: string;
  apply(value: unknown): unknown;
}

/** Every filter function in filter/functions/; the filter's own parser and evaluator sit beside that folder. */
export const filterFunctions = named<FilterFunction>(
  "filter functions",
  import.meta.glob("./filter/functions/*.ts", { eager: true }),
);
