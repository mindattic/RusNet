import { useEffect, useRef, useState, useSyncExternalStore, type ComponentPropsWithRef } from "react";
import { Button, Modal, VisuallyHidden, cx, useShortcut } from "@mindattic/electron-react";
import { host } from "../host";
import {
  announce,
  announceAlert,
  announceNow,
  assertiveChannel,
  politeChannel,
  setAnnounceInterval,
} from "./announcer";
import { usePrefersReducedMotion } from "./motion";
import { focusMainPane, rememberFocus, usePaneCycling } from "./panes";
import { useA11ySettings } from "./settings";
import { SHORTCUTS, SHORTCUT_HELP } from "./shortcuts";
import "./a11y.css";

function LiveRegions() {
  const polite = useSyncExternalStore(politeChannel.subscribe, politeChannel.read);
  const assertive = useSyncExternalStore(assertiveChannel.subscribe, assertiveChannel.read);
  return (
    <>
      <VisuallyHidden role="status" aria-live="polite" aria-atomic="true">
        {polite}
      </VisuallyHidden>
      <VisuallyHidden role="alert" aria-live="assertive" aria-atomic="true">
        {assertive}
      </VisuallyHidden>
    </>
  );
}

/** Says when a scan starts, ends or fails, on whichever page is open. */
function useScanAnnouncements() {
  const status = host.useHostState("network.status");
  const devices = host.useHostState("network.devices");
  const was = useRef(status?.scanning);
  const scanning = status?.scanning;
  const error = status?.error;
  const found = devices?.length ?? 0;
  useEffect(() => {
    const before = was.current;
    was.current = scanning;
    if (scanning === before) return;
    if (scanning) announce("Scanning the network", { key: "scan" });
    else if (before && !error) announce(`Scan finished, ${String(found)} devices`, { key: "scan" });
  }, [scanning, error, found]);
  useEffect(() => {
    if (error) announceAlert(error);
  }, [error]);
}

export interface PageFrameProps extends ComponentPropsWithRef<"div"> {
  /** The page's level-one heading, read by screen readers and not drawn. */
  readonly title: string;
  /** What Alt+S reads out: the page's live numbers, on demand instead of on every change. */
  readonly summary: string;
}

/**
 * Every page's outer element: the skip button, F6 between its Panes, the live regions, the shortcut list and the
 * page's motion state as data-motion for CSS. A page adds its Panes inside.
 */
export function PageFrame({ title, summary, className, children, ...rest }: PageFrameProps) {
  const [help, setHelp] = useState(false);
  const reduced = usePrefersReducedMotion();
  const { announceIntervalMs } = useA11ySettings();

  usePaneCycling();
  useScanAnnouncements();
  useShortcut(
    SHORTCUTS.summary,
    () => {
      announceNow(summary);
    },
    { allowInInputs: true },
  );
  useShortcut(
    SHORTCUTS.help,
    () => {
      setHelp(true);
    },
    { allowInInputs: true },
  );

  useEffect(() => {
    setAnnounceInterval(announceIntervalMs);
  }, [announceIntervalMs]);

  useEffect(() => {
    document.documentElement.dataset.motion = reduced ? "reduce" : "full";
  }, [reduced]);

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      if (event.target) rememberFocus(event.target);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
    };
  }, []);

  return (
    <div {...rest} className={cx("rn-page", className)}>
      <div className="rn-skip">
        <Button onClick={focusMainPane}>Skip to the main pane</Button>
        <Button
          onClick={() => {
            setHelp(true);
          }}
        >
          Keyboard shortcuts
        </Button>
      </div>
      <VisuallyHidden>
        <h1>{title}</h1>
      </VisuallyHidden>
      {children}
      <LiveRegions />
      <Modal
        open={help}
        title="Keyboard shortcuts"
        onClose={() => {
          setHelp(false);
        }}
        footer={
          <Button
            onClick={() => {
              announceAlert("Test alert from RusNet");
            }}
          >
            Speak a test alert
          </Button>
        }
      >
        <table className="rn-keys">
          <thead>
            <tr>
              <th scope="col">Keys</th>
              <th scope="col">What they do</th>
            </tr>
          </thead>
          <tbody>
            {SHORTCUT_HELP.map(({ keys, does }) => (
              <tr key={keys}>
                <th scope="row">
                  <kbd>{keys}</kbd>
                </th>
                <td>{does}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Modal>
    </div>
  );
}
