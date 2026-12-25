import { useState } from "react";
import { EmptyState, cx } from "@mindattic/electron-react";
import { PageFrame, Pane, useActiveCell } from "../../a11y";
import { formatBytes, formatDay, formatDuration, host as capHost, used } from "../data-cap/usage";
import {
  HOURS,
  WEEKDAYS,
  busiestOf,
  dayName,
  host,
  hourName,
  valueText,
  weekHours,
  type Usage,
  type WeekHour,
} from "./week";
import "../data-cap/dataCap.css";
import "./usageHeatmap.css";

/** Data use by day of the week and hour: a grid shaded by amount, and the same numbers as a table. */
export function UsageHeatmapPage() {
  const usage = host.useHostState("usageHeatmap.usage");
  const problems = capHost.useHostState("dataCap.problems") ?? [];
  const busiest = usage && busiestOf(usage);
  const summary = busiest
    ? `The busiest hour of the week is ${dayName(busiest.weekday, "long")} ${hourName(busiest.hour)}, with ${busiest.atLeast ? "at least " : ""}${formatBytes(used(busiest))}`
    : "No traffic has been recorded by hour yet";

  return (
    <PageFrame title="Usage heatmap" summary={summary}>
      <Pane main label="Data use by day of the week and hour" className="rn-cap">
        {problems.map((problem) => (
          <p key={problem} role="alert" className="rn-cap-problem">
            {problem}
          </p>
        ))}
        {usage ? (
          <Week usage={usage} busiest={busiest} summary={summary} />
        ) : (
          problems.length === 0 && <EmptyState title="Reading Windows' network counters…" />
        )}
      </Pane>
    </PageFrame>
  );
}

function Week({ usage, busiest, summary }: { usage: Usage; busiest: ReturnType<typeof busiestOf>; summary: string }) {
  const { unplaced, adapters } = usage;
  const week = weekHours(usage);
  const isBusiest = ({ weekday, hour }: WeekHour) => weekday === busiest?.weekday && hour === busiest.hour;
  return (
    <>
      <section aria-labelledby="rn-heat-grid">
        <h2 id="rn-heat-grid">Busiest hours of the week</h2>
        <p className="rn-heat-busiest">{summary}.</p>
        <p>
          Received and sent together, {formatDay(usage.from)} to {formatDay(usage.to)}, in local time
          {adapters.length > 0 ? `, through ${adapters.join(", ")}` : "; no adapter is counted"}. Each cell adds up that
          hour of every such day.
        </p>
        <p>
          Hours are recorded since {new Date(usage.since).toLocaleString()}. Use before that is known by day only, on
          the Data cap page.
        </p>
        {used(unplaced) > 0 && (
          <p>
            {unplaced.atLeast && "At least "}
            {formatBytes(used(unplaced))} more is not in any cell: the readings were too far apart to say in which hour
            it was, usually because RusNet wasn&apos;t running.
          </p>
        )}
        <HeatGrid week={week} most={busiest ? used(busiest) : 0} isBusiest={isBusiest} />
        <p className="rn-heat-key">
          <span className="rn-heat-key__item">
            <span aria-hidden="true" className="rn-heat-key__scale" /> Stronger shade: more data
          </span>
          <span className="rn-heat-key__item">
            <span aria-hidden="true" className="rn-heat-key__box is-busiest" /> Thick border: the busiest hour
          </span>
          <span className="rn-heat-key__item">
            <span aria-hidden="true" className="rn-heat-key__box is-unknown" /> Striped, &quot;no data&quot;: not
            measured
          </span>
          <span className="rn-heat-key__item">0 bytes: measured, and nothing was used or the PC was off</span>
        </p>
      </section>
      <HourTable week={week} isBusiest={isBusiest} />
    </>
  );
}

interface WeekProps {
  readonly week: readonly (readonly WeekHour[])[];
  readonly isBusiest: (at: WeekHour) => boolean;
}

/** Hours down and days across, so that every value fits in its cell. */
function HeatGrid({ week, most, isBusiest }: WeekProps & { most: number }) {
  const [active, setActive] = useState({ row: 0, col: 0 });
  const { focused, cellId, gridProps } = useActiveCell({
    label: "Data use, hours by days of the week",
    size: { rows: HOURS.length, cols: WEEKDAYS.length, page: 6 },
    cell: active,
    onMove: (cell) => {
      setActive(cell);
      document.getElementById(cellId(cell.row, cell.col))?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
  });
  return (
    <div {...gridProps} className="rn-marks rn-heat">
      <div role="row" className="rn-heat__row">
        <div role="columnheader" className="rn-heat__head">
          Hour
        </div>
        {WEEKDAYS.map((weekday) => (
          <div key={weekday} role="columnheader" aria-label={dayName(weekday, "long")} className="rn-heat__head">
            {dayName(weekday, "short")}
          </div>
        ))}
      </div>
      {HOURS.map((hour) => (
        <div key={hour} role="row" className="rn-heat__row">
          <div role="rowheader" className="rn-heat__head">
            {hourName(hour)}
          </div>
          {WEEKDAYS.map((weekday, col) => {
            const at = week[weekday]?.[hour] ?? { weekday, hour };
            const { known } = at;
            const value = valueText(known).replace("≥", "at least");
            const name = `${dayName(weekday, "long")} ${hourName(hour)}: ${value}${isBusiest(at) ? ", the busiest hour" : ""}`;
            // The square root keeps small amounts apart when one hour has nearly everything.
            const share = known && most > 0 ? Math.sqrt(used(known) / most) : 0;
            return (
              <div
                key={weekday}
                id={cellId(hour, col)}
                role="gridcell"
                tabIndex={-1}
                aria-label={name}
                title={name}
                onPointerDown={() => {
                  setActive({ row: hour, col });
                }}
                className={cx(
                  "rn-heat__cell",
                  !known && "is-unknown",
                  isBusiest(at) && "is-busiest",
                  focused && active.row === hour && active.col === col && "is-active",
                )}
                style={{ "--rn-heat-share": share } as React.CSSProperties}
              >
                {valueText(known)}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The grid's numbers one hour of the week to a row, with what the grid has no room for. */
function HourTable({ week, isBusiest }: WeekProps) {
  return (
    <section aria-labelledby="rn-heat-table">
      <h2 id="rn-heat-table">The same as a table</h2>
      <table className="rn-cap-table">
        <thead>
          <tr>
            <th scope="col">Day and hour</th>
            <th scope="col" data-align="end">
              Received
            </th>
            <th scope="col" data-align="end">
              Sent
            </th>
            <th scope="col" data-align="end">
              Total
            </th>
            <th scope="col" data-align="end">
              Time measured
            </th>
            <th scope="col">Notes</th>
          </tr>
        </thead>
        <tbody>
          {WEEKDAYS.flatMap((weekday) => week[weekday] ?? []).map((at) => {
            const { weekday, hour, known } = at;
            const notes = [
              isBusiest(at) ? "The busiest hour" : undefined,
              known?.atLeast ? "At least this much: a counter restarted" : undefined,
            ].filter(Boolean);
            return (
              <tr key={`${String(weekday)} ${String(hour)}`}>
                <th scope="row">
                  {dayName(weekday, "long")} {hourName(hour)}
                </th>
                <td data-align="end">{known ? formatBytes(known.received) : "no data"}</td>
                <td data-align="end">{known ? formatBytes(known.sent) : "no data"}</td>
                <td data-align="end">{valueText(known)}</td>
                <td data-align="end">{known ? formatDuration(known.measuredMs) : "none"}</td>
                <td>{notes.join(". ")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
