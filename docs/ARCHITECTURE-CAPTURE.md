# Capture architecture

The design decisions (engine, files, frame store, messages, plug-in APIs) are RN-T62's to write here. This file so far
holds only the part the registries scaffold (RN-T64) settles.

## How to add a feature

Add files; edit none of the shared ones. Every registry finds its modules by folder with `import.meta.glob`, takes each
file's default export, and fails at startup, naming the file or the id, when an export is missing or an id is used twice.

| To add | Create (under `app/`) | Default export |
|---|---|---|
| Anything in the UI | `src/renderer/features/<name>/index.ts` or `index.tsx` | a `Feature` (`src/renderer/capture/feature.ts`) |
| A main-process method or state | `src/main/handlers/<name>.ts` | a `HandlerModule` (`src/main/loadHandlers.ts`) |
| The types of that method or state | `contract/<name>.ts` | `defineContract({ name: "<Name>", methods, state, events })` |
| A protocol | `src/capture/dissectors/<name>.ts` | a `Dissector` (`src/capture/dissect/dissector.ts`) |
| Work across frames | `src/capture/analyzers/<name>.ts` | an `Analyzer` (`src/capture/analyzer.ts`) |
| A display-filter function | `src/capture/filter/functions/<name>.ts` | a `FilterFunction` (`src/capture/registry.ts`) |

Only `index` files are found in `features/`; the other folders hold one module per file, so put helpers elsewhere.

**A feature** lists what it adds: the kit's own contributions (`pages`, `commands` with an `accelerator`, `settings`,
`menus`, `statusItems`) and the Capture page's:

- `panes`: a component for the `list`, `details` or `bytes` slot. Several in one slot show as tabs.
- `statsViews`: a page at `/statistics/<id>` with a command of its own in the palette.
- `columns`: a packet list column.
- `contextMenu`: an item of the Capture page's menu, shown when its `when` accepts the selection.
- `nameProviders`: names for addresses; read them with `resolveName(kind, value)`, first provider in `order` wins.

`features/packet-list/` is the working example.

**Contract parts.** `contract/index.ts` merges `contract.ts` and every part into the contract the app mounts. A part keeps
its own types: the feature calls `createHostHooks(part)`, and the handler types its methods with
`ParamsOf<typeof part, "area.verb">` and `ResultOf<...>`.

**The selection bus** (`src/renderer/capture/selection.ts`) is how panes follow each other. Publish with
`selection.selectFrame`, `selectField` or `selectBytes`; follow with `useCaptureSelection()`.

**The capture worker** takes `dissectors`, `analyzers` and `filterFunctions` from `src/capture/registry.ts`.

Files a feature never edits: `contract.ts`, `contract/index.ts`, `src/main/index.ts`, `src/main/loadHandlers.ts`,
`src/renderer/main.tsx`, `src/renderer/pages/CapturePage.tsx`, `src/renderer/capture/*`, `src/capture/registry.ts`,
`src/capture/worker.ts` and `src/shared/modules.ts`.
