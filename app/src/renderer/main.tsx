import "@mindattic/electron-react/styles.css";
import "@mindattic/electron-shell/styles.css";
import { defineApp, mountApp } from "@mindattic/electron-shell";
import contract from "../../contract/index";
import { featurePlugins } from "./capture/registry";
import { CapturePage } from "./pages/CapturePage";
import { InventoryPage } from "./pages/InventoryPage";
import { NetworkPage } from "./pages/NetworkPage";

const app = defineApp({
  name: "RusNet",
  pages: [
    { id: "network", title: "Network", path: "/", component: NetworkPage },
    { id: "inventory", title: "Inventory", path: "/inventory", component: InventoryPage },
    { id: "capture", title: "Capture", path: "/capture", component: CapturePage },
  ],
  plugins: featurePlugins,
});

// The registry's page paths, for npm run a11y to visit each one.
document.documentElement.dataset.pages = JSON.stringify(app.registry.pages.map((page) => page.path ?? `/${page.id}`));

mountApp(app, "#root", { contract, role: "electron" });
