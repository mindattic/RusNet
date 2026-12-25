import { useEffect, useState } from "react";
import { Button, EmptyState, Select } from "@mindattic/electron-react";
import { openSettings } from "@mindattic/electron-shell";
import { PageFrame, Pane, announceNow } from "../../a11y";
import { LatencyChart } from "./LatencyChart";
import {
  PART,
  PAUSE,
  PAUSED_NOW,
  SECTION_ID,
  TARGETS,
  formatLength,
  host,
  openOutage,
  outageText,
  targetText,
  type Current,
  type Log,
} from "./monitor";
import "./gatewayMonitor.css";

type Range = "hour" | "day" | "week" | "month";
const RANGES: { value: Range; label: string }[] = [
  { value: "hour", label: "Last hour" },
  { value: "day", label: "Last 24 hours" },
  { value: "week", label: "Last 7 days" },
  { value: "month", label: "Last 30 days" },
];

function summaryOf(current: Current | undefined, log: Log | undefined): string {
  if (!current) return "The gateway monitor is off";
  if (current.paused) return PAUSED_NOW[current.paused];
  const outage = openOutage(log);
  const targets = current.targets.map((target) => {
    const name = TARGETS.find(({ id }) => id === target.id)?.name ?? target.id;
    return `${name} ${targetText(target)}`;
  });
  return `${outage ? outageText(outage) : "No outage now"}. ${targets.join(", ")}`;
}

/** Whether the gateway, the ISP and the resolver answer now, how fast they did, and when they didn't. */
export function GatewayMonitorPage() {
  const settings = host.useHostState("gatewayMonitor.settings");
  const current = host.useHostState("gatewayMonitor.current");
  const problems = host.useHostState("gatewayMonitor.problems") ?? [];
  const log = host.useHostState("gatewayMonitor.log");
  const save = host.useHostCall("gatewayMonitor.setSettings");
  const unsaved = save.error?.message ?? (save.data?.ok === false ? save.data.message : undefined);
  const enabled = settings?.enabled ?? false;
  const summary = summaryOf(current, log);

  const turn = async (on: boolean) => {
    const result = await save.call({ enabled: on });
    if (result?.ok) announceNow(on ? "The gateway monitor is on" : "The gateway monitor is off");
  };

  return (
    <PageFrame title="Gateway and ISP monitor" summary={summary}>
      <Pane label="Monitor actions" className="rn-gw-bar">
        <strong>Gateway and ISP monitor</strong>
        <span className="rn-gw-muted">{enabled ? "On" : "Off"}</span>
        <span className="rn-gw-space" />
        <Button disabled={!settings || save.loading} onClick={() => void turn(!enabled)}>
          {enabled ? "Turn off" : "Turn on"}
        </Button>
        <Button
          onClick={() => {
            openSettings(SECTION_ID);
          }}
        >
          Interval and history…
        </Button>
      </Pane>
      <Pane main label="Gateway and ISP" className="rn-gw">
        {[...problems, ...(unsaved === undefined ? [] : [unsaved])].map((problem) => (
          <p key={problem} role="alert" className="rn-gw-problem">
            {problem}
          </p>
        ))}
        {current && <Now current={current} log={log} />}
        {settings && <WhatIsSent seconds={settings.intervalSeconds} current={current} />}
        <History readAt={current?.readAt} log={log} />
        {log && settings && <Outages log={log} lostInARow={settings.lostInARow} enabled={enabled} />}
        {log && log.gaps.length > 0 && <Pauses log={log} />}
      </Pane>
    </PageFrame>
  );
}

/** What the user should know about the path, beyond its addresses. */
function notesOn(current: Current): string[] {
  const { isp, behind, resolver, resolverAddress, otherGateways } = current;
  const notes: string[] = [];
  if (isp === "none") {
    notes.push("No router past your gateway says who it is, so an ISP outage can only be told from the DNS resolver.");
  }
  if (isp === "private") {
    notes.push(
      "The only router found past your gateway has a private address, so it may be a second router of your own (double NAT). When it stops answering, the log says it isn't clear which part failed.",
    );
  }
  if (behind) {
    notes.push(
      `Another router with a private address, ${behind}, sits between your gateway and that hop. It can be a second router of your own (double NAT) or the provider's.`,
    );
  }
  if (isp === "vpn")
    notes.push("A VPN takes your internet traffic, so the ISP's router can't be found while it is on.");
  if (resolver === "gateway") notes.push("Your gateway is also your DNS resolver, so it is pinged once.");
  if (resolver === "self") notes.push(`Your DNS resolver, ${resolverAddress}, runs on this PC, so it isn't pinged.`);
  if (resolver === "vpn")
    notes.push(`Your DNS resolver, ${resolverAddress}, is reached through a VPN or virtual adapter.`);
  if (resolver === "none") {
    notes.push(
      resolverAddress === ""
        ? "Windows has no DNS resolver set."
        : `Windows has no route to the DNS resolver, ${resolverAddress}.`,
    );
  }
  if (otherGateways.length > 0) {
    const others = otherGateways.map(({ address, adapter }) => `${address} (${adapter})`).join(", ");
    notes.push(`Windows knows other gateways, which aren't pinged: ${others}.`);
  }
  return notes;
}

