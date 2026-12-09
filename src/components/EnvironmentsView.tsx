import { faDownload, faFloppyDisk, faPen, faPlus, faTrash, faXmark } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./Icon";
import { useEffect, useState } from "react";
import { envApi, newVariable, type VarScope, type Variable } from "../environments";
import { exportEnvironmentFile } from "../exportCollection";
import { ConfirmDialog, InfoDialog, NameDialog } from "./Dialog";

interface Target {
  scope: VarScope;
  /** Environment name or collection folder; "" for globals. */
  name: string;
}

const GLOBALS: Target = { scope: "global", name: "" };

interface Props {
  environments: string[];
  collections: string[];
  /** Selected environment in the top bar; opened first. */
  activeEnv: string;
  /** Hidden (not unmounted) while another view is showing, so unsaved edits survive. */
  visible: boolean;
  /** Changes when a script has written variables. */
  revision: number;
  /** Called after anything changed on disk (new, renamed, deleted or saved). */
  onChanged: () => void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const SCOPE_HINT: Record<VarScope, string> = {
  global: "Available in every request. Lowest precedence.",
  collection: "Used by requests saved in this collection.",
  environment: "Used while this environment is selected in the top bar. Highest precedence.",
};

export function EnvironmentsView({ environments, collections, activeEnv, visible, revision, onChanged }: Props) {
  const [target, setTarget] = useState<Target>(
    activeEnv ? { scope: "environment", name: activeEnv } : GLOBALS,
  );
  const [vars, setVars] = useState<Variable[]>([]);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [popup, setPopup] = useState<"new" | "rename" | "delete" | { discardFor: Target } | { exported: string } | null>(null);

  const exportEnv = async () => {
    try {
      setError(null);
      const file = await exportEnvironmentFile(target.name);
      if (file) setPopup({ exported: file });
    } catch (e) {
      setError(`Export failed: ${errText(e)}`);
    }
  };

  useEffect(() => {
    let live = true;
    setDirty(false);
    setError(null);
    envApi
      .read(target.scope, target.name)
      .then((s) => live && setVars(s.variables))
      .catch((e) => live && (setVars([]), setError(errText(e))));
    return () => {
      live = false;
    };
  }, [target.scope, target.name]);

  // Pick up script changes, but never throw away unsaved edits.
  useEffect(() => {
    if (!revision || dirty) return;
    let live = true;
    envApi
      .read(target.scope, target.name)
      .then((s) => live && setVars(s.variables))
      .catch((e) => live && setError(errText(e)));
    return () => {
      live = false;
    };
  }, [revision]);

  const choose = (t: Target) => {
    if (t.scope === target.scope && t.name === target.name) return;
    if (dirty) setPopup({ discardFor: t });
    else setTarget(t);
  };

  const touch = (next: Variable[]) => {
    setVars(next);
    setDirty(true);
  };

  // Keep one empty trailing row to type into.
  const last = vars[vars.length - 1];
  const rows = !last || last.name || last.value ? [...vars, newVariable()] : vars;
  const edit = (v: Variable, patch: Partial<Variable>) =>
    touch(vars.includes(v) ? vars.map((x) => (x === v ? { ...x, ...patch } : x)) : [...vars, { ...v, ...patch }]);

  const save = async () => {
    try {
      setError(null);
      await envApi.write(target.scope, target.name, { variables: vars });
      setDirty(false);
      onChanged();
    } catch (e) {
      setError(errText(e));
    }
  };

  const close = () => setPopup(null);
  const isCurrent = (t: Target) => t.scope === target.scope && t.name === target.name;
  const item = (t: Target, label: string) => (
    <button key={`${t.scope}:${t.name}`} className={`env-item${isCurrent(t) ? " active" : ""}`} onClick={() => choose(t)}>
      {label}
    </button>
  );

  return (
    <section className="env-view" style={visible ? undefined : { display: "none" }}>
      <aside className="env-list">
        {item(GLOBALS, "Globals")}
        <div className="env-group">
          Environments
          <button className="icon-btn small-btn" title="New environment" aria-label="New environment" onClick={() => setPopup("new")}>
            <Icon icon={faPlus} />
          </button>
        </div>
        {environments.map((n) => item({ scope: "environment", name: n }, n))}
        {environments.length === 0 && <p className="muted env-empty">No environments yet. Use the plus button to add one.</p>}
        {collections.length > 0 && <div className="env-group">Collections</div>}
        {collections.map((n) => item({ scope: "collection", name: n }, n))}
      </aside>

      <div className="env-main">
        <header className="env-title">
          <div>
            <h2>{target.scope === "global" ? "Globals" : target.name}</h2>
            <span className="muted">{SCOPE_HINT[target.scope]}</span>
          </div>
          <div className="env-actions">
            {target.scope === "environment" && (
              <>
                <button className="secondary" onClick={exportEnv} title="Export the saved version to a JSON file"><Icon icon={faDownload} />Export</button>
                <button className="secondary" onClick={() => setPopup("rename")}><Icon icon={faPen} />Rename</button>
                <button className="secondary" onClick={() => setPopup("delete")}><Icon icon={faTrash} />Delete</button>
              </>
            )}
            {dirty && <span className="muted">Unsaved changes</span>}
            <button className="primary" onClick={save} disabled={!dirty}><Icon icon={faFloppyDisk} />Save</button>
          </div>
        </header>

        {error && <div className="error-text">{error}</div>}

        <div className="kv env-vars">
          <div className="kv-head">
            <span />
            <span>Variable</span>
            <span>Value</span>
            <span />
          </div>
          {rows.map((v) => (
            <div className="kv-row" key={v.id}>
              <input type="checkbox" checked={v.enabled} aria-label="Enabled" onChange={(e) => edit(v, { enabled: e.target.checked })} />
              <input placeholder="Variable" value={v.name} onChange={(e) => edit(v, { name: e.target.value })} />
              <input
                placeholder="Value"
                value={v.value}
                onChange={(e) => edit(v, { value: e.target.value })}
              />
              <button className="icon-btn" aria-label="Remove variable" onClick={() => touch(vars.filter((x) => x.id !== v.id))}>
                <Icon icon={faXmark} />
              </button>
            </div>
          ))}
        </div>
        <p className="muted env-note">
          Reference a variable as <code>{"{{name}}"}</code>. Values are saved as plain text in the workspace.
        </p>
      </div>

      {popup === "new" && (
        <NameDialog
          title="New environment"
          confirmLabel="Create"
          onClose={close}
          onSubmit={async (name) => {
            try {
              await envApi.create(name.trim());
              onChanged();
              setTarget({ scope: "environment", name: name.trim() });
              close();
              return null;
            } catch (e) {
              return errText(e);
            }
          }}
        />
      )}
      {popup === "rename" && (
        <NameDialog
          title="Rename environment"
          confirmLabel="Rename"
          initial={target.name}
          onClose={close}
          onSubmit={async (name) => {
            try {
              await envApi.rename(target.name, name.trim());
              onChanged();
              setTarget({ scope: "environment", name: name.trim() });
              close();
              return null;
            } catch (e) {
              return errText(e);
            }
          }}
        />
      )}
      {popup === "delete" && (
        <ConfirmDialog
          title="Delete environment"
          message={`Delete "${target.name}"? This removes its file from the workspace.`}
          confirmLabel="Delete"
          danger
          onClose={close}
          onConfirm={async () => {
            try {
              await envApi.remove(target.name);
              onChanged();
              setTarget(GLOBALS);
              close();
              return null;
            } catch (e) {
              return errText(e);
            }
          }}
        />
      )}
      {typeof popup === "object" && popup !== null && "exported" in popup && (
        <InfoDialog
          title="Environment exported"
          message={`Saved to ${popup.exported}. Values are plain text, so check them before sharing the file.`}
          onClose={close}
        />
      )}
      {typeof popup === "object" && popup !== null && "discardFor" in popup && (
        <ConfirmDialog
          title="Unsaved changes"
          message="Discard your unsaved changes?"
          confirmLabel="Discard"
          danger
          onClose={close}
          onConfirm={async () => {
            setTarget(popup.discardFor);
            close();
            return null;
          }}
        />
      )}
    </section>
  );
}
