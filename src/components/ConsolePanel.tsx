import { faXmark } from "@fortawesome/free-solid-svg-icons";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { formatJson, isJson } from "../json";
import type { RequestEntry } from "../requestLog";
import type { LogEntry, LogLevel } from "../scripting/sandbox";
import { CodeEditor } from "./CodeEditor";
import { Icon } from "./Icon";
import { LogValueView } from "./LogValueView";
import { RequestLogView } from "./RequestLogView";

/** A script's console call, or one sent request. `source` says which request it came from. */
export type ConsoleEntry = { source: string } & (LogEntry | { level: LogLevel; request: RequestEntry });

const FILTERS: { id: LogLevel | "all"; label: string }[] = [
  { id: "all", label: "All logs" },
  { id: "log", label: "Log" },
  { id: "info", label: "Info" },
  { id: "warn", label: "Warning" },
  { id: "error", label: "Error" },
];

interface Props {
  entries: ConsoleEntry[];
  onClear: () => void;
  onClose: () => void;
}

export function ConsolePanel({ entries, onClear, onClose }: Props) {
  const body = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<LogLevel | "all">("all");
  const [height, setHeight] = useState(240);
  const [viewing, setViewing] = useState<string | null>(null);
  const shown = filter === "all" ? entries : entries.filter((e) => e.level === filter);

  // Keep the newest line in view.
  useEffect(() => {
    body.current!.scrollTop = body.current!.scrollHeight;
  }, [entries]);

  /** Drag the top edge to resize. */
  const resize = (down: PointerEvent<HTMLDivElement>) => {
    const handle = down.currentTarget;
    const start = down.clientY + height;
    handle.setPointerCapture(down.pointerId);
    handle.onpointermove = (e) => setHeight(Math.max(100, Math.min(start - e.clientY, window.innerHeight * 0.7)));
    handle.onlostpointercapture = () => (handle.onpointermove = null);
  };

  return (
    <section className="console" aria-label="Console" style={{ height }}>
      <div className="console-resize" onPointerDown={resize} />
      <div className="console-head">
        Console
        <span className="grow" />
        <select
          className="console-filter"
          aria-label="Filter logs"
          value={filter}
          onChange={(e) => setFilter(e.target.value as LogLevel | "all")}
        >
          {FILTERS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        <button className="link-btn" disabled={!entries.length} onClick={onClear}>
          Clear
        </button>
        <button className="icon-btn small-btn" title="Close console" aria-label="Close console" onClick={onClose}>
          <Icon icon={faXmark} />
        </button>
      </div>
      <div className="console-body" ref={body}>
        {shown.length === 0 && <div className="empty">Requests you send and console.log output appear here.</div>}
        {shown.map((e) => (
          <div key={keyOf(e)} className={`console-line ${e.level}`} title={e.source}>
            {"request" in e ? (
              <RequestLogView entry={e.request} onView={setViewing} />
            ) : (
              <div className="log-args">
                {e.args.map((a, j) => (
                  <LogValueView key={j} value={a} />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {viewing !== null && (
        <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setViewing(null)}>
          <div className="dialog body-dialog" role="dialog" aria-label="Body">
            <h2>Body</h2>
            <CodeEditor value={isJson(viewing) ? formatJson(viewing) : viewing} lang={isJson(viewing) ? "json" : "text"} />
            <div className="dialog-actions">
              <button className="secondary" onClick={() => setViewing(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// Entries have no id of their own; the object identity is stable while they are listed.
const keys = new WeakMap<ConsoleEntry, number>();
let nextKey = 1;
const keyOf = (e: ConsoleEntry) => keys.get(e) ?? (keys.set(e, nextKey), nextKey++);
