import { defineContract, t } from "@mindattic/electron-bridge/contract";

/** Opening capture files. One is open at a time; the one before stays until the next has opened. */
export default defineContract({
  name: "CaptureFiles",
  methods: {
    "capture.openFile": {
      params: t.object({ path: t.string().describe("Absolute path of a pcap or pcapng file, gzip'd or not.") }),
      result: t.object({
        ok: t
          .boolean()
          .describe("Whether opening started; capture.opening, capture.file and capture.openFailed follow it."),
        message: t.optional(t.string()).describe("Why it didn't, in words for the user."),
      }),
      description: "Starts opening a capture file, in place of any other that is still opening.",
    },
    "capture.closeFile": {
      params: t.object({}),
      result: t.object({ ok: t.boolean().describe("False when there was nothing to cancel or close.") }),
      description:
        "Cancels the opening that is under way, or else closes the open capture, even while it is being read.",
    },
    "capture.clearRecent": {
      params: t.object({}),
      result: t.object({ ok: t.boolean() }),
      description: "Forgets the recently opened capture files.",
    },
  },
  state: {
    "capture.opening": t
      .optional(
        t.object({
          name: t.string(),
          bytesDone: t.integer(),
          bytesTotal: t.integer().describe("0 until it is known."),
        }),
      )
      .describe("The file being unpacked or opened."),
    "capture.file": t
      .optional(
        t.object({
          storeId: t.integer().describe("The worker's id for it, for rows and frames."),
          name: t.string(),
          path: t.string(),
          reading: t.boolean().describe("Its packets are still being found; those found so far can be used."),
          frames: t.integer(),
          bytesDone: t.integer(),
          bytesTotal: t.integer(),
          issue: t.optional(t.string()).describe("Why not everything in it could be read."),
        }),
      )
      .describe("The open capture."),
    "capture.recent": t
      .array(t.object({ path: t.string(), name: t.string(), folder: t.string() }))
      .describe("Newest first."),
  },
  events: {
    "capture.openFailed": t.object({ name: t.string(), message: t.string() }),
  },
});
