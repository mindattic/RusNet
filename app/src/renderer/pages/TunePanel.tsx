import { useId, useRef, useState } from "react";
import { Button, Range, Select, useShortcut } from "@mindattic/electron-react";
import { cssVar } from "@mindattic/electron-tokens";
import { useA11ySettings, type A11ySettings } from "../a11y/settings";
import { SETTINGS_DEFAULTS, SETTINGS_SLIDERS } from "../graph-shared";
import { host } from "../host";

const TRAFFIC_CHOICES = [6, 12, 18, 32, 64, 999].map((n) => ({ value: n, label: n === 999 ? "All" : String(n) }));

const MOTION_CHOICES: { value: A11ySettings["motion"]; label: string }[] = [
  { value: "system", label: "Same as Windows" },
  { value: "reduce", label: "Hold still" },
  { value: "full", label: "Animate" },
];

const A11Y_SLIDERS: {
  key: Exclude<keyof A11ySettings, "motion">;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}[] = [
  { key: "announceIntervalMs", label: "Time between announcements", min: 1000, max: 30000, step: 1000, unit: " ms" },
  { key: "nudgePx", label: "Keyboard move step", min: 4, max: 120, step: 4, unit: " px" },
  { key: "settleSteps", label: "Still layout effort", min: 50, max: 2000, step: 50, unit: " steps" },
];

const column = { display: "flex", flexDirection: "column", gap: 4 } as const;

/** The Tune button and its panel: how the graphs move and how the app speaks. Escape closes it. */
export function TunePanel() {
  const settings = host.useHostState("settings.current", SETTINGS_DEFAULTS);
  const a11y = useA11ySettings();
  const setSettings = host.useHostCall("settings.set");
  const resetSettings = host.useHostCall("settings.reset");
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  // A list open inside the panel takes the first Escape.
  useShortcut(
    "Escape",
    () => {
      setOpen(false);
      button.current?.focus();
    },
    { enabled: open, allowInInputs: true },
  );

  const save = (patch: Partial<typeof settings>) => {
    void setSettings.call({ patch });
  };

  return (
    <div style={{ position: "relative" }}>
      <Button
        ref={button}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          setOpen((v) => !v);
        }}
      >
        Tune ⚙
      </Button>
      {open ? (
        <div
          id={id}
          role="group"
          aria-label="Tune the graphs"
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            right: 0,
            width: 300,
            maxHeight: "calc(100vh - 160px)",
            overflow: "auto",
            padding: "16px 18px",
            display: "flex",
            flexDirection: "column",
            gap: 12,
            background: cssVar("MaSurface"),
            border: `1px solid ${cssVar("MaControlBorder")}`,
            borderRadius: 12,
            color: cssVar("MaText"),
            fontSize: 12,
            zIndex: 5,
            boxShadow: "0 16px 40px rgba(0,0,0,0.4)",
          }}
        >
          {SETTINGS_SLIDERS.map(({ key, label, min, max, step }) => (
            <div key={key} style={column}>
              <span id={`${id}-${key}`}>{label}</span>
              <Range
                aria-labelledby={`${id}-${key}`}
                min={min}
                max={max}
                step={step}
                value={settings[key]}
                showValue
                formatValue={(v) => v.toFixed(key === "spring" ? 3 : 2)}
                onValueChange={(v) => {
                  save({ [key]: v });
                }}
              />
            </div>
          ))}
          <div style={column}>
            <span id={`${id}-traffic`}>Animated traffic nerves</span>
            <Select
              aria-labelledby={`${id}-traffic`}
              options={TRAFFIC_CHOICES}
              value={settings.maxAnimatedTraffic}
              onValueChange={(v) => {
                save({ maxAnimatedTraffic: v });
              }}
            />
          </div>
          <div style={column}>
            <span id={`${id}-motion`}>Motion</span>
            <Select
              aria-labelledby={`${id}-motion`}
              options={MOTION_CHOICES}
              value={a11y.motion}
              onValueChange={(v) => {
                save({ motion: v });
              }}
            />
          </div>
          {A11Y_SLIDERS.map(({ key, label, min, max, step, unit }) => (
            <div key={key} style={column}>
              <span id={`${id}-${key}`}>{label}</span>
              <Range
                aria-labelledby={`${id}-${key}`}
                min={min}
                max={max}
                step={step}
                value={a11y[key]}
                showValue
                formatValue={(v) => `${String(v)}${unit}`}
                onValueChange={(v) => {
                  save({ [key]: v });
                }}
              />
            </div>
          ))}
          <Button onClick={() => void resetSettings.call({})}>Reset to defaults</Button>
          <div style={{ color: cssVar("MaMuted"), lineHeight: 1.5 }}>
            Saved to disk in this app&apos;s user-data folder and used again next time.
          </div>
        </div>
      ) : null}
    </div>
  );
}
