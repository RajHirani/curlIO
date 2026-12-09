import { faChevronRight, faMagnifyingGlass, faFolder, faXmark } from "@fortawesome/free-solid-svg-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { bucketItems, type BucketItem } from "../runner/bucket";
import type { TreeNode } from "../storage";
import { Shell } from "./Dialog";
import { Icon } from "./Icon";
import { MethodBadge } from "./Sidebar";

interface Props {
  tree: TreeNode[];
  /** Paths already in the bucket, marked in the list. */
  inBucket: Set<string>;
  onAdd: (items: BucketItem[]) => void;
  onClose: () => void;
}

const requestsUnder = (n: TreeNode): string[] => (n.kind === "request" ? [n.path] : n.children.flatMap(requestsUnder));

/** Keeps requests whose name or path matches, and whole folders whose name matches. */
function filterTree(nodes: TreeNode[], q: string): TreeNode[] {
  if (!q) return nodes;
  return nodes.flatMap((n) => {
    if (n.kind === "request") return n.name.toLowerCase().includes(q) || n.path.toLowerCase().includes(q) ? [n] : [];
    if (n.name.toLowerCase().includes(q)) return [n];
    const children = filterTree(n.children, q);
    return children.length ? [{ ...n, children }] : [];
  });
}

interface RowProps {
  node: TreeNode;
  depth: number;
  picked: Set<string>;
  inBucket: Set<string>;
  collapsed: Set<string>;
  searching: boolean;
  toggle: (paths: string[]) => void;
  fold: (path: string) => void;
}

function Row({ node, depth, picked, inBucket, collapsed, searching, toggle, fold }: RowProps) {
  const paths = requestsUnder(node);
  const count = paths.filter((p) => picked.has(p)).length;
  const all = paths.length > 0 && count === paths.length;
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = count > 0 && !all;
  }, [count, all]);

  if (node.kind === "request") {
    return (
      <label className={`pick-row${all ? " on" : ""}`} style={{ paddingLeft: 12 + depth * 20 + 22 }}>
        <input type="checkbox" checked={all} onChange={() => toggle(paths)} />
        <MethodBadge method={node.method ?? "GET"} />
        <span className="pick-name">{node.name}</span>
        {inBucket.has(node.path) && <span className="pick-tag">in runner</span>}
      </label>
    );
  }
  if (!paths.length) return null;
  const open = searching || !collapsed.has(node.path);
  return (
    <>
      <div className="pick-row pick-folder-row" style={{ paddingLeft: 12 + depth * 20 }}>
        <button type="button" className="pick-chev" aria-label={open ? "Collapse" : "Expand"} onClick={() => fold(node.path)} disabled={searching}>
          <Icon icon={faChevronRight} className={open ? "open" : ""} />
        </button>
        <input ref={box} type="checkbox" checked={all} onChange={() => toggle(paths)} aria-label={`Select all in ${node.name}`} />
        <Icon icon={faFolder} className="pick-folder-icon" />
        <span className="pick-name pick-folder">{node.name}</span>
        <span className="pick-count">
          {count ? `${count} / ` : ""}
          {paths.length}
        </span>
      </div>
      {open &&
        node.children.map((c) => (
          <Row key={c.path} node={c} depth={depth + 1} picked={picked} inBucket={inBucket} collapsed={collapsed} searching={searching} toggle={toggle} fold={fold} />
        ))}
    </>
  );
}

export function AddRequestsDialog({ tree, inBucket, onAdd, onClose }: Props) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => search.current?.focus(), []);

  const q = filter.trim().toLowerCase();
  const shown = useMemo(() => filterTree(tree, q), [tree, q]);
  const visible = useMemo(() => shown.flatMap(requestsUnder), [shown]);

  const toggle = (paths: string[]) =>
    setPicked((cur) => {
      const next = new Set(cur);
      const allOn = paths.every((p) => next.has(p));
      for (const p of paths) allOn ? next.delete(p) : next.add(p);
      return next;
    });
  const fold = (path: string) =>
    setCollapsed((cur) => {
      const next = new Set(cur);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const confirm = () => {
    // Keep sidebar order, whatever order the boxes were ticked in.
    onAdd(tree.flatMap(bucketItems).filter((i) => picked.has(i.path)));
    onClose();
  };

  const allVisible = visible.length > 0 && visible.every((p) => picked.has(p));

  return (
    <Shell
      wide
      className="add-dialog"
      title="Add requests to the runner"
      confirmLabel={picked.size ? `Add ${picked.size} request${picked.size === 1 ? "" : "s"}` : "Add"}
      disabled={!picked.size}
      error={null}
      busy={false}
      onConfirm={confirm}
      onClose={onClose}
    >
      <div className="pick-search">
        <Icon icon={faMagnifyingGlass} />
        <input
          ref={search}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          placeholder="Search collections, folders or requests"
          aria-label="Search requests"
        />
        {filter && (
          <button type="button" className="icon-btn" title="Clear search" onClick={() => setFilter("")}>
            <Icon icon={faXmark} />
          </button>
        )}
      </div>
      <div className="pick-toolbar">
        <button type="button" className="link-btn" onClick={() => toggle(visible)} disabled={!visible.length}>
          {allVisible ? "Deselect" : "Select"} {q ? "matches" : "all"} ({visible.length})
        </button>
        <span className="spacer" />
        <button type="button" className="link-btn" onClick={() => setPicked(new Set())} disabled={!picked.size}>
          Clear selection
        </button>
      </div>
      <div className="pick-list">
        {shown.length ? (
          shown.map((n) => (
            <Row key={n.path} node={n} depth={0} picked={picked} inBucket={inBucket} collapsed={collapsed} searching={!!q} toggle={toggle} fold={fold} />
          ))
        ) : (
          <div className="pick-empty">{q ? `No requests match "${filter}".` : "There are no requests yet."}</div>
        )}
      </div>
    </Shell>
  );
}
