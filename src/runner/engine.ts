import { invoke } from "@tauri-apps/api/core";
import { buildRequest } from "../buildRequest";
import { envApi, type VarScope } from "../environments";
import { folderScriptsApi, parentFolders } from "../folderScripts";
import { fetchOAuthToken, oauthProblem, tokenExpired } from "../oauth";
import { applyChanges } from "../scripting/applyChanges";
import type { LogEntry, TestResult, VarStore } from "../scripting/sandbox";
import { runScript } from "../scripting/runScript";
import { api, fromFile } from "../storage";
import type { Scripts, SendResponse } from "../types";
import { mergeVars, resolveDraft, unresolved, type VarMap } from "../variables";
import type { DataRow } from "./dataFile";

/** A request the runner will send, in run order. */
export interface RunItem {
  /** Unique per bucket row, so the same request can be added twice. */
  id: string;
  path: string;
  name: string;
}

export interface RunOptions {
  items: RunItem[];
  /** One iteration per row; null runs the items once. */
  rows: DataRow[] | null;
  delayMs: number;
  stopOnFailure: boolean;
  /** Active environment name, "" for none. */
  environment: string;
}

export type ItemStatus = "passed" | "failed" | "error";

export interface ItemResult {
  iteration: number;
  id: string;
  path: string;
  name: string;
  method: string;
  /** As written in the request, with {{placeholders}}. The report keeps this, so no variable value is exported. */
  url: string;
  /** The URL actually sent, variables filled in. Shown on screen only. */
  sentUrl: string | null;
  status: ItemStatus;
  /** Why the request did not complete or a script failed; null when all is well. */
  error: string | null;
  response: { status: number; statusText: string; timeMs: number; sizeBytes: number } | null;
  /** What was sent and received. Shown on screen only; never written to the report, as it can hold secrets. */
  sent: { headers: [string, string][]; body: string } | null;
  received: { headers: [string, string][]; body: string } | null;
  tests: TestResult[];
}

export interface ScriptOutput {
  source: string;
  logs: LogEntry[];
  error: string | null;
}

