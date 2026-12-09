import { invoke } from "@tauri-apps/api/core";
import { open as openFileDialog, save } from "@tauri-apps/plugin-dialog";
import { useMemo, useRef, useState } from "react";
import { parseDataFile, type DataSet } from "../runner/dataFile";
import { collectRequests, runItems, summarize, type ItemResult, type RunHooks } from "../runner/engine";
import { sanitizeName, type TreeNode } from "../storage";

interface Props {
  tree: TreeNode[];
  activeEnv: string;
  visible: boolean;
  /** Folder or collection path chosen from the sidebar menu. */
  target: string;
  onTarget: (path: string) => void;
  onScript: RunHooks["onScript"];
  onVarsChanged: () => void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function folders(nodes: TreeNode[], depth = 0): { node: TreeNode; label: string }[] {
  return nodes
    .filter((n) => n.kind === "folder")
    .flatMap((n) => [{ node: n, label: `${"\u00a0\u00a0".repeat(depth)}${n.name}` }, ...folders(n.children, depth + 1)]);
}

const findNode = (nodes: TreeNode[], path: string): TreeNode | null => {
  for (const n of nodes) {
    if (n.path === path) return n;
    const hit = findNode(n.children, path);
    if (hit) return hit;
  }
  return null;
};

type Phase = "idle" | "running" | "done" | "stopped" | "failed";

export function RunnerView({ tree, activeEnv, visible, target, onTarget, onScript, onVarsChanged }: Props) {
  const options = useMemo(() => folders(tree), [tree]);
  const node = findNode(tree, target);
  const items = useMemo(() => (node ? collectRequests(node) : []), [node]);

  const [data, setData] = useState<(DataSet & { name: string }) | null>(null);
  const [delay, setDelay] = useState("0");
  const [stopOnFailure, setStopOnFailure] = useState(false);
  const [results, setResults] = useState<ItemResult[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const cancel = useRef(false);
  /** What the shown results were run with, for the report. */
  const [ran, setRan] = useState<{ target: string; environment: string; iterations: number; at: number } | null>(null);

  const running = phase === "running";
  const iterations = data ? data.rows.length : 1;
  const delayMs = Math.max(0, Math.floor(Number(delay) || 0));

  const pickData = async () => {
    try {
      const path = await openFileDialog({ multiple: false, filters: [{ name: "Data file", extensions: ["csv", "json"] }] });
      if (typeof path !== "string") return;
      const name = path.split(/[\\/]/).pop() ?? path;
      const set = parseDataFile(name, await invoke<string>("read_data_file", { path }));
      if (!set.rows.length) throw new Error("The data file has no rows");
      setData({ ...set, name });
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
  };

  const run = async () => {
    if (!node || !items.length || running) return;
    cancel.current = false;
    setResults([]);
    setOpen(new Set());
    setError(null);
    setPhase("running");
    setRan({ target: node.path, environment: activeEnv, iterations, at: Date.now() });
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
        defaultPath: `${sanitizeName(ran.target.replace(/\//g, " - ")) || "run"} report.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!file) return;
      // Responses are not included, only what the run itself measured.
      const report = {
        format: "curlio-run-report",
        version: 1,
        target: ran.target,
        environment: ran.environment || null,
        startedAt: new Date(ran.at).toISOString(),
        iterations: ran.iterations,
        dataFile: data?.name ?? null,
        delayMs,
        stopOnFailure,
        summary: totals,
        results: results.map((r) => ({
          iteration: r.iteration,
          request: r.path,
          method: r.method,
          url: r.url,
          status: r.status,
          responseStatus: r.response?.status ?? null,
          timeMs: r.response?.timeMs ?? null,
          sizeBytes: r.response?.sizeBytes ?? null,
          error: r.error,
          tests: r.tests,
        })),
      };
      await invoke("write_export_file", { path: file, contents: JSON.stringify(report, null, 2) });
      setError(null);
    } catch (e) {
      setError(`Export failed: ${errText(e)}`);
    }
  };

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
    <section className="runner-view" style={visible ? undefined : { display: "none" }}>
      <div className="runner-config">
        <h2>Runner</h2>
        <label className="field">
          Collection or folder
          <select value={target} onChange={(e) => onTarget(e.target.value)} disabled={running}>
            <option value="">Choose…</option>
            {options.map(({ node: n, label }) => (
              <option key={n.path} value={n.path}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {node && <div className="runner-note">{items.length} request{items.length === 1 ? "" : "s"}, in sidebar order</div>}
        <div className="field">
          Data file (CSV or JSON)
          {data ? (
            <div className="runner-data">
              <strong title={data.name}>{data.name}</strong>
              <span>
                {data.rows.length} row{data.rows.length === 1 ? "" : "s"}: {data.columns.join(", ")}
              </span>
              <button type="button" className="secondary" onClick={() => setData(null)} disabled={running}>
                Remove
              </button>
            </div>
          ) : (
            <button type="button" className="secondary" onClick={pickData} disabled={running}>
              Choose a file…
            </button>
          )}
        </div>
        <label className="field">
          Delay between requests (ms)
          <input type="number" min={0} value={delay} onChange={(e) => setDelay(e.target.value)} disabled={running} />
        </label>
        <label className="runner-check">
          <input type="checkbox" checked={stopOnFailure} onChange={(e) => setStopOnFailure(e.target.checked)} disabled={running} />
          Stop on the first failure
        </label>
        <div className="runner-note">
          Environment: {activeEnv || "none"}. {iterations} iteration{iterations === 1 ? "" : "s"}. Variables set by scripts are saved.
        </div>
        {running ? (
          <button className="danger" onClick={() => (cancel.current = true)}>
            Stop
          </button>
        ) : (
          <button className="primary" onClick={run} disabled={!node || !items.length}>
            Run
          </button>
        )}
        {error && <div className="error-text">{error}</div>}
      </div>

      <div className="runner-results">
        {!ran ? (
          <div className="empty">
            <strong>No run yet</strong>
            <span>Pick a collection or folder, then press Run.</span>
          </div>
        ) : (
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
              <span className="spacer" />
              <button className="secondary" onClick={exportReport} disabled={running || !results.length}>
                Export report
              </button>
            </div>
            <div className="runner-list">
              {byIteration.map(([n, rows]) => (
                <div key={n}>
                  {(data || byIteration.length > 1) && (
                    <div className="iter-head">
                      Iteration {n}
                      {data && <span> · {Object.entries(data.rows[n - 1] ?? {}).map(([k, v]) => `${k}=${v}`).join(", ")}</span>}
                    </div>
                  )}
                  {rows.map((r) => {
                    const key = `${r.iteration}:${r.path}`;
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
                          <span className="run-meta">{r.response ? `${r.response.status} ${r.response.statusText}` : "no response"}</span>
                          <span className="run-meta">{r.response ? `${r.response.timeMs} ms` : ""}</span>
                          <span className="run-meta">{r.tests.length ? `${passedTests}/${r.tests.length} tests` : ""}</span>
                        </div>
                        {expanded && (
                          <div className="run-detail">
                            <div className="run-url">{r.sentUrl ?? r.url}</div>
                            {r.error && <div className="test-error">{r.error}</div>}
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
  );
}
