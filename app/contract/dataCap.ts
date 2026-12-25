import { defineContract, t } from "@mindattic/electron-bridge/contract";

const Traffic = {
  received: t.number().describe("Bytes."),
  sent: t.number().describe("Bytes."),
};

const Settings = t
  .object({
    capGB: t.number().describe("The monthly cap in GB of 1,000,000,000 bytes, both directions together; 0 is no cap."),
    startDay: t.integer().describe("Day of the month the billing month starts; the last day in a shorter month."),
    pollSeconds: t.integer().describe("Time between two readings of Windows' counters."),
    forecastMinHours: t.integer().describe("Measured time a billing month needs before a forecast is given."),
    warnPercent: t.integer().describe("Share of the cap, used or forecast, from which the status bar warns."),
    counted: t
      .record(t.boolean())
      .describe("The adapters, by id, that the user counts or leaves out; others count when they are hardware."),
  })
  .named("DataCapSettings");

/** Monthly data use from Windows' own adapter counters, against a cap. Nothing is captured. */
export default defineContract({
  name: "DataCap",
  methods: {
    "dataCap.setSettings": {
      params: t.object({
        capGB: t.optional(t.number()),
        startDay: t.optional(t.integer()),
        pollSeconds: t.optional(t.integer()),
        forecastMinHours: t.optional(t.integer()),
        warnPercent: t.optional(t.integer()),
        counted: t.optional(t.record(t.boolean())).describe("Merged into the present choices."),
      }),
      result: t.object({
        ok: t.boolean(),
        message: t.optional(t.string()).describe("Why it wasn't saved, in words for the user."),
      }),
      description: "Changes the settings given, forced into their ranges, and saves them.",
    },
    "dataCap.refresh": {
      params: t.object({}),
      result: t.object({ ok: t.boolean().describe("False when the reading failed; dataCap.problems says why.") }),
      description: "Reads the counters now.",
    },
  },
  state: {
    "dataCap.settings": Settings,
    "dataCap.problems": t.array(t.string()).describe("What is wrong with the ledger or the readings, for the user."),
    "dataCap.usage": t
      .optional(
        t.object({
          from: t.string().describe("First day of the billing month, yyyy-mm-dd."),
          to: t.string().describe("Its last day."),
          readAt: t.number().describe("When the counters were last read, in ms since 1970."),
          startedAt: t.number().describe("When the ledger began, in ms since 1970."),
          ...Traffic,
          atLeast: t.boolean().describe("A counter restarted between two readings, so some traffic is missing."),
          capBytes: t.number().describe("0 is no cap."),
          measuredMs: t.number().describe("Time in the billing month that the readings cover."),
          unmeasuredMs: t.number().describe("Time so far in the billing month that they don't."),
          forecastBytes: t.optional(t.number()).describe("Absent while there is too little to go on."),
          adapters: t.array(
            t.object({
              id: t.string(),
              name: t.string(),
              description: t.string(),
              hardware: t.boolean().describe("False for VPN and virtual adapters, whose traffic also passes another."),
              counted: t.boolean(),
              readable: t.boolean().describe("Whether the last reading had counters for it."),
              ...Traffic,
            }),
          ),
          days: t
            .array(
              t.object({
                day: t.string(),
                ...Traffic,
                measuredMs: t.number(),
                unmeasuredMs: t.number(),
                atLeast: t.boolean(),
              }),
            )
            .describe("Counted adapters only, oldest first, from the day the ledger began."),
          spans: t
            .array(
              t.object({
                from: t.string(),
                to: t.string(),
                ...Traffic,
                atLeast: t.boolean(),
                included: t
                  .boolean()
                  .describe("False when it crosses into another billing month, so isn't in the total."),
              }),
            )
            .describe("Traffic known only as one sum over several days, because RusNet wasn't running."),
        }),
      )
      .describe("Absent until the first reading."),
  },
});
