import { faFolderPlus, faPlus } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./Icon";
import logo from "../../docs/logo.svg";
import type { HistoryEntry } from "../storage";
import { MethodBadge } from "./Sidebar";

interface Props {
  recent: HistoryEntry[];
  onNewRequest: () => void;
  onNewCollection: () => void;
  onOpenHistory: (entry: HistoryEntry) => void;
}

const SHORTCUTS: [string, string][] = [
  ["Ctrl N", "New request"],
  ["Ctrl S", "Save request"],
  ["Ctrl W", "Close tab"],
  ["Ctrl Enter", "Send"],
];

/** Shown in the main area when every request tab has been closed. */
export function EmptyState({ recent, onNewRequest, onNewCollection, onOpenHistory }: Props) {
  return (
    <div className="welcome">
      <div className="welcome-art" aria-hidden="true">
        <svg viewBox="0 0 320 160" className="welcome-svg">
          {/* request -> response, drawn with theme tokens so it follows light/dark */}
          <rect x="8" y="52" width="92" height="56" rx="8" className="art-card" />
          <rect x="20" y="66" width="30" height="10" rx="3" className="art-chip" />
          <rect x="20" y="84" width="68" height="6" rx="3" className="art-line" />
          <rect x="220" y="52" width="92" height="56" rx="8" className="art-card" />
          <rect x="232" y="66" width="22" height="10" rx="3" className="art-ok" />
          <rect x="232" y="84" width="68" height="6" rx="3" className="art-line" />
          <path d="M104 72 H150 M104 88 H150" className="art-flow" />
          <path d="M216 72 H170 M216 88 H170" className="art-flow art-flow-back" />
        </svg>
        <img className="welcome-logo" src={logo} width={96} height={96} alt="" />
      </div>
      <h1>Ready when you are</h1>
      <p className="muted">No tabs open. Start a request or pick one from the sidebar.</p>
      <div className="welcome-actions">
        <button className="primary" onClick={onNewRequest}>
          <Icon icon={faPlus} />
          New request
        </button>
        <button className="secondary" onClick={onNewCollection}>
          <Icon icon={faFolderPlus} />
          New collection
        </button>
      </div>

      {recent.length > 0 && (
        <section className="welcome-recent" aria-label="Recent requests">
          <h2>Recent</h2>
          {recent.map((h) => (
            <button key={h.id} className="welcome-row" onClick={() => onOpenHistory(h)} title={h.url}>
              <MethodBadge method={h.method} />
              <span className="tree-name">{h.url}</span>
              <span className="muted small">{h.status ?? "ERR"}</span>
            </button>
          ))}
        </section>
      )}

      <dl className="welcome-keys">
        {SHORTCUTS.map(([k, label]) => (
          <div key={k}>
            <dt>
              <kbd>{k}</kbd>
            </dt>
            <dd className="muted">{label}</dd>
          </div>
        ))}
      </dl>
      <p className="muted small">Offline · no login · no telemetry</p>
    </div>
  );
}
