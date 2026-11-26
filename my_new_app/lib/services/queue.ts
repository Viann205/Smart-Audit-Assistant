import { promises as fs } from "fs";
import {
  cleanTextPath,
  extractionPath,
  getDocument,
  listDocuments,
  ocrDir,
  originalFilePath,
  rawTextPath,
  saveExtraction,
  setOCRStatus,
  updateDocument,
} from "./document-store";
import { extractDocument } from "./extract";
import { cleanOcrDocument } from "./ocr/clean";
import { runOcrBatch } from "./ocr/engine";
import { getPdfPageCount, isPdfFile, rasterizePdf } from "./ocr/preprocess";
import { readPdfTextLayer } from "./ocr/text-layer";
import type { OcrFullResult } from "./ocr/types";

/**
 * In-process background document processing queue.
 *
 * Uploads return immediately with `status: queued`; the heavy OCR pipeline
 * (rasterize → OCR → clean → extract) runs here and the UI polls the
 * document endpoint for progress. Because the guard map is in memory, any
 * `queued`/`processing` documents left over from a previous server run are
 * automatically re-enqueued by `ensurePendingJobs()`.
 */

const active = new Map<string, Promise<void>>();

export function isProcessing(id: string): boolean {
  return active.has(id);
}

/** Starts processing a document if it is not already being processed. */
export function enqueueDocument(id: string): void {
  if (active.has(id)) return;
  const job = processDocument(id).finally(() => {
    active.delete(id);
  });
  active.set(id, job);
}

async function processDocument(id: string): Promise<void> {
  const doc = await getDocument(id);
  if (!doc) return;

  try {
    const src = originalFilePath(id, doc.fileName);
    await setOCRStatus(id, "processing", {
      progress: { page: 0, total: 0, stage: "rasterize" },
      error: undefined,
    });

    // Digital PDFs: read the embedded text exactly; only scans and images go through OCR.
    const textLayer = isPdfFile(doc.fileName) ? await readPdfTextLayer(src) : null;

    let pages: string[] = [];
    let ocr: OcrFullResult;
    if (textLayer) {
      ocr = textLayer;
    } else {
      if (isPdfFile(doc.fileName)) {
        pages = await rasterizePdf(src, ocrDir(id));
      } else {
        pages = [src];
      }

      const declared = isPdfFile(doc.fileName) ? await getPdfPageCount(src) : null;
      const total = declared && declared > pages.length ? declared : pages.length;
      await updateDocument(id, { progress: { page: 0, total, stage: "ocr" } });

      ocr = await runOcrBatch(pages, {
        onPage: (page) => {
          // Fire-and-forget progress update; manifest writes are tiny.
          void updateDocument(id, { progress: { page, total, stage: "ocr" } });
        },
      });
    }

    const clean = cleanOcrDocument(ocr);

    const extraction = extractDocument({
      ocr,
      clean,
      documentType: doc.documentType,
      poIdOverride: doc.poId,
      supplierOverride: doc.supplier,
      engine: textLayer ? "PDF text layer (pdftotext)" : undefined,
    });

    await saveExtraction(id, extraction);
    await updateDocument(id, {
      ocrStatus: "completed",
      progress: null,
      processedAt: new Date().toISOString(),
      pageCount: ocr.pages.length,
      avgConfidence: Math.round(ocr.avgWordConfidence * 10) / 10,
      error: undefined,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await setOCRStatus(id, "failed", {
      error: message,
      progress: null,
    });
  }
}

/** Wipes stale extraction artifacts and queues a fresh processing run. */
export async function requeueDocument(id: string): Promise<void> {
  const doc = await getDocument(id);
  if (!doc) return;
  await fs.rm(extractionPath(id), { force: true });
  await fs.rm(cleanTextPath(id), { force: true });
  await fs.rm(rawTextPath(id), { force: true });
  await updateDocument(id, {
    ocrStatus: "queued",
    progress: null,
    avgConfidence: null,
    error: undefined,
    processedAt: undefined,
  });
  enqueueDocument(id);
}

/** Re-queues any document that was left queued/processing across restarts. */
export async function ensurePendingJobs(): Promise<void> {
  const docs = await listDocuments();
  for (const doc of docs) {
    if (
      (doc.ocrStatus === "queued" || doc.ocrStatus === "processing") &&
      !active.has(doc.id)
    ) {
      enqueueDocument(doc.id);
    }
  }
}