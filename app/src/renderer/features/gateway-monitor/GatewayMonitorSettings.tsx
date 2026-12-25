import { Checkbox, FormRow, NumberBox } from "@mindattic/electron-react";
import type { ParamsOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../../contract/gatewayMonitor";
import { host } from "./monitor";

type Patch = ParamsOf<typeof contract, "gatewayMonitor.setSettings">;

/** Settings > Gateway monitor: on or off, how often it pings, what counts as an outage, how much it keeps. */
export function GatewayMonitorSettings() {
  const settings = host.useHostState("gatewayMonitor.settings");
  const save = host.useHostCall("gatewayMonitor.setSettings");
  if (!settings) return null;
  const set = (patch: Patch) => void save.call(patch);
  const problem = save.error?.message ?? (save.data?.ok === false ? save.data.message : undefined);
  return (
    <>
      <FormRow
        label="Ping the gateway, the ISP and the resolver"
        hint="Only your own gateway, the first router past it and your DNS resolver, one small ping each. Off sends nothing."
      >
        <Checkbox
          checked={settings.enabled}
          onCheckedChange={(enabled) => {
            set({ enabled });
          }}
        />
      </FormRow>
      <FormRow label="Ping every" hint="Five seconds at the least.">
        <NumberBox
          value={settings.intervalSeconds}
          min={5}
          max={3600}
          step={5}
          precision={0}
          suffix="seconds"
          onValueChange={(intervalSeconds) => {
            if (intervalSeconds !== null) set({ intervalSeconds });
          }}
        />
      </FormRow>
      <FormRow label="Log an outage after" hint="A single lost ping is normal.">
        <NumberBox
          value={settings.lostInARow}
          min={2}
          max={20}
          precision={0}
          suffix="lost pings in a row"
          onValueChange={(lostInARow) => {
            if (lostInARow !== null) set({ lostInARow });
          }}
        />
      </FormRow>
      <FormRow label="Count a ping as lost after">
        <NumberBox
          value={settings.timeoutMs}
          min={500}
          max={5000}
          step={500}
          precision={0}
          suffix="ms"
          onValueChange={(timeoutMs) => {
            if (timeoutMs !== null) set({ timeoutMs });
          }}
        />
      </FormRow>
      <FormRow label="Keep measurements for" hint="Older ones are removed. The latest 1,000 outages are kept as well.">
        <NumberBox
          value={settings.keepDays}
          min={1}
          max={90}
          precision={0}
          suffix="days of monitoring"
          onValueChange={(keepDays) => {
            if (keepDays !== null) set({ keepDays });
          }}
        />
      </FormRow>
      <p role="alert">{problem}</p>
    </>
  );
}
