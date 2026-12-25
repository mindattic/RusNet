import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Modal,
  ProgressBar,
  StatusBarItem,
  createHostHooks,
  pickFiles,
  toast,
  usePlatform,
} from "@mindattic/electron-react";
import { navigateTo } from "@mindattic/electron-shell";
import contract from "../../../../contract/captureFiles";
import { announceNow } from "../../a11y/announcer";
import { selection } from "../../capture/selection";
import { provideActions } from "./actions";
import "./openCapture.css";

const host = createHostHooks(contract);

const FILTERS = [
  { name: "Capture files", extensions: ["pcapng", "pcap", "cap", "gz"] },
  { name: "All files", extensions: ["*"] },
];
/** Names this feature takes before the page under the pointer gets the drop. */
const CAPTURE_NAME = /\.(pcapng|pcap|cap|gz)$/i;

const packets = (count: number): string => `${count.toLocaleString()} ${count === 1 ? "packet" : "packets"}`;

const holdsFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes("Files") ?? false;

/** Opens files dropped anywhere on the window. A page may keep other files by calling preventDefault, as Inventory does. */
function useWindowDrop(open: (path: string) => void): void {
  const shell = usePlatform();
  useEffect(() => {
    const take = (event: DragEvent): void => {
      const [file, ...others] = event.dataTransfer?.files ?? [];
      if (!file) return;
      event.preventDefault();
      const path = shell.pathForFile?.(file);
      if (!path) toast({ kind: "error", message: `${file.name} is not a file on this computer.` });
      else open(path);
      if (others.length > 0) toast({ message: `One capture can be open at a time, so only ${file.name} was opened.` });
    };
    const onCapture = (event: DragEvent): void => {
      const name = event.dataTransfer?.files[0]?.name;
      if (name !== undefined && CAPTURE_NAME.test(name)) take(event);
    };
    const onBubble = (event: DragEvent): void => {
      if (!event.defaultPrevented) take(event);
    };
    // Without this the window refuses the drop.
    const onDragOver = (event: DragEvent): void => {
      if (holdsFiles(event)) event.preventDefault();
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onCapture, true);
    window.addEventListener("drop", onBubble);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onCapture, true);
      window.removeEventListener("drop", onBubble);
    };
  }, [open, shell]);
}

/** Opening's progress with a Cancel button, then the open capture. Always mounted, so it also serves the File menu. */
export function OpenCaptureStatus() {
  const opening = host.useHostState("capture.opening");
  const file = host.useHostState("capture.file");
  const recent = host.useHostState("capture.recent") ?? [];
  const { call: callOpen } = host.useHostCall("capture.openFile");
  const { call: callClose } = host.useHostCall("capture.closeFile");
  const { call: callClear } = host.useHostCall("capture.clearRecent");
  const [choosing, setChoosing] = useState(false);

  const open = useCallback(
    (path: string) => {
      navigateTo("/capture");
      void callOpen({ path }).then((result) => {
        if (!result?.ok) {
          toast({
            kind: "error",
            title: "The capture was not opened",
            message: result?.message ?? "RusNet did not answer.",
          });
        }
      });
    },
    [callOpen],
  );
  const close = useCallback(() => void callClose({}), [callClose]);

  useWindowDrop(open);
  useEffect(
    () =>
      provideActions({
        choose: () => {
          void pickFiles({ title: "Open a capture file", filters: FILTERS }).then(([picked]) => {
            if (picked?.path) open(picked.path);
          });
        },
        showRecent: () => {
          setChoosing(true);
        },
        close,
      }),
    [open, close],
  );

  host.useHostEvent("capture.openFailed", ({ name, message }) => {
    toast({ kind: "error", title: name, message });
  });

  // What was selected belongs to the capture before.
  const storeId = file?.storeId;
  useEffect(() => {
    selection.clear();
  }, [storeId]);

  const finished = file && !file.reading ? file : undefined;
  const { name: finishedName, frames, issue } = finished ?? {};
  useEffect(() => {
    if (finishedName === undefined || frames === undefined) return;
    announceNow(`${finishedName} is open: ${packets(frames)}`);
    if (issue !== undefined) toast({ kind: "warning", title: finishedName, message: issue });
  }, [storeId, finishedName, frames, issue]);

  const busy = opening ?? (file?.reading ? file : undefined);
  return (
    <>
      {busy && (
        <>
          <ProgressBar
            className="rn-open__bar"
            label={`Opening ${busy.name}`}
            before={busy.name}
            after={file && busy === file ? packets(file.frames) : undefined}
            value={busy.bytesTotal > 0 ? busy.bytesDone : undefined}
            max={busy.bytesTotal || undefined}
          />
          <StatusBarItem onClick={close} title={`Stop opening ${busy.name}`}>
            Cancel
          </StatusBarItem>
        </>
      )}
      {finished && (
        <StatusBarItem
          tone={issue === undefined ? "default" : "warn"}
          title={issue ?? finished.path}
          onClick={() => {
            navigateTo("/capture");
          }}
        >
          {finished.name}: {packets(finished.frames)}
        </StatusBarItem>
      )}
      <Modal
        open={choosing}
        title="Open a recent capture"
        onClose={() => {
          setChoosing(false);
        }}
        footer={recent.length > 0 && <Button onClick={() => void callClear({})}>Clear the list</Button>}
      >
        {recent.length === 0 ? (
          <p>No capture file has been opened yet.</p>
        ) : (
          <ul className="rn-open__recent">
            {recent.map(({ path, name, folder }) => (
              <li key={path}>
                <Button
                  onClick={() => {
                    setChoosing(false);
                    open(path);
                  }}
                >
                  <span>
                    {name} <span className="rn-open__folder">{folder}</span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
