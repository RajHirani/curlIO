import type { QuickJSHandle, QuickJSWASMModule } from "quickjs-emscripten-core";
import { EXPECT_SOURCE } from "./expect.ts";
import { INSPECT_SOURCE, type LogValue } from "./inspect.ts";

/**
 * Runs one user script in a fresh QuickJS VM with the `curlIO` API.
 *
 * The VM has no access to the app, the DOM, the network or the disk. No host
 * functions are exposed: data goes in as JSON and comes back as JSON.
 */

export interface ScriptResponse {
  status: number;
  status_text: string;
  headers: [string, string][];
  body: string;
  size_bytes: number;
  time_ms: number;
}

export interface ScriptInput {
  script: string;
  /** Variables of the active environment, or null when none is selected. */
  environment: Record<string, string> | null;
  globals?: Record<string, string>;
  /** Variables of the request's collection, or null when the request is not saved in one. */
  collectionVariables?: Record<string, string> | null;
  /** The current runner row; read-only for scripts. Absent outside the runner. */
  iterationData?: Record<string, string>;
  /** Only given to post-response scripts. */
  response?: ScriptResponse;
}

export type LogLevel = "log" | "info" | "warn" | "error";
export interface LogEntry {
  level: LogLevel;
  /** One per argument of the console call. */
  args: LogValue[];
}

export interface TestResult {
  name: string;
  passed: boolean;
  error: string | null;
}

export type VarStore = "environment" | "globals" | "collectionVariables";
/** Per store: a string sets the variable, null removes it. */
export type Changes = Record<VarStore, Record<string, string | null>>;

const noChanges = (): Changes => ({ environment: {}, globals: {}, collectionVariables: {} });

export interface ScriptResult {
  tests: TestResult[];
  /** Variable changes to save. */
  changes: Changes;
  logs: LogEntry[];
  error: string | null;
  /** The engine could not clean up (seen after runaway recursion): load a new one before the next run. */
  engineBroken?: boolean;
}

export interface Limits {
  timeoutMs: number;
  memoryBytes: number;
}

const DEFAULT_LIMITS: Limits = { timeoutMs: 5000, memoryBytes: 64 * 1024 * 1024 };

// Evaluated inside the VM before the user script. It returns a function that
// reports what the script did; only the host holds on to that function.
const PRELUDE = `(function (input, expect, inspector) {
  const { stringify, parse } = JSON;
  const MAX_LOGS = 500, MAX_LOG_CHARS = 10000;
  const logs = [];
  const changes = {};

  const format = (v) => {
    if (typeof v === "string") return v;
    if (v instanceof Error) return v.name + ": " + v.message;
    try {
      const s = stringify(v);
      return s === undefined ? String(v) : s;
    } catch {
      return String(v);
    }
  };
  const logger = (level) => (...args) => {
    // Captured now, so later changes to an object do not rewrite what was logged.
    if (logs.length < MAX_LOGS) logs.push({ level, args: args.map((a) => inspector()(a, 0)) });
  };
  globalThis.console = { log: logger("log"), info: logger("info"), warn: logger("warn"), error: logger("error") };

  /** One variable store; \`missing\` explains why it cannot be written to. */
  const store = (name, initial, missing) => {
    const vars = initial && Object.assign(Object.create(null), initial);
    const changed = (changes[name] = Object.create(null));
    const writable = () => {
      if (!vars) throw new Error(missing);
      return vars;
    };
    return Object.freeze({
      get: (key) => (vars ? vars[key] : undefined),
      has: (key) => !!vars && key in vars,
      set: (key, value) => {
        const k = String(key).trim();
        if (!k) throw new Error("Variable name is empty");
        const text = value !== null && typeof value === "object" ? stringify(value) : String(value);
        writable()[k] = text;
        changed[k] = text;
      },
      unset: (key) => {
        const k = String(key).trim();
        delete writable()[k];
        changed[k] = null;
      },
    });
  };
  const environment = store("environment", input.environment, "No environment is selected");
  const globals = store("globals", input.globals || {}, "");
  const collectionVariables = store(
    "collectionVariables",
    input.collectionVariables,
    "Save the request in a collection to use collection variables",
  );

  const data = Object.assign(Object.create(null), input.iterationData || {});
  const iterationData = Object.freeze({
    get: (key) => data[key],
    has: (key) => key in data,
  });

  const tests = [];
  const test = (name, fn) => {
    const result = { name: String(name).slice(0, 500), passed: false, error: "The test did not finish" };
    if (tests.length >= MAX_LOGS) return;
    tests.push(result);
    const pass = () => { result.passed = true; result.error = null; };
    const fail = (e) => { result.error = format(e).slice(0, MAX_LOG_CHARS); };
    try {
      if (typeof fn !== "function") throw new Error("curlIO.test needs a function");
      const out = fn();
      if (out && typeof out.then === "function") out.then(pass, fail);
      else pass();
    } catch (e) {
      fail(e);
    }
  };

  const r = input.response;
  const response = r && {
    code: r.status,
    status: r.status_text,
    responseTime: r.time_ms,
    responseSize: r.size_bytes,
    headers: Object.freeze({
      get: (name) => {
        const want = String(name).toLowerCase();
        const found = r.headers.filter((h) => h[0].toLowerCase() === want);
        return found.length ? found.map((h) => h[1]).join(", ") : undefined;
      },
      has: (name) => r.headers.some((h) => h[0].toLowerCase() === String(name).toLowerCase()),
    }),
    text: () => r.body,
    json: () => parse(r.body),
  };
  // Not enumerable, so logging the response does not list the assertion helper.
  if (response) Object.freeze(Object.defineProperty(response, "to", { get: () => expect(response).to }));

  globalThis.curlIO = Object.freeze({ environment, globals, collectionVariables, iterationData, response, test, expect });

  return () => stringify({ changes, logs, tests });
})`;

