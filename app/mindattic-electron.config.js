/** Options for `mindattic-electron` (build, dev, release); everything left out is the kit's default. */
export default {
  appName: "RusNet",
  main: {
    bundle: [/^@mindattic\//],
    config: {
      build: {
        // Two bundles: the main process, and the capture worker that src/main/handlers/capture.ts starts.
        ssr: true,
        rolldownOptions: {
          input: { index: "src/main/index.ts", "capture-worker": "src/capture/worker.ts" },
          output: { entryFileNames: "[name].js" },
        },
      },
    },
  },
  builder: {
    appId: "com.mindattic.rusnet",
    config: {
      productName: "RusNet",
      executableName: "RusNet.Electron",
      // electron-builder adds cap (package.json's only dependency) and rebuilds it for this Electron version. A native
      // module can't load from inside the asar, so cap's folder goes beside it; of cap, only lib/ and the .node run.
      files: [
        "dist/**/*",
        "package.json",
        "!node_modules/nan/**",
        "!node_modules/cap/{deps,src,test}/**",
        "!node_modules/cap/build/**",
        "node_modules/cap/build/Release/cap.node",
      ],
      asarUnpack: ["node_modules/cap/**"],
      // Capture and the fuller system reads (Security event log, BitLocker, open file handles) all need
      // admin, so the packaged exe always asks for it on launch rather than failing quietly mid-session.
      // The app icon (assets/icon.ico, MAT-T703); without it the exe shows Electron's default icon.
      win: { requestedExecutionLevel: "requireAdministrator", icon: "../assets/icon.ico" },
    },
  },
};
