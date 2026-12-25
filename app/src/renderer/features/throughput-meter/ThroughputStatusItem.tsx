import { useEffect } from "react";
import { StatusBarItem, VisuallyHidden } from "@mindattic/electron-react";
import { Sparkline } from "@mindattic/electron-react/rich";
import { openSettings } from "@mindattic/electron-shell";
import { announceNow } from "../../a11y/announcer";
import { usePrefersReducedMotion } from "../../a11y/motion";
import { SECTION_ID, historyText, host, provideReadOut, speed, spokenSpeed, useProblem } from "./speeds";
import "./throughput.css";

/**
 * One adapter's speed down and up, with a sparkline of both together. The numbers change without being spoken; the
 * "Read out the network speed" command says them.
 */
export function ThroughputStatusItem() {
  const settings = host.useHostState("throughput.settings");
  const current = host.useHostState("throughput.current");
  const problem = useProblem();
  const reduced = usePrefersReducedMotion();
  const enabled = settings?.enabled ?? false;
  const adapter = current?.adapters.find(({ id }) => id === current.shownId);

  useEffect(
    () =>
      provideReadOut(() => {
        if (!enabled) announceNow("The network speed is turned off in Settings");
        else if (problem !== undefined) announceNow(problem);
        else announceNow(adapter ? spokenSpeed(adapter) : "No network speed yet");
      }),
    [enabled, problem, adapter],
  );

  if (!enabled) return null;
  const rate = adapter?.rate;
  return (
    <>
      <StatusBarItem
        className="rn-speed"
        tone={problem === undefined ? "default" : "warn"}
        title={problem ?? "Every adapter's speed, and settings"}
        onClick={() => {
          openSettings(SECTION_ID);
        }}
      >
        <span className="rn-speed__name">{adapter?.name ?? "Network"}</span>
        {rate ? (
          <>
            <span className="rn-speed__rate">
              <span aria-hidden="true">↓</span>
              <VisuallyHidden>down</VisuallyHidden> {speed(rate.down)}
            </span>
            <span className="rn-speed__rate">
              <span aria-hidden="true">↑</span>
              <VisuallyHidden>up</VisuallyHidden> {speed(rate.up)}
            </span>
          </>
        ) : (
          <span>{problem === undefined ? "measuring speed" : "speed not available"}</span>
        )}
      </StatusBarItem>
      {/* It moves on its own, so it goes when the user wants things still; the numbers stay. */}
      {adapter && adapter.history.length > 1 && !reduced && (
        <Sparkline
          className="rn-speed__line"
          label={`${adapter.name} speed`}
          summary={historyText(adapter)}
          values={adapter.history}
          color="link"
          height={18}
          yMin={0}
        />
      )}
    </>
  );
}
