/// <reference types="vite/types/importMeta.d.ts" />
import { navigateTo, type ShellPlugin } from "@mindattic/electron-shell";
import { byId, defaultExports } from "../../shared/modules";
import type { Feature, StatsView } from "./feature";

const features = defaultExports<Feature>(import.meta.glob("../features/*/index.{ts,tsx}", { eager: true }));

function collect<T extends { readonly id: string; readonly order?: number }>(
  kind: string,
  pick: (feature: Feature) => readonly T[] | undefined,
): readonly T[] {
  const items = features.flatMap(({ value }) => pick(value) ?? []);
  byId(kind, items, (item) => item.id);
  return items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

const statsViews = collect("statistics views", (feature) => feature.statsViews);
export const panes = collect("capture panes", (feature) => feature.panes);
export const columns = collect("packet list columns", (feature) => feature.columns);
export const contextMenu = collect("capture menu items", (feature) => feature.contextMenu);
const nameProviders = collect("name providers", (feature) => feature.nameProviders);

/** The first name a provider gives the address, or undefined. */
export function resolveName(kind: string, value: string): string | undefined {
  for (const provider of nameProviders) {
    const name = provider.resolve(kind, value);
    if (name !== undefined) return name;
  }
  return undefined;
}

const statsPath = (view: StatsView): string => `/statistics/${view.id}`;

/** Every feature as a Shell plugin, named by its folder, and one more for the statistics views' pages and commands. */
export const featurePlugins: readonly ShellPlugin[] = [
  ...features.map(({ name, value }) => ({ ...value, name })),
  {
    name: "statistics",
    pages: statsViews.map((view) => ({
      id: `statistics.${view.id}`,
      title: view.title,
      path: statsPath(view),
      sidebar: false,
      component: view.component,
    })),
    commands: statsViews.map((view) => ({
      id: `statistics.${view.id}`,
      title: view.title,
      category: "Statistics",
      accelerator: view.accelerator,
      run: () => {
        navigateTo(statsPath(view));
      },
    })),
  },
];
