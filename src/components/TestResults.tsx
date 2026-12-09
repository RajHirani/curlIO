import type { TestResult } from "../scripting/sandbox";

export function TestResults({ tests }: { tests: TestResult[] }) {
  if (!tests.length)
    return (
      <div className="empty">
        <strong>No test results</strong>
        <span>Add curlIO.test(...) in the Tests tab, then press Send.</span>
      </div>
    );
  return (
    <ul className="test-list">
      {tests.map((t, i) => (
        <li key={i}>
          <span className={`test-badge${t.passed ? "" : " fail"}`}>{t.passed ? "PASS" : "FAIL"}</span>
          <span>{t.name}</span>
          {t.error && <span className="test-error">{t.error}</span>}
        </li>
      ))}
    </ul>
  );
}
