/** JSON helpers that tolerate `{{variable}}` placeholders and never rewrite values. */

const PLACEHOLDER = /\{\{[^{}\n]*\}\}/g;

/** Swaps each placeholder for a same-length valid value, so error positions stay correct. */
export const maskPlaceholders = (text: string): string => text.replace(PLACEHOLDER, (m) => "0".padEnd(m.length));

export function isJson(text: string): boolean {
  try {
    JSON.parse(maskPlaceholders(text));
    return true;
  } catch {
    return false;
  }
}

/**
 * Re-indents valid JSON by changing whitespace only, so large numbers, escapes and
 * placeholders come out exactly as written. Invalid JSON is returned unchanged.
 */
export function formatJson(text: string): string {
  if (!isJson(text)) return text;
  const tokens = text.match(/"(?:\\.|[^"\\])*"|\{\{[^{}\n]*\}\}|[{}[\]:,]|[^\s{}[\]:,"]+/g) ?? [];
  let out = "";
  let depth = 0;
  const line = () => "\n" + "  ".repeat(depth);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "{" || t === "[") {
      const close = t === "{" ? "}" : "]";
      if (tokens[i + 1] === close) {
        out += t + close;
        i++;
      } else {
        depth++;
        out += t + line();
      }
    } else if (t === "}" || t === "]") {
      depth--;
      out += line() + t;
    } else if (t === ",") out += t + line();
    else if (t === ":") out += ": ";
    else out += t;
  }
  return out;
}
