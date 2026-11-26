import type { CleanSegment } from "@/lib/types";
import type { OcrFullResult, OcrPageData, OcrWord } from "./types";

/**
 * Cleans raw tesseract output into readable, searchable text.
 *
 * The strategy is coordinate-based: instead of trusting the raw string, we
 * rebuild lines from word-level boxes from tesseract's TSV output. We then:
 *
 *   1. drop/flag low-confidence words,
 *   2. remove layout junk (separators, page numbers, barcode noise),
 *   3. dedupe running headers/footers repeated across pages,
 *   4. normalize unicode + whitespace,
 *   5. emit both a plain text version and confidence-annotated segments.
 */

export interface CleanResult {
  cleanText: string;
  cleanSegments: CleanSegment[];
  warnings: string[];
  /** Number of words flagged as low confidence (kept but highlighted). */
  lowConfidenceCount: number;
}

/** Words with confidence below this are dropped entirely. */
const DROP_BELOW = 20;
/** Words with confidence below this are flagged for the UI. */
const FLAG_BELOW = 45;

export interface Row {
  page: number;
  words: OcrWord[];
  text: string;
  yCenter: number;
  pageHeight: number;
  left: number;
  right: number;
  low: boolean;
}

const TEXT_FRACTION_LOWER = 0.72; // fraction of line that should be alphanumeric

function normalizeUnicode(s: string): string {
  return s
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2015]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/\u00B7/g, "·")
    .replace(/\u2212/g, "-")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/\uFFFD/g, "");
}

function isSeparatorLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  // Pure punctuation / line-drawing characters.
  if (/^[\s\-_|=·*•#~.,;:'"()\[\]{}<>/\\]+$/.test(trimmed)) return true;
  // Long runs of a single repeated non-alphanumeric character.
  if (/([^\w\s])\1{6,}/.test(trimmed)) return true;
  return false;
}

function isPageNumber(text: string): boolean {
  const trimmed = text.trim();
  if (/^\d{1,3}$/.test(trimmed)) return true; // "42"
  if (/^(page|pg|p)\s*\.?\s*\d{1,3}((\s|,|\sof\s)\d{1,4})?$/i.test(trimmed))
    return true; // "Page 3", "Page 3 of 12"
  if (/^\d{1,3}(\s|\/)\d{1,3}$/.test(trimmed)) return true; // "3 / 12"
  return false;
}

function looksLikeGarbage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  // Ratio of alphanumeric characters in the line.
  const alnum = (trimmed.match(/[A-Za-z0-9]/g) || []).length;
  if (alnum / trimmed.length < TEXT_FRACTION_LOWER) return true;
  // Consecutive repeated identical letters (OCR noise artifacts).
  if (/([A-Za-z])\1{5,}/.test(trimmed)) return true;
  // Long digit/symbol soup with no separators.
  if (/^[0-9OoIl|]{8,}$/.test(trimmed)) return true;
  return false;
}

/** Build coordinate-based rows from word boxes. */
export function buildRows(page: OcrPageData): Row[] {
  const words = page.words.filter(
    (w) => w.confidence >= DROP_BELOW && w.text.trim().length > 0
  );

  const groups = new Map<string, OcrWord[]>();
  for (const word of words) {
    const key = `${word.block}-${word.paragraph}-${word.line}`;
    const list = groups.get(key) ?? [];
    list.push(word);
    groups.set(key, list);
  }

  const rows: Row[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => a.left - b.left);
    const text = normalizeUnicode(group.map((w) => w.text).join(" ")).trim();
    if (!text) continue;

    const minTop = Math.min(...group.map((w) => w.top));
    const maxBottom = Math.max(...group.map((w) => w.top + w.height));
    const maxRight = Math.max(...group.map((w) => w.left + w.width));

    rows.push({
      page: page.page,
      words: group,
      text,
      yCenter: (minTop + maxBottom) / 2,
      pageHeight: pageHeightFor(page),
      left: Math.min(...group.map((w) => w.left)),
      right: maxRight,
      low: group.some((w) => w.confidence < FLAG_BELOW),
    });
  }

  rows.sort((a, b) => {
    if (a.page !== b.page) return a.page - b.page;
    if (Math.abs(a.yCenter - b.yCenter) > 10) return a.yCenter - b.yCenter;
    return a.left - b.left;
  });

  return rows;
}

