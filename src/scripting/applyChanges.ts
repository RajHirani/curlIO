import { newVariable, type VarSet } from "../environments";

/** Applies a script's environment changes to a variable set. A null value removes the variable. */
export function applyChanges(set: VarSet, changes: Record<string, string | null>): VarSet {
  let variables = [...set.variables];
  for (const [name, value] of Object.entries(changes)) {
    const same = (v: VarSet["variables"][number]) => v.name.trim() === name;
    if (value === null) {
      variables = variables.filter((v) => !same(v));
      continue;
    }
    // Update the row that supplies the value now (the last enabled one), else any row with the name.
    const target = [...variables].reverse().find((v) => same(v) && v.enabled) ?? variables.find(same);
    if (target) variables = variables.map((v) => (v === target ? { ...v, value, enabled: true } : v));
    else variables.push({ ...newVariable(), name, value });
  }
  return { variables };
}
