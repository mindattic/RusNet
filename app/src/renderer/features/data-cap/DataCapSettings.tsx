import { FormRow, NumberBox } from "@mindattic/electron-react";
import type { ParamsOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../../contract/dataCap";
import { host } from "./usage";

type Patch = ParamsOf<typeof contract, "dataCap.setSettings">;

/** Settings > Data cap: the cap, the billing month and how it is measured. */
export function DataCapSettings() {
  const settings = host.useHostState("dataCap.settings");
  const save = host.useHostCall("dataCap.setSettings");
  if (!settings) return null;
  const set = (patch: Patch) => void save.call(patch);
  const problem = save.error?.message ?? (save.data?.ok === false ? save.data.message : undefined);
  return (
    <>
      <FormRow label="Monthly cap" hint="Received and sent together, in GB of 1,000,000,000 bytes. 0 means no cap.">
        <NumberBox
          value={settings.capGB}
          min={0}
          max={1_000_000}
          step={10}
          precision={0}
          suffix="GB"
          onValueChange={(capGB) => {
            set({ capGB: capGB ?? 0 });
          }}
        />
      </FormRow>
      <FormRow label="Billing month starts on day" hint="In a month without that day, it starts on the last one.">
        <NumberBox
          value={settings.startDay}
          min={1}
          max={31}
          onValueChange={(startDay) => {
            if (startDay !== null) set({ startDay });
          }}
        />
      </FormRow>
      <FormRow label="Warn from" hint="The share of the cap, used or forecast, from which the status bar warns.">
        <NumberBox
          value={settings.warnPercent}
          min={1}
          max={100}
          step={5}
          precision={0}
          suffix="%"
          onValueChange={(warnPercent) => {
            if (warnPercent !== null) set({ warnPercent });
          }}
        />
      </FormRow>
      <FormRow label="Forecast after" hint="Measured time a billing month needs before RusNet forecasts its end.">
        <NumberBox
          value={settings.forecastMinHours}
          min={1}
          max={744}
          suffix="hours"
          onValueChange={(forecastMinHours) => {
            if (forecastMinHours !== null) set({ forecastMinHours });
          }}
        />
      </FormRow>
      <FormRow label="Read the counters every" hint="Windows keeps counting in between, so nothing is missed.">
        <NumberBox
          value={settings.pollSeconds}
          min={10}
          max={3600}
          step={10}
          precision={0}
          suffix="seconds"
          onValueChange={(pollSeconds) => {
            if (pollSeconds !== null) set({ pollSeconds });
          }}
        />
      </FormRow>
      <p role="alert">{problem}</p>
    </>
  );
}
