import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { envApi, varSetToFile } from "./environments";
import { folderScriptsApi } from "./folderScripts";
import { api, sanitizeName, type TreeNode } from "./storage";

/** Marker and version of the single-file Curlio collection format. Bump `version` on breaking changes. */
export const COLLECTION_FORMAT = "curlio-collection";
export const COLLECTION_VERSION = 1;

/**
 * Curlio environment file:
 * { "format": "curlio-environment", "version": 1, "name": "...", "variables": [{ "enabled", "name", "value" }] }
 */
export const ENVIRONMENT_FORMAT = "curlio-environment";
export const ENVIRONMENT_VERSION = 1;

/**
 * Exports the saved version of an environment as one JSON file, asking where to save it.
 * Returns the saved path, or null when the user cancelled. Values are plain text, as stored.
 */
export async function exportEnvironmentFile(name: string): Promise<string | null> {
  const target = await save({
    title: "Export environment",
    defaultPath: `${sanitizeName(name) || "environment"}.curlio-env.json`,
    filters: [{ name: "Curlio environment", extensions: ["json"] }],
  });
  if (!target) return null;
  const file = {
    format: ENVIRONMENT_FORMAT,
    version: ENVIRONMENT_VERSION,
    name,
    variables: varSetToFile(await envApi.read("environment", name)).variables,
  };
  await invoke("write_export_file", { path: target, contents: JSON.stringify(file, null, 2) });
  return target;
}

/**
 * Curlio collection file:
 * {
 *   "format": "curlio-collection", "version": 1, "name": "...",
 *   "variables": [{ "enabled", "name", "value" }],
 *   "scripts": { "pre", "test" },   (optional, also on folder items)
 *   "items": [
 *     { "type": "folder", "name": "...", "items": [ ... ] },
 *     { "type": "request", "name": "...", "request": <the request file exactly as saved on disk> }
 *   ]
 * }
 */
/** `{ scripts }` for a folder that has any, else nothing. */
async function folderScripts(path: string) {
  const scripts = await folderScriptsApi.read(path);
  return scripts.pre || scripts.test ? { scripts } : {};
}

async function convert(nodes: TreeNode[]): Promise<unknown[]> {
  const items: unknown[] = [];
  for (const n of nodes) {
    if (n.kind === "folder") items.push({ type: "folder", name: n.name, ...(await folderScripts(n.path)), items: await convert(n.children) });
    else items.push({ type: "request", name: n.name, request: await api.readRequest(n.path) });
  }
  return items;
}

/**
 * Exports a collection (or any folder) as one Curlio JSON file, asking where to save it.
 * Returns the saved path, or null when the user cancelled. Request files on disk never hold
 * secret values, so none are exported; collection variables are included as written.
 */
export async function exportCollectionFile(node: TreeNode): Promise<string | null> {
  const target = await save({
    title: "Export collection",
    defaultPath: `${sanitizeName(node.name) || "collection"}.curlio.json`,
    filters: [{ name: "Curlio collection", extensions: ["json"] }],
  });
  if (!target) return null;

  const isCollection = !node.path.includes("/");
  const variables = isCollection ? varSetToFile(await envApi.read("collection", node.name)).variables : [];
  const file = {
    format: COLLECTION_FORMAT,
    version: COLLECTION_VERSION,
    name: node.name,
    variables,
    ...(await folderScripts(node.path)),
    items: await convert(node.children),
  };
  await invoke("write_export_file", { path: target, contents: JSON.stringify(file, null, 2) });
  return target;
}
