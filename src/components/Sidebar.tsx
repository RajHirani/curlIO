import { faChevronRight, faClockRotateLeft, faDownload, faFolder, faFolderOpen, faFolderPlus, faLayerGroup, faPen, faPlus, faTrash, faXmark } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./Icon";
import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { HistoryEntry, TreeNode } from "../storage";

export function MethodBadge({ method }: { method: string }) {
  return <span className={`method m-${method.toLowerCase()}`}>{method === "DELETE" ? "DEL" : method}</span>;
}

interface Actions {
  onOpen: (path: string) => void;
  onNewRequest: (folderPath: string) => void;
  onNewFolder: (parentPath: string) => void;
  onRename: (node: TreeNode) => void;
  onDelete: (node: TreeNode) => void;
  onExport: (node: TreeNode) => void;
}

function filterTree(nodes: TreeNode[], q: string): TreeNode[] {
  if (!q) return nodes;
  return nodes.flatMap((n) => {
    if (n.kind === "request") return n.name.toLowerCase().includes(q) ? [n] : [];
    const children = filterTree(n.children, q);
    return children.length || n.name.toLowerCase().includes(q) ? [{ ...n, children }] : [];
  });
}

function IconButton({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      className="icon-btn small-btn"
      title={title}
      aria-label={title}
      onClick={(e: MouseEvent) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {children}
    </button>
  );
}

function Node({
  node,
  depth,
  activePath,
  forceOpen,
  actions,
}: {
  node: TreeNode;
  depth: number;
  activePath: string | null;
  forceOpen: boolean;
  actions: Actions;
}) {
  const [open, setOpen] = useState(true);
  const pad = { paddingLeft: 8 + depth * 16 };
  const press = (fn: () => void) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fn();
    }
  };

  if (node.kind === "request") {
    const open = () => actions.onOpen(node.path);
    return (
      <div
        className={`tree-row${node.path === activePath ? " active" : ""}`}
        style={pad}
        role="button"
        tabIndex={0}
        onClick={open}
        onKeyDown={press(open)}
      >
        <MethodBadge method={node.method ?? "GET"} />
        <span className="tree-name">{node.name}</span>
        <span className="row-actions">
          <IconButton title="Rename" onClick={() => actions.onRename(node)}><Icon icon={faPen} /></IconButton>
          <IconButton title="Delete" onClick={() => actions.onDelete(node)}><Icon icon={faTrash} /></IconButton>
        </span>
      </div>
    );
  }

  const isOpen = open || forceOpen;
  const toggle = () => setOpen(!open);
  return (
    <>
      <div className="tree-row folder" style={pad} role="button" tabIndex={0} onClick={toggle} onKeyDown={press(toggle)}>
        <Icon icon={faChevronRight} className={`chev${isOpen ? " open" : ""}`} />
        <Icon icon={isOpen ? faFolderOpen : faFolder} className="folder-icon" />
        <span className="tree-name">{node.name}</span>
        <span className="row-actions">
          <IconButton title="New request" onClick={() => actions.onNewRequest(node.path)}><Icon icon={faPlus} /></IconButton>
          <IconButton title="New folder" onClick={() => actions.onNewFolder(node.path)}><Icon icon={faFolderPlus} /></IconButton>
          <IconButton title="Export collection to a JSON file" onClick={() => actions.onExport(node)}><Icon icon={faDownload} /></IconButton>
          <IconButton title="Rename" onClick={() => actions.onRename(node)}><Icon icon={faPen} /></IconButton>
          <IconButton title="Delete" onClick={() => actions.onDelete(node)}><Icon icon={faTrash} /></IconButton>
        </span>
      </div>
      {isOpen &&
        node.children.map((c) => (
          <Node key={c.path} node={c} depth={depth + 1} activePath={activePath} forceOpen={forceOpen} actions={actions} />
        ))}
    </>
  );
}

function ago(at: number): string {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(at).toLocaleDateString();
}

const statusClass = (s: number | null) => (s === null ? "s-err" : `s-${Math.floor(s / 100)}xx`);

interface HistoryActions {
  onOpenHistory: (entry: HistoryEntry) => void;
  onDeleteHistory: (id: number) => void;
  onClearHistory: () => void;
}

interface Props extends Actions, HistoryActions {
  history: HistoryEntry[];
  tree: TreeNode[];
  activePath: string | null;
  workspace: string;
  onNewCollection: () => void;
}

export function Sidebar({
  tree,
  history,
  activePath,
  workspace,
  onNewCollection,
  onOpenHistory,
  onDeleteHistory,
  onClearHistory,
  ...actions
}: Props) {
  const [view, setView] = useState<"collections" | "history">("collections");
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const nodes = filterTree(tree, q);

  return (
    <aside className="sidebar">
      <div className="sidebar-tabs">
        {(["collections", "history"] as const).map((v) => (
          <button key={v} className={v === view ? "active" : ""} onClick={() => setView(v)}>
            <Icon icon={v === "history" ? faClockRotateLeft : faLayerGroup} />
            {v}
          </button>
        ))}
      </div>
      {view === "collections" ? (
        <>
          <div className="sidebar-tools">
            <input
              className="search"
              placeholder="Filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <button className="icon-btn" title="New collection" aria-label="New collection" onClick={onNewCollection}>
              <Icon icon={faPlus} />
            </button>
          </div>
          <div className="tree">
            {nodes.map((n) => (
              <Node key={n.path} node={n} depth={0} activePath={activePath} forceOpen={q !== ""} actions={actions} />
            ))}
            {tree.length === 0 && (
              <div className="empty">
                <strong>No collections yet</strong>
                <span>Create one with the plus button, or save a request.</span>
              </div>
            )}
            {tree.length > 0 && nodes.length === 0 && <div className="empty">No matches</div>}
          </div>
          <div className="sidebar-foot muted small" title={workspace}>
            {workspace}
          </div>
        </>
      ) : (
        <>
          <div className="sidebar-tools">
            <span className="muted small grow">{history.length} recent</span>
            <button className="secondary small-text" onClick={onClearHistory} disabled={history.length === 0}>
              <Icon icon={faTrash} />
              Clear
            </button>
          </div>
          <div className="tree">
            {history.map((h) => (
              <div
                key={h.id}
                className="tree-row history"
                role="button"
                tabIndex={0}
                title={h.url}
                onClick={() => onOpenHistory(h)}
                onKeyDown={(e) => e.key === "Enter" && onOpenHistory(h)}
              >
                <MethodBadge method={h.method} />
                <span className="tree-name">{h.url}</span>
                <span className={`status-dot ${statusClass(h.status)}`}>{h.status ?? "ERR"}</span>
                <span className="muted small hist-time">{ago(h.at)}</span>
                <span className="row-actions">
                  <IconButton title="Remove from history" onClick={() => onDeleteHistory(h.id)}><Icon icon={faXmark} /></IconButton>
                </span>
              </div>
            ))}
            {history.length === 0 && (
              <div className="empty">
                <strong>No history yet</strong>
                <span>Requests you send show up here.</span>
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
