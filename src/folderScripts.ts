import { invoke } from "@tauri-apps/api/core";
import type { Scripts } from "./types";

/** Scripts of a collection or folder, stored in its `.scripts.json`. */
export function scriptsFrom(data: unknown): Scripts {
  const f = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const text = (s: unknown) => (typeof s === "string" ? s : "");
  return { pre: text(f.pre), test: text(f.test) };
}

export const folderScriptsApi = {
  read: async (folder: string) => scriptsFrom(await invoke("folder_scripts_read", { path: folder })),
  write: (folder: string, { pre, test }: Scripts) =>
    invoke<void>("folder_scripts_write", { path: folder, data: { pre, test } }),
};

/** The collection and folders a saved request sits in, outermost first. */
export function parentFolders(requestPath: string): string[] {
  const parts = requestPath.split("/").slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}
