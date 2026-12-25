import { defineContract, t } from "@mindattic/electron-bridge/contract";

const Traffic = {
  received: t.number().describe("Bytes."),
  sent: t.number().describe("Bytes."),
  atLeast: t.boolean().describe("A counter restarted between two readings, so some traffic is missing."),
};

/** Data use by day of the week and hour, from the usage ledger the data cap keeps. */
export default defineContract({
  name: "UsageHeatmap",
  methods: {},
  state: {
    "usageHeatmap.usage": t
      .optional(
        t.object({
          since: t.number().describe("When hours began to be recorded, in ms since 1970."),
          from: t.string().describe("The first day added up, yyyy-mm-dd."),
          to: t.string().describe("The last one, which is the day of the last reading."),
          readAt: t.number().describe("When the counters were last read, in ms since 1970."),
          adapters: t.array(t.string()).describe("Names of the adapters counted, the same as for the data cap."),
          cells: t
            .array(
              t.object({
                weekday: t.integer().describe("0 is Sunday."),
                hour: t.integer().describe("0 to 23, local time as the clock showed it."),
                ...Traffic,
                measuredMs: t.number().describe("Time the readings cover, with the PC off or asleep included."),
              }),
            )
            .describe("Only the hours of the week something is known of."),
          unplaced: t
            .object(Traffic)
            .describe(
              "Traffic of these days that can't be told apart by hour, because the readings were too far apart.",
            ),
        }),
      )
      .describe("Absent until the first reading."),
  },
});
