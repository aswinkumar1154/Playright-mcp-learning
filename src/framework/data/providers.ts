import { readFile } from "node:fs/promises";
import path from "node:path";
import { PROJECT_ROOT } from "../../config/index.js";
import { safeJoin } from "../../specification/safety.js";

export const DATA_DIR = path.join(PROJECT_ROOT, "tests", "data");
const MAX_ROWS = 50;

type Row = Record<string, string | number | boolean>;

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): Row[] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ""));
  if (nonEmpty.length < 2) return [];
  const header = nonEmpty[0].map((h) => h.trim());
  if (header.some((h) => !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(h))) throw new Error("CSV header names must be identifiers");
  return nonEmpty.slice(1).map((cells) => Object.fromEntries(header.map((h, i) => [h, coerce(cells[i] ?? "")])));
}

function coerce(v: string): string | number | boolean {
  const t = v.trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t === "true" || t === "false") return t === "true";
  return v;
}

/** Loads parameter rows from tests/data. File names are validated; traversal is impossible. */
export async function loadDataProvider(kind: "json" | "csv", file: string): Promise<Row[]> {
  if (!file.endsWith(`.${kind}`)) throw new Error(`Data file '${file}' does not match provider kind '${kind}'`);
  const full = safeJoin(DATA_DIR, file);
  const text = await readFile(full, "utf8");
  let rows: Row[];
  if (kind === "csv") rows = parseCsv(text);
  else {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed) || parsed.some((r) => !r || typeof r !== "object" || Array.isArray(r))) {
      throw new Error("JSON data providers must contain an array of objects");
    }
    rows = parsed as Row[];
  }
  if (rows.length === 0) throw new Error(`Data provider '${file}' has no rows`);
  return rows.slice(0, MAX_ROWS);
}