function Now({ current, log }: { current: Current; log: Log | undefined }) {
  const again = host.useHostCall("gatewayMonitor.findAgain");
  const outage = openOutage(log);
  const find = async () => {
    const result = await again.call({});
    announceNow(result?.ok ? "Looking for the ISP's router again" : "The monitor is off");
  };
  if (current.paused) {
    return (
      <section aria-labelledby="rn-gw-now">
        <h2 id="rn-gw-now">Now</h2>
        <p className="rn-gw-state">{PAUSED_NOW[current.paused]}</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="rn-gw-now">
      <h2 id="rn-gw-now">Now</h2>
      <p className="rn-gw-state">{outage ? outageText(outage) : "No outage"}</p>
      <table className="rn-gw-table">
        <thead>
          <tr>
            <th scope="col">Part</th>
            <th scope="col">Address</th>
            <th scope="col">Last ping</th>
          </tr>
        </thead>
        <tbody>
          {current.targets.map((target) => (
            <tr key={target.id}>
              <th scope="row">{TARGETS.find(({ id }) => id === target.id)?.name}</th>
              <td>{target.address}</td>
              <td>{targetText(target)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {current.targets.some(({ answers }) => answers === "no") && (
        <p>
          Some routers are set not to answer pings. That is not an outage, and such a part is left out of the chart.
        </p>
      )}
      {notesOn(current).map((note) => (
        <p key={note}>{note}</p>
      ))}
      <p>
        <Button disabled={again.loading} onClick={() => void find()}>
          Find the ISP&apos;s router again
        </Button>
      </p>
    </section>
  );
}

function WhatIsSent({ seconds, current }: { seconds: number; current: Current | undefined }) {
  return (
    <section aria-labelledby="rn-gw-sent">
      <h2 id="rn-gw-sent">What this sends, and where</h2>
      <p>
        {current ? "While this is on" : "This is off, and sends nothing until you turn it on. Then"}, RusNet sends one
        small ping (32 bytes) every {seconds} seconds to each of these, and to nothing else:
      </p>
      <ul>
        <li>your own gateway, which is your router;</li>
        <li>the first router outside your own network, which is normally your internet provider&apos;s;</li>
        <li>the DNS resolver Windows is set to use, which may belong to a company such as Google or Cloudflare.</li>
      </ul>
      <p>
        To find the provider&apos;s router, it sends a few pings, one at a time, that run out on the way, so that each
        router says who it is. It does so when your network changes, and when that router goes quiet and RusNet has to
        check whether the way out has changed. Those pings are addressed to your resolver, or to {EXAMPLE_ADDRESSES},
        which are reserved for documentation and belong to nobody. The measurements stay on this PC.
      </p>
    </section>
  );
}

const EXAMPLE_ADDRESSES = "192.0.2.1 or 2001:db8::1";

function History({ readAt, log }: { readAt: number | undefined; log: Log | undefined }) {
  const [range, setRange] = useState<Range>("hour");
  const { call, data, error } = host.useHostCall("gatewayMonitor.chart");
  useEffect(() => {
    void call({ range });
  }, [call, range, readAt]);
  return (
    <section aria-labelledby="rn-gw-chart">
      <h2 id="rn-gw-chart">Latency and loss</h2>
      <Select
        aria-label="Time shown"
        className="rn-gw-range"
        options={RANGES}
        value={range}
        onValueChange={(value) => {
          setRange(value);
        }}
      />
      {error && <p role="alert">{error.message}</p>}
      {data && <LatencyChart chart={data} outages={log?.outages ?? []} />}
    </section>
  );
}

function Outages({ log, lostInARow, enabled }: { log: Log; lostInARow: number; enabled: boolean }) {
  return (
    <section aria-labelledby="rn-gw-outages">
      <h2 id="rn-gw-outages">Outage log</h2>
      <p className="rn-gw-muted">
        An outage is {lostInARow} lost pings in a row from a part that does answer pings. It starts at the first lost
        ping and ends at the first reply, so both are as exact as the time between pings.
      </p>
      {log.outages.length === 0 ? (
        <EmptyState
          title="No outage logged"
          description={
            enabled
              ? "Nothing has failed while the monitor was on. The next outage is logged here."
              : "The monitor is off, so outages aren't noticed. Turn on, at the top of the page, starts it."
          }
        />
      ) : (
        <table className="rn-gw-table">
          <thead>
            <tr>
              <th scope="col">Start</th>
              <th scope="col">End</th>
              <th scope="col">Length</th>
              <th scope="col">What failed</th>
            </tr>
          </thead>
          <tbody>
            {[...log.outages].reverse().map(({ part, from, to, endKnown }) => (
              <tr key={from}>
                <th scope="row">{new Date(from).toLocaleString()}</th>
                <td>
                  {to === undefined
                    ? "Still going on"
                    : endKnown === false
                      ? `Not known; last seen ${new Date(to).toLocaleString()}`
                      : new Date(to).toLocaleString()}
                </td>
                <td>{to === undefined ? "" : `${endKnown === false ? "at least " : ""}${formatLength(to - from)}`}</td>
                <td>{PART[part]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Pauses({ log }: { log: Log }) {
  return (
    <section aria-labelledby="rn-gw-pauses">
      <h2 id="rn-gw-pauses">Time not monitored</h2>
      <p className="rn-gw-muted">Nothing was pinged in these times, so they are not outages and may hide one.</p>
      <details className="rn-gw-details">
        <summary>Show {log.gaps.length === 1 ? "it" : `all ${log.gaps.length.toLocaleString()}`}</summary>
        <table className="rn-gw-table">
          <thead>
            <tr>
              <th scope="col">Start</th>
              <th scope="col">End</th>
              <th scope="col">Length</th>
              <th scope="col">Why</th>
            </tr>
          </thead>
          <tbody>
            {[...log.gaps].reverse().map(({ why, from, to }) => (
              <tr key={from}>
                <th scope="row">{new Date(from).toLocaleString()}</th>
                <td>{new Date(to).toLocaleString()}</td>
                <td>{formatLength(to - from)}</td>
                <td>{PAUSE[why]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
