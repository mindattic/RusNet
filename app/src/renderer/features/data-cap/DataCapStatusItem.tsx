import { StatusBarItem } from "@mindattic/electron-react";
import { navigateTo } from "@mindattic/electron-shell";
import { PATH, capTone, capWarning, forecastText, host, usedText } from "./usage";

/** The month's use in the status bar; a click opens the page. */
export function DataCapStatusItem() {
  const usage = host.useHostState("dataCap.usage");
  const settings = host.useHostState("dataCap.settings");
  const problems = host.useHostState("dataCap.problems") ?? [];
  if (!settings || (!usage && problems.length === 0)) return null;
  const warning = usage && capWarning(usage, settings.warnPercent);
  return (
    <StatusBarItem
      tone={problems.length > 0 ? "warn" : usage && (capTone(usage, settings.warnPercent) ?? "default")}
      title={problems[0] ?? (usage && forecastText(usage, settings.forecastMinHours))}
      onClick={() => {
        navigateTo(PATH);
      }}
    >
      Data: {usage ? usedText(usage) : "not counted"}
      {warning && `, ${warning}`}
      {usage && problems.length > 0 && ", needs attention"}
    </StatusBarItem>
  );
}
