import { defineContract, t } from "@mindattic/electron-bridge/contract";

/** Each network adapter's live speed, from Windows' own counters. Nothing is captured. */
export default defineContract({
  name: "Throughput",
  methods: {
    "throughput.setSettings": {
      params: t.object({
        enabled: t.optional(t.boolean()),
        intervalMs: t.optional(t.integer()),
        historyReadings: t.optional(t.integer()),
        adapterId: t.optional(t.string()),
      }),
      result: t.object({
        ok: t.boolean(),
        message: t.optional(t.string()).describe("Why it wasn't saved, in words for the user."),
      }),
      description: "Changes the settings given, forced into their ranges, and saves them.",
    },
  },
  state: {
    "throughput.settings": t.object({
      enabled: t.boolean().describe("Off: the counters aren't read for this and the status bar shows no speed."),
      intervalMs: t.integer().describe("Time between two readings."),
      historyReadings: t.integer().describe("Readings the sparkline shows."),
      adapterId: t.string().describe("The adapter the status bar shows; empty for the busiest hardware adapter."),
    }),
    "throughput.problem": t.optional(t.string()).describe("Why there are no new speeds, for the user."),
    "throughput.current": t
      .optional(
        t.object({
          shownId: t.optional(t.string()).describe("The adapter the status bar shows."),
          adapters: t.array(
            t.object({
              id: t.string(),
              name: t.string(),
              description: t.string(),
              hardware: t.boolean().describe("False for VPN and virtual adapters, whose traffic also passes another."),
              rate: t
                .optional(
                  t.object({
                    down: t.number().describe("Bytes received a second."),
                    up: t.number().describe("Bytes sent a second."),
                  }),
                )
                .describe("Absent until two readings in a row have counters for it."),
              history: t.array(t.number()).describe("Down and up together, bytes a second, oldest first."),
            }),
          ),
        }),
      )
      .describe("Absent until the first reading, while turned off and after the window was hidden."),
  },
});
