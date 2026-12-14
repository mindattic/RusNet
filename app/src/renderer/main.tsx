import "@mindattic/electron-react/styles.css";
import "@mindattic/electron-shell/styles.css";
import { defineApp, mountApp } from "@mindattic/electron-shell";
import contract from "../../contract";
import { NetworkPage } from "./pages/NetworkPage";

const app = defineApp({
  name: "RusNet",
  pages: [{ id: "network", title: "Network", path: "/", component: NetworkPage }],
});

mountApp(app, "#root", { contract, role: "electron" });
