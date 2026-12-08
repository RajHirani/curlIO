import { invoke } from "@tauri-apps/api/core";

export type VarScope = "global" | "environment" | "collection";

export interface Variable {
  /** UI-only row id, never written to disk. */
  id: number;
  enabled: boolean;
  name: string;
  value: string;
}

export interface VarSet {
  variables: Variable[];
}

let nextId = 1;
export const newVariable = (): Variable => ({ id: nextId++, enabled: true, name: "", value: "" });

/** Disk JSON -> editor state. Tolerates missing or malformed fields. */
export function varSetFromFile(data: unknown): VarSet {
  const f = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const variables = Array.isArray(f.variables)
    ? f.variables.map((r: Partial<Variable>) => ({
        ...newVariable(),
        enabled: r.enabled !== false,
        name: String(r.name ?? ""),
        value: String(r.value ?? ""),
      }))
    : [];
  return { variables };
}

/** Editor state -> disk JSON. Empty rows are dropped. */
export const varSetToFile = (s: VarSet) => ({
  variables: s.variables
    .filter((v) => v.name)
    .map(({ enabled, name, value }) => ({ enabled, name, value })),
});

export const envApi = {
  list: () => invoke<string[]>("env_list"),
  read: async (scope: VarScope, name = "") => varSetFromFile(await invoke("env_read", { scope, name })),
  write: (scope: VarScope, name: string, set: VarSet) =>
    invoke<void>("env_write", { scope, name, data: varSetToFile(set) }),
  create: (name: string) => invoke<void>("env_create", { name }),
  rename: (name: string, newName: string) => invoke<void>("env_rename", { name, newName }),
  remove: (name: string) => invoke<void>("env_delete", { name }),
  getActive: () => invoke<string>("active_env_get"),
  setActive: (name: string) => invoke<void>("active_env_set", { name }),
};
