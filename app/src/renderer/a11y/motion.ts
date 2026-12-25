import { useSyncExternalStore } from "react";
import { useA11ySettings } from "./settings";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => {
    media.removeEventListener("change", onChange);
  };
}

function matches(): boolean {
  return window.matchMedia(QUERY).matches;
}

/**
 * Whether views must hold still: the user's Motion setting when it says reduce or full, else the system's
 * prefers-reduced-motion. Anything that moves on its own (particles, physics, dashes, scrolling traces) asks this.
 */
export function usePrefersReducedMotion(): boolean {
  const system = useSyncExternalStore(subscribe, matches, () => false);
  const { motion } = useA11ySettings();
  return motion === "system" ? system : motion === "reduce";
}
