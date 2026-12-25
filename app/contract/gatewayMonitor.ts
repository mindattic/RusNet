import { defineContract, t } from "@mindattic/electron-bridge/contract";

const PauseReason = t.enum(["closed", "off", "asleep", "adapterOff", "disconnected", "noGateway", "problem"]);

const Target = t.object({
  id: t.enum(["gateway", "isp", "resolver"]),
  address: t.string(),
  answers: t.enum(["yes", "no", "waiting"]).describe("no: it doesn't answer pings, which is no outage."),
  lastMs: t.optional(t.nullable(t.number())).describe("The latest reply's time; null for a lost ping."),
});

const Pings = t.optional(
  t.object({
    sent: t.integer(),
    lost: t.integer(),
    avgMs: t.optional(t.number()).describe("Absent when every ping was lost."),
    maxMs: t.optional(t.number()),
  }),
);

/** An opt-in ping of the user's own gateway, the first router past it and the resolver, with an outage log. */
export default defineContract({
  name: "GatewayMonitor",
  methods: {
    "gatewayMonitor.setSettings": {
      params: t.object({
        enabled: t.optional(t.boolean()),
        intervalSeconds: t.optional(t.integer()),
        lostInARow: t.optional(t.integer()),
        timeoutMs: t.optional(t.integer()),
        keepDays: t.optional(t.integer()),
      }),
      result: t.object({
        ok: t.boolean(),
        message: t.optional(t.string()).describe("Why it wasn't saved, in words for the user."),
      }),
      description: "Changes the settings given, forced into their ranges, and saves them.",
    },
    "gatewayMonitor.findAgain": {
      params: t.object({}),
      result: t.object({ ok: t.boolean().describe("False while the monitor is off.") }),
      description: "Reads the network settings and traces to the first ISP hop again.",
    },
    "gatewayMonitor.chart": {
      params: t.object({ range: t.enum(["hour", "day", "week", "month"]) }),
      result: t.object({
        from: t.number(),
        to: t.number(),
        stepMs: t.number(),
        points: t
          .array(t.object({ at: t.number(), gateway: Pings, isp: Pings, resolver: Pings }))
          .describe("Steps with a ping in them, oldest first. A target that doesn't answer pings is left out."),
      }),
      description: "Latency and loss of each target over the latest hour, day, week or 30 days.",
    },
  },
  state: {
    "gatewayMonitor.settings": t.object({
      enabled: t.boolean().describe("Off until the user turns it on; nothing is sent while off."),
      intervalSeconds: t.integer(),
      lostInARow: t.integer().describe("Lost pings in a row that make an outage."),
      timeoutMs: t.integer().describe("A reply later than this counts as lost."),
      keepDays: t.integer().describe("Days of measurements kept."),
    }),
    "gatewayMonitor.problems": t.array(t.string()).describe("What is wrong with the files or the pings, for the user."),
    "gatewayMonitor.current": t
      .optional(
        t.object({
          paused: t.optional(PauseReason).describe("Why nothing is pinged now."),
          readAt: t.optional(t.number()).describe("When the last round of pings was, in ms since 1970."),
          adapter: t.optional(t.string()),
          targets: t.array(Target),
          isp: t
            .enum(["found", "private", "none", "vpn", "looking"])
            .describe("private: it may be a second router of the user's own. vpn: a VPN hides it."),
          behind: t
            .optional(t.string())
            .describe("A router with a private address between the gateway and the ISP hop."),
          resolver: t.enum(["self", "gateway", "local", "inner", "vpn", "outside", "none"]),
          resolverAddress: t.string(),
          otherGateways: t
            .array(t.object({ address: t.string(), adapter: t.string() }))
            .describe("Default gateways that aren't pinged."),
        }),
      )
      .describe("Absent while off."),
    "gatewayMonitor.log": t.object({
      outages: t
        .array(
          t.object({
            part: t.enum(["network", "isp", "resolver", "unclear"]),
            from: t.number(),
            seenAt: t.number().describe("The last lost ping."),
            to: t.optional(t.number()).describe("Absent while it lasts."),
            endKnown: t.optional(t.boolean()).describe("False when RusNet stopped looking before it was over."),
          }),
        )
        .describe("Oldest first."),
      gaps: t.array(t.object({ why: PauseReason, from: t.number(), to: t.number() })).describe("Time without pings."),
    }),
  },
});