export interface RunHooks {
  onResult: (r: ItemResult) => void;
  /** Console output of a script, for the app console. */
  onScript?: (o: ScriptOutput) => void;
  /** Called between requests; true stops the run. */
  cancelled: () => boolean;
  /** Called after a variable store was changed on disk. */
  onVarsChanged?: () => void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs every item for every iteration. Resolves with whether the run was cut short. */
export async function runItems(opts: RunOptions, hooks: RunHooks): Promise<{ stopped: "cancelled" | "failure" | null }> {
  const iterations = opts.rows ? opts.rows.length : 1;
  const scriptCache = new Map<string, Scripts>();
  const folderScripts = async (f: string) => {
    let s = scriptCache.get(f);
    if (!s) scriptCache.set(f, (s = await folderScriptsApi.read(f)));
    return s;
  };
  const tokens = new Map<string, { accessToken: string; tokenType: string; expiresAt: number | null }>();

  for (let iteration = 0; iteration < iterations; iteration++) {
    const row = opts.rows?.[iteration];
    for (let i = 0; i < opts.items.length; i++) {
      if (hooks.cancelled()) return { stopped: "cancelled" };
      const result = await runOne(opts, opts.items[i], iteration + 1, row, hooks, folderScripts, tokens);
      hooks.onResult(result);
      if (result.status !== "passed" && opts.stopOnFailure) return { stopped: "failure" };
      const last = iteration === iterations - 1 && i === opts.items.length - 1;
      if (!last && opts.delayMs > 0) await sleep(opts.delayMs);
    }
  }
  return { stopped: null };
}

async function runOne(
  opts: RunOptions,
  item: RunItem,
  iteration: number,
  row: DataRow | undefined,
  hooks: RunHooks,
  folderScripts: (folder: string) => Promise<Scripts>,
  tokens: Map<string, { accessToken: string; tokenType: string; expiresAt: number | null }>,
): Promise<ItemResult> {
  const base: ItemResult = {
    iteration, id: item.id, path: item.path, name: item.name, method: "", url: "", sentUrl: null,
    status: "error", error: null, response: null, sent: null, received: null, tests: [],
  };
  const fail = (error: string): ItemResult => ({ ...base, status: "error", error });
  const collection = item.path.split("/")[0];
  const stores: Record<VarStore, [VarScope, string] | null> = {
    environment: opts.environment ? ["environment", opts.environment] : null,
    globals: ["global", ""],
    collectionVariables: ["collection", collection],
  };

  /** One script. Variable changes are saved right away so the next request sees them. */
  const exec = async (source: string, script: string, response?: SendResponse) => {
    if (!script.trim()) return { error: null as string | null, tests: [] as TestResult[] };
    const read = async (at: [VarScope, string] | null) => (at ? mergeVars(await envApi.read(...at)) : null);
    const out = await runScript({
      script,
      environment: await read(stores.environment),
      globals: (await read(stores.globals)) ?? {},
      collectionVariables: await read(stores.collectionVariables),
      iterationData: row,
      response,
    });
    hooks.onScript?.({ source, logs: out.logs, error: out.error });
    for (const name of Object.keys(stores) as VarStore[]) {
      const at = stores[name];
      if (!at || !Object.keys(out.changes[name] ?? {}).length) continue;
      await envApi.write(...at, applyChanges(await envApi.read(...at), out.changes[name]));
      hooks.onVarsChanged?.();
    }
    return { error: out.error, tests: out.tests };
  };

  try {
    const draft = fromFile(await api.readRequest(item.path));
    base.method = draft.method;
    base.url = draft.url;
    const chain = [
      ...(await Promise.all(parentFolders(item.path).map(async (f) => ({ name: f, scripts: await folderScripts(f) })))),
      { name: "", scripts: draft.scripts },
    ];
    const label = (name: string, kind: string) => `${name || item.name} · ${kind} (run ${iteration})`;

    for (const { name, scripts } of chain) {
      const { error } = await exec(label(name, "pre-request"), scripts.pre);
      if (error) return fail(`Pre-request script${name ? ` of "${name}"` : ""} failed, request not sent. ${error}`);
    }

    // Row values win over the environment, the environment over the collection, the collection over globals.
    const vars: VarMap = {
      ...mergeVars(await envApi.read("global", "")),
      ...mergeVars(await envApi.read("collection", collection)),
      ...(opts.environment ? mergeVars(await envApi.read("environment", opts.environment)) : {}),
      ...(row ?? {}),
    };
    const missing = unresolved(draft.url, vars);
    if (missing.length) {
      const hint = opts.environment ? "" : " No environment is selected.";
      return fail(`Variable not set: ${missing.map((n) => `{{${n}}}`).join(", ")}.${hint}`);
    }

    let d = draft;
    if (d.auth.type === "oauth2" && (!d.auth.accessToken || tokenExpired(d.auth))) {
      const a = resolveDraft(d, vars).auth;
      const problem = oauthProblem(a);
      if (problem) return fail(`OAuth 2.0: ${problem}`);
      const key = [a.grant, a.tokenUrl, a.clientId, a.scope, a.username].join("|");
      let token = tokens.get(key);
      if (!token || tokenExpired({ ...a, expiresAt: token.expiresAt })) {
        try {
          const { accessToken, tokenType, expiresAt } = await fetchOAuthToken(a);
          tokens.set(key, (token = { accessToken, tokenType, expiresAt }));
        } catch (e) {
          return fail(`OAuth 2.0 token request failed: ${errText(e)}`);
        }
      }
      d = { ...d, auth: { ...d.auth, ...token } };
    }

    const req = buildRequest(resolveDraft(d, vars));
    base.sentUrl = req.url;
    base.sent = {
      headers: req.headers.map((h) => [h.name, h.value]),
      body: describeBody(req.body),
    };
    let res: SendResponse;
    try {
      res = await invoke<SendResponse>("send_request", { req });
    } catch (e) {
      return fail(errText(e));
    }
    base.response = { status: res.status, statusText: res.status_text, timeMs: res.time_ms, sizeBytes: res.size_bytes };

    base.received = { headers: res.headers, body: res.body };

    // Every level's tests run, even after one of them fails.
    const tests: TestResult[] = [];
    const problems: string[] = [];
    for (const { name, scripts } of chain) {
      const out = await exec(label(name, "tests"), scripts.test, res);
      tests.push(...out.tests);
      if (out.error) problems.push(name ? `${name}: ${out.error}` : out.error);
    }
    const anyFailed = tests.some((t) => !t.passed);
    return {
      ...base,
      tests,
      error: problems.length ? problems.join("\n") : null,
      status: anyFailed ? "failed" : problems.length ? "error" : "passed",
    };
  } catch (e) {
    return fail(errText(e));
  }
}

interface BodyLike {
  type: string;
  text?: string;
  path?: string;
  fields?: { name: string; value: string; kind?: string; path?: string }[];
}

function describeBody(body: BodyLike | null): string {
  if (!body) return "";
  if (body.type === "raw") return body.text ?? "";
  if (body.type === "binary") return `[file] ${body.path ?? ""}`;
  return (body.fields ?? []).map((f) => `${f.name}: ${f.kind === "file" ? `[file] ${f.path}` : f.value}`).join("\n");
}

/** Totals for the header and the report. */
export function summarize(results: ItemResult[]) {
  const tests = results.flatMap((r) => r.tests);
  return {
    requests: results.length,
    requestsFailed: results.filter((r) => r.status !== "passed").length,
    tests: tests.length,
    testsPassed: tests.filter((t) => t.passed).length,
    testsFailed: tests.filter((t) => !t.passed).length,
    timeMs: results.reduce((n, r) => n + (r.response?.timeMs ?? 0), 0),
  };
}
