import type { OcrPageData } from "../ocr/types";

/**
 * Shared parsing helpers for the field extractors. All functions operate on
 * the cleaned line-level text plus word-level OCR data (for confidence).
 */

export interface ExtractedSource {
  value: string;
  source: string;
  confidence: number;
}

/** Splits text into trimmed, non-empty lines. */
export function cleanLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export function normalizeValue(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Builds a map of normalized line text → average word confidence. */
export function lineConfidenceMap(pages: OcrPageData[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const page of pages) {
    const perLine = new Map<string, number[]>();
    for (const word of page.words) {
      if (word.confidence < 0) continue;
      const key = `${word.block}-${word.paragraph}-${word.line}`;
      const list = perLine.get(key) ?? [];
      list.push(word.confidence);
      perLine.set(key, list);
    }
    for (const [key, confs] of perLine.entries()) {
      const text = page.words
        .filter((w) => `${w.block}-${w.paragraph}-${w.line}` === key)
        .sort((a, b) => a.left - b.left)
        .map((w) => w.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      if (!text) continue;
      const avg = confs.reduce((a, b) => a + b, 0) / confs.length;
      map.set(text, avg);
    }
  }
  return map;
}

/** Estimate confidence for an extracted value based on its source line. */
export function estimateConfidence(
  sourceLine: string,
  confidenceMap: Map<string, number>
): number {
  const key = sourceLine.replace(/\s+/g, " ").trim().toLowerCase();
  const known = confidenceMap.get(key);
  if (known !== undefined) return known;
  const words = key.split(/\s+/);
  let total = 0;
  let count = 0;
  for (const w of words) {
    const entry = confidenceMap.get(w);
    if (entry !== undefined) {
      total += entry;
      count += 1;
    }
  }
  if (count > 0) return total / count;
  return 65; // default when we could not bind to OCR words
}

/**
 * Finds a value after a recognizable label. e.g. line "Invoice No: INV-099"
 * with labels /invoice\s*(no|num|#)/i and pattern /([A-Z]{2,4}-?\d{4,8})/.
 */
export function matchByLabel(
  lines: string[],
  label: RegExp,
  valuePattern: RegExp
): ExtractedSource | null {
  for (const line of lines) {
    const labelMatch = line.match(label);
    if (!labelMatch) continue;
    const after = line.slice((labelMatch.index ?? 0) + labelMatch[0].length);
    const rest = after.replace(/^[\s:.#\-_|]+/, "").trim();
    if (!rest) continue;
    const valueMatch = rest.match(valuePattern);
    if (valueMatch) {
      return {
        value: normalizeValue(valueMatch[1] ?? valueMatch[0]),
        source: line,
        confidence: 0, // filled by caller via estimateConfidence
      };
    }
  }
  return null;
}

/**
 * Number on a line that starts with a label, e.g. "Quantity Accepted 1274" or
 * "Agreed Unit Price UGX 37.34". Anchored at the line start so "Quantity" does
 * not also match "Quantity Received". Returns the plain number as text.
 */
export function numberByLabel(lines: string[], label: RegExp): ExtractedSource | null {
  const re = new RegExp(
    `^\\s*(?:${label.source})\\s*[:.\\-|]?\\s*(?:UGX|USD|US\\$|KES|RWF|TZS|EUR|GBP|\\$)?\\s*(-?\\d[\\d,]*(?:\\.\\d+)?)\\b`,
    "i"
  );
  // Two-column layouts often OCR as the label on one line and the value on the next.
  const alone = new RegExp(`^\s*(?:${label.source})\s*[:.\-|]?\s*$`, "i");
  const bare = /^\s*(?:UGX|USD|US\$|KES|RWF|TZS|EUR|GBP|\$)?\s*(-?\d[\d,]*(?:\.\d+)?)\s*$/i;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (m) return { value: m[1].replace(/,/g, ""), source: lines[i], confidence: 0 };
    if (alone.test(lines[i])) {
      const next = lines[i + 1]?.match(bare);
      if (next) return { value: next[1].replace(/,/g, ""), source: `${lines[i]} ${lines[i + 1]}`, confidence: 0 };
    }
  }
  return null;
}

/** Text on a line that starts with a label, e.g. "Order Status Cancelled". */
export function textByLabel(lines: string[], label: RegExp, maxLength = 60): ExtractedSource | null {
  const re = new RegExp(`^\\s*(?:${label.source})\\s*[:.\\-|]?\\s+(.+?)\\s*$`, "i");
  const alone = new RegExp(`^\s*(?:${label.source})\s*[:.\-|]?\s*$`, "i");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (m && m[1].length <= maxLength) return { value: m[1], source: lines[i], confidence: 0 };
    const next = lines[i + 1]?.trim();
    if (alone.test(lines[i]) && next && next.length <= maxLength) return { value: next, source: `${lines[i]} ${next}`, confidence: 0 };
  }
  return null;
}

/** Finds the first line containing a label and returns the remainder. */
export function valueAfterLabel(
  lines: string[],
  label: RegExp,
  opts: { minLength?: number; maxLength?: number } = {}
): ExtractedSource | null {
  const { minLength = 2, maxLength = 80 } = opts;
  for (const line of lines) {
    const labelMatch = line.match(label);
    if (!labelMatch) continue;
    const after = line.slice((labelMatch.index ?? 0) + labelMatch[0].length);
    const rest = after.replace(/^[\s:.#\-_|]+/, "").trim();
    if (!rest || rest.length < minLength || rest.length > maxLength) continue;
    if (/^\d+(\.\d+)?%?$/.test(rest)) continue; // stray numbers
    return { value: rest, source: line, confidence: 0 };
  }
  return null;
}
export interface MoneyCandidate {
  value: number;
  raw: string;
  currency: string | null;
  source: string;
}

const CURRENCY_RE =
  /(?:UGX|USD|US\$|KES|RWF|TZS|EUR|GBP|SAR|ZAR|\$|€|£)\s?/i;

const MONEY_RE =
  /(?:UGX|USD|US\$|KES|RWF|TZS|EUR|GBP|SAR|ZAR|\$|€|£)\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,4})?|\d{1,12}(?:\.\d{1,4})?)/gi;

/** Find amounts with optional currency. Returns numbers (commas stripped). */
export function findMoneyCandidates(lines: string[]): MoneyCandidate[] {
  const out: MoneyCandidate[] = [];
  for (const line of lines) {
    const matches = line.matchAll(MONEY_RE);
    for (const m of matches) {
      const raw = m[1].replace(/,/g, "");
      const value = parseFloat(raw);
      if (!Number.isFinite(value) || value <= 0) continue;
      const currencyMatch = m[0].match(CURRENCY_RE);
      out.push({
        value,
        raw: m[0],
        currency: currencyMatch ? currencyMatch[0].trim().toUpperCase() : null,
        source: line,
      });
    }
  }
  return out;
}
const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const MONTH_NAME = MONTHS.join("|");
const MONTH_SHORT = MONTHS.map((m) => m.slice(0, 3)).join("|");

function monthNumber(tok: string): number | null {
  const low = tok.toLowerCase().replace(/\.$/, "").trim();
  const idx = MONTHS.findIndex((m) => m.startsWith(low.slice(0, 3)));
  if (idx >= 0) return idx + 1;
  const n = parseInt(low, 10);
  return Number.isFinite(n) && n >= 1 && n <= 12 ? n : null;
}

interface DatePattern {
  re: RegExp;
  parse: (m: RegExpMatchArray) => [string, string, string] | null; // [y, mo, d]
}

const DATE_PATTERNS: DatePattern[] = [
  // YYYY-MM-DD / YYYY/MM/DD
  {
    re: /(\d{4})[-/](\d{1,2})[-/](\d{1,2})/,
    parse: (m) => [m[1], m[2], m[3]],
  },
  // DD-MM-YYYY / D-M-YY
  {
    re: /(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})/,
    parse: (m) => {
      const a = parseInt(m[1], 10);
      const b = parseInt(m[2], 10);
      let day = a;
      let month = b;
      if (b > 12) {
        day = b;
        month = a;
      }
      return [m[3], String(month), String(day)];
    },
  },
  // Month DD, YYYY
  {
    re: new RegExp(
      `(${MONTH_SHORT}|${MONTH_NAME})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`,
      "i"
    ),
    parse: (m) => {
      const mo = monthNumber(m[1]);
      return mo ? [m[3], String(mo), m[2]] : null;
    },
  },
  // DD Month YYYY
  {
    re: new RegExp(
      `(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_SHORT}|${MONTH_NAME})\\.?,?\\s+(\\d{4})`,
      "i"
    ),
    parse: (m) => {
      const mo = monthNumber(m[2]);
      return mo ? [m[3], String(mo), m[1]] : null;
    },
  },
];

