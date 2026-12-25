import { useState, type PointerEvent } from "react";
import { TARGETS, formatLoss, formatMs, type Chart, type Outage, type TargetId } from "./monitor";

/** The plots' own units; they stretch to the page's width. */
const WIDTH = 1000;
const LATENCY = 64;
const LOSS = 22;
const GAP = 6;
const HEIGHT = LATENCY + GAP + LOSS;

type Point = Chart["points"][number];

/** The next round number up, for the top of the scale. */
function niceTop(ms: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(ms, 1)));
  return ([1, 2, 5, 10].find((step) => step * power >= ms) ?? 10) * power;
}

const hasDates = (chart: Chart): boolean => chart.to - chart.from > 24 * 3_600_000;

function timeText(at: number, withDate: boolean): string {
  return new Date(at).toLocaleString(undefined, {
    ...(withDate && { day: "numeric", month: "short" }),
    hour: "2-digit",
    minute: "2-digit",
  });
}

function cellText(point: Point, id: TargetId): string {
  const cell = point[id];
  if (!cell) return "not measured";
  return cell.avgMs === undefined ? "all lost" : `${formatMs(cell.avgMs)}, ${formatLoss(cell.sent, cell.lost)} lost`;
}

/**
 * A row for each target on one time axis and one latency scale: average latency as a line, and below it the share of
 * pings lost. Rows, not coloured lines in one plot, so which is which never depends on colour. The table under it has
 * the same numbers.
 */
export function LatencyChart({ chart, outages }: { chart: Chart; outages: readonly Outage[] }) {
  const [hovered, setHovered] = useState<number>();
  const { from, to, stepMs, points } = chart;
  const shown = TARGETS.filter(({ id }) => points.some((point) => point[id]));
  if (shown.length === 0) return <p>There are no measurements in this time yet.</p>;

  const top = niceTop(Math.max(...points.flatMap((point) => shown.map(({ id }) => point[id]?.avgMs ?? 0))));
  const x = (at: number): number => ((Math.min(to, Math.max(from, at)) - from) / (to - from)) * WIDTH;
  const step = (stepMs / (to - from)) * WIDTH;
  const withDate = hasDates(chart);
  const active = points.find(({ at }) => at === hovered);

  const follow = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = from + ((event.clientX - box.left) / box.width) * (to - from);
    setHovered(points.find((point) => at >= point.at && at < point.at + stepMs)?.at);
  };

  const line = (id: TargetId): string => {
    let before = Number.NEGATIVE_INFINITY;
    return points
      .flatMap((point) => {
        const ms = point[id]?.avgMs;
        if (ms === undefined) return [];
        const joined = point.at - before <= stepMs * 1.5;
        before = point.at;
        const place = `${(x(point.at) + step / 2).toFixed(1)} ${(LATENCY - (ms / top) * (LATENCY - 2) - 1).toFixed(1)}`;
        // A step with none beside it is a line of no length, which its round ends make a dot.
        return [joined ? `L${place}` : `M${place}l0.01 0`];
      })
      .join("");
  };

  return (
    <div className="rn-gw-chart">
      <p aria-hidden="true" className="rn-gw-readout">
        {active
          ? `${timeText(active.at, withDate)}: ${shown.map(({ id, short }) => `${short} ${cellText(active, id)}`).join("; ")}`
          : "Point at the chart to read a moment."}
      </p>
      {shown.map(({ id, name }) => {
        const cells = points.flatMap((point) => point[id] ?? []);
        const sent = cells.reduce((sum, cell) => sum + cell.sent, 0);
        const lost = cells.reduce((sum, cell) => sum + cell.lost, 0);
        const total = cells.reduce((sum, cell) => sum + (cell.avgMs ?? 0) * (cell.sent - cell.lost), 0);
        const worst = Math.max(...cells.map((cell) => cell.maxMs ?? 0));
        const summary =
          sent > lost
            ? `${formatMs(total / (sent - lost))} on average, ${formatMs(worst)} at most, ${formatLoss(sent, lost)} lost`
            : "every ping lost";
        return (
          <figure key={id} className="rn-gw-row">
            <figcaption>
              <strong>{name}</strong> <span className="rn-gw-muted">{summary}</span>
            </figcaption>
            <div className="rn-gw-plot">
              <div aria-hidden="true" className="rn-gw-scale">
                <span>{formatMs(top)}</span>
                <span>0</span>
                <span>Lost</span>
              </div>
              <svg
                role="img"
                aria-label={`${name}: ${summary}. The table below has the numbers.`}
                viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
                preserveAspectRatio="none"
                onPointerMove={follow}
                onPointerLeave={() => {
                  setHovered(undefined);
                }}
              >
                {outages
                  .filter((outage) => (outage.to ?? outage.seenAt) >= from && outage.from <= to)
                  .map((outage) => (
                    <rect
                      key={outage.from}
                      className="rn-gw-outage"
                      x={x(outage.from)}
                      width={Math.max(2, x(outage.to ?? outage.seenAt) - x(outage.from))}
                      height={HEIGHT}
                    />
                  ))}
                <path className="rn-gw-grid" d={`M0 1H${String(WIDTH)}M0 ${String(LATENCY)}H${String(WIDTH)}`} />
                <path className="rn-gw-grid" d={`M0 ${String(HEIGHT)}H${String(WIDTH)}`} />
                {active && (
                  <path className="rn-gw-cursor" d={`M${String(x(active.at) + step / 2)} 0V${String(HEIGHT)}`} />
                )}
                <path className="rn-gw-line" d={line(id)} />
                {points.map((point) => {
                  const cell = point[id];
                  if (!cell?.lost) return null;
                  const height = Math.max(3, (cell.lost / cell.sent) * LOSS);
                  return (
                    <rect
                      key={point.at}
                      className="rn-gw-loss"
                      x={x(point.at) + step * 0.1}
                      width={step * 0.8}
                      y={HEIGHT - height}
                      height={height}
                    />
                  );
                })}
              </svg>
            </div>
          </figure>
        );
      })}
      <div aria-hidden="true" className="rn-gw-axis">
        <span>{timeText(from, withDate)}</span>
        <span>{timeText((from + to) / 2, withDate)}</span>
        <span>{timeText(to, withDate)}</span>
      </div>
      <p className="rn-gw-muted">Line: average latency. Bars: share of pings lost. Shaded: an outage.</p>
      <details className="rn-gw-details">
        <summary>The same numbers as a table</summary>
        <table className="rn-gw-table">
          <thead>
            <tr>
              <th scope="col">From</th>
              {shown.map(({ id, name }) => (
                <th key={id} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((point) => (
              <tr key={point.at}>
                <th scope="row">{timeText(point.at, withDate)}</th>
                {shown.map(({ id }) => (
                  <td key={id}>{cellText(point, id)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
