import { summarize, type ItemResult } from "./engine";

/** What a shown run was started with. */
export interface RunInfo {
  /** Short description of what ran, e.g. "3 requests from 2 collections". */
  target: string;
  /** Paths of the requests in run order. */
  requests: string[];
  environment: string;
  iterations: number;
  at: number;
}

export interface ReportOptions {
  dataFile: string | null;
  delayMs: number;
  stopOnFailure: boolean;
}

/**
 * The run report. Used by the Report tab and the exported file, so both show the same thing.
 * It holds no request or response data and keeps URLs as written ({{placeholders}}), so no secret is exported.
 */
export function buildReport(ran: RunInfo, results: ItemResult[], opts: ReportOptions) {
  return {
    format: "curlio-run-report",
    version: 1,
    target: ran.target,
    requests: ran.requests,
    environment: ran.environment || null,
    startedAt: new Date(ran.at).toISOString(),
    iterations: ran.iterations,
    dataFile: opts.dataFile,
    delayMs: opts.delayMs,
    stopOnFailure: opts.stopOnFailure,
    summary: summarize(results),
    results: results.map((r) => ({
      iteration: r.iteration,
      request: r.path,
      method: r.method,
      url: r.url,
      status: r.status,
      responseStatus: r.response?.status ?? null,
      timeMs: r.response?.timeMs ?? null,
      sizeBytes: r.response?.sizeBytes ?? null,
      error: r.error,
      tests: r.tests,
    })),
  };
}

export type RunReport = ReturnType<typeof buildReport>;

export interface IterationRow {
  iteration: number;
  requests: number;
  requestsFailed: number;
  testsPassed: number;
  testsFailed: number;
  timeMs: number;
}

export function byIteration(results: ItemResult[]): IterationRow[] {
  const groups = new Map<number, ItemResult[]>();
  for (const r of results) groups.set(r.iteration, [...(groups.get(r.iteration) ?? []), r]);
  return [...groups].map(([iteration, rows]) => {
    const s = summarize(rows);
    return {
      iteration,
      requests: s.requests,
      requestsFailed: s.requestsFailed,
      testsPassed: s.testsPassed,
      testsFailed: s.testsFailed,
      timeMs: s.timeMs,
    };
  });
}

export interface Failure {
  iteration: number;
  name: string;
  /** Request key, as used for the Results tab rows. */
  key: string;
  messages: string[];
}

export function failures(results: ItemResult[]): Failure[] {
  return results
    .map((r) => ({
      iteration: r.iteration,
      name: r.name,
      key: `${r.iteration}:${r.id}`,
      messages: [
        ...(r.error ? [r.error] : []),
        ...r.tests.filter((t) => !t.passed).map((t) => (t.error ? `${t.name}: ${t.error}` : t.name)),
      ],
    }))
    .filter((f) => f.messages.length);
}

/** CSS class for a status code chip: s-2xx, s-3xx, s-4xx (orange), s-5xx (red). */
export const statusClass = (s: number) => (s >= 500 ? "s-5xx" : s >= 400 ? "s-4xx" : s >= 300 ? "s-3xx" : "s-2xx");
