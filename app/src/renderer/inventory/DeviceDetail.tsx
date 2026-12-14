import { Button, Modal } from "@mindattic/electron-react";
import { Collapsible } from "./Collapsible";
import { hostName, webUrl, type ReportHost } from "./report";

/** Everything the report knows about one host, with its copy and open actions. */
export function DeviceDetail({
  host,
  onClose,
  onCopy,
  onOpenWeb,
}: {
  host: ReportHost | undefined;
  onClose: () => void;
  onCopy: (text: string) => void;
  onOpenWeb: (url: string) => void;
}) {
  if (!host) return <Modal open={false} />;
  const rows: [string, string | undefined][] = [
    ["IP address", host.ip],
    ["Hostname", host.hostname],
    ["MAC address", host.mac],
    ["Vendor", host.vendor],
    ["Device type", host.device_type],
    ["OS (guess)", host.os_guess],
    ["Model", host.model],
    ["Status", host.is_up === false ? "Down" : "Up"],
    ["Round-trip", host.rtt_ms === undefined ? undefined : `${String(host.rtt_ms)} ms`],
    ["Reply TTL", host.ttl === undefined ? undefined : String(host.ttl)],
    ["Seen via", host.sources?.length ? host.sources.join(", ") : undefined],
    ["Role", host.is_gateway ? "Default gateway" : undefined],
    ["Role", host.is_self ? "This machine" : undefined],
  ];
  const ports = host.ports ?? [];
  const details = Object.entries(host.details ?? {});
  const url = webUrl(host);
  return (
    <Modal
      open
      size="lg"
      title={hostName(host)}
      onClose={onClose}
      footer={
        <>
          <Button
            onClick={() => {
              onCopy(host.ip);
            }}
          >
            Copy IP
          </Button>
          {host.mac ? (
            <Button
              onClick={() => {
                onCopy(host.mac ?? "");
              }}
            >
              Copy MAC
            </Button>
          ) : null}
          {url ? (
            <Button
              onClick={() => {
                onOpenWeb(url);
              }}
            >
              Open web UI
            </Button>
          ) : null}
        </>
      }
    >
      <dl className="rn-inv-kv">
        {rows
          .filter((row): row is [string, string] => Boolean(row[1]))
          .map(([k, v]) => (
            <div key={`${k}-${v}`} className="rn-inv-kv__row">
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
      {ports.length ? (
        <Collapsible level="sub" title={`Open ports (${String(ports.length)})`}>
          <table className="rn-inv-ports">
            <thead>
              <tr>
                <th>Port</th>
                <th>Service</th>
                <th>Banner</th>
              </tr>
            </thead>
            <tbody>
              {ports.map((p) => (
                <tr key={p.number}>
                  <td>
                    <code>{p.number}</code>
                  </td>
                  <td>{p.service ?? "-"}</td>
                  <td>{p.banner ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Collapsible>
      ) : null}
      {details.length ? (
        <Collapsible level="sub" title="Protocol details" defaultOpen={false}>
          <dl className="rn-inv-kv">
            {details.map(([k, v]) => (
              <div key={k} className="rn-inv-kv__row">
                <dt>{k}</dt>
                <dd>{v.join(", ")}</dd>
              </div>
            ))}
          </dl>
        </Collapsible>
      ) : null}
    </Modal>
  );
}
