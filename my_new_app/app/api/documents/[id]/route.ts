import type { NextRequest } from "next/server";
import { deleteDocumentBlobs } from "@/lib/services/blob-store";
import {
  deleteDocument,
  getDocument,
  getExtraction,
  saveExtraction,
  updateDocument,
} from "@/lib/services/document-store";
import { ensurePendingJobs } from "@/lib/services/queue";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  // Resume any queued/processing documents left behind by a server restart.
  await ensurePendingJobs();

  const document = await getDocument(id);
  if (!document) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }
  const extraction = await getExtraction(id);
  return Response.json({ document, extraction });
}

export async function PATCH(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const document = await getDocument(id);
  if (!document) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const action = body.action;

  if (action === "metadata") {
    const updated = await updateDocument(id, {
      poId: typeof body.poId === "string" && body.poId ? body.poId : document.poId,
      supplier:
        typeof body.supplier === "string" && body.supplier
          ? body.supplier
          : document.supplier,
      title:
        typeof body.title === "string" && body.title ? body.title : document.title,
    });
    return Response.json({ document: updated });
  }

  if (action === "verify" || action === "unverify" || action === "correct") {
    const key = body.key;
    if (typeof key !== "string") {
      return Response.json({ error: "Missing field key." }, { status: 400 });
    }
    const extraction = await getExtraction(id);
    if (!extraction) {
      return Response.json(
        { error: "Extraction is not available yet. Wait for processing to finish." },
        { status: 409 }
      );
    }

    const field = extraction.fields.find((f) => f.key === key);
    if (!field) {
      return Response.json({ error: `Unknown field "${key}".` }, { status: 404 });
    }

    if (action === "correct") {
      if (typeof body.value !== "string" || !body.value.trim()) {
        return Response.json({ error: "Missing replacement value." }, { status: 400 });
      }
      const corrected = body.value.trim();
      field.value = corrected;
      field.corrected = corrected;
      field.confidence = 100; // auditor-provided value is authoritative
      field.verified = true;
    } else if (action === "verify") {
      field.verified = true;
    } else {
      field.verified = false;
      delete field.corrected;
    }

    await saveExtraction(id, extraction);

    const anyVerified = extraction.fields.some((f) => f.verified);
    const updated = await updateDocument(id, {
      reviewStatus: anyVerified ? "reviewed" : "unreviewed",
    });
    return Response.json({ document: updated, extraction });
  }

  return Response.json({ error: `Unknown action "${String(action)}".` }, { status: 400 });
}

export async function DELETE(_request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const document = await getDocument(id);
  if (!document) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }
  await deleteDocumentBlobs(id);
  await deleteDocument(id);
  return Response.json({ ok: true });
}