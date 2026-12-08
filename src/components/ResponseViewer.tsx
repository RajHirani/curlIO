import { useState } from "react";
import type { SendResponse } from "../types";

type Tab = "pretty" | "raw" | "headers";

function pretty(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

const formatSize = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);

const statusClass = (s: number) =>
  s >= 500 ? "s-5xx" : s >= 400 ? "s-4xx" : s >= 300 ? "s-3xx" : "s-2xx";

interface Props {
  response: SendResponse | null;
  error: string | null;
  loading: boolean;
}

const TABS: { id: Tab; label: string }[] = [
  { id: "pretty", label: "Body" },
  { id: "raw", label: "Raw" },
  { id: "headers", label: "Headers" },
];

export function ResponseViewer({ response, error, loading }: Props) {
  const [tab, setTab] = useState<Tab>("pretty");

  return (
    <section className="response">
      <div className="pane-head">
        <div className="subtabs">
          {TABS.map((t) => (
            <button key={t.id} className={t.id === tab ? "active" : ""} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === "headers" && response ? <span className="count">{response.headers.length}</span> : null}
            </button>
          ))}
        </div>
        {response && !loading && (
          <div className="meta">
            <span className={`status-chip ${statusClass(response.status)}`}>
              {response.status} {response.status_text}
            </span>
            <span>{response.time_ms} ms</span>
            <span>{formatSize(response.size_bytes)}</span>
          </div>
        )}
      </div>

      <div className="response-body">
        {loading ? (
          <div className="empty">Sending…</div>
        ) : error ? (
          <pre className="error-text">{error}</pre>
        ) : !response ? (
          <div className="empty">
            <strong>Hit Send to get a response</strong>
            <span>Status, time, size, headers and body appear here.</span>
          </div>
        ) : tab === "headers" ? (
          <table className="headers-table">
            <tbody>
              {response.headers.map(([k, v], i) => (
                <tr key={i}>
                  <th>{k}</th>
                  <td>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <pre>{tab === "pretty" ? pretty(response.body) : response.body}</pre>
        )}
      </div>
    </section>
  );
}
