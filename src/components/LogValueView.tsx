import { faChevronDown, faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { useState } from "react";
import type { LogValue } from "../scripting/inspect";
import { Icon } from "./Icon";

type ObjectValue = Extract<LogValue, { k: "obj" }>;

/** One-line summary of an object, e.g. `{id: 1, title: "…"}`. */
function preview(value: ObjectValue): string {
  const short = (v: LogValue) => {
    if (v.k === "obj") return v.array ? v.v : "{…}";
    if (v.k === "str") return JSON.stringify(v.v.length > 40 ? `${v.v.slice(0, 40)}…` : v.v);
    return v.v;
  };
  const shown = value.e.slice(0, 5).map(([k, v]) => (value.array ? short(v) : `${k}: ${short(v)}`));
  if (value.e.length > shown.length || value.more) shown.push("…");
  return value.array ? `${value.v} [${shown.join(", ")}]` : `${value.v === "Object" ? "" : `${value.v} `}{${shown.join(", ")}}`;
}

interface Props {
  value: LogValue;
  /** Property name, when the value sits inside an object or array. */
  name?: string;
}

/** A logged value. Objects and arrays open on click; children are drawn only while open. */
export function LogValueView({ value, name }: Props) {
  const [open, setOpen] = useState(false);
  const label = name !== undefined && <span className="log-key">{name}: </span>;

  if (value.k !== "obj")
    return (
      <div className="log-leaf">
        {label}
        <span className={`log-${value.k}`}>
          {value.k === "str" && name !== undefined ? JSON.stringify(value.v) : value.v}
        </span>
      </div>
    );

  return (
    <div className="log-node">
      <button className="log-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon icon={open ? faChevronDown : faChevronRight} />
        <span>
          {label}
          {open ? value.v : preview(value)}
        </span>
      </button>
      {open && (
        <div className="log-children">
          {value.e.map(([k, v]) => (
            <LogValueView key={k} name={k} value={v} />
          ))}
          {value.more ? <div className="log-leaf muted">… {value.more} more not shown</div> : null}
        </div>
      )}
    </div>
  );
}
