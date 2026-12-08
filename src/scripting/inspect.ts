/** A logged value, as data the console panel can draw as an expandable tree. */
export type LogValue =
  | { k: "str" | "num" | "nil" | "other"; v: string }
  | { k: "obj"; v: string; array?: boolean; e: [string, LogValue][]; more?: number };

/**
 * Source of the sandbox's value inspector (it runs inside the VM, not in the app).
 * Getters are never called, so logging a value cannot run code or throw.
 */
export const INSPECT_SOURCE = `(function () {
  const MAX_ENTRIES = 200, MAX_DEPTH = 8, MAX_STRING = 10000, MAX_NODES = 5000;

  return function inspector() {
    let nodes = 0;
    const seen = new Set();

    const visit = (value, depth) => {
      nodes++;
      const type = typeof value;
      if (type === "string") return { k: "str", v: value.slice(0, MAX_STRING) };
      if (type === "number" || type === "boolean") return { k: "num", v: String(value) };
      if (type === "bigint") return { k: "num", v: String(value) + "n" };
      if (value === null || type === "undefined") return { k: "nil", v: String(value) };
      if (type === "symbol") return { k: "other", v: String(value) };
      try {
        if (type === "function") return { k: "other", v: "ƒ " + (value.name || "anonymous") + "()" };
        if (value instanceof Error) return { k: "other", v: value.name + ": " + value.message };
        if (value instanceof Date) return { k: "other", v: String(value.getTime() === value.getTime() ? value.toISOString() : value) };
        if (value instanceof RegExp) return { k: "other", v: String(value) };

        const array = Array.isArray(value);
        let label = array ? "Array(" + value.length + ")" : "Object";
        let pairs;
        if (value instanceof Map) {
          label = "Map(" + value.size + ")";
          pairs = Array.from(value, ([k, v]) => [String(k), { value: v }]);
        } else if (value instanceof Set) {
          label = "Set(" + value.size + ")";
          pairs = Array.from(value, (v, i) => [String(i), { value: v }]);
        } else {
          pairs = Object.keys(value).map((k) => [k, Object.getOwnPropertyDescriptor(value, k)]);
        }

        if (seen.has(value)) return { k: "other", v: "[Circular]" };
        if (depth >= MAX_DEPTH) return { k: "other", v: label + " (too deep)" };
        seen.add(value);
        const entries = [];
        for (const [key, desc] of pairs) {
          if (entries.length >= MAX_ENTRIES || nodes >= MAX_NODES) break;
          entries.push([key, "value" in desc ? visit(desc.value, depth + 1) : { k: "other", v: "[Getter]" }]);
        }
        seen.delete(value);
        const out = { k: "obj", v: label, e: entries };
        if (array) out.array = true;
        if (pairs.length > entries.length) out.more = pairs.length - entries.length;
        return out;
      } catch {
        return { k: "other", v: "[Unreadable]" };
      }
    };
    return visit;
  };
})()`;
