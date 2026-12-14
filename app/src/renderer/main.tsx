import "@mindattic/electron-react/styles.css";
import "@mindattic/electron-shell/styles.css";
import { defineApp, mountApp } from "@mindattic/electron-shell";
import contract from "../../contract";
import { InventoryPage } from "./pages/InventoryPage";
import { NetworkPage } from "./pages/NetworkPage";

const app = defineApp({
  name: "RusNet",
  pages: [
    { id: "network", title: "Network", path: "/", component: NetworkPage },
    { id: "inventory", title: "Inventory", path: "/inventory", component: InventoryPage },
  ],
});

mountApp(app, "#root", { contract, role: "electron" });
