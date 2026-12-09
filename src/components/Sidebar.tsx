import { faChevronRight, faClockRotateLeft, faCode, faDownload, faEllipsis, faFolder, faFolderOpen, faFolderPlus, faLayerGroup, faPen, faPlay, faPlus, faTrash, faXmark } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./Icon";
import { useCallback, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ContextMenu, type MenuItem } from "./ContextMenu";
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
  onScripts: (node: TreeNode) => void;
  onAddToRunner: (node: TreeNode) => void;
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

/** A tree row's menu, opened by right-click or its "more" button. */
function useRowMenu(items: MenuItem[]) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  return {
    open: !!at,
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      // The keyboard menu key gives no pointer position: use the row instead.
      const box = e.currentTarget.getBoundingClientRect();
      setAt(e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: box.left + 24, y: box.bottom });
    },
    button: (
      <span className="row-actions">
        <button
          className="icon-btn small-btn"
          title="More actions"
          aria-label="More actions"
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation();
            const box = e.currentTarget.getBoundingClientRect();
            setAt({ x: box.left, y: box.bottom + 2 });
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Icon icon={faEllipsis} />
        </button>
      </span>
    ),
    menu: at && <ContextMenu x={at.x} y={at.y} items={items} onClose={close} />,
  };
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
  const rename = { label: "Rename", icon: faPen, onSelect: () => actions.onRename(node) };
  const remove = { label: "Delete", icon: faTrash, onSelect: () => actions.onDelete(node), danger: true };
  const menu = useRowMenu(
    node.kind === "request"
      ? [{ label: "Add to runner", icon: faPlay, onSelect: () => actions.onAddToRunner(node) }, rename, remove]
      : [
          { label: "New request", icon: faPlus, onSelect: () => actions.onNewRequest(node.path) },
          { label: "New folder", icon: faFolderPlus, onSelect: () => actions.onNewFolder(node.path) },
          { label: "Add to runner", icon: faPlay, onSelect: () => actions.onAddToRunner(node) },
          { label: "Scripts", icon: faCode, onSelect: () => actions.onScripts(node) },
          { label: "Export", icon: faDownload, onSelect: () => actions.onExport(node) },
          rename,
          remove,
        ],
  );
  const press = (fn: () => void) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fn();
    }
  };

  if (node.kind === "request") {
    const open = () => actions.onOpen(node.path);
    return (
      <>
        <div
          className={`tree-row${node.path === activePath ? " active" : ""}${menu.open ? " menu-open" : ""}`}
          style={pad}
          role="button"
          tabIndex={0}
          onClick={open}
          onKeyDown={press(open)}
          onContextMenu={menu.onContextMenu}
        >
          <MethodBadge method={node.method ?? "GET"} />
          <span className="tree-name">{node.name}</span>
          {menu.button}
        </div>
        {menu.menu}
      </>
    );
  }

  const isOpen = open || forceOpen;
  const toggle = () => setOpen(!open);
  return (
    <>
      <div
        className={`tree-row folder${menu.open ? " menu-open" : ""}`}
        style={pad}
        role="button"
        tabIndex={0}
        onClick={toggle}
        onKeyDown={press(toggle)}
        onContextMenu={menu.onContextMenu}
      >
        <Icon icon={faChevronRight} className={`chev${isOpen ? " open" : ""}`} />
        <Icon icon={isOpen ? faFolderOpen : faFolder} className="folder-icon" />
        <span className="tree-name">{node.name}</span>
        {menu.button}
      </div>
      {menu.menu}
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
