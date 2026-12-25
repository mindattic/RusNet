import { Card } from "@mindattic/electron-react";
import { cssVar } from "@mindattic/electron-tokens";

interface Entry {
  label: string;
  value: number;
}

function sorted(counts: Record<string, number>): Entry[] {
  return Object.entries(counts)
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

const SIZE = 140;
const R = 52;
const CIRC = 2 * Math.PI * R;

/**
 * A donut with its legend. onSlice is wired only when given: a donut whose labels are not device types must not
 * drive the device-type filter, or it would filter every host out.
 */
export function DonutCard({
  title,
  counts,
  color,
  onSlice,
}: {
  title: string;
  counts: Record<string, number>;
  color: (label: string, index: number) => string;
  onSlice?: (label: string) => void;
}) {
  const entries = sorted(counts);
  const total = entries.reduce((sum, e) => sum + e.value, 0);
  const starts = entries.map((_, i) => entries.slice(0, i).reduce((sum, e) => sum + e.value, 0) / (total || 1));
  const click = (label: string) =>
    onSlice
      ? () => {
          onSlice(label);
        }
      : undefined;
  return (
    <Card title={title} className="rn-inv-card">
      <div className="rn-inv-chart-row">
        <svg viewBox={`0 0 ${String(SIZE)} ${String(SIZE)}`} width={SIZE} height={SIZE} style={{ flex: "none" }}>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={cssVar("MaHover")} strokeWidth={18} />
          {entries.map((e, i) => {
            const frac = e.value / (total || 1);
            return (
              <circle
                key={e.label}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={R}
                fill="none"
                stroke={color(e.label, i)}
                strokeWidth={18}
                strokeDasharray={`${String(frac * CIRC)} ${String(CIRC)}`}
                strokeDashoffset={-(starts[i] ?? 0) * CIRC}
                transform={`rotate(-90 ${String(SIZE / 2)} ${String(SIZE / 2)})`}
                style={onSlice ? { cursor: "pointer" } : undefined}
                onClick={click(e.label)}
              >
                <title>{`${e.label}: ${String(e.value)}`}</title>
              </circle>
            );
          })}
          <text x={SIZE / 2} y={SIZE / 2 + 2} textAnchor="middle" fill={cssVar("MaText")} fontSize={22} fontWeight={700}>
            {total}
          </text>
          <text x={SIZE / 2} y={SIZE / 2 + 18} textAnchor="middle" fill={cssVar("MaMuted")} fontSize={9}>
            total
          </text>
        </svg>
        <ul className="rn-inv-legend">
          {entries.map((e, i) => {
            const row = (
              <>
                <span className="rn-inv-swatch" style={{ background: color(e.label, i) }} />
                <span className="rn-inv-legend__label">{e.label}</span>
                <span className="rn-inv-legend__n">{e.value}</span>
              </>
            );
            return (
              <li key={e.label}>
                {onSlice ? (
                  <button type="button" className="rn-inv-legend__row is-clickable" onClick={click(e.label)}>
                    {row}
                  </button>
                ) : (
                  <span className="rn-inv-legend__row">{row}</span>
                )}
              </li>
            );
          })}
          {entries.length === 0 ? <li className="rn-inv-muted">Nothing to show.</li> : null}
        </ul>
      </div>
    </Card>
  );
}

/** The top `max` counts as horizontal bars. */
export function BarCard({ title, counts, max }: { title: string; counts: Record<string, number>; max: number }) {
  const entries = sorted(counts).slice(0, max);
  const top = entries[0]?.value ?? 1;
  return (
    <Card title={title} className="rn-inv-card">
      <div className="rn-inv-bars">
        {entries.map((e) => (
          <div key={e.label} className="rn-inv-bar">
            <div className="rn-inv-bar__label" title={e.label}>
              {e.label}
            </div>
            <div className="rn-inv-bar__track">
              <div className="rn-inv-bar__fill" style={{ width: `${String(Math.max(4, (e.value / top) * 100))}%` }} />
            </div>
            <div className="rn-inv-bar__n">{e.value}</div>
          </div>
        ))}
        {entries.length === 0 ? <div className="rn-inv-muted">Nothing to show.</div> : null}
      </div>
    </Card>
  );
}
