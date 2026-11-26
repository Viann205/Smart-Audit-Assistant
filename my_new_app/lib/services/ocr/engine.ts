import Tesseract from "tesseract.js";
import { TESSERACT_CACHE_DIR } from "../document-store";
import type { OcrFullResult, OcrPageData, OcrWord } from "./types";

/**
 * Thin wrapper around tesseract.js (v7).
 *
 * - Uses the LSTM (neural) engine — the accurate OCR mode.
 * - The WASM engine core is resolved from `node_modules/tesseract.js-core`
 *   (no CDN required for the engine itself).
 * - `eng.traineddata` is downloaded from jsDelivr on first use and cached
 *   under `storage/.tcache` so subsequent runs work fully offline.
 * - Requests are serialized onto a single reused worker to avoid spawning
 *   one WASM instance per page.
 */

const PSM = Tesseract.PSM;
const DEFAULT_PSM = PSM.AUTO;

let workerPromise: Promise<Tesseract.Worker> | null = null;
let workerChain: Promise<void> = Promise.resolve();

async function getWorker(): Promise<Tesseract.Worker> {
  if (!workerPromise) {
    workerPromise = Tesseract.createWorker(
      "eng",
      Tesseract.OEM.LSTM_ONLY,
      {
        cachePath: TESSERACT_CACHE_DIR,
        cacheMethod: "write",
        gzip: true,
      }
    ).then(async (worker) => {
      await worker.setParameters({
        user_defined_dpi: "300",
        tessedit_pageseg_mode: DEFAULT_PSM,
      });
      return worker;
    });
    workerPromise.catch(() => {
      // Allow a fresh worker on the next call after a failure.
      workerPromise = null;
    });
  }
  return workerPromise;
}

/** Serialize recognize calls so the single worker is never hit concurrently. */
function withWorker<T>(fn: (worker: Tesseract.Worker) => Promise<T>): Promise<T> {
  const run = workerChain.then(async () => {
    const worker = await getWorker();
    return fn(worker);
  });
  workerChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

interface TsvRow {
  level: number;
  block: number;
  paragraph: number;
  line: number;
  left: number;
  top: number;
  width: number;
  height: number;
  conf: number;
  text: string;
}

function parseTsv(tsv: string): { words: OcrWord[]; confidence: number } {
  const words: OcrWord[] = [];
  let sum = 0;
  let count = 0;
  const lines = tsv.split(/\r?\n/);
  for (const line of lines) {
    if (!line || line.startsWith("level\t")) continue;
    const cols = line.split("\t");
    if (cols.length < 12) continue;
    if (cols[0] !== "5") continue; // only word-level rows
    const text = cols[11];
    if (!text) continue;
    const conf = parseFloat(cols[10]);
    words.push({
      text,
      confidence: Number.isFinite(conf) ? conf : -1,
      left: parseInt(cols[6], 10) || 0,
      top: parseInt(cols[7], 10) || 0,
      width: parseInt(cols[8], 10) || 0,
      height: parseInt(cols[9], 10) || 0,
      block: parseInt(cols[2], 10) || 0,
      paragraph: parseInt(cols[3], 10) || 0,
      line: parseInt(cols[4], 10) || 0,
    });
    if (conf >= 0) {
      sum += conf;
      count += 1;
    }
  }
  return { words, confidence: count > 0 ? sum / count : 0 };
}

/**
 * Runs OCR on a single image. `imagePath` is a filesystem path (any format
 * leptonica in the WASM build can decode: PNG, JPEG, TIFF, BMP, WebP).
 * Page segmentation is AUTO (configurable via the worker's
 * `tessedit_pageseg_mode` parameter).
 */
export async function recognizeImage(
  imagePath: string,
  options: { rotateAuto?: boolean } = {}
): Promise<OcrPageData> {
  const rotateAuto = options.rotateAuto ?? true;
  const result = await withWorker(async (worker) => {
    const res = await worker.recognize(
      imagePath,
      { rotateAuto },
      { text: true, tsv: true }
    );
    return res;
  });

  const tsv = result.data.tsv ?? "";
  const { words, confidence } = parseTsv(tsv);
  return {
    page: 0, // assigned by the caller
    confidence,
    text: result.data.text ?? "",
    words,
  };
}

export interface OcrRunOptions {
  /** Callback after each page is recognized. */
  onPage?: (page: number, data: OcrPageData) => void;
}

/** Runs OCR over a batch of page images, returning combined results. */
export async function runOcrBatch(
  pageImages: string[],
  options: OcrRunOptions = {}
): Promise<OcrFullResult> {
  const pages: OcrPageData[] = [];
  let rawText = "";
  let confSum = 0;
  let confCount = 0;

  for (let i = 0; i < pageImages.length; i++) {
    const pageData = await recognizeImage(pageImages[i]);
    const page = i + 1;
    pageData.page = page;
    pages.push(pageData);
    rawText += (i > 0 ? "\n" : "") + pageData.text;
    if (pageData.confidence > 0) {
      confSum += pageData.confidence;
      confCount += 1;
    }
    options.onPage?.(page, pageData);
  }

  return {
    pages,
    rawText,
    avgWordConfidence: confCount > 0 ? confSum / confCount : 0,
  };
}