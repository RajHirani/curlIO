import { faAlignLeft, faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./Icon";
import { open } from "@tauri-apps/plugin-dialog";
import { RAW_CONTENT_TYPES, type Body, type BodyType, type FormField, type RawLang } from "../types";
import { KeyValueEditor, newRow } from "./KeyValueEditor";
import { CodeEditor } from "./CodeEditor";
import { formatJson, isJson } from "../json";
import type { VarMap } from "../variables";

const TYPES: { id: BodyType; label: string }[] = [
  { id: "none", label: "none" },
  { id: "raw", label: "raw" },
  { id: "formdata", label: "form-data" },
  { id: "urlencoded", label: "x-www-form-urlencoded" },
  { id: "binary", label: "binary" },
];

const baseName = (p: string) => p.slice(Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\")) + 1);

async function pickFile(): Promise<string | null> {
  const res = await open({ multiple: false, directory: false });
  return typeof res === "string" ? res : null;
}

interface Props {
  body: Body;
  onChange: (body: Body) => void;
  /** Variables available to this request, for suggestions and highlighting. */
  vars: VarMap;
}

export function BodyEditor({ body, onChange, vars }: Props) {
  const set = (patch: Partial<Body>) => onChange({ ...body, ...patch });
  const updateField = (id: number, patch: Partial<FormField>) =>
    set({ formdata: body.formdata.map((f) => (f.id === id ? { ...f, ...patch } : f)) });

  const chooseFor = async (id: number) => {
    const path = await pickFile();
    if (path) updateField(id, { path, kind: "file" });
  };

  return (
    <>
      <div className="body-types">
        {TYPES.map((t) => (
          <label key={t.id}>
            <input
              type="radio"
              name="bodytype"
              checked={body.type === t.id}
              onChange={() => set({ type: t.id })}
            />
            {t.label}
          </label>
        ))}
        {body.type === "raw" && (
          <>
          {body.rawLang === "json" && (
            <button
              className="secondary small-text format-btn"
              disabled={!isJson(body.raw)}
              title="Format JSON"
              onClick={() => set({ raw: formatJson(body.raw) })}
            >
              <Icon icon={faAlignLeft} />
              Format
            </button>
          )}
          <select
            className="chip lang"
            value={body.rawLang}
            aria-label="Raw body format"
            title={`Content-Type: ${RAW_CONTENT_TYPES[body.rawLang]} (unless you set the header yourself)`}
            onChange={(e) => set({ rawLang: e.target.value as RawLang })}
          >
            <option value="json">JSON</option>
            <option value="text">Text</option>
            <option value="xml">XML</option>
            <option value="html">HTML</option>
            <option value="javascript">JavaScript</option>
          </select>
          </>
        )}
      </div>

      {body.type === "none" && (
        <div className="empty">
          <span>This request has no body.</span>
        </div>
      )}

      {body.type === "raw" && (
        <CodeEditor
          value={body.raw}
          lang={body.rawLang}
          vars={vars}
          placeholder={'{\n  "name": "Rex"\n}'}
          onChange={(raw) => set({ raw })}
        />
      )}

      {body.type === "urlencoded" && (
        <KeyValueEditor rows={body.urlencoded} onChange={(rows) => set({ urlencoded: rows })} />
      )}

      {body.type === "formdata" && (
        <div className="kv">
          <div className="kv-head fd-row">
            <span />
            <span>Key</span>
            <span>Type</span>
            <span>Value</span>
            <span />
          </div>
          {body.formdata.map((f) => (
            <div className="kv-row fd-row" key={f.id}>
              <input
                type="checkbox"
                checked={f.enabled}
                aria-label="Enabled"
                onChange={(e) => updateField(f.id, { enabled: e.target.checked })}
              />
              <input placeholder="Key" value={f.name} onChange={(e) => updateField(f.id, { name: e.target.value })} />
              <select
                className="fd-kind"
                value={f.kind}
                aria-label="Field type"
                onChange={(e) => updateField(f.id, { kind: e.target.value as FormField["kind"] })}
              >
                <option value="text">Text</option>
                <option value="file">File</option>
              </select>
              {f.kind === "file" ? (
                <button className="fd-file" onClick={() => chooseFor(f.id)} title={f.path || "Choose file"}>
                  {f.path ? baseName(f.path) : "Choose file…"}
                </button>
              ) : (
                <input
                  placeholder="Value"
                  value={f.value}
                  onChange={(e) => updateField(f.id, { value: e.target.value })}
                />
              )}
              <button
                className="icon-btn"
                aria-label="Remove field"
                onClick={() => set({ formdata: body.formdata.filter((x) => x.id !== f.id) })}
              >
                <Icon icon={faXmark} />
              </button>
            </div>
          ))}
          <div className="kv-add">
            <button
              className="secondary small-text"
              onClick={() => set({ formdata: [...body.formdata, { ...newRow(), kind: "text", path: "" }] })}
            >
              <Icon icon={faPlus} /> Add field
            </button>
          </div>
        </div>
      )}

      {body.type === "binary" && (
        <div className="binary-pick">
          <button className="secondary" onClick={async () => {
            const path = await pickFile();
            if (path) set({ binaryPath: path });
          }}>
            {body.binaryPath ? "Choose another file…" : "Choose file…"}
          </button>
          {body.binaryPath ? (
            <>
              <span className="mono-path" title={body.binaryPath}>{body.binaryPath}</span>
              <button className="icon-btn" aria-label="Clear file" onClick={() => set({ binaryPath: "" })}><Icon icon={faXmark} /></button>
            </>
          ) : (
            <span className="muted">The file is sent as the raw request body.</span>
          )}
        </div>
      )}
    </>
  );
}
