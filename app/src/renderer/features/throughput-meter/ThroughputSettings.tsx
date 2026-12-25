import { Checkbox, FormRow, NumberBox, Select } from "@mindattic/electron-react";
import type { ParamsOf } from "@mindattic/electron-bridge/contract";
import type contract from "../../../../contract/throughput";
import { host, speed, useProblem } from "./speeds";

type Patch = ParamsOf<typeof contract, "throughput.setSettings">;

/** Settings > Network speed: every adapter's speed now, which one the status bar shows, and how often it is read. */
export function ThroughputSettings() {
  const settings = host.useHostState("throughput.settings");
  const current = host.useHostState("throughput.current");
  const problem = useProblem();
  const save = host.useHostCall("throughput.setSettings");
  if (!settings) return null;
  const set = (patch: Patch) => void save.call(patch);
  const unsaved = save.error?.message ?? (save.data?.ok === false ? save.data.message : undefined);
  const adapters = current?.adapters ?? [];
  const choices = [
    { value: "", label: "The busiest one" },
    ...adapters.map(({ id, name }) => ({ value: id, label: name })),
  ];
  // The chosen adapter can be unplugged; the choice stays for when it is back.
  if (!choices.some(({ value }) => value === settings.adapterId)) {
    choices.push({ value: settings.adapterId, label: "An adapter that isn't there now" });
  }
  return (
    <>
      <FormRow label="Show the network speed" hint="From Windows' own counters, with no capture running.">
        <Checkbox
          checked={settings.enabled}
          onCheckedChange={(enabled) => {
            set({ enabled });
          }}
        />
      </FormRow>
      <FormRow
        label="Adapter in the status bar"
        hint="The busiest is the hardware adapter with the most traffic lately. It also stands in for one that isn't there."
      >
        <Select
          options={choices}
          value={settings.adapterId}
          onValueChange={(adapterId) => {
            set({ adapterId });
          }}
        />
      </FormRow>
      <FormRow label="Measure every" hint="Nothing is read while RusNet's window is hidden or minimized.">
        <NumberBox
          value={settings.intervalMs / 1000}
          min={0.5}
          max={60}
          step={0.5}
          suffix="seconds"
          onValueChange={(seconds) => {
            if (seconds !== null) set({ intervalMs: seconds * 1000 });
          }}
        />
      </FormRow>
      <FormRow label="Readings in the small graph">
        <NumberBox
          value={settings.historyReadings}
          min={10}
          max={600}
          step={10}
          precision={0}
          onValueChange={(historyReadings) => {
            if (historyReadings !== null) set({ historyReadings });
          }}
        />
      </FormRow>
      <p role="alert" className="rn-speed-unsaved">
        {unsaved}
      </p>
      {settings.enabled && problem !== undefined && <p>{problem}</p>}
      {adapters.length > 0 && (
        <table className="rn-speed-table">
          <caption>Speed now</caption>
          <thead>
            <tr>
              <th scope="col">Adapter</th>
              <th scope="col">Down</th>
              <th scope="col">Up</th>
            </tr>
          </thead>
          <tbody>
            {adapters.map(({ id, name, description, rate }) => (
              <tr key={id}>
                <th scope="row">
                  {name}
                  {description !== name && <span className="rn-speed-table__what">{description}</span>}
                </th>
                {rate ? (
                  <>
                    <td>{speed(rate.down)}</td>
                    <td>{speed(rate.up)}</td>
                  </>
                ) : (
                  <td colSpan={2}>Not measured</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