/** Turns a thrown value from the VM into a readable line. */
function describe(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as { name?: unknown; message?: unknown; stack?: unknown };
    if (e.message === "interrupted") return "Script timed out";
    const line = typeof e.stack === "string" ? /script\.js:(\d+)/.exec(e.stack)?.[1] : undefined;
    return `${e.name ?? "Error"}: ${e.message ?? ""}${line ? ` (line ${line})` : ""}`;
  }
  return String(err);
}

export function runInSandbox(
  quickjs: QuickJSWASMModule,
  { script, environment, globals, collectionVariables, iterationData, response }: ScriptInput,
  limits: Limits = DEFAULT_LIMITS,
): ScriptResult {
  const runtime = quickjs.newRuntime();
  runtime.setMemoryLimit(limits.memoryBytes);
  runtime.setMaxStackSize(512 * 1024);
  const vm = runtime.newContext();
  const handles: QuickJSHandle[] = [];
  const keep = (h: QuickJSHandle) => (handles.push(h), h);
  let result: ScriptResult = { changes: noChanges(), logs: [], tests: [], error: null };

  try {
    const prelude = keep(vm.unwrapResult(vm.evalCode(PRELUDE, "prelude.js")));
    const parse = keep(vm.unwrapResult(vm.evalCode("JSON.parse")));
    const json = keep(vm.newString(JSON.stringify({ environment, globals, collectionVariables, iterationData: iterationData ?? {}, response: response ?? null })));
    const input = keep(vm.unwrapResult(vm.callFunction(parse, vm.undefined, json)));
    const expect = keep(vm.unwrapResult(vm.evalCode(EXPECT_SOURCE, "expect.js")));
    const inspector = keep(vm.unwrapResult(vm.evalCode(INSPECT_SOURCE, "inspect.js")));
    const collect = keep(vm.unwrapResult(vm.callFunction(prelude, vm.undefined, input, expect, inspector)));

    const deadline = Date.now() + limits.timeoutMs;
    runtime.setInterruptHandler(() => Date.now() > deadline);

    let error: string | null = null;
    const run = vm.evalCode(script, "script.js");
    if (run.error) {
      error = describe(vm.dump(keep(run.error)));
    } else {
      keep(run.value);
      // Let promise callbacks run.
      const jobs = runtime.executePendingJobs();
      if (jobs.error) error = describe(vm.dump(keep(jobs.error)));
    }

    // A fresh time slice, so output is still readable after a timeout.
    const collectBy = Date.now() + 1000;
    runtime.setInterruptHandler(() => Date.now() > collectBy);
    const out = keep(vm.unwrapResult(vm.callFunction(collect, vm.undefined)));
    result = { ...(JSON.parse(vm.getString(out)) as Omit<ScriptResult, "error">), error };
  } catch (e) {
    // The VM itself failed (e.g. out of memory): nothing the script produced can be trusted.
    result.error = describe(e);
  } finally {
    // Disposal can throw after a script exhausts the stack or memory; the result still stands.
    try {
      for (const h of handles.reverse()) if (h.alive) h.dispose();
      vm.dispose();
      runtime.dispose();
    } catch (e) {
      result.engineBroken = true;
      console.warn("Script sandbox cleanup failed", e);
    }
  }
  return result;
}
