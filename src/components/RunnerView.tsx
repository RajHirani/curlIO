import { faArrowLeft, faRotateRight, faStop } from "@fortawesome/free-solid-svg-icons";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { useMemo, useRef, useState } from "react";
import { AddRequestsDialog } from "./AddRequestsDialog";
import { Icon } from "./Icon";
import { RunnerReport } from "./RunnerReport";
import { RunnerSetup, type DataFile } from "./RunnerSetup";
import { describeBucket, requestPaths, type BucketItem } from "../runner/bucket";
import { buildReport, statusClass, type RunInfo } from "../runner/report";
import { runItems, summarize, type ItemResult, type RunHooks } from "../runner/engine";
import { formatJson } from "../json";
import { sanitizeName, type TreeNode } from "../storage";

interface Props {
  tree: TreeNode[];
  activeEnv: string;
  visible: boolean;
  /** The runner bucket. It lives in memory only and is gone when the app closes. */
  bucket: BucketItem[];
  onBucket: (update: (items: BucketItem[]) => BucketItem[]) => void;
  onScript: RunHooks["onScript"];
  onVarsChanged: () => void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const headerText = (h: [string, string][]) => h.map(([k, v]) => `${k}: ${v}`).join("\n");

function Section({ title, headers, body }: { title: string; headers: [string, string][]; body: string }) {
  return (
    <div className="run-section">
      <div className="run-section-title">{title}</div>
      <div className="run-label">Headers</div>
      <pre className="run-pre">{headers.length ? headerText(headers) : "(none)"}</pre>
      <div className="run-label">Body</div>
      <pre className="run-pre">{body ? formatJson(body) : "(empty)"}</pre>
    </div>
  );
}

type Phase = "idle" | "running" | "done" | "stopped" | "failed";

export function RunnerView({ tree, activeEnv, visible, bucket, onBucket, onScript, onVarsChanged }: Props) {
  const [page, setPage] = useState<"setup" | "run">("setup");
  const [adding, setAdding] = useState(false);
  const [data, setData] = useState<DataFile | null>(null);
  const [delay, setDelay] = useState("0");
  const [stopOnFailure, setStopOnFailure] = useState(false);
  const missing = useMemo(() => {
    const exists = requestPaths(tree);
    return new Set(bucket.filter((b) => !exists.has(b.path)).map((b) => b.path));
  }, [tree, bucket]);
  const [results, setResults] = useState<ItemResult[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const cancel = useRef(false);
  /** What the shown results were run with, for the report. */
  const [ran, setRan] = useState<RunInfo | null>(null);
  const [tab, setTab] = useState<"results" | "report">("results");

  const running = phase === "running";
  const iterations = data ? data.rows.length : 1;
  const delayMs = Math.max(0, Math.floor(Number(delay) || 0));

  const run = async () => {
    if (!bucket.length || missing.size || running) return;
    const items = bucket.map((b) => ({ id: b.id, path: b.path, name: b.name }));
    cancel.current = false;
    setPage("run");
    setResults([]);
    setOpen(new Set());
    setError(null);
    setPhase("running");
    setTab("results");
    setRan({ target: describeBucket(bucket), requests: bucket.map((b) => b.path), environment: activeEnv, iterations, at: Date.now() });
    try {
      const { stopped } = await runItems(
        { items, rows: data?.rows ?? null, delayMs, stopOnFailure, environment: activeEnv },
        {
          onResult: (r) => setResults((all) => [...all, r]),
          onScript,
          onVarsChanged,
          cancelled: () => cancel.current,
        },
      );
      setPhase(stopped ? "stopped" : "done");
      setTab("report");
    } catch (e) {
      setError(errText(e));
      setPhase("failed");
    }
  };

  const totals = summarize(results);
  const exportReport = async () => {
    if (!ran) return;
    try {
      const file = await save({
        title: "Export run report",
        defaultPath: `${sanitizeName(ran.target) || "run"} report.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!file) return;
      const report = buildReport(ran, results, { dataFile: data?.name ?? null, delayMs, stopOnFailure });
      await invoke("write_export_file", { path: file, contents: JSON.stringify(report, null, 2) });
      setError(null);
    } catch (e) {
      setError(`Export failed: ${errText(e)}`);
    }
  };

  const move = (i: number, by: -1 | 1) =>
    onBucket((items) => {
      const next = [...items];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });

  const toggle = (key: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const byIteration = useMemo(() => {
    const groups = new Map<number, ItemResult[]>();
    for (const r of results) groups.set(r.iteration, [...(groups.get(r.iteration) ?? []), r]);
    return [...groups];
  }, [results]);

  return (
    <div className="runner-wrap" style={visible ? undefined : { display: "none" }}>
      {page === "setup" && (
        <RunnerSetup
          bucket={bucket}
          missing={missing}
          activeEnv={activeEnv}
          data={data}
          delay={delay}
          stopOnFailure={stopOnFailure}
          onData={setData}
          onDelay={setDelay}
          onStopOnFailure={setStopOnFailure}
          onMove={move}
          onRemove={(id) => onBucket((items) => items.filter((b) => b.id !== id))}
          onClear={() => onBucket(() => [])}
          onAddMore={() => setAdding(true)}
          onRun={run}
        />
      )}
      {adding && <AddRequestsDialog tree={tree} inBucket={new Set(bucket.map((b) => b.path))} onAdd={(added) => onBucket((items) => [...items, ...added])} onClose={() => setAdding(false)} />}

      {page === "run" && (
      <section className="runner-run">
        <div className="runner-actions">
          <button className="secondary" onClick={() => setPage("setup")} disabled={running}>
            <Icon icon={faArrowLeft} /> New run
          </button>
          {running ? (
            <button className="danger" onClick={() => (cancel.current = true)}>
              <Icon icon={faStop} /> Stop
            </button>
          ) : (
            <button className="secondary" onClick={run} disabled={!bucket.length || missing.size > 0}>
              <Icon icon={faRotateRight} /> Run again
            </button>
          )}
          {error && <span className="error-text">{error}</span>}
        </div>
        <div className="runner-results">
          {ran && (
          <>
            <div className="runner-summary">
              <span className={`run-phase ${phase}`}>
                {{ idle: "", running: "Running…", done: "Finished", stopped: "Stopped", failed: "Failed" }[phase]}
              </span>
              <span>{totals.requests} request{totals.requests === 1 ? "" : "s"}</span>
              <span className={totals.requestsFailed ? "bad" : "good"}>{totals.requestsFailed} failed</span>
              <span>
                Tests: <span className="good">{totals.testsPassed} passed</span>,{" "}
                <span className={totals.testsFailed ? "bad" : ""}>{totals.testsFailed} failed</span>
              </span>
            </div>
            <div className="runner-tabs">
              <button className={tab === "results" ? "active" : ""} onClick={() => setTab("results")}>Results</button>
              <button className={tab === "report" ? "active" : ""} onClick={() => setTab("report")}>Report</button>
            </div>
            {ran && (
              <div className="runner-list" style={tab === "report" ? undefined : { display: "none" }}>
                <RunnerReport
                  report={buildReport(ran, results, { dataFile: data?.name ?? null, delayMs, stopOnFailure })}
                  results={results}
                  running={running}
                  onExport={exportReport}
                  onOpen={(key) => {
                    setOpen((o) => new Set(o).add(key));
                    setTab("results");
                  }}
                />
              </div>
            )}
            <div className="runner-list" style={tab === "results" ? undefined : { display: "none" }}>
              {byIteration.map(([n, rows]) => (
                <div key={n}>
                  {(data || byIteration.length > 1) && (
                    <div className="iter-head">
                      Iteration {n}
                      {data && <span> · {Object.entries(data.rows[n - 1] ?? {}).map(([k, v]) => `${k}=${v}`).join(", ")}</span>}
                    </div>
                  )}
                  {rows.map((r) => {
                    const key = `${r.iteration}:${r.id}`;
                    const passedTests = r.tests.filter((t) => t.passed).length;
                    const expanded = open.has(key);
                    return (
                      <div key={key} className="run-row">
                        <div
                          className="run-line"
                          role="button"
                          tabIndex={0}
                          onClick={() => toggle(key)}
                          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && toggle(key)}
                        >
                          <span className={`test-badge${r.status === "passed" ? "" : " fail"}`}>
                            {r.status === "passed" ? "PASS" : r.status === "failed" ? "FAIL" : "ERROR"}
                          </span>
                          <span className="run-name">{r.name}</span>
                          <span className="run-meta">{r.method}</span>
                          {r.response ? (
                            <span className={`status-chip ${statusClass(r.response.status)}`}>
                              {r.response.status} {r.response.statusText}
                            </span>
                          ) : (
                            <span className="status-chip s-5xx">no response</span>
                          )}
                          <span className="run-meta">{r.response ? `${r.response.timeMs} ms` : ""}</span>
                          <span className="run-meta">{r.tests.length ? `${passedTests}/${r.tests.length} tests` : ""}</span>
                        </div>
                        {expanded && (
                          <div className="run-detail">
                            <div className="run-url">{r.sentUrl ?? r.url}</div>
                            {r.error && <div className="test-error">{r.error}</div>}
                            {r.sent && <Section title="Request" headers={r.sent.headers} body={r.sent.body} />}
                            {r.received && <Section title="Response" headers={r.received.headers} body={r.received.body} />}
                            {r.tests.length ? (
                              <ul className="test-list">
                                {r.tests.map((t, i) => (
                                  <li key={i}>
                                    <span className={`test-badge${t.passed ? "" : " fail"}`}>{t.passed ? "PASS" : "FAIL"}</span>
                                    <span>{t.name}</span>
                                    {t.error && <span className="test-error">{t.error}</span>}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              !r.error && <span className="runner-note">No tests</span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </>
          )}
        </div>
      </section>
      )}
    </div>
  );
}
