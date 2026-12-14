/** Options for `mindattic-electron` (build, dev, release); everything left out is the kit's default. */
export default {
  appName: "RusNet",
  main: { bundle: [/^@mindattic\//] },
  builder: {
    appId: "com.mindattic.rusnet",
    config: {
      productName: "RusNet",
      executableName: "RusNet.Electron",
      // Capture and the fuller system reads (Security event log, BitLocker, open file handles) all need
      // admin, so the packaged exe always asks for it on launch rather than failing quietly mid-session.
      win: { requestedExecutionLevel: "requireAdministrator" },
    },
  },
};
