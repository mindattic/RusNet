import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import {
  Button,
  Card,
  Chip,
  ContextMenu,
  EmptyState,
  Spinner,
  Textbox,
  VisuallyHidden,
  pickFiles,
  toast,
  useRovingFocus,
  usePlatform,
  type MenuItem,
  type RovingItemProps,
} from "@mindattic/electron-react";
import { cssVar } from "@mindattic/electron-tokens";
import { PageFrame } from "../a11y/PageFrame";
import { announce, announceNow } from "../a11y/announcer";
import { Pane, focusMainPane } from "../a11y/panes";
import { host } from "../host";
import { BarCard, DonutCard } from "../inventory/Charts";
import { Collapsible } from "../inventory/Collapsible";
import { DeviceDetail } from "../inventory/DeviceDetail";
import { RadialMap } from "../inventory/RadialMap";
import {
  PALETTE,
  countBy,
  hostLabel,
  hostName,
  matchesSearch,
  portLabel,
  typeInfo,
  typeOf,
  webUrl,
  type Report,
  type ReportHost,
} from "../inventory/report";
import "../inventory/inventory.css";

const JSON_FILTERS = [{ name: "RusNet report", extensions: ["json"] }];

function uniqueCount(values: readonly (string | undefined)[]): number {
  return new Set(values.filter(Boolean)).size;
}

/**
 * The HTML report as a page: summary tiles, breakdown charts, the radial map and the devices grouped by type, for the
 * current scan's report or any RusNet JSON opened or dropped here.
 */
