import { Button, StatusBarItem, createHostHooks } from "@mindattic/electron-react";
import { openSettings } from "@mindattic/electron-shell";
import contract from "../../../../contract/capture";

const host = createHostHooks(contract);

/** The Settings section this feature adds. */
export const SECTION_ID = "capture";

const STATUS = {
  starting: "starting",
  ready: "ready",
  restarting: "restarting",
  failed: "stopped",
} as const;

/** The worker's state in the status bar; a click opens the details. */
export function CaptureStatusItem() {
  const worker = host.useHostState("capture.worker");
  if (!worker) return null;
  const { status, canCapture, message } = worker;
  const tone = status === "failed" ? "bad" : status === "ready" ? (canCapture ? "good" : "warn") : "muted";
  return (
    <StatusBarItem
      tone={tone}
      title={message ?? "Open the capture settings"}
      onClick={() => {
        openSettings(SECTION_ID);
      }}
    >
      Capture: {status === "ready" && !canCapture ? "not available" : STATUS[status]}
    </StatusBarItem>
  );
}

/** Settings > Capture: the worker's state, what is wrong with it, and the interfaces it found. */
export function CaptureSettings() {
  const worker = host.useHostState("capture.worker");
  const interfaces = host.useHostState("capture.interfaces") ?? [];
  const restart = host.useHostCall("capture.restartWorker");
  const refresh = host.useHostCall("capture.refreshInterfaces");
  if (!worker) return null;
  return (
    <>
      <p role="status">
        Capture worker: {STATUS[worker.status]}
        {worker.pid !== undefined && ` (process ${String(worker.pid)})`}
        {worker.restarts > 0 && `, restarted ${String(worker.restarts)} ${worker.restarts === 1 ? "time" : "times"}`}
        {worker.message !== undefined && `. ${worker.message}`}
      </p>
      {worker.status === "failed" && <Button onClick={() => void restart.call({})}>Start it again</Button>}
      {worker.canCapture && (
        <>
          <h3>Network interfaces ({interfaces.length})</h3>
          <ul>
            {interfaces.map(({ name, description, addresses }) => (
              <li key={name}>
                {description || name}
                {addresses.length > 0 && `: ${addresses.join(", ")}`}
              </li>
            ))}
          </ul>
          <Button onClick={() => void refresh.call({})}>List them again</Button>
        </>
      )}
    </>
  );
}
