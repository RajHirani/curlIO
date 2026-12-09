/** Runner data files: CSV or JSON, one iteration per row. Every value is a string. */

export type DataRow = Record<string, string>;

export interface DataSet {
  columns: string[];
  rows: DataRow[];
}

/** RFC 4180 style CSV: quoted fields, "" escapes, commas/newlines inside quotes, CRLF, BOM. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') (field += '"'), i++;
        else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") (row.push(field), (field = ""));
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      out.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (quoted) throw new Error("CSV has an unclosed quote");
  if (field !== "" || row.length) (row.push(field), out.push(row));
  // Blank lines (one empty cell) are not iterations.
  return out.filter((r) => !(r.length === 1 && r[0].trim() === ""));
}

const text = (v: unknown): string =>
  typeof v === "string" ? v : v !== null && typeof v === "object" ? JSON.stringify(v) : v === null || v === undefined ? "" : String(v);

/** Parses a data file. `name` decides the format by its extension. Throws a readable message. */
export function parseDataFile(name: string, content: string): DataSet {
  if (/\.json$/i.test(name)) {
    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      throw new Error("The file is not valid JSON");
    }
    if (!Array.isArray(data)) throw new Error("A JSON data file must be an array of objects, one per iteration");
    const columns: string[] = [];
    const rows = data.map((item, i) => {
      if (!item || typeof item !== "object" || Array.isArray(item))
        throw new Error(`Item ${i + 1} is not an object. A JSON data file must be an array of objects`);
      const row: DataRow = {};
      for (const [k, v] of Object.entries(item)) {
        row[k] = text(v);
        if (!columns.includes(k)) columns.push(k);
      }
      return row;
    });
    return { columns, rows };
  }
  const table = parseCsv(content);
  if (!table.length) throw new Error("The CSV file is empty");
  const columns = table[0].map((h) => h.trim());
  if (columns.some((c) => !c)) throw new Error("The first CSV row must name every column");
  if (new Set(columns).size !== columns.length) throw new Error("The CSV has two columns with the same name");
  const rows = table.slice(1).map((cells) => Object.fromEntries(columns.map((c, i) => [c, cells[i] ?? ""])));
  return { columns, rows };
}
