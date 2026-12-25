import { defineContract, t } from "@mindattic/electron-bridge/contract";

/** The capture worker as the renderer sees it. The renderer can't reach the worker any other way. */
export default defineContract({
  name: "Capture",
  methods: {
    "capture.refreshInterfaces": {
      params: t.object({}),
      result: t.object({ ok: t.boolean().describe("False when the worker isn't ready to be asked.") }),
      description: "Asks the capture worker to list this machine's interfaces again into capture.interfaces.",
    },
    "capture.restartWorker": {
      params: t.object({}),
      result: t.object({ ok: t.boolean().describe("False when the worker is already running or about to restart.") }),
      description: "Starts the capture worker again after it was given up on (status failed).",
    },
  },
  state: {
    "capture.worker": t.object({
      status: t
        .enum(["starting", "ready", "restarting", "failed"])
        .describe("failed: it kept stopping and stays down until capture.restartWorker."),
      pid: t.optional(t.integer()),
      restarts: t.integer().describe("Automatic restarts since the app started."),
      canCapture: t.boolean().describe("Whether the capture library loaded, so live capture can work."),
      message: t.optional(t.string()).describe("What is wrong, in words for the user."),
    }),
    "capture.interfaces": t.array(
      t.object({
        name: t.string().describe("The capture library's own name for it, unique."),
        description: t.string(),
        addresses: t.array(t.string()),
        loopback: t.boolean(),
      }),
    ),
  },
});
