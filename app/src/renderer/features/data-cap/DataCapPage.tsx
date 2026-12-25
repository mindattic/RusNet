import { Button, Checkbox, EmptyState, ProgressBar } from "@mindattic/electron-react";
import { openSettings } from "@mindattic/electron-shell";
import { PageFrame, Pane, announceNow } from "../../a11y";
import {
  SECTION_ID,
  capTone,
  capWarning,
  forecastText,
  formatBytes,
  formatDay,
  formatDuration,
  host,
  used,
  usedText,
  type Usage,
} from "./usage";
import "./dataCap.css";

/** Less unmeasured time than this is not worth a word. */
const MINUTE = 60_000;

/** The billing month so far: use against the cap, the forecast, every day, and which adapters count. */
export function DataCapPage() {
  const usage = host.useHostState("dataCap.usage");
  const settings = host.useHostState("dataCap.settings");
  const problems = host.useHostState("dataCap.problems") ?? [];
  const refresh = host.useHostCall("dataCap.refresh");
  const forecast = usage && settings ? forecastText(usage, settings.forecastMinHours) : "";

  const readNow = async () => {
    const result = await refresh.call({});
    announceNow(result?.ok ? "The counters were read" : "The counters could not be read");
  };

  return (
    <PageFrame
      title="Data cap"
      summary={usage ? `Used ${usedText(usage)}. ${forecast}` : "The network counters have not been read yet"}
    >
      <Pane label="Data cap actions" className="rn-cap-bar">
        <strong>Data cap</strong>
        {usage && (
          <span className="rn-cap-muted">
            {formatDay(usage.from)} to {formatDay(usage.to)}, read {new Date(usage.readAt).toLocaleTimeString()}
          </span>
        )}
        <span className="rn-cap-gap" />
        <Button disabled={refresh.loading} onClick={() => void readNow()}>
          Read now
        </Button>
        <Button
          onClick={() => {
            openSettings(SECTION_ID);
          }}
        >
          Cap and billing month…
        </Button>
      </Pane>
      <Pane main label="Data use" className="rn-cap">
        {problems.map((problem) => (
          <p key={problem} role="alert" className="rn-cap-problem">
            {problem}
          </p>
        ))}
        {usage && settings ? (
          <>
            <Month usage={usage} forecast={forecast} warnPercent={settings.warnPercent} />
            <Days usage={usage} />
            <Adapters usage={usage} />
          </>
        ) : (
          problems.length === 0 && <EmptyState title="Reading Windows' network counters…" />
        )}
      </Pane>
    </PageFrame>
  );
}

function Month({ usage, forecast, warnPercent }: { usage: Usage; forecast: string; warnPercent: number }) {
  const { capBytes } = usage;
  const counted = usage.adapters.filter((adapter) => adapter.counted);
  const warning = capWarning(usage, warnPercent);
  return (
    <section aria-labelledby="rn-cap-month">
      <h2 id="rn-cap-month">This billing month</h2>
      <p className="rn-cap-used">
        {usedText(usage)}
        {warning && `, ${warning}`}
      </p>
      {capBytes > 0 && (
        <ProgressBar
          label="Share of the cap used"
          value={Math.min(used(usage), capBytes)}
          max={capBytes}
          tone={capTone(usage, warnPercent)}
        />
      )}
      <p>{forecast}</p>
      <p className="rn-cap-muted">
        {formatBytes(usage.received)} received and {formatBytes(usage.sent)} sent
        {counted.length > 0 ? ` through ${counted.map(({ name }) => name).join(", ")}` : "; no adapter is counted"}.
        This is everything this PC moved, local network included, so your provider&apos;s own figure can differ, and
        other devices&apos; use is not in it.
      </p>
      {usage.startedAt > new Date(`${usage.from}T00:00:00`).getTime() && (
        <p>Counting began {new Date(usage.startedAt).toLocaleString()}; use before that is not known.</p>
      )}
      {usage.unmeasuredMs >= MINUTE && (
        <p>
          {formatDuration(usage.unmeasuredMs)} of this billing month was not measured, and its use is not in the total.
          {usage.forecastBytes !== undefined && " The forecast takes it to be like the rest."}
        </p>
      )}
      {usage.atLeast && (
        <p>
          A counter restarted between two readings, so some traffic is missing and the total is the least it can be.
        </p>
      )}
    </section>
  );
}

