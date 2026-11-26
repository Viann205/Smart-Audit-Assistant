import { execFile } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import { promisify } from "util";
import type { OcrFullResult, OcrPageData, OcrWord } from "./types";

/**
 * Digital PDFs carry an exact text layer; reading it beats OCR (no misreads
 * such as "P0O-000048" or dropped numbers). Uses the pdftotext binary bundled
 * with pdf-poppler, else one on PATH. Scanned PDFs have no usable layer and
 * return null, so the caller falls back to OCR.
 */

const run = promisify(execFile);

/** Minimum letters+digits per page for the layer to count as real text. */
const MIN_CHARS_PER_PAGE = 40;

let binary: Promise<string | null> | null = null;

async function findPdftotext(): Promise<string | null> {
  const exe = process.platform === "win32" ? "pdftotext.exe" : "pdftotext";
  const root = path.join(process.cwd(), "node_modules", "pdf-poppler", "lib");
  try {
    const stack = [root];
    while (stack.length) {
      const dir = stack.pop()!;
      for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (e.name === exe) return p;
      }
    }
  } catch { /* not bundled on this platform */ }
  try {
    await run(exe, ["-v"]);
    return exe;
  } catch {
    return null;
  }
}

/** Turns one page of layout text into word records the OCR cleaner understands. */
function toPage(text: string, page: number): OcrPageData {
  const words: OcrWord[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const m of line.matchAll(/\S+/g)) {
      words.push({ text: m[0], confidence: 100, left: (m.index ?? 0) * 10, top: i * 30, width: m[0].length * 10, height: 20, block: 1, paragraph: 1, line: i });
    }
  });
  return { page, confidence: 100, text, words };
}

export async function readPdfTextLayer(pdfPath: string): Promise<OcrFullResult | null> {
  binary ??= findPdftotext();
  const bin = await binary;
  if (!bin) return null;
  let stdout: string;
  try {
    ({ stdout } = await run(bin, ["-layout", "-enc", "UTF-8", pdfPath, "-"], { maxBuffer: 50 * 1024 * 1024, timeout: 60_000 }));
  } catch {
    return null;
  }
  const texts = stdout.split("\f");
  if (texts.length > 1 && !texts[texts.length - 1].trim()) texts.pop();
  const chars = (stdout.match(/[A-Za-z0-9]/g) ?? []).length;
  if (!texts.length || chars < MIN_CHARS_PER_PAGE * texts.length) return null;

  const pages = texts.map((t, i) => toPage(t, i + 1));
  return { pages, rawText: texts.join("\n"), avgWordConfidence: 100 };
}
