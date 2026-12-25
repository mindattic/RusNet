import { navigateTo } from "@mindattic/electron-shell";
import type { Feature } from "../../capture/feature";
import { GatewayMonitorPage } from "./GatewayMonitorPage";
import { GatewayMonitorSettings } from "./GatewayMonitorSettings";
import { GatewayMonitorStatusItem } from "./GatewayMonitorStatusItem";
import { PATH, SECTION_ID } from "./monitor";

/** An opt-in ping of the gateway, the first ISP hop and the resolver, with latency, loss and an outage log. */
const feature: Feature = {
  pages: [{ id: "gateway-monitor", title: "Gateway and ISP", path: PATH, component: GatewayMonitorPage }],
  commands: [
    {
      id: "gatewayMonitor.show",
      title: "Show the gateway and ISP monitor",
      category: "View",
      run: () => {
        navigateTo(PATH);
      },
    },
  ],
  settings: [{ id: SECTION_ID, title: "Gateway monitor", component: GatewayMonitorSettings }],
  statusItems: [{ id: "gateway-monitor", component: GatewayMonitorStatusItem }],
};

export default feature;