function pageHeightFor(page: OcrPageData): number {
  if (page.words.length === 0) return 1000;
  return Math.max(...page.words.map((w) => w.top + w.height));
}
/** Dedupe running headers/footers that repeat at the same zone across pages. */
function dedupeRepeatedZones(rows: Row[]): Row[] {
  const seenTop = new Map<string, number>(); // norm text -> page
  const seenBottom = new Map<string, number>();
  const seenMiddle = new Map<string, number>();

  return rows.filter((row) => {
    const norm = row.text.replace(/\s+/g, " ").toLowerCase();
    if (!norm || norm.length < 2) return true;

    const isTop = row.yCenter < row.pageHeight * 0.12;
    const isBottom = row.yCenter > row.pageHeight * 0.9;

    if (isTop) {
      if (seenTop.has(norm) && seenTop.get(norm)! < row.page) return false;
      seenTop.set(norm, row.page);
    } else if (isBottom) {
      if (seenBottom.has(norm) && seenBottom.get(norm)! < row.page) return false;
      seenBottom.set(norm, row.page);
    } else {
      if (seenMiddle.has(norm) && seenMiddle.get(norm)! < row.page - 1) {
        return false;
      }
      seenMiddle.set(norm, row.page);
    }
    return true;
  });
}

/** Drop exact duplicate lines that immediately repeat (double-print artifacts). */
function dedupeAdjacent(rows: Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    const prev = out[out.length - 1];
    if (prev && prev.page === row.page && prev.text === row.text) {
      continue;
    }
    out.push(row);
  }
  return out;
}

function rowToSegments(row: Row): CleanSegment[] {
  const segments: CleanSegment[] = [];
  row.words.forEach((word, idx) => {
    if (idx > 0) segments.push({ text: " ", confidence: null, low: false });
    const low = word.confidence < FLAG_BELOW;
    segments.push({
      text: word.text,
      confidence: word.confidence >= 0 ? word.confidence : null,
      low,
    });
  });
  return segments;
}

export function cleanOcrDocument(result: OcrFullResult): CleanResult {
  const warnings: string[] = [];
  let lowConfidenceCount = 0;
  const cleanSegments: CleanSegment[] = [];
  const lines: string[] = [];

  for (const page of result.pages) {
    const rows = buildRows(page);

    let keptRows = rows.filter(
      (r) => !isSeparatorLine(r.text) && !isPageNumber(r.text) && !looksLikeGarbage(r.text)
    );
    keptRows = dedupeRepeatedZones(keptRows);
    keptRows = dedupeAdjacent(keptRows);

    if (keptRows.length > 1) {
      if (page.page > 1) {
        cleanSegments.push({ text: "\n", confidence: null, low: false });
      }
      cleanSegments.push({ text: `--- PAGE ${page.page} ---\n`, confidence: null, low: false });
      lines.push(`--- PAGE ${page.page} ---`);
    }

    for (const row of keptRows) {
      if (row.low) lowConfidenceCount += 1;
      lines.push(row.text);
      cleanSegments.push(...rowToSegments(row));
      cleanSegments.push({ text: "\n", confidence: null, low: false });
    }

    if (page.confidence > 0 && page.confidence < 50 && page.words.length > 5) {
      warnings.push(
        `Page ${page.page}: low OCR confidence (${page.confidence.toFixed(0)}%) — verify figures manually.`
      );
    }
  }

  const cleanText = lines.join("\n").replace(/[ \t]+\n/g, "\n").trim();

  if (lowConfidenceCount > 0) {
    warnings.push(
      `${lowConfidenceCount} low-confidence word(s) highlighted — review them before relying on this extraction.`
    );
  }

  return { cleanText, cleanSegments, warnings, lowConfidenceCount };
}