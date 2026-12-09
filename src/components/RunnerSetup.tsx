import { faArrowDown, faArrowUp, faPlay, faPlus, faTrash, faTriangleExclamation, faXmark } from "@fortawesome/free-solid-svg-icons";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { parseDataFile, type DataSet } from "../runner/dataFile";
import type { BucketItem } from "../runner/bucket";
import { Icon } from "./Icon";

export type DataFile = DataSet & { name: string };

interface Props {
  bucket: BucketItem[];
  /** Paths that no longer exist. */
  missing: Set<string>;
  activeEnv: string;
  data: DataFile | null;
  delay: string;
  stopOnFailure: boolean;
  onData: (d: DataFile | null) => void;
  onDelay: (v: string) => void;
  onStopOnFailure: (v: boolean) => void;
  onMove: (index: number, by: -1 | 1) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onAddMore: () => void;
  onRun: () => void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function RunnerSetup(p: Props) {
  const [error, setError] = useState<string | null>(null);
  const iterations = p.data ? p.data.rows.length : 1;
  const missingCount = p.bucket.filter((b) => p.missing.has(b.path)).length;

  const pickData = async () => {
    try {
      const path = await openFileDialog({ multiple: false, filters: [{ name: "Data file", extensions: ["csv", "json"] }] });
      if (typeof path !== "string") return;
      const name = path.split(/[\\/]/).pop() ?? path;
      const set = parseDataFile(name, await invoke<string>("read_data_file", { path }));
      if (!set.rows.length) throw new Error("The data file has no rows");
      p.onData({ ...set, name });
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
  };

  return (
    <section className="runner-setup">
      <div className="bucket">
        <div className="bucket-head">
          <h2>Runner</h2>
          <span className="runner-note">
            {p.bucket.length} request{p.bucket.length === 1 ? "" : "s"} in the bucket
          </span>
          <span className="spacer" />
          <button className="secondary" onClick={p.onAddMore}>
            <Icon icon={faPlus} /> Add requests
          </button>
          <button className="secondary" onClick={p.onClear} disabled={!p.bucket.length}>
            <Icon icon={faTrash} /> Clear
          </button>
        </div>
        {p.bucket.length === 0 ? (
          <div className="empty">
            <strong>The bucket is empty</strong>
            <span>Use "Add requests", or right-click a request or folder in the sidebar and choose "Add to runner".</span>
          </div>
        ) : (
          <ul className="bucket-list">
            {p.bucket.map((b, i) => {
              const gone = p.missing.has(b.path);
              return (
                <li key={b.id} className={`bucket-row${gone ? " missing" : ""}`}>
                  <span className="bucket-n">{i + 1}</span>
                  <span className="pick-method">{b.method}</span>
                  <span className="bucket-name">
                    <strong>{b.name}</strong>
                    <span className="runner-note">{b.path}</span>
                    {gone && (
                      <span className="bucket-error">
                        <Icon icon={faTriangleExclamation} /> This request was deleted or moved. Remove it to run.
                      </span>
                    )}
                  </span>
                  <button className="icon-btn" title="Move up" onClick={() => p.onMove(i, -1)} disabled={i === 0}>
                    <Icon icon={faArrowUp} />
                  </button>
                  <button className="icon-btn" title="Move down" onClick={() => p.onMove(i, 1)} disabled={i === p.bucket.length - 1}>
                    <Icon icon={faArrowDown} />
                  </button>
                  <button className="icon-btn" title="Remove" onClick={() => p.onRemove(b.id)}>
                    <Icon icon={faXmark} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="runner-config">
        <h2>Configuration</h2>
        <div className="field">
          Data file (CSV or JSON)
          {p.data ? (
            <div className="runner-data">
              <strong title={p.data.name}>{p.data.name}</strong>
              <span>
                {p.data.rows.length} row{p.data.rows.length === 1 ? "" : "s"}: {p.data.columns.join(", ")}
              </span>
              <button type="button" className="secondary" onClick={() => p.onData(null)}>
                Remove
              </button>
            </div>
          ) : (
            <button type="button" className="secondary" onClick={pickData}>
              Choose a file…
            </button>
          )}
        </div>
        <label className="field">
          Delay between requests (ms)
          <input type="number" min={0} value={p.delay} onChange={(e) => p.onDelay(e.target.value)} />
        </label>
        <label className="runner-check">
          <input type="checkbox" checked={p.stopOnFailure} onChange={(e) => p.onStopOnFailure(e.target.checked)} />
          Stop on the first failure
        </label>
        <div className="runner-note">
          Environment: {p.activeEnv || "none"}. {iterations} iteration{iterations === 1 ? "" : "s"}. Variables set by scripts are saved.
        </div>
        <button className="primary" onClick={p.onRun} disabled={!p.bucket.length || missingCount > 0}>
          <Icon icon={faPlay} /> Run
        </button>
        {missingCount > 0 && (
          <div className="error-text">
            {missingCount} request{missingCount === 1 ? " is" : "s are"} missing. Remove {missingCount === 1 ? "it" : "them"} to run.
          </div>
        )}
        {error && <div className="error-text">{error}</div>}
      </div>
    </section>
  );
}
