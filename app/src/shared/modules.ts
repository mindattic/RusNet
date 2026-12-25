/** One module a registry found: its file's name without the extension (its folder's name for an index file). */
export interface FoundModule<T> {
  readonly path: string;
  readonly name: string;
  readonly value: T;
}

/**
 * The default exports of an eager import.meta.glob, in path order. Every registry reads its folder through this, so
 * a file without a default export fails startup by name instead of going missing.
 */
export function defaultExports<T>(modules: Readonly<Record<string, { readonly default?: T }>>): readonly FoundModule<T>[] {
  return Object.entries(modules)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, module]) => {
      if (module.default === undefined) throw new Error(`${path} has no default export.`);
      return { path, name: path.replace(/(\/index)?\.tsx?$/, "").replace(/^.*\//, ""), value: module.default };
    });
}

/** The items by id; throws when two share one. `kind` names them in the error. */
export function byId<T>(kind: string, items: readonly T[], idOf: (item: T) => string): ReadonlyMap<string, T> {
  const found = new Map<string, T>();
  for (const item of items) {
    const id = idOf(item);
    if (found.has(id)) throw new Error(`Two ${kind} are called "${id}".`);
    found.set(id, item);
  }
  return found;
}
