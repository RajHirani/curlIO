import { faFileExport } from "@fortawesome/free-solid-svg-icons";
import { byIteration, failures, statusClass, type RunReport } from "../runner/report";
import type { ItemResult } from "../runner/engine";
import { Icon } from "./Icon";

interface Props {
  report: RunReport;
  results: ItemResult[];
  running: boolean;
  onExport: () => void;
  /** Opens a request in the Results tab. */
  onOpen: (key: string) => void;
}

const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`);
const fmtBytes = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`);

function Card({ label, value, tone }: { label: string; value: string | number; tone?: "good" | "bad" }) {
  return (
    <div className="report-card">
      <div className={`report-card-value ${tone ?? ""}`}>{value}</div>
      <div className="report-card-label">{label}</div>
    </div>
  );
}

export function RunnerReport({ report, results, running, onExport, onOpen }: Props) {
  const s = report.summary;
  const withResponse = results.filter((r) => r.response);
  const avg = withResponse.length ? s.timeMs / withResponse.length : 0;
  const bytes = withResponse.reduce((n, r) => n + (r.response?.sizeBytes ?? 0), 0);
  const iterations = byIteration(results);
  const bad = failures(results);

  return (
    <div className="report">
      <div className="report-head">
        <div>
          <h3>{report.target}</h3>
          <div className="runner-note">
            Environment: {report.environment ?? "none"} · Started {new Date(report.startedAt).toLocaleString()} ·{" "}
            {report.iterations} iteration{report.iterations === 1 ? "" : "s"}
            {report.dataFile ? ` · Data: ${report.dataFile}` : ""} · Delay {report.delayMs} ms
            {report.stopOnFailure ? " · Stop on first failure" : ""}
          </div>
        </div>
        <button className="export-btn" onClick={onExport} disabled={running || !results.length} title="Save the run results as a JSON report">
          <Icon icon={faFileExport} /> Export report
        </button>
      </div>

      <div className="report-cards">
        <Card label="Requests" value={s.requests} />
        <Card label="Requests failed" value={s.requestsFailed} tone={s.requestsFailed ? "bad" : "good"} />
        <Card label="Tests passed" value={s.testsPassed} tone="good" />
        <Card label="Tests failed" value={s.testsFailed} tone={s.testsFailed ? "bad" : undefined} />
        <Card label="Total time" value={fmtMs(s.timeMs)} />
        <Card label="Avg response" value={fmtMs(avg)} />
        <Card label="Data received" value={fmtBytes(bytes)} />
      </div>

      {bad.length > 0 && (
        <>
          <h4>Failures</h4>
          <ul className="report-failures">
            {bad.map((f) => (
              <li key={f.key}>
                <button className="link-btn" onClick={() => onOpen(f.key)}>
                  {f.name}
                </button>
                {report.iterations > 1 && <span className="run-meta"> (iteration {f.iteration})</span>}
                {f.messages.map((m, i) => (
                  <div key={i} className="test-error">{m}</div>
                ))}
              </li>
            ))}
          </ul>
        </>
      )}

      {report.iterations > 1 && (
        <>
          <h4>Iterations</h4>
          <table className="report-table">
            <thead>
              <tr><th>#</th><th>Requests</th><th>Failed</th><th>Tests passed</th><th>Tests failed</th><th>Time</th></tr>
            </thead>
            <tbody>
              {iterations.map((i) => (
                <tr key={i.iteration}>
                  <td>{i.iteration}</td>
                  <td>{i.requests}</td>
                  <td className={i.requestsFailed ? "bad" : ""}>{i.requestsFailed}</td>
                  <td className="good">{i.testsPassed}</td>
                  <td className={i.testsFailed ? "bad" : ""}>{i.testsFailed}</td>
                  <td>{fmtMs(i.timeMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h4>Requests</h4>
      <table className="report-table">
        <thead>
          <tr><th>#</th><th>Result</th><th>Request</th><th>Method</th><th>URL</th><th>Status</th><th>Time</th><th>Size</th><th>Tests</th></tr>
        </thead>
        <tbody>
          {results.map((r) => {
            const key = `${r.iteration}:${r.id}`;
            const passed = r.tests.filter((t) => t.passed).length;
            return (
              <tr key={key} className="clickable" onClick={() => onOpen(key)}>
                <td>{r.iteration}</td>
                <td><span className={`test-badge${r.status === "passed" ? "" : " fail"}`}>{r.status === "passed" ? "PASS" : r.status === "failed" ? "FAIL" : "ERROR"}</span></td>
                <td>{r.name}</td>
                <td>{r.method}</td>
                <td className="report-url">{r.url}</td>
                <td>{r.response ? <span className={`status-chip ${statusClass(r.response.status)}`}>{r.response.status}</span> : "-"}</td>
                <td>{r.response ? fmtMs(r.response.timeMs) : "-"}</td>
                <td>{r.response ? fmtBytes(r.response.sizeBytes) : "-"}</td>
                <td>{r.tests.length ? `${passed}/${r.tests.length}` : "-"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
