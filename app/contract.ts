import { defineContract, t } from "@mindattic/electron-bridge/contract";

const Port = t.object({
  number: t.integer(),
  service: t.string(),
  banner: t.optional(t.string()),
});

const Device = t.object({
  ip: t.string(),
  mac: t.string(),
  vendor: t.string(),
  hostname: t.string(),
  deviceType: t.string(),
  isSelf: t.boolean(),
  isGateway: t.boolean(),
  isUp: t.boolean(),
  sources: t.array(t.string()),
  ports: t.array(Port),
});

const Connection = t.object({
  id: t.string().describe("localPort-remoteIp-remotePort, stable for one connection's lifetime."),
  processName: t.string(),
  pid: t.integer(),
  localPort: t.integer(),
  remoteIp: t.string(),
  remotePort: t.integer(),
  state: t.string(),
});

const ListenSample = t.object({
  at: t.string().describe("ISO 8601 UTC time."),
  ioBytesPerSec: t.number(),
});

// A RusNet report, schema v1 (docs/SCHEMA.md), keys as the schema spells them. Main normalises whatever it reads:
// empty strings and nulls become absent, and a details value that is one string becomes a one-item list.
const ReportPort = t.object({
  number: t.integer(),
  service: t.optional(t.string()),
  banner: t.optional(t.string()),
});

const ReportHost = t
  .object({
    ip: t.string(),
    mac: t.optional(t.string()),
    vendor: t.optional(t.string()),
    hostname: t.optional(t.string()),
    sources: t.optional(t.array(t.string())),
    is_up: t.optional(t.boolean()),
    is_self: t.optional(t.boolean()),
    is_gateway: t.optional(t.boolean()),
    rtt_ms: t.optional(t.number()),
    ttl: t.optional(t.number()),
    os_guess: t.optional(t.string()),
    device_type: t.optional(t.string()),
    model: t.optional(t.string()),
    ports: t.optional(t.array(ReportPort)),
    details: t.optional(t.record(t.array(t.string()))),
  })
  .named("ReportHost");

const ReportInterface = t.object({
  name: t.optional(t.string()),
  ip: t.optional(t.string()),
  mac: t.optional(t.string()),
  netmask: t.optional(t.string()),
  cidr: t.optional(t.string()),
  gateway: t.optional(t.string()),
  dns: t.optional(t.array(t.string())),
  dhcp: t.optional(t.string()),
});

const Report = t
  .object({
    tool: t.optional(t.string()),
    version: t.optional(t.string()),
    scanner_host: t.optional(t.string()),
    started_at: t.optional(t.string()),
    finished_at: t.optional(t.string()),
    networks: t.optional(t.array(t.string())),
    stats: t.optional(t.record(t.number())),
    interfaces: t.optional(t.array(ReportInterface)),
    hosts: t.array(ReportHost),
  })
  .named("Report");

const GRAPH_SETTINGS_SHAPE = {
  magnetism: t.number().describe("Repulsion strength between nodes."),
  spring: t.number().describe("How hard a discovery edge pulls its two ends to rest length."),
  curve: t.number().describe("Multiplier on each nerve's bezier bend."),
  damping: t.number().describe("Velocity retained per physics tick — lower settles faster, less bounce."),
  speed: t.number().describe("Particle flow-speed multiplier."),
  maxAnimatedTraffic: t.integer().describe("How many of the busiest traffic edges get moving particles; the rest render as plain lines."),
};
// Accessibility settings, absent until the user changes one; the defaults are A11Y_DEFAULTS in the renderer's a11y/settings.ts.
const A11Y_SETTINGS_SHAPE = {
  motion: t.enum(["system", "reduce", "full"]).describe("Whether views may animate; system follows prefers-reduced-motion."),
  announceIntervalMs: t.integer().describe("The least time between two screen-reader announcements."),
  settleSteps: t.integer().describe("Physics ticks run at once to lay the graph out when motion is reduced."),
  nudgePx: t.integer().describe("How far one key press or button moves a node or the view."),
};
const GraphSettings = t
  .object({
    ...GRAPH_SETTINGS_SHAPE,
    motion: t.optional(A11Y_SETTINGS_SHAPE.motion),
    announceIntervalMs: t.optional(A11Y_SETTINGS_SHAPE.announceIntervalMs),
    settleSteps: t.optional(A11Y_SETTINGS_SHAPE.settleSteps),
    nudgePx: t.optional(A11Y_SETTINGS_SHAPE.nudgePx),
  })
  .named("GraphSettings");
const GraphSettingsPatch = t
  .object(Object.fromEntries(Object.entries({ ...GRAPH_SETTINGS_SHAPE, ...A11Y_SETTINGS_SHAPE }).map(([key, schema]) => [key, t.optional(schema)])))
  .named("GraphSettingsPatch");

export default defineContract({
  name: "RusNet",
  namespace: "RusNet.Contract",
  methods: {
    "settings.set": {
      params: t.object({ patch: GraphSettingsPatch }),
      result: t.object({ ok: t.boolean() }),
      description: "Merges a patch into the graph's tunable settings and persists it to disk (settings.json in this app's user-data folder).",
    },
    "settings.reset": {
      params: t.object({}),
      result: t.object({ ok: t.boolean() }),
      description: "Resets the graph's tunable settings to their defaults and persists that.",
    },
    "network.scan": {
      params: t.object({}),
      result: t.object({ deviceCount: t.integer() }),
      description: "Re-runs a real RusNet scan (python -m rusnet scan) of this machine's network and replaces network.devices.",
    },
    "report.load": {
      params: t.object({
        path: t.optional(t.string().describe("A RusNet JSON file on disk.")),
        text: t.optional(t.string().describe("RusNet JSON text, when there is no path (a file dropped from a browser).")),
      }),
      result: t.object({ report: Report }),
      description: "Reads and normalises any schema-v1 RusNet report, from a path or from text, and returns it; it does not replace report.current.",
    },
    "network.refreshConnections": {
      params: t.object({}),
      result: t.object({ count: t.integer() }),
      description: "Re-reads this machine's live TCP connection table (Get-NetTCPConnection + Get-Process) and replaces network.connections.",
    },
    "network.startListening": {
      params: t.object({ connectionId: t.string() }),
      result: t.object({ ok: t.boolean() }),
      description: "Starts sampling the owning process's live I/O byte rate for one connection, once a second, into network.listening.",
    },
    "network.stopListening": {
      params: t.object({}),
      result: t.object({ ok: t.boolean() }),
      description: "Stops whatever network.startListening started.",
    },
  },
  state: {
    "network.status": t.object({
      scanning: t.boolean(),
      lastScanAt: t.optional(t.string()),
      lastConnectionsAt: t.optional(t.string()),
      error: t.optional(t.string()).describe("Why the last scan failed, in words for the user."),
      connectionsProblem: t
        .optional(
          t.object({
            message: t.string().describe("In words for the user."),
            refused: t.boolean().describe("Windows denied access, so administrator rights may be needed."),
          }),
        )
        .describe("Why the last reading of the connections failed; network.connections still holds the one before."),
      elevated: t.boolean().describe("Whether this process is running with administrator rights."),
    }),
    "network.devices": t.array(Device),
    "report.current": t.optional(Report).describe("The latest network.scan's whole schema-v1 report."),
    "network.connections": t.array(Connection),
    "network.listening": t.optional(
      t.object({
        connectionId: t.string(),
        processName: t.string(),
        samples: t.array(ListenSample),
      }),
    ),
    "settings.current": GraphSettings,
  },
});
