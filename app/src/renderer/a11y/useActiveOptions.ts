import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { listNavigation, useTypeahead } from "@mindattic/electron-react";

export interface ActiveOption {
  readonly id: string;
  /** What a screen reader says for it; typeahead matches its start. */
  readonly label: string;
}

export interface ActiveOptionsInput {
  readonly items: readonly ActiveOption[];
  readonly label: string;
  readonly selectedId?: string | undefined;
  /** Enter or Space on the active item. */
  readonly onActivate: (id: string) => void;
  readonly onActiveChange?: (id: string) => void;
  /** Scroll the active item into view. Off when the items are only a spoken copy of a canvas. Default true. */
  readonly scroll?: boolean;
}

/** ArrowLeft and ArrowRight move too: in a graph "next" has no direction. */
const SIDEWAYS: Readonly<Record<string, string>> = { ArrowLeft: "ArrowUp", ArrowRight: "ArrowDown" };

/**
 * A listbox over marks in a graph: one tab stop that keeps focus itself and points at the active mark
 * (aria-activedescendant), so live data can reorder or drop marks without focus being lost. Arrows, Home, End,
 * PageUp, PageDown and typing a name move; Enter or Space selects.
 */
export function useActiveOptions({
  items,
  label,
  selectedId,
  onActivate,
  onActiveChange,
  scroll = true,
}: ActiveOptionsInput) {
  const prefix = useId();
  const [wanted, setWanted] = useState<string>();
  const [focused, setFocused] = useState(false);
  const typeahead = useTypeahead(items.map((item) => ({ value: item.id, label: item.label })));

  const found = items.findIndex((item) => item.id === wanted);
  const index = found >= 0 ? found : items.length > 0 ? 0 : -1;
  const activeId = items[index]?.id;
  const optionId = (at: number) => `${prefix}-${String(at)}`;

  const setActive = (id: string) => {
    setWanted(id);
    if (id !== activeId) onActiveChange?.(id);
  };

  const domId = optionId(index);
  useEffect(() => {
    if (scroll && focused) document.getElementById(domId)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [scroll, focused, domId]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || index < 0) return;
    if (activeId !== undefined && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      setWanted(activeId);
      onActivate(activeId);
      return;
    }
    const options = items.map((item) => ({ value: item.id, label: item.label }));
    const next =
      items[listNavigation(options, index, SIDEWAYS[event.key] ?? event.key) ?? typeahead(event.key, index) ?? -1];
    if (!next) return;
    event.preventDefault();
    setActive(next.id);
  };

  return {
    activeId,
    /** The listbox has keyboard focus: draw the active mark's focus ring. */
    focused,
    setActive,
    listProps: {
      // An empty listbox is an error to a screen reader; until there is something in it, it is a named group.
      role: items.length > 0 ? "listbox" : "group",
      "aria-label": label,
      "aria-activedescendant": index >= 0 ? domId : undefined,
      tabIndex: 0,
      onKeyDown,
      onFocus: () => {
        setFocused(true);
      },
      onBlur: () => {
        setFocused(false);
      },
    },
    optionProps: (id: string) => {
      const at = items.findIndex((item) => item.id === id);
      return {
        id: optionId(at),
        role: "option",
        "aria-label": items[at]?.label,
        "aria-selected": id === selectedId,
      };
    },
  };
}