export function InventoryPage() {
  const current = host.useHostState("report.current");
  const status = host.useHostState("network.status");
  const scan = host.useHostCall("network.scan");
  const load = host.useHostCall("report.load");
  const shell = usePlatform();

  const [opened, setOpened] = useState<{ report: Report; name: string } | undefined>();
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string | undefined>();
  const [detail, setDetail] = useState<ReportHost | undefined>();
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  const report = opened?.report ?? current;

  useEffect(() => {
    if (load.error) toast({ kind: "error", message: `Could not open that file: ${load.error.message}` });
  }, [load.error]);

  const show = (next: Report, name: string) => {
    setOpened({ report: next, name });
    setQuery("");
    setTypeFilter(undefined);
    toast({
      kind: "success",
      message: `Loaded ${String(next.hosts.length)} hosts${next.scanner_host ? ` from ${next.scanner_host}` : ""}`,
    });
  };

  const loadFile = async (file: { name: string; path?: string; file?: File }) => {
    const result = file.path
      ? await load.call({ path: file.path })
      : file.file
        ? await load.call({ text: await file.file.text() })
        : undefined;
    if (result) show(result.report, file.name);
  };

  const openReport = async () => {
    const [file] = await pickFiles({ title: "Open a RusNet report", filters: JSON_FILTERS });
    if (file) await loadFile(file);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    // The open-capture feature takes capture files, wherever they are dropped.
    const taken = event.isDefaultPrevented();
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (taken) return;
    const file = event.dataTransfer.files[0];
    if (!file) return;
    void loadFile({ name: file.name, path: shell.pathForFile?.(file), file });
  };

  const copy = (text: string) => {
    navigator.clipboard.writeText(text).then(
      () => toast({ kind: "success", message: "Copied" }),
      () => toast({ kind: "error", message: "Copy failed" }),
    );
  };

  const toggleType = (type: string) => {
    setTypeFilter((currentType) => (currentType === type ? undefined : type));
  };

  const all = useMemo(() => report?.hosts ?? [], [report]);
  const hosts = useMemo(
    () => all.filter((h) => (!typeFilter || typeOf(h) === typeFilter) && matchesSearch(h, query)),
    [all, typeFilter, query],
  );
  const byIp = useMemo(() => new Map(all.map((h) => [h.ip, h])), [all]);

  useEffect(() => {
    if (query || typeFilter)
      announce(`${String(hosts.length)} of ${String(all.length)} devices shown`, { key: "filter" });
  }, [query, typeFilter, hosts, all]);

  const hostAt = (target: EventTarget, byKey = false): ReportHost | undefined => {
    if (!(target instanceof Element)) return undefined;
    const ip =
      target.closest("[data-ip]")?.getAttribute("data-ip") ??
      (byKey ? target.closest("[data-active-ip]")?.getAttribute("data-active-ip") : undefined);
    return ip ? byIp.get(ip) : undefined;
  };

  const menuFor = (event: MouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>): MenuItem[] => {
    const h = hostAt(event.target, event.type === "keydown");
    if (!h) return [];
    const url = webUrl(h);
    const type = typeOf(h);
    return [
      { label: hostName(h), enabled: false },
      {
        label: "View details",
        onSelect: () => {
          setDetail(h);
        },
      },
      {
        label: "Copy IP address",
        onSelect: () => {
          copy(h.ip);
        },
      },
      {
        label: "Copy MAC address",
        visible: Boolean(h.mac),
        onSelect: () => {
          copy(h.mac ?? "");
        },
      },
      {
        label: "Copy as JSON",
        onSelect: () => {
          copy(JSON.stringify(h, null, 2));
        },
      },
      { type: "separator", visible: Boolean(url) },
      {
        label: "Open web interface",
        visible: Boolean(url),
        onSelect: () => {
          if (url) shell.openExternal(url);
        },
      },
      { type: "separator" },
      {
        label: typeFilter === type ? "Clear the type filter" : `Filter to ${type}`,
        onSelect: () => {
          toggleType(type);
        },
      },
    ];
  };

  const groups = useMemo(() => {
    const map = new Map<string, ReportHost[]>();
    for (const h of hosts) map.set(typeOf(h), [...(map.get(typeOf(h)) ?? []), h]);
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [hosts]);

  const scanning = status?.scanning ?? scan.loading;
  const noReport = scanning
    ? {
        title: "Scanning the network…",
        description: "This can take up to two minutes. The devices appear here when it is done.",
        icon: <Spinner />,
      }
    : status?.error
      ? { title: "The scan failed", description: status.error }
      : {
          title: "No report loaded",
          description:
            "Nothing has been scanned since RusNet started. Scan your network, open a RusNet JSON report, or drag one onto this page.",
        };
  const noHosts =
    all.length === 0 ? (
      <EmptyState
        compact
        title="This report has no devices"
        description="The scan found nothing that answered. Check that this PC is connected, then scan again."
      />
    ) : (
      <EmptyState
        compact
        title="No device matches the filter"
        description={`The report has ${String(all.length)} devices. ${[
          query && `None${typeFilter ? " of this type" : ""} has "${query}" in it.`,
          typeFilter && `Only the type ${typeFilter} is shown.`,
        ]
          .filter(Boolean)
          .join(" ")}`}
        actions={
          <Button
            onClick={() => {
              // The pressed button must be gone first, or focus goes back to it and is lost with it.
              flushSync(() => {
                setQuery("");
                setTypeFilter(undefined);
              });
              announceNow("Filter cleared", { key: "filter" });
              focusMainPane();
            }}
          >
            Clear filter
          </Button>
        }
      />
    );

  const when = (report?.finished_at ?? report?.started_at ?? "").replace("T", " ").slice(0, 19);
  const portCounts = countBy(
    all.flatMap((h) => h.ports ?? []),
    portLabel,
  );

  return (
    <PageFrame
      title="Inventory"
      summary={
        report
          ? `${String(hosts.length)} of ${String(all.length)} devices shown, ${String(groups.length)} types`
          : "No report loaded"
      }
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepth.current -= 1;
        if (dragDepth.current <= 0) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <Pane
        label="Inventory actions"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "10px 16px",
          borderBottom: `1px solid ${cssVar("MaChromeBorder")}`,
          background: cssVar("MaChrome"),
        }}
      >
        <strong style={{ color: cssVar("MaText") }}>Inventory</strong>
        <Chip style={{ whiteSpace: "nowrap" }}>{opened ? opened.name : "Current scan"}</Chip>
        {report ? <Chip style={{ whiteSpace: "nowrap" }}>{all.length} hosts</Chip> : null}
        {report ? (
          <span className="rn-inv-meta">
            {[report.scanner_host, when, report.networks?.join(", ")].filter(Boolean).join("  ·  ")}
          </span>
        ) : null}
        <div style={{ flex: 1 }} />
        <Textbox
          type="search"
          clearable
          aria-label="Search devices"
          placeholder="Search hosts, IPs, ports, vendors…"
          value={query}
          onValueChange={setQuery}
          fieldClassName="rn-inv-search"
        />
        {opened ? (
          <Button
            onClick={() => {
              setOpened(undefined);
            }}
          >
            Show current scan
          </Button>
        ) : null}
        {status?.scanning ? <Spinner /> : null}
        <Button disabled={status?.scanning ?? scan.loading} onClick={() => void scan.call({})}>
          {status?.scanning ? "Scanning…" : "Scan network"}
        </Button>
        <Button disabled={load.loading} onClick={() => void openReport()}>
          Open…
        </Button>
      </Pane>

      <div className="rn-inv-scroll">
        {report && status?.error ? (
          <p style={{ color: cssVar("MaBad") }}>The last scan failed: {status.error}</p>
        ) : null}
        {!report ? (
          <Pane main label="Inventory">
            <EmptyState
              {...noReport}
              actions={
                <>
                  <Button disabled={scanning} onClick={() => void scan.call({})}>
                    {status?.error ? "Scan again" : "Scan this network"}
                  </Button>
                  <Button onClick={() => void openReport()}>Open a report</Button>
                </>
              }
            />
          </Pane>
        ) : (
          <ContextMenu
            items={menuFor}
            label="Device"
            onKeyDown={(e) => {
              const menuKey = e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey);
              if (menuKey && !hostAt(e.target, true)) e.preventDefault();
            }}
            onContextMenu={(e) => {
              if (!hostAt(e.target)) e.preventDefault();
            }}
          >
            <Collapsible title="Summary">
              <div className="rn-inv-stats">
                {(
                  [
                    ["Hosts up", all.filter((h) => h.is_up !== false).length],
                    ["Hosts total", all.length],
                    ["Open ports", all.reduce((sum, h) => sum + (h.ports?.length ?? 0), 0)],
                    ["Vendors", uniqueCount(all.map((h) => h.vendor))],
                    ["Device types", uniqueCount(all.map(typeOf))],
                    ["Networks", report.networks?.length ?? 0],
                  ] as const
                ).map(([caption, value]) => (
                  <Card key={caption} className="rn-inv-stat">
                    <div className="rn-inv-stat__value">{value}</div>
                    <div className="rn-inv-stat__caption">{caption}</div>
                  </Card>
                ))}
              </div>
            </Collapsible>

            <Collapsible title="Breakdown">
              <div className="rn-inv-charts">
                <DonutCard
                  title="Device types"
                  counts={countBy(all, typeOf)}
                  color={(label) => typeInfo(label).color}
                  onSlice={toggleType}
                />
                <DonutCard
                  title="Operating systems"
                  counts={countBy(
                    all.filter((h) => h.os_guess),
                    (h) => h.os_guess,
                  )}
                  color={(_, i) => PALETTE[i % PALETTE.length] ?? "#6e7681"}
                />
                <BarCard
                  title="Top vendors"
                  counts={countBy(
                    all.filter((h) => h.vendor),
                    (h) => h.vendor,
                  )}
                  max={8}
                />
                <BarCard title="Most common open ports" counts={portCounts} max={10} />
              </div>
            </Collapsible>

            <Collapsible title="Network map">
              {hosts.length ? (
                <div className="rn-inv-map-wrap">
                  <RadialMap hosts={hosts} onOpen={setDetail} />
                </div>
              ) : (
                noHosts
              )}
            </Collapsible>

            <Collapsible
              title="Devices"
              main
              aside={
                typeFilter ? (
                  <Chip
                    onRemove={() => {
                      setTypeFilter(undefined);
                    }}
                  >
                    {`Filtered to: ${typeFilter}`}
                  </Chip>
                ) : null
              }
            >
              {groups.map(([type, members]) => (
                <Collapsible
                  key={type}
                  level="group"
                  title={
                    <>
                      <span className="rn-inv-dot" style={{ background: typeInfo(type).color }} />
                      {type}
                    </>
                  }
                  aside={<span className="rn-inv-count">{members.length}</span>}
                >
                  <HostGroup type={type} hosts={members} onOpen={setDetail} />
                </Collapsible>
              ))}
              {hosts.length ? null : noHosts}
            </Collapsible>
          </ContextMenu>
        )}
      </div>

      {dragging ? (
        <div className="rn-inv-drop">
          <div className="rn-inv-drop__box">Drop a RusNet JSON file to load it</div>
        </div>
      ) : null}

      <DeviceDetail
        host={detail}
        onClose={() => {
          setDetail(undefined);
        }}
        onCopy={copy}
        onOpenWeb={(url) => {
          shell.openExternal(url);
        }}
      />
    </PageFrame>
  );
}