/** Each day, with a bar in its cell; the bars are decoration, since the numbers stand beside them. */
function Days({ usage }: { usage: Usage }) {
  const most = Math.max(1, ...usage.days.map(used));
  const bar = (bytes: number, kind: string) => (
    <span className={`rn-cap-day__bar ${kind}`} style={{ width: `${String((bytes / most) * 100)}%` }} />
  );
  return (
    <section aria-labelledby="rn-cap-days">
      <h2 id="rn-cap-days">Day by day</h2>
      <table className="rn-cap-table">
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col" data-align="end">
              Received
            </th>
            <th scope="col" data-align="end">
              Sent
            </th>
            <th scope="col" data-align="end">
              Total
            </th>
            <td aria-hidden="true" className="rn-cap-day__key">
              <span className="rn-cap-day__bar is-received" /> received <span className="rn-cap-day__bar is-sent" />{" "}
              sent
            </td>
            <th scope="col">Notes</th>
          </tr>
        </thead>
        <tbody>
          {usage.spans.map((span) => (
            <tr key={`${span.from} ${span.to} ${String(used(span))}`}>
              <th scope="row">
                {formatDay(span.from)} to {formatDay(span.to)}
              </th>
              <td data-align="end">{formatBytes(span.received)}</td>
              <td data-align="end">{formatBytes(span.sent)}</td>
              <td data-align="end">{formatBytes(used(span))}</td>
              <td aria-hidden="true" />
              <td>
                RusNet wasn&apos;t running, so this can&apos;t be told apart by day
                {!span.included && "; it crosses into another billing month, so it is not in the total"}
                {span.atLeast && "; at least this much, a counter restarted"}.
              </td>
            </tr>
          ))}
          {[...usage.days].reverse().map((day) => {
            const span = usage.spans.find(({ from, to }) => day.day >= from && day.day <= to);
            const nothing = day.measuredMs < MINUTE && used(day) === 0;
            const notes = [
              span ? `More is in ${formatDay(span.from)} to ${formatDay(span.to)}` : undefined,
              !span && day.unmeasuredMs >= MINUTE ? `${formatDuration(day.unmeasuredMs)} not measured` : undefined,
              day.atLeast ? "At least this much: a counter restarted" : undefined,
            ].filter(Boolean);
            const cell = (bytes: number) => (nothing ? "–" : formatBytes(bytes));
            return (
              <tr key={day.day}>
                <th scope="row">{formatDay(day.day)}</th>
                <td data-align="end">{cell(day.received)}</td>
                <td data-align="end">{cell(day.sent)}</td>
                <td data-align="end">{cell(used(day))}</td>
                <td aria-hidden="true" className="rn-cap-day__chart">
                  <span className="rn-cap-day__bars">
                    {bar(day.received, "is-received")}
                    {bar(day.sent, "is-sent")}
                  </span>
                </td>
                <td>{notes.join(". ")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Adapters({ usage }: { usage: Usage }) {
  const save = host.useHostCall("dataCap.setSettings");
  const problem = save.error?.message ?? (save.data?.ok === false ? save.data.message : undefined);
  const adapters = [...usage.adapters].sort(
    (a, b) => Number(b.hardware) - Number(a.hardware) || a.name.localeCompare(b.name),
  );
  return (
    <section aria-labelledby="rn-cap-adapters">
      <h2 id="rn-cap-adapters">Adapters</h2>
      <p className="rn-cap-muted">
        VPN and virtual adapters start out not counted: what they carry also passes a hardware adapter, and would count
        twice.
      </p>
      <p role="alert">{problem}</p>
      <table className="rn-cap-table">
        <thead>
          <tr>
            <th scope="col">Counts toward the cap</th>
            <th scope="col">Kind</th>
            <th scope="col" data-align="end">
              Received
            </th>
            <th scope="col" data-align="end">
              Sent
            </th>
            <th scope="col">Notes</th>
          </tr>
        </thead>
        <tbody>
          {adapters.map((adapter) => (
            <tr key={adapter.id}>
              <th scope="row">
                <Checkbox
                  checked={adapter.counted}
                  onCheckedChange={(counted) => void save.call({ counted: { [adapter.id]: counted } })}
                >
                  {adapter.name}
                </Checkbox>
                <span className="rn-cap-muted">{adapter.description}</span>
              </th>
              <td>{adapter.hardware ? "Hardware" : "VPN or virtual"}</td>
              <td data-align="end">{formatBytes(adapter.received)}</td>
              <td data-align="end">{formatBytes(adapter.sent)}</td>
              <td>{adapter.readable ? "" : "Windows gives no counters for it now"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