function buildIsoDate(
  yearVal: string,
  monthVal: string,
  dayVal: string
): string | null {
  let year = parseInt(yearVal, 10);
  const month = parseInt(monthVal, 10);
  const day = parseInt(dayVal, 10);
  if (year < 100) year += 2000;
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    year < 1990 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseDateString(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  for (const { re, parse } of DATE_PATTERNS) {
    const m = s.match(re);
    if (!m) continue;
    const parts = parse(m);
    if (!parts) continue;
    const iso = buildIsoDate(parts[0], parts[1], parts[2]);
    if (iso) return iso;
  }
  return null;
}

export function findDates(text: string): string[] {
  const dates: string[] = [];
  for (const { re, parse } of DATE_PATTERNS) {
    const matches = text.matchAll(re);
    for (const m of matches) {
      const parts = parse(m);
      if (!parts) continue;
      const iso = buildIsoDate(parts[0], parts[1], parts[2]);
      if (iso && !dates.includes(iso)) dates.push(iso);
    }
  }
  return dates;
}

/** Matches the first date found on any line. */
export function findDateOnLine(lines: string[]): ExtractedSource | null {
  for (const line of lines) {
    const parsed = parseDateString(line);
    if (parsed) {
      return { value: parsed, source: line, confidence: 0 };
    }
  }
  return null;
}

/** Matches a date that appears after a label (e.g. "Due Date: ..."). */
export function findDateByLabel(
  lines: string[],
  label: RegExp
): ExtractedSource | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const labelMatch = line.match(label);
    if (!labelMatch) continue;
    const after = line.slice((labelMatch.index ?? 0) + labelMatch[0].length);
    const parsed = parseDateString(after);
    if (parsed) {
      return { value: parsed, source: line, confidence: 0 };
    }
    // Label alone on its line: the value may be on the next one.
    if (!after.replace(/[\s:.\-|]+/g, "") && lines[i + 1]) {
      const nextParsed = parseDateString(lines[i + 1]);
      if (nextParsed) return { value: nextParsed, source: `${line} ${lines[i + 1]}`, confidence: 0 };
    }
  }
  return null;
}
const DOC_PREFIXES = ["REQ", "QUO", "PO", "GRN", "INV", "CON"] as const;

