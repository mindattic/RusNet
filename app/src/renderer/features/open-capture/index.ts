import { SHORTCUTS } from "../../a11y/shortcuts";
import type { Feature } from "../../capture/feature";
import { OpenCaptureStatus } from "./OpenCapture";
import { runAction } from "./actions";

/** The File menu for capture files, dropping one on the window, and the open capture in the status bar. */
const feature: Feature = {
  commands: [
    {
      id: "capture.open",
      title: "Open…",
      category: "File",
      accelerator: SHORTCUTS.openCapture,
      run: () => {
        runAction("choose");
      },
    },
    {
      id: "capture.openRecent",
      title: "Open Recent…",
      category: "File",
      accelerator: SHORTCUTS.openRecentCapture,
      run: () => {
        runAction("showRecent");
      },
    },
    {
      id: "capture.close",
      title: "Close Capture",
      category: "File",
      run: () => {
        runAction("close");
      },
    },
  ],
  menus: [
    { id: "file", order: -100, item: { label: "File", submenu: [] } },
    { id: "file.open", parent: "file", order: 10, item: { id: "capture.open" } },
    { id: "file.openRecent", parent: "file", order: 20, item: { id: "capture.openRecent" } },
    { id: "file.close", parent: "file", order: 30, item: { id: "capture.close" } },
  ],
  statusItems: [{ id: "capture.file", order: -10, component: OpenCaptureStatus }],
};

export default feature;
