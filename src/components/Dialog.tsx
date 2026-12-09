import { useEffect, useRef, useState, type ReactNode } from "react";

export interface ShellProps {
  wide?: boolean;
  /** Extra class on the dialog box. */
  className?: string;
  /** Hides the Cancel button (for messages that only need OK). */
  hideCancel?: boolean;
  title: string;
  confirmLabel: string;
  danger?: boolean;
  disabled?: boolean;
  error: string | null;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function Shell({ wide, className, hideCancel, title, confirmLabel, danger, disabled, error, busy, onConfirm, onClose, children }: ShellProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <form
        className={`dialog${wide ? " wide" : ""}${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm();
        }}
      >
        <h2>{title}</h2>
        {children}
        {error && <div className="error-text">{error}</div>}
        <div className="dialog-actions">
          {!hideCancel && (
            <button type="button" className="secondary" onClick={onClose}>
              Cancel
            </button>
          )}
          <button type="submit" className={danger ? "danger" : "primary"} disabled={busy || disabled}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

interface NameProps {
  title: string;
  confirmLabel: string;
  initial?: string;
  label?: string;
  /** When given, shows a destination folder picker. */
  folders?: { path: string; label: string }[];
  /** Resolve to an error message to keep the dialog open, or null on success. */
  onSubmit: (name: string, folder: string) => Promise<string | null>;
  onClose: () => void;
}

export function NameDialog({ title, confirmLabel, initial = "", label = "Name", folders, onSubmit, onClose }: NameProps) {
  const [name, setName] = useState(initial);
  const [folder, setFolder] = useState(folders?.[0]?.path ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const submit = async () => {
    setBusy(true);
    const err = await onSubmit(name, folder);
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <Shell
      title={title}
      confirmLabel={confirmLabel}
      error={error}
      busy={busy}
      disabled={!name.trim() || (folders !== undefined && !folder)}
      onConfirm={submit}
      onClose={onClose}
    >
      {folders && (
        <label className="field">
          Save in
          <select value={folder} onChange={(e) => setFolder(e.target.value)}>
            {folders.map((f) => (
              <option key={f.path} value={f.path}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        {label}
        <input
          ref={input}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
        />
      </label>
    </Shell>
  );
}

/** A message with a single OK button. */
export function InfoDialog({ title, message, onClose }: { title: string; message: string; onClose: () => void }) {
  return (
    <Shell title={title} confirmLabel="OK" hideCancel error={null} busy={false} onConfirm={onClose} onClose={onClose}>
      <p className="muted" style={{ whiteSpace: "pre-line" }}>{message}</p>
    </Shell>
  );
}

interface ConfirmProps {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<string | null>;
  onClose: () => void;
}

export function ConfirmDialog({ title, message, confirmLabel, danger, onConfirm, onClose }: ConfirmProps) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Shell
      title={title}
      confirmLabel={confirmLabel}
      danger={danger}
      error={error}
      busy={busy}
      onConfirm={async () => {
        setBusy(true);
        const err = await onConfirm();
        setBusy(false);
        if (err) setError(err);
      }}
      onClose={onClose}
    >
      <p className="muted" style={{ whiteSpace: "pre-line" }}>{message}</p>
    </Shell>
  );
}
