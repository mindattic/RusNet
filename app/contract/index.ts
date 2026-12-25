/// <reference types="vite/types/importMeta.d.ts" />
import type { ContractSpec } from "@mindattic/electron-bridge/contract";
import base from "../contract";
import { byId, defaultExports } from "../src/shared/modules";

/**
 * The whole contract the app mounts: contract.ts plus every other file in this folder. A part is a contract of its own
 * (`export default defineContract({ name: "TopTalkers", methods: {...} })`); its feature gets typed hooks with
 * createHostHooks(part) and its handler types its methods with ParamsOf<typeof part, "...">.
 */
const parts = defaultExports<ContractSpec>(import.meta.glob(["./*.ts", "!./index.ts"], { eager: true }));

const specs: readonly ContractSpec[] = [base, ...parts.map((part) => part.value)];

function merged<T>(kind: string, pick: (spec: ContractSpec) => Readonly<Record<string, T>> | undefined): Record<string, T> {
  const entries = specs.flatMap((spec) => Object.entries(pick(spec) ?? {}));
  byId(kind, entries, ([name]) => name);
  return Object.fromEntries(entries);
}

const contract: ContractSpec = {
  ...base,
  methods: merged("contract methods", (spec) => spec.methods),
  state: merged("contract state paths", (spec) => spec.state),
  events: merged("contract events", (spec) => spec.events),
};

export default contract;
