import { SETTINGS_DEFAULTS, type GraphSettings } from "../graph-shared";
import { host } from "../host";

type A11yKey = "motion" | "announceIntervalMs" | "settleSteps" | "nudgePx";
export type A11ySettings = Required<Pick<GraphSettings, A11yKey>>;

/** Used until the user saves a value; settings.json holds only what was changed. */
export const A11Y_DEFAULTS: A11ySettings = {
  motion: "system",
  announceIntervalMs: 5000,
  settleSteps: 400,
  nudgePx: 24,
};

export function useA11ySettings(): A11ySettings {
  const saved = host.useHostState("settings.current", SETTINGS_DEFAULTS);
  return {
    motion: saved.motion ?? A11Y_DEFAULTS.motion,
    announceIntervalMs: saved.announceIntervalMs ?? A11Y_DEFAULTS.announceIntervalMs,
    settleSteps: saved.settleSteps ?? A11Y_DEFAULTS.settleSteps,
    nudgePx: saved.nudgePx ?? A11Y_DEFAULTS.nudgePx,
  };
}
