import type { ExtractedLineItem } from "@/lib/types";
import { buildRows, type Row } from "../ocr/clean";
import type { OcrPageData } from "../ocr/types";

/**
 * Coordinate-based line-item table extraction.
 *
 * Reuses the same word→row reconstruction as the text cleaner, then locates
 * the table header row (Qty/Unit Price/Amount/Description...) and assigns
 * each later row's words to columns by their x-center. Falls back to a
 * numeric-position heuristic when no header is found.
 */

const HEADER_TOKENS =
  /qty|quant|unit|price|rate|amount|total|desc|item|particulars|goods|service|product|code/i;
const NUMERIC_RE = /^[\d,]+(?:\.\d{1,4})?$/;

type ColumnKind = "quantity" | "unitPrice" | "amount" | "description" | "other";

interface Column {
  start: number;
  end: number;
  header: string;
  kind: ColumnKind;
}

function isHeaderRow(row: Row): boolean {
  if (row.words.length < 2) return false;
  const tokens = row.words.map((w) => w.text.toLowerCase()).filter((t) => t.length <= 14);
  const hits = tokens.filter((t) => HEADER_TOKENS.test(t)).length;
  return hits >= 2;
}

function isTotalRow(row: Row): boolean {
  const text = row.text.toLowerCase();
  if (!/(total|subtotal|grand total|balance|amount due|amount payable|amount paid)/.test(text)) {
    return false;
  }
  return row.words.some((w) => /[\d,]/.test(w.text));
}

function columnKind(header: string): ColumnKind {
  const h = header.toLowerCase();
  if (/qty|quant/.test(h)) return "quantity";
  if (/unit|price|rate/.test(h)) return "unitPrice";
  if (/amount|total|amt|ext/.test(h)) return "amount";
  if (/desc|item|particulars|goods|service|product|material|name|code|ref/.test(h)) {
    return "description";
  }
  return "other";
}

function buildColumns(headerRow: Row): Column[] {
  const cols: { center: number; label: string }[] = [];
  for (const w of headerRow.words) {
    const center = w.left + w.width / 2;
    const found = cols.find((c) => Math.abs(c.center - center) < 45);
    if (found) {
      found.label = `${found.label} ${w.text}`.trim();
    } else {
      cols.push({ center, label: w.text });
    }
  }
  cols.sort((a, b) => a.center - b.center);
  if (cols.length === 0) return [];

  const boundaries: number[] = [];
  for (let i = 0; i <= cols.length; i++) {
    if (i === 0) boundaries.push(0);
    else if (i === cols.length) boundaries.push(Number.MAX_SAFE_INTEGER);
    else boundaries.push((cols[i - 1].center + cols[i].center) / 2);
  }
  return cols.map((c, i) => ({
    start: boundaries[i],
    end: boundaries[i + 1],
    header: c.label,
    kind: columnKind(c.label),
  }));
}

function parseNumber(s?: string): number | null {
  if (!s) return null;
  const cleaned = s.replace(/,/g, "").replace(/[^\d.]/g, "");
  if (!cleaned) return null;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

function rowConfidence(row: Row): number {
  if (row.words.length === 0) return 0;
  const sum = row.words.reduce((a, w) => a + (w.confidence >= 0 ? w.confidence : 60), 0);
  return sum / row.words.length;
}
function rowToItem(row: Row, columns: Column[]): ExtractedLineItem | null {
  const cells: Partial<Record<ColumnKind, string>> = {};
  for (const col of columns) {
    const parts: string[] = [];
    for (const w of row.words) {
      const center = w.left + w.width / 2;
      if (center >= col.start && center <= col.end) parts.push(w.text);
    }
    if (parts.length > 0) cells[col.kind] = parts.join(" ");
  }

  const description = (cells.description ?? "").trim();
  const quantity = parseNumber(cells.quantity);
  const unitPrice = parseNumber(cells.unitPrice);
  const amount = parseNumber(cells.amount);

  if (!description && quantity === null && unitPrice === null && amount === null) {
    return null;
  }
  // A pure-description row that is suspiciously long is probably prose.
  if (description && description.length > 80 && quantity === null) {
    return null;
  }
  return {
    index: 0, // renumbered by the caller
    description,
    quantity,
    unitPrice,
    amount,
    confidence: rowConfidence(row),
  };
}

function fallbackExtract(rows: Row[]): ExtractedLineItem[] {
  const items: ExtractedLineItem[] = [];
  for (const row of rows) {
    if (isTotalRow(row)) break;
    const numericTokens = row.words.filter((w) => NUMERIC_RE.test(w.text));
    if (numericTokens.length === 0) continue;
    const values = numericTokens
      .map((w) => parseNumber(w.text))
      .filter((n): n is number => n !== null);
    const description = row.words
      .filter((w) => !NUMERIC_RE.test(w.text))
      .map((w) => w.text)
      .join(" ")
      .trim();

    let quantity: number | null = null;
    let unitPrice: number | null = null;
    let amount: number | null = null;
    if (values.length === 1) amount = values[0];
    else if (values.length === 2) [unitPrice, amount] = values;
    else {
      amount = values[values.length - 1];
      unitPrice = values[values.length - 2];
      quantity = values[values.length - 3];
    }
    items.push({
      index: 0,
      description,
      quantity,
      unitPrice,
      amount,
      confidence: rowConfidence(row),
    });
  }
  return items;
}

export interface TableExtraction {
  items: ExtractedLineItem[];
  headerFound: boolean;
}

export function extractTable(pages: OcrPageData[]): TableExtraction {
  const items: ExtractedLineItem[] = [];
  let headerFound = false;

  for (const page of pages) {
    const rows = buildRows(page);
    const headerIdx = rows.findIndex((r) => isHeaderRow(r));
    if (headerIdx < 0) {
      items.push(...fallbackExtract(rows));
      continue;
    }
    headerFound = true;
    const columns = buildColumns(rows[headerIdx]);
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const row = rows[i];
      if (isTotalRow(row)) break;
      if (row.words.length === 0) continue;
      const item = rowToItem(row, columns);
      if (item) items.push(item);
    }
  }

  items.forEach((item, i) => {
    item.index = i + 1;
  });

  return { items, headerFound };
}