import type { Feature } from "../../capture/feature";
import { CaptureSettings, CaptureStatusItem, SECTION_ID } from "./CaptureWorker";

/** The capture worker's state in the status bar, and its details and interfaces in Settings > Capture. */
const feature: Feature = {
  statusItems: [{ id: "capture.worker", component: CaptureStatusItem }],
  settings: [{ id: SECTION_ID, title: "Capture", component: CaptureSettings }],
};

export default feature;
