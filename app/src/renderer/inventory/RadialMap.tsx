import { useState } from "react";
import { cssVar } from "@mindattic/electron-tokens";
import { useActiveOptions } from "../a11y/useActiveOptions";
import { hostLabel, hostName, typeInfo, typeOf, type ReportHost } from "./report";

const W = 1200;
const H = 560;
const CX = W / 2;
const CY = H / 2;

/**
 * The radial network map: the gateway (else this machine) at the centre, every other host on a ring around it,
 * one spoke each. A node's data-ip lets the page's context menu find the host under the pointer.
 */
export function RadialMap({ hosts, onOpen }: { hosts: readonly ReportHost[]; onOpen: (h: ReportHost) => void }) {
  const [hot, setHot] = useState<string | undefined>();
  const center = hosts.find((h) => h.is_gateway) ?? hosts.find((h) => h.is_self);
  const others = hosts.filter((h) => h !== center);
  const radius = Math.min(CX, CY) - 70;
  const points = others.map((_, i) => {
    const angle = (i / others.length) * 2 * Math.PI - Math.PI / 2;
    return { x: CX + radius * Math.cos(angle), y: CY + radius * Math.sin(angle) };
  });

  const marks = useActiveOptions({
    label: "Network map",
    items: (center ? [center, ...others] : others).map((h) => ({ id: h.ip, label: hostLabel(h) })),
    onActivate: (ip) => {
      const h = hosts.find((candidate) => candidate.ip === ip);
      if (h) onOpen(h);
    },
  });
  const lit = marks.focused ? marks.activeId : hot;

  const node = (h: ReportHost, x: number, y: number, big: boolean) => {
    const info = typeInfo(typeOf(h));
    const r = big ? 26 : 13;
    return (
      <g
        key={h.ip}
        {...marks.optionProps(h.ip)}
        data-ip={h.ip}
        className="rn-inv-node"
        transform={`translate(${String(x)},${String(y)})`}
        onClick={() => {
          marks.setActive(h.ip);
          onOpen(h);
        }}
        onMouseEnter={() => {
          setHot(h.ip);
        }}
        onMouseLeave={() => {
          setHot(undefined);
        }}
      >
        {marks.focused && marks.activeId === h.ip ? (
          <circle r={r + 5} fill="none" stroke={cssVar("MaFocus")} strokeWidth={3} />
        ) : null}
        <circle r={r} fill={info.color} opacity={h.is_up === false ? 0.4 : 1} />
        <text textAnchor="middle" y={big ? 6 : 4} fontSize={big ? 20 : 11}>
          {info.glyph}
        </text>
        <text className="rn-inv-node__label" textAnchor="middle" y={r + 12} fill={cssVar("MaText")}>
          {hostName(h)}
          {h.is_up === false ? " (down)" : ""}
        </text>
        <title>{`${h.hostname ? `${h.hostname} - ` : ""}${h.ip}\n${typeOf(h)}${h.vendor ? `\n${h.vendor}` : ""}`}</title>
      </g>
    );
  };

  return (
    // data-active-ip is how the page's menu finds the device when the Menu key opens it.
    <div {...marks.listProps} className="rn-marks" data-active-ip={marks.activeId}>
      <svg role="none" className="rn-inv-map" viewBox={`0 0 ${String(W)} ${String(H)}`}>
        {others.map((h, i) => (
          <line
            key={h.ip}
            aria-hidden="true"
            x1={CX}
            y1={CY}
            x2={points[i]?.x}
            y2={points[i]?.y}
            stroke={lit === h.ip ? cssVar("MaAccentBorder") : cssVar("MaChromeBorder")}
            strokeWidth={lit === h.ip ? 2.5 : 1.2}
          />
        ))}
        {others.map((h, i) => node(h, points[i]?.x ?? CX, points[i]?.y ?? CY, false))}
        {center ? node(center, CX, CY, true) : null}
      </svg>
    </div>
  );
}
