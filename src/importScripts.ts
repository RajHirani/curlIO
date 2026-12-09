import { javascriptLanguage } from "@codemirror/lang-javascript";
import type { Scripts } from "./types";

/** What `curlIO` offers (see scripting/sandbox.ts). `null` means any member is fine. */
const SUPPORTED: Record<string, string[] | null> = {
  environment: ["get", "has", "set", "unset"],
  globals: ["get", "has", "set", "unset"],
  collectionVariables: ["get", "has", "set", "unset"],
  response: ["code", "status", "responseTime", "responseSize", "headers", "text", "json", "to"],
  test: [],
  expect: null,
};

/** Globals of Postman's older script style, or ones the sandbox does not have. */
const OLD_GLOBALS = ["postman", "tests", "responseBody", "responseCode", "responseHeaders", "require"];

/**
 * Renames the `pm` object to `curlIO`. Only real references change: text in
 * strings and comments is left alone. `unsupported` lists what will not work.
 */
export function convertScript(source: string): { code: string; unsupported: string[] } {
  const found: { from: number; to: number }[] = [];
  const unsupported = new Set<string>();
  javascriptLanguage.parser.parse(source).iterate({
    enter: (node) => {
      if (node.name !== "VariableName") return;
      const name = source.slice(node.from, node.to);
      if (name === "pm") found.push({ from: node.from, to: node.to }); // `node` is reused
      else if (OLD_GLOBALS.includes(name)) unsupported.add(name);
    },
  });

  let code = "";
  let last = 0;
  for (const { from, to } of found) {
    // Check the members used on this reference: pm.<first>.<second>
    const [, first, second] = /^\s*\??\.\s*(\w+)(?:\s*\??\.\s*(\w+))?/.exec(source.slice(to)) ?? [];
    if (first) {
      if (!(first in SUPPORTED)) unsupported.add(`pm.${first}`);
      else if (second && SUPPORTED[first] && !SUPPORTED[first].includes(second)) unsupported.add(`pm.${first}.${second}`);
    }
    code += source.slice(last, from) + "curlIO";
    last = to;
  }
  return { code: code + source.slice(last), unsupported: [...unsupported] };
}

type PostmanEvent = { listen?: unknown; disabled?: unknown; script?: { exec?: unknown } };

/** The source of a Postman item's events of one kind, or "" when there is none. */
function source(events: unknown, listen: "prerequest" | "test"): string {
  return (Array.isArray(events) ? (events as PostmanEvent[]) : [])
    .filter((e) => e?.listen === listen && !e.disabled)
    .map((e) => {
      const exec = e.script?.exec;
      return Array.isArray(exec) ? exec.join("\n") : typeof exec === "string" ? exec : "";
    })
    .filter((s) => s.trim())
    .join("\n");
}

/** Postman `event` list -> Curlio request scripts. */
export function postmanScripts(events: unknown): { scripts: Scripts; unsupported: string[] } {
  const pre = convertScript(source(events, "prerequest"));
  const test = convertScript(source(events, "test"));
  return {
    scripts: { pre: pre.code, test: test.code },
    unsupported: [...pre.unsupported, ...test.unsupported],
  };
}
