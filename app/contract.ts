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

const GRAPH_SETTINGS_SHAPE = {
  magnetism: t.number().describe("Repulsion strength between nodes."),
  spring: t.number().describe("How hard a discovery edge pulls its two ends to rest length."),
  curve: t.number().describe("Multiplier on each nerve's bezier bend."),
  damping: t.number().describe("Velocity retained per physics tick — lower settles faster, less bounce."),
  speed: t.number().describe("Particle flow-speed multiplier."),
  maxAnimatedTraffic: t.integer().describe("How many of the busiest traffic edges get moving particles; the rest render as plain lines."),
};
const GraphSettings = t.object(GRAPH_SETTINGS_SHAPE).named("GraphSettings");
const GraphSettingsPatch = t
  .object(Object.fromEntries(Object.entries(GRAPH_SETTINGS_SHAPE).map(([key, schema]) => [key, t.optional(schema)])))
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
      error: t.optional(t.string()),
      elevated: t.boolean().describe("Whether this process is running with administrator rights."),
    }),
    "network.devices": t.array(Device),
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
