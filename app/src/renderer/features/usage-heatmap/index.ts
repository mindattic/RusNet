import { navigateTo } from "@mindattic/electron-shell";
import type { Feature } from "../../capture/feature";
import { UsageHeatmapPage } from "./UsageHeatmapPage";

const PATH = "/usage-heatmap";

/** Which hours of the week use the most data, from the usage ledger. Nothing is captured. */
const feature: Feature = {
  pages: [{ id: "usage-heatmap", title: "Usage heatmap", path: PATH, component: UsageHeatmapPage }],
  commands: [
    {
      id: "usageHeatmap.show",
      title: "Show data use by day of the week and hour",
      category: "View",
      run: () => {
        navigateTo(PATH);
      },
    },
  ],
};

export default feature;
