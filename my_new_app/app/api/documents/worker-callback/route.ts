import {
  saveExtraction,
  setOCRStatus,
  updateDocument,
} from "@/lib/services/document-store";
import type { ExtractionResult } from "@/lib/types";

export async function POST(request: Request) {
  const secret = process.env.RENDER_WORKER_SECRET;
  if (!secret) {
    console.error("[worker-callback] RENDER_WORKER_SECRET is not configured");
    return Response.json({ error: "Worker callback authentication is not configured." }, { status: 503 });
  }
  const authorization = request.headers.get("authorization");
  if (authorization !== `Bearer ${secret}`) {
    console.warn("[worker-callback] Rejected callback with missing or mismatched secret");
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null) as {
    id?: string;
    status?: "processing" | "completed" | "failed";
    extraction?: ExtractionResult;
    error?: string;
  } | null;

  if (!body?.id || !body.status) {
    return Response.json({ error: "Invalid callback payload" }, { status: 400 });
  }

  console.info(`[worker-callback] Received ${body.status} callback for ${body.id}`);

  if (body.status === "processing") {
    await setOCRStatus(body.id, "processing", {
      progress: { page: 0, total: 0, stage: "ocr" },
      error: undefined,
    });
  } else if (body.status === "failed") {
    await setOCRStatus(body.id, "failed", {
      progress: null,
      error: body.error || "Render worker failed",
    });
  } else if (body.status === "completed" && body.extraction) {
    await saveExtraction(body.id, body.extraction);
    await updateDocument(body.id, {
      ocrStatus: "completed",
      progress: null,
      processedAt: new Date().toISOString(),
      pageCount: body.extraction.pageCount,
      avgConfidence: Math.round(body.extraction.avgConfidence * 10) / 10,
      error: undefined,
    });
  } else {
    return Response.json({ error: "Missing extraction result" }, { status: 400 });
  }

  return Response.json({ ok: true });
}
