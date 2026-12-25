import { useEffect, useRef } from "react";
import { StatusBarItem } from "@mindattic/electron-react";
import { navigateTo } from "@mindattic/electron-shell";
import { announce, announceAlert } from "../../a11y";
import { PATH, PAUSED_NOW, TARGETS, host, openOutage, outageText, targetText } from "./monitor";

/** The monitor in the status bar while it is on; it also says when an outage begins and ends, on whichever page. */
export function GatewayMonitorStatusItem() {
  const current = host.useHostState("gatewayMonitor.current");
  const log = host.useHostState("gatewayMonitor.log");
  const problems = host.useHostState("gatewayMonitor.problems") ?? [];
  const outage = current && openOutage(log);
  const text = outage && outageText(outage);
  const ended = log?.outages.at(-1)?.endKnown === true;
  const before = useRef<string>(undefined);
  useEffect(() => {
    const was = before.current;
    before.current = text;
    if (text === was) return;
    if (text !== undefined) announceAlert(text, { key: "gateway-outage" });
    else if (ended) announce("The outage is over", { key: "gateway-outage" });
  }, [text, ended]);
  if (!current && problems.length === 0) return null;

  const says = current?.paused
    ? "not monitored"
    : current?.targets
        .map((target) => `${TARGETS.find(({ id }) => id === target.id)?.short ?? ""} ${targetText(target)}`)
        .join(", ");
  return (
    <StatusBarItem
      tone={outage ? "bad" : problems.length > 0 ? "warn" : "default"}
      title={problems[0] ?? (current?.paused ? PAUSED_NOW[current.paused] : says)}
      onClick={() => {
        navigateTo(PATH);
      }}
    >
      {text ?? (current ? `Ping: ${says ?? ""}` : "Gateway monitor")}
      {problems.length > 0 && ", needs attention"}
    </StatusBarItem>
  );
}
