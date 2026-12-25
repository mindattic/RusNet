import type { ComponentPropsWithRef } from "react";
import { cx, tabbableElements, useShortcut } from "@mindattic/electron-react";

/** The app's own panes, and the shell's sidebar, which the kit renders without a pane of its own. */
const PANES = "[data-pane], aside[aria-label='Navigation']";

const lastFocused = new WeakMap<Element, HTMLElement>();

export interface PaneProps extends ComponentPropsWithRef<"section"> {
  /** The region's name, read when focus enters it. */
  readonly label: string;
  /** Where the page's skip button lands. One per page. */
  readonly main?: boolean;
}

/** A named region F6 stops at. Panes sit side by side, never one inside another. */
export function Pane({ label, main = false, className, children, ...rest }: PaneProps) {
  return (
    <section
      {...rest}
      aria-label={label}
      data-pane={main ? "main" : ""}
      tabIndex={-1}
      className={cx("rn-pane", className)}
    >
      {children}
    </section>
  );
}

function shown(element: Element): boolean {
  return element.checkVisibility({ visibilityProperty: true }) && !element.closest("[inert]");
}

/** Focuses a pane where the user left it, else its first control, else the pane itself. */
export function focusPane(pane: HTMLElement): void {
  const last = lastFocused.get(pane);
  const target = last && pane.contains(last) && shown(last) ? last : tabbableElements(pane)[0];
  (target ?? pane).focus();
}

export function focusMainPane(): void {
  const pane = document.querySelector<HTMLElement>("[data-pane='main']");
  if (pane) focusPane(pane);
}

function cycle(step: 1 | -1): void {
  // A modal owns the keyboard until it closes.
  if (document.querySelector("[aria-modal='true']")) return;
  const panes = [...document.querySelectorAll<HTMLElement>(PANES)].filter(shown);
  if (panes.length === 0) return;
  const at = panes.findIndex((pane) => pane.contains(document.activeElement));
  const next = at < 0 ? (step > 0 ? 0 : panes.length - 1) : (at + step + panes.length) % panes.length;
  const pane = panes[next];
  if (pane) focusPane(pane);
}

/** Call from an element that holds every pane: remembers the last focused control of each. */
export function rememberFocus(target: EventTarget): void {
  if (!(target instanceof HTMLElement)) return;
  const pane = target.closest(PANES);
  if (pane && pane !== target) lastFocused.set(pane, target);
}

/** F6 and Shift+F6 move between the panes. */
export function usePaneCycling(): void {
  useShortcut(
    "F6",
    () => {
      cycle(1);
    },
    { allowInInputs: true },
  );
  useShortcut(
    "Shift+F6",
    () => {
      cycle(-1);
    },
    { allowInInputs: true },
  );
}