/**
 * Finds reference numbers for each document prefix. Returns a record of
 * prefix -> matching normalized ids (e.g. "INV-002481").
 */
export function findDocumentIds(lines: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const pattern = new RegExp(
    `\\b(${DOC_PREFIXES.join("|")})\\s*[-:.#]?\\s*(\\d{4,8})\\b`,
    "gi"
  );
  for (const line of lines) {
    const matches = line.matchAll(pattern);
    for (const m of matches) {
      const prefix = m[1].toUpperCase();
      const id = `${prefix}-${m[2]}`;
      const list = out[prefix] ?? [];
      if (!list.includes(id)) list.push(id);
      out[prefix] = list;
    }
  }
  return out;
}

const SUPPLIER_LABELS =
  /supplier|vendor|seller|supplied\s*by|sold\s*by|bill\s*to|billed\s*to|from\s*[:.]|issued\s*by|prepared\s*by|m\/s\.?\s/i;

/** Best-effort supplier/vendor name extraction. */
export function findSupplier(
  lines: string[],
  confidenceMap: Map<string, number>
): ExtractedSource | null {
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const labelMatch = line.match(SUPPLIER_LABELS);
    if (!labelMatch) continue;
    let rest = line.slice((labelMatch.index ?? 0) + labelMatch[0].length);
    rest = rest.replace(/^[\s:.#\-_|]+/, "").trim();
    // "Supplier" alone on its line: the name is on the next one.
    if (!rest && /^\s*\S+(\s+\S+)?\s*[:.]?\s*$/.test(line)) {
      rest = (lines[i + 1] ?? "").trim();
      if (rest && !SUPPLIER_LABELS.test(rest)) line = `${line} ${rest}`;
      else rest = "";
    }
    if (!rest) continue;
    // Good supplier values are mostly words, 2..60 chars, not mostly digits.
    if (rest.length < 2 || rest.length > 60) continue;
    const digits = (rest.match(/\d/g) || []).length;
    if (digits / rest.length > 0.5) continue;
    if (/^(ltd|limited|co|company|inc|corp)$/i.test(rest)) continue;
    // Headings such as "SUPPLIER INVOICE" are not a supplier name.
    if (/^(invoice|quotation|quote|order|purchase\s*order|contract|delivery\s*note|statement|details?|information)\b/i.test(rest)) continue;
    return {
      value: rest,
      source: line,
      confidence: estimateConfidence(line, confidenceMap),
    };
  }
  // Fallback: a plausible company-name shaped line near the top.
  for (let i = 0; i < Math.min(6, lines.length); i++) {
    const line = lines[i];
    if (!line || /^-+\s*page\s*\d+/i.test(line)) continue;
    const digits = (line.match(/\d/g) || []).length;
    if (line.length >= 4 && line.length <= 60 && digits / line.length < 0.3) {
      const words = line.split(/\s+/);
      if (
        words.length >= 2 &&
        words.every((w) => /^[A-Za-z0-9&.,'-]+$/.test(w))
      ) {
        return {
          value: line,
          source: line,
          confidence: estimateConfidence(line, confidenceMap),
        };
      }
    }
  }
  return null;
}