/** One type's cards: a single tab stop, with the arrows, Home and End moving between the cards. */
function HostGroup({ type, hosts, onOpen }: { type: string; hosts: ReportHost[]; onOpen: (h: ReportHost) => void }) {
  const roving = useRovingFocus({ count: hosts.length, orientation: "both", loop: false });
  return (
    <div className="rn-inv-grid" role="group" aria-label={type}>
      {hosts.map((h, i) => (
        <HostCard
          key={h.ip}
          host={h}
          item={roving.getItemProps(i)}
          onOpen={() => {
            onOpen(h);
          }}
        />
      ))}
    </div>
  );
}

function HostCard({ host: h, item, onOpen }: { host: ReportHost; item: RovingItemProps; onOpen: () => void }) {
  const info = typeInfo(typeOf(h));
  const ports = h.ports ?? [];
  return (
    <Card
      data-ip={h.ip}
      className="rn-inv-host"
      {...item}
      role="button"
      aria-label={hostLabel(h)}
      aria-labelledby={undefined}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        } else {
          item.onKeyDown(e);
        }
      }}
      icon={
        <span className="rn-inv-host__icon" style={{ borderColor: info.color }}>
          {info.glyph}
        </span>
      }
      title={hostName(h)}
      subtitle={`${h.ip}${h.mac ? `  ·  ${h.mac}` : ""}`}
      actions={
        <span title={h.is_up === false ? "Down" : "Up"}>
          <span className={`rn-inv-up${h.is_up === false ? " is-down" : ""}`} />
          <VisuallyHidden>{h.is_up === false ? "Down" : "Up"}</VisuallyHidden>
        </span>
      }
    >
      {h.vendor ? <Row k="Vendor" v={h.vendor} /> : null}
      <Row k="Type" v={typeOf(h)} />
      {h.os_guess ? <Row k="OS (guess)" v={h.os_guess} /> : null}
      {ports.length ? <Row k="Open ports" v={String(ports.length)} /> : null}
      {ports.length ? (
        <div className="rn-inv-tags">
          {ports.slice(0, 8).map((p) => (
            <Chip key={p.number}>{portLabel(p)}</Chip>
          ))}
          {ports.length > 8 ? <Chip>{`+${String(ports.length - 8)}`}</Chip> : null}
        </div>
      ) : null}
    </Card>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="rn-inv-row">
      <b>{k}: </b>
      {v}
    </div>
  );
}
