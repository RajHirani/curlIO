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

export interface ScriptResult {
  tests: TestResult[];
  /** Changes to apply to the environment: a string sets the variable, null removes it. */
  changes: Record<string, string | null>;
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
  const changes = Object.create(null);
  const env = input.environment && Object.assign(Object.create(null), input.environment);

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

  const needEnv = () => {
    if (!env) throw new Error("No environment is selected");
    return env;
  };
  const environment = {
    get: (name) => (env ? env[name] : undefined),
    has: (name) => !!env && name in env,
    set: (name, value) => {
      const key = String(name).trim();
      if (!key) throw new Error("Variable name is empty");
      const text = value !== null && typeof value === "object" ? stringify(value) : String(value);
      needEnv()[key] = text;
      changes[key] = text;
    },
    unset: (name) => {
      const key = String(name).trim();
      delete needEnv()[key];
      changes[key] = null;
    },
  };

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

  globalThis.curlIO = Object.freeze({ environment: Object.freeze(environment), response, test, expect });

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
  { script, environment, response }: ScriptInput,
  limits: Limits = DEFAULT_LIMITS,
): ScriptResult {
  const runtime = quickjs.newRuntime();
  runtime.setMemoryLimit(limits.memoryBytes);
  runtime.setMaxStackSize(512 * 1024);
  const vm = runtime.newContext();
  const handles: QuickJSHandle[] = [];
  const keep = (h: QuickJSHandle) => (handles.push(h), h);
  let result: ScriptResult = { changes: {}, logs: [], tests: [], error: null };

  try {
    const prelude = keep(vm.unwrapResult(vm.evalCode(PRELUDE, "prelude.js")));
    const parse = keep(vm.unwrapResult(vm.evalCode("JSON.parse")));
    const json = keep(vm.newString(JSON.stringify({ environment, response: response ?? null })));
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
