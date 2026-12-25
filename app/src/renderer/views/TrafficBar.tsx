import { Button, Chip, Textbox, VisuallyHidden } from "@mindattic/electron-react";
import { CATEGORY_CUE } from "../a11y/category";
import { CATEGORY_COLOR, CATEGORY_PORTS, DEEPSEA, type EdgeCategory } from "../graph-shared";
import { isFiltering, type TrafficFilter } from "./trafficFilter";
import "./traffic.css";

const KINDS = Object.keys(CATEGORY_CUE) as EdgeCategory[];

const portsOf = (kind: EdgeCategory): string =>
  kind === "control" ? "any other port" : `${CATEGORY_PORTS[kind].length === 1 ? "port" : "ports"} ${CATEGORY_PORTS[kind].join(", ")}`;

/**
 * The key to the views' colours and shapes, which is also their filter: choosing kinds shows only those. Each sample is
 * drawn on the graphs' own dark ground, so it looks the same as the graph in every theme.
 */
export function TrafficBar({
  filter,
  onFilterChange,
  onClear,
  shown,
  total,
}: {
  readonly filter: TrafficFilter;
  readonly onFilterChange: (filter: TrafficFilter) => void;
  readonly onClear: () => void;
  readonly shown: number;
  readonly total: number;
}) {
  const choose = (kind: EdgeCategory, on: boolean) => {
    const kinds = new Set(filter.kinds);
    if (on) kinds.add(kind);
    else kinds.delete(kind);
    onFilterChange({ ...filter, kinds });
  };
  return (
    <div className="rn-traffic">
      <div role="group" aria-labelledby="rn-traffic-key" className="rn-traffic__kinds">
        <span id="rn-traffic-key">
          Traffic<VisuallyHidden> colours and shapes. Choose kinds to show only those</VisuallyHidden>
        </span>
        {KINDS.map((kind) => (
          <Chip
            key={kind}
            selectable
            selected={filter.kinds.has(kind)}
            onSelectedChange={(on) => {
              choose(kind, on);
            }}
            title={`Show only ${CATEGORY_CUE[kind].name}: ${portsOf(kind)}`}
            icon={
              <span className="rn-traffic__sample" style={{ color: CATEGORY_COLOR[kind], background: DEEPSEA.abyss }}>
                {CATEGORY_CUE[kind].glyph}
              </span>
            }
          >
            {CATEGORY_CUE[kind].name}
            <VisuallyHidden>, {portsOf(kind)}</VisuallyHidden>
          </Chip>
        ))}
      </div>
      <Textbox
        type="search"
        clearable
        aria-label="Filter by process, address, port or device"
        placeholder="Process, address, port or device…"
        value={filter.text}
        onValueChange={(text) => {
          onFilterChange({ ...filter, text });
        }}
        fieldClassName="rn-traffic__text"
      />
      {isFiltering(filter) ? (
        <>
          <span>
            {shown} of {total} connections
          </span>
          <Button size="sm" onClick={onClear}>
            Clear filter
          </Button>
        </>
      ) : null}
    </div>
  );
}
