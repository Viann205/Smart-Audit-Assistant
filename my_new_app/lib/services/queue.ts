import { promises as fs } from "fs";
import os from "os";
import path from "path";
import {
  claimDocumentForProcessing,
  getDocument,
  listPendingDocumentIds,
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
import { readOriginalDocument } from "./blob-store";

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
export function enqueueDocument(id: string): Promise<void> {
  const existing = active.get(id);
  if (existing) return existing;
  const job = processDocument(id)
    .catch(async (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Document queue failed for ${id}:`, message);
      await setOCRStatus(id, "failed", { error: message, progress: null }).catch((statusError) => {
        console.error(`Could not record queue failure for ${id}:`, statusError);
      });
    })
    .finally(() => active.delete(id));
  active.set(id, job);
  return job;
}

async function processDocument(id: string): Promise<void> {
  // The database claim prevents concurrent server instances from dispatching
  // the same document while its status is still being polled by the UI.
  if (!(await claimDocumentForProcessing(id))) return;
  const doc = await getDocument(id);
  if (!doc) return;

  const renderWorkerUrl = process.env.RENDER_WORKER_URL?.replace(/\/$/, "");
  if (renderWorkerUrl) {
    try {
      if (!doc.originalBlobUrl) throw new Error("Original document is missing from Vercel Blob");
      const { bytes: file } = await readOriginalDocument(doc.originalBlobUrl);
      const configuredAppUrl = process.env.APP_PUBLIC_URL?.trim().replace(/\/$/, "");
      if (!configuredAppUrl) throw new Error("APP_PUBLIC_URL is required when RENDER_WORKER_URL is configured");
      // Accept a bare hostname from deployment settings, but always give the
      // worker an absolute callback URL that Node's fetch can parse.
      const appUrl = /^https?:\/\//i.test(configuredAppUrl)
        ? configuredAppUrl
        : `https://${configuredAppUrl}`;
      new URL(appUrl);

      console.info(`[document-queue] Dispatching ${id} to Render (${file.length} bytes)`);
      const response = await fetch(`${renderWorkerUrl}/process`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(process.env.RENDER_WORKER_SECRET
            ? { authorization: `Bearer ${process.env.RENDER_WORKER_SECRET}` }
            : {}),
        },
        body: JSON.stringify({
          id,
          fileName: doc.fileName,
          documentType: doc.documentType,
          poId: doc.poId,
          supplier: doc.supplier,
          fileBase64: file.toString("base64"),
          callbackUrl: `${appUrl}/api/documents/worker-callback`,
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`Render worker rejected job: ${response.status}`);
      console.info(`[document-queue] Render accepted ${id} (HTTP ${response.status})`);
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[document-queue] Render dispatch failed for ${id}:`, message);
      await setOCRStatus(id, "failed", { error: message, progress: null });
      return;
    }
  }

  console.warn(`[document-queue] RENDER_WORKER_URL is unset; processing ${id} in the app runtime`);
  let workDir: string | null = null;
  try {
    if (!doc.originalBlobUrl) throw new Error("Original document is missing from Vercel Blob");
    const { bytes } = await readOriginalDocument(doc.originalBlobUrl);

    workDir = await fs.mkdtemp(path.join(os.tmpdir(), `${id}-`));
    const src = path.join(workDir, doc.fileName);
    await fs.writeFile(src, bytes);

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
        const ocrOutDir = path.join(workDir!, "ocr");
        pages = await rasterizePdf(src, ocrOutDir);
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
  } finally {
    if (workDir) {
      try {
        await fs.rm(workDir, { recursive: true, force: true });
      } catch {
        // Ignore errors
      }
    }
  }
}

/** Wipes stale extraction artifacts and queues a fresh processing run. */
export async function requeueDocument(id: string): Promise<void> {
  const doc = await getDocument(id);
  if (!doc) return;
  await fs.rm(path.join(os.tmpdir(), id), { recursive: true, force: true });
  await updateDocument(id, {
    ocrStatus: "queued",
    progress: null,
    avgConfidence: null,
    error: undefined,
    processedAt: undefined,
  });
  await enqueueDocument(id);
}

/** Re-queues any document that was left queued/processing across restarts. */
export async function ensurePendingJobs(): Promise<void> {
  const ids = await listPendingDocumentIds();
  for (const id of ids) enqueueDocument(id);
}