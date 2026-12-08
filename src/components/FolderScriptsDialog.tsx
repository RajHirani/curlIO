import { useState } from "react";
import type { Scripts } from "../types";
import { ScriptEditor } from "./ScriptEditor";

interface Props {
  title: string;
  initial: Scripts;
  /** Returns an error message, or null when saved. */
  onSave: (scripts: Scripts) => Promise<string | null>;
  onClose: () => void;
}

/**
 * Editor for the scripts of a collection or folder. It closes only through its
 * buttons, so Escape or a stray click cannot throw away what was typed.
 */
export function FolderScriptsDialog({ title, initial, onSave, onClose }: Props) {
  const [scripts, setScripts] = useState(initial);
  const [kind, setKind] = useState<keyof Scripts>("pre");
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="dialog-backdrop">
      <div className="dialog scripts-dialog" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        <p className="muted small">Runs for every saved request inside, before the request's own script.</p>
        <div className="seg">
          <button className={kind === "pre" ? "active" : ""} onClick={() => setKind("pre")}>
            Pre-request
          </button>
          <button className={kind === "test" ? "active" : ""} onClick={() => setKind("test")}>
            Tests
          </button>
        </div>
        <ScriptEditor
          key={kind}
          kind={kind}
          value={scripts[kind]}
          onChange={(value) => setScripts((s) => ({ ...s, [kind]: value }))}
        />
        {error && <div className="error-text">{error}</div>}
        <div className="dialog-actions">
          <button className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" onClick={async () => setError(await onSave(scripts))}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
