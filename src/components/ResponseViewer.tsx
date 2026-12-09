import { faAnglesDown, faAnglesUp } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./Icon";
import { useMemo, useRef, useState } from "react";
import { foldAll, unfoldAll } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { formatJson, isJson } from "../json";
import type { RawLang, SendResponse } from "../types";
import { CodeEditor } from "./CodeEditor";
import { TestResults } from "./TestResults";
import type { TestResult } from "../scripting/sandbox";

type Tab = "pretty" | "raw" | "headers" | "tests";

function detectLang(r: SendResponse): RawLang {
  const type = r.headers.find(([k]) => k.toLowerCase() === "content-type")?.[1].toLowerCase() ?? "";
  if (type.includes("json") || (/^\s*[{[]/.test(r.body) && isJson(r.body))) return "json";
  if (type.includes("html")) return "html";
  if (type.includes("xml")) return "xml";
  if (type.includes("javascript")) return "javascript";
  return "text";
}

const formatSize = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);

const statusClass = (s: number) =>
  s >= 500 ? "s-5xx" : s >= 400 ? "s-4xx" : s >= 300 ? "s-3xx" : "s-2xx";

interface Props {
  response: SendResponse | null;
  error: string | null;
  loading: boolean;
  /** Results of `curlIO.test` from the last send. */
  tests: TestResult[];
}

const TABS: { id: Tab; label: string }[] = [
  { id: "pretty", label: "Body" },
  { id: "raw", label: "Raw" },
  { id: "headers", label: "Headers" },
  { id: "tests", label: "Test results" },
];

export function ResponseViewer({ response, error, loading, tests }: Props) {
  const passed = tests.filter((t) => t.passed).length;
  const [tab, setTab] = useState<Tab>("pretty");
  const editor = useRef<EditorView | null>(null);
  const lang = useMemo(() => (response ? detectLang(response) : "text"), [response]);
  const pretty = useMemo(
    () => (response && lang === "json" ? formatJson(response.body) : (response?.body ?? "")),
    [response, lang],
  );
  const showCode = !!response && !loading && !error && (tab === "pretty" || tab === "raw");

  return (
    <section className="response">
      <div className="pane-head">
        <div className="subtabs">
          {TABS.map((t) => (
            <button key={t.id} className={t.id === tab ? "active" : ""} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === "headers" && response ? <span className="count">{response.headers.length}</span> : null}
              {t.id === "tests" && tests.length > 0 && (
                <span className={`count ${passed === tests.length ? "pass" : "fail"}`}>
                  {passed}/{tests.length}
                </span>
              )}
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
            {showCode && tab === "pretty" && lang !== "text" && (
              <>
                <button className="link-btn" onClick={() => editor.current && foldAll(editor.current)}>
                  <Icon icon={faAnglesUp} /> Collapse all
                </button>
                <button className="link-btn" onClick={() => editor.current && unfoldAll(editor.current)}>
                  <Icon icon={faAnglesDown} /> Expand all
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div className={`response-body${showCode ? " code" : ""}`}>
        {loading ? (
          <div className="empty">Sending…</div>
        ) : tab === "tests" && (tests.length > 0 || !error) ? (
          <TestResults tests={tests} />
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
          <CodeEditor
            key={tab}
            viewRef={editor}
            value={tab === "pretty" ? pretty : response.body}
            lang={tab === "pretty" ? lang : "text"}
            wrap={tab === "raw"}
          />
        )}
      </div>
    </section>
  );
}
