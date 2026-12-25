import { SHORTCUTS } from "../../a11y/shortcuts";
import type { Feature } from "../../capture/feature";
import { ThroughputSettings } from "./ThroughputSettings";
import { ThroughputStatusItem } from "./ThroughputStatusItem";
import { SECTION_ID, readOutSpeed } from "./speeds";

/** The network's speed now in the status bar, from Windows' own counters. Nothing is captured. */
const feature: Feature = {
  commands: [
    {
      id: "throughput.readOut",
      title: "Read out the network speed",
      category: "View",
      accelerator: SHORTCUTS.networkSpeed,
      run: readOutSpeed,
    },
  ],
  settings: [{ id: SECTION_ID, title: "Network speed", component: ThroughputSettings }],
  statusItems: [{ id: "throughput", order: 10, component: ThroughputStatusItem }],
};

export default feature;
