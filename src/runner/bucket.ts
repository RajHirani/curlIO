import type { TreeNode } from "../storage";

/** One row of the runner bucket. Only display info is kept; the request is read fresh when the run starts. */
export interface BucketItem {
  id: string;
  path: string;
  name: string;
  method: string;
  collection: string;
}

let counter = 0;
const newId = () => `b${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Requests under a node, in tree order, as new bucket rows (a folder is expanded now, not kept live). */
export function bucketItems(node: TreeNode): BucketItem[] {
  if (node.kind === "request") {
    return [{ id: newId(), path: node.path, name: node.name, method: node.method ?? "", collection: node.path.split("/")[0] }];
  }
  return node.children.flatMap(bucketItems);
}

export function requestPaths(nodes: TreeNode[], into = new Set<string>()): Set<string> {
  for (const n of nodes) {
    if (n.kind === "request") into.add(n.path);
    else requestPaths(n.children, into);
  }
  return into;
}

/** Short label for the report. */
export function describeBucket(items: BucketItem[]): string {
  const collections = new Set(items.map((i) => i.collection)).size;
  return `${items.length} request${items.length === 1 ? "" : "s"} from ${collections} collection${collections === 1 ? "" : "s"}`;
}
