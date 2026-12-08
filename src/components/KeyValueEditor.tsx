import { faXmark } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./Icon";
import type { KV } from "../types";

let nextId = 1;
export const newRow = (): KV => ({ id: nextId++, enabled: true, name: "", value: "" });

interface Props {
  rows: KV[];
  onChange: (rows: KV[]) => void;
}

export function KeyValueEditor({ rows, onChange }: Props) {
  const update = (id: number, patch: Partial<KV>) =>
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  // Always keep one empty trailing row, like Postman.
  const last = rows[rows.length - 1];
  const withSpare = last && (last.name || last.value) ? [...rows, newRow()] : rows;

  return (
    <div className="kv">
      <div className="kv-head">
        <span />
        <span>Key</span>
        <span>Value</span>
        <span />
      </div>
      {withSpare.map((r) => (
        <div className="kv-row" key={r.id}>
          <input
            type="checkbox"
            checked={r.enabled}
            aria-label="Enabled"
            onChange={(e) => update(r.id, { enabled: e.target.checked })}
          />
          <input
            placeholder="Key"
            value={r.name}
            onChange={(e) => {
              const patch = { name: e.target.value };
              if (withSpare !== rows && r === withSpare[withSpare.length - 1]) onChange([...rows, { ...r, ...patch }]);
              else update(r.id, patch);
            }}
          />
          <input
            placeholder="Value"
            value={r.value}
            onChange={(e) => {
              const patch = { value: e.target.value };
              if (withSpare !== rows && r === withSpare[withSpare.length - 1]) onChange([...rows, { ...r, ...patch }]);
              else update(r.id, patch);
            }}
          />
          <button
            className="icon-btn"
            aria-label="Remove row"
            onClick={() => onChange(rows.filter((x) => x.id !== r.id))}
          >
            <Icon icon={faXmark} />
          </button>
        </div>
      ))}
    </div>
  );
}
