import { navigateTo } from "@mindattic/electron-shell";
import type { Feature } from "../../capture/feature";
import { DataCapPage } from "./DataCapPage";
import { DataCapSettings } from "./DataCapSettings";
import { DataCapStatusItem } from "./DataCapStatusItem";
import { PATH, SECTION_ID } from "./usage";

/** This month's data use from Windows' own counters, against a cap, with a forecast. Nothing is captured. */
const feature: Feature = {
  pages: [{ id: "data-cap", title: "Data cap", path: PATH, component: DataCapPage }],
  commands: [
    {
      id: "dataCap.show",
      title: "Show data use and cap",
      category: "View",
      run: () => {
        navigateTo(PATH);
      },
    },
  ],
  settings: [{ id: SECTION_ID, title: "Data cap", component: DataCapSettings }],
  statusItems: [{ id: "data-cap", component: DataCapStatusItem }],
};

export default feature;
