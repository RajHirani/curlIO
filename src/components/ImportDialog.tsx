import { faCheck, faUpload } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./Icon";
import { useEffect, useRef, useState } from "react";
import { Shell } from "./Dialog";
import { detectImportKind, IMPORT_KIND_LABEL } from "../importCollection";

interface Props {
  /** Opens the native file picker and reads the chosen file. Resolves to null when cancelled. */
  pickFile: () => Promise<{ name: string; text: string } | null>;
  /** Resolve to an error message to keep the dialog open, or null on success. */
  onSubmit: (text: string) => Promise<string | null>;
  onClose: () => void;
}

const PLACEHOLDER = "curl -X POST https://api.example.com/items \\\n  -H 'Content-Type: application/json' \\\n  -d '{\"name\":\"x\"}'";
const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function ImportDialog({ pickFile, onSubmit, onClose }: Props) {
  const [mode, setMode] = useState<"file" | "text">("file");
  const [text, setText] = useState("");
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (mode === "text") area.current?.focus();
  }, [mode]);

  const content = mode === "file" ? (file?.text ?? "") : text;
  const kind = content.trim() ? detectImportKind(content) : null;

  const choose = async () => {
    try {
      const f = await pickFile();
      if (f) {
        setFile(f);
        setError(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const switchMode = (m: "file" | "text") => {
    setMode(m);
    setError(null);
  };

  return (
    <Shell
      wide
      title="Import"
      confirmLabel="Import"
      error={error}
      busy={busy}
      disabled={!content.trim()}
      onClose={onClose}
      onConfirm={async () => {
        setBusy(true);
        const err = await onSubmit(content);
        setBusy(false);
        if (err) setError(err);
      }}
    >
      <p className="muted small">Bring in a Curlio or Postman collection or environment, or a single cURL command.</p>

      <div className="seg" role="tablist" aria-label="Import source">
        <button type="button" role="tab" aria-selected={mode === "file"} className={mode === "file" ? "active" : ""} onClick={() => switchMode("file")}>
          From file
        </button>
        <button type="button" role="tab" aria-selected={mode === "text"} className={mode === "text" ? "active" : ""} onClick={() => switchMode("text")}>
          Paste text
        </button>
      </div>

      {mode === "file" ? (
        file ? (
          <div className="file-card">
            <span className="file-icon" aria-hidden>{"{ }"}</span>
            <div className="file-meta">
              <strong title={file.name}>{file.name}</strong>
              <span className="muted small">{fmtSize(file.text.length)}</span>
            </div>
            <button type="button" className="link-btn" onClick={choose}>
              Change
            </button>
          </div>
        ) : (
          <button type="button" className="dropzone" onClick={choose}>
            <span className="dz-icon" aria-hidden><Icon icon={faUpload} /></span>
            <strong>Choose a file</strong>
            <span className="muted small">Collection or environment, Curlio or Postman (.json)</span>
          </button>
        )
      ) : (
        <textarea
          ref={area}
          className="import-text"
          rows={10}
          spellCheck={false}
          placeholder={PLACEHOLDER}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
        />
      )}

      {content.trim() && (
        <div className={`detect ${kind ? "ok" : "unknown"}`}>
          {kind && <Icon icon={faCheck} />}
          {kind ? ` Detected: ${IMPORT_KIND_LABEL[kind]}` : "Format not recognised. Supported: Curlio or Postman (v2.1) collection or environment, cURL command."}
        </div>
      )}
    </Shell>
  );
}
