import { faChevronDown, faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { useState, type ReactNode } from "react";
import { rawLog, toTree, type RequestEntry } from "../requestLog";
import { Icon } from "./Icon";
import { LogValueView } from "./LogValueView";

/** Larger bodies are opened in the editor instead of being drawn in the console. */
const INLINE_BODY = 10 * 1024;

function Section({ title, className, children }: { title: ReactNode; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button className={`log-toggle ${className ?? ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon icon={open ? faChevronDown : faChevronRight} />
        <span>{title}</span>
      </button>
      {open && <div className="log-children">{children}</div>}
    </div>
  );
}

function Headers({ list }: { list: [string, string][] }) {
  if (!list.length) return <div className="muted">None set by this request</div>;
  return (
    <>
      {list.map(([name, value], i) => (
        <div key={i}>
          {name}: <span className="log-header-value">"{value}"</span>
        </div>
      ))}
    </>
  );
}

function BodyView({ body, onView }: { body: string; onView: (body: string) => void }) {
  if (body.length > INLINE_BODY)
    return (
      <div className="muted">
        Body is more than 10 KB.{" "}
        <button className="log-link" onClick={() => onView(body)}>
          View in editor
        </button>
      </div>
    );
  try {
    return <LogValueView value={toTree(JSON.parse(body))} />;
  } catch {
    return <div className="log-header-value">{body || "(empty)"}</div>;
  }
}

export function RequestLogView({ entry, onView }: { entry: RequestEntry; onView: (body: string) => void }) {
  const [raw, setRaw] = useState(false);
  const outcome = entry.status === null ? "Failed" : entry.status;

  return (
    <div className="log-request">
      <Section
        className="log-request-line"
        title={
          <>
            {entry.method} {entry.url}
          </>
        }
      >
        <button className="log-link log-raw-toggle" onClick={() => setRaw(!raw)}>
          {raw ? "Show pretty log" : "Show raw log"}
        </button>
        {raw ? (
          <pre className="log-raw">{rawLog(entry)}</pre>
        ) : (
          <>
            {entry.error && <div className="log-fail">{entry.error}</div>}
            <Section title="Request Headers">
              <Headers list={entry.requestHeaders} />
            </Section>
            {entry.requestBody !== null && (
              <Section title="Request Body">
                <BodyView body={entry.requestBody} onView={onView} />
              </Section>
            )}
            {entry.status !== null && (
              <Section title="Response Headers">
                <div>
                  :status: <span className="log-header-value">{entry.status}</span>
                </div>
                <Headers list={entry.responseHeaders} />
              </Section>
            )}
            {entry.responseBody !== null && (
              <Section title="Response Body">
                <BodyView body={entry.responseBody} onView={onView} />
              </Section>
            )}
          </>
        )}
      </Section>
      <span className={`log-status ${entry.level}`}>
        {outcome}
        {entry.timeMs !== null && ` | ${entry.timeMs} ms`}
      </span>
    </div>
  );
}
