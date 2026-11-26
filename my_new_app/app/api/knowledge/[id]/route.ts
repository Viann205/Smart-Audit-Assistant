import { promises as fs } from "fs";
import type { NextRequest } from "next/server";
import {
  deleteKnowledgeDocument,
  getKnowledgeChunks,
  getKnowledgeDocument,
  getKnowledgeText,
  knowledgeChunksPath,
  knowledgeDepartment,
  knowledgeManifestPath,
  knowledgeOriginalPath,
  knowledgeTextPath,
  splitIntoChunks,
  updateKnowledgeDocument,
} from "@/lib/services/knowledge-store";
import { extractKnowledgeText } from "@/lib/services/knowledge-extract";
import { cleanKnowledgeText } from "@/lib/services/knowledge-clean";
import { SHARED_KNOWLEDGE } from "@/lib/types";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const document = await getKnowledgeDocument(id);
  if (!document) return Response.json({ error: "Document not found" }, { status: 404 });
  const text = await getKnowledgeText(id);
  const chunks = await getKnowledgeChunks(id);
  const excerpt = text ? text.slice(0, 2000) : null;
  return Response.json({ document, excerpt, chunkCount: chunks.length });
}

export async function DELETE(_request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const document = await getKnowledgeDocument(id);
  if (!document) return Response.json({ error: "Document not found" }, { status: 404 });
  await deleteKnowledgeDocument(id);
  return Response.json({ ok: true });
}

/** PUT { department } -> change who can see it: a department name, or "*" for all departments. */
export async function PUT(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const document = await getKnowledgeDocument(id);
  if (!document) return Response.json({ error: "Document not found" }, { status: 404 });
  const body = await request.json().catch(() => ({}));
  const department = typeof body.department === "string" ? body.department.trim() : "";
  if (!department) return Response.json({ error: "Provide 'department' (a department name or \"*\")." }, { status: 400 });
  const owner = knowledgeDepartment(document);
  const sharing = department === SHARED_KNOWLEDGE;
  // Making a shared document private again is reserved for the department that shared it.
  if (!sharing && owner === SHARED_KNOWLEDGE && (document.sharedBy ?? "Procurement") !== department) {
    return Response.json({ error: `Only ${document.sharedBy ?? "Procurement"} can make this document private.` }, { status: 403 });
  }
  const updated = await updateKnowledgeDocument(id, sharing
    ? { department, sharedBy: owner === SHARED_KNOWLEDGE ? document.sharedBy : owner }
    : { department, sharedBy: undefined });
  return Response.json({ document: updated });
}

export async function PATCH(_request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const document = await getKnowledgeDocument(id);
  if (!document) return Response.json({ error: "Document not found" }, { status: 404 });

  // Reprocess: re-read original file, re-extract, re-chunk, re-index.
  await updateKnowledgeDocument(id, {
    indexStatus: "processing",
    error: undefined,
    reprocessCount: (document.reprocessCount ?? 0) + 1,
  });
  try {
    // Re-extract from the stored original file bytes, then clean before re-chunking.
    const bytes = await fs.readFile(knowledgeOriginalPath(id, document.fileName));
    const raw = await extractKnowledgeText(document.fileName, bytes);
    if (!raw || raw.trim().length < 20) {
      throw new Error(
        "No extractable text found. Scanned PDFs without embedded text are not supported yet — upload a text-based PDF or DOCX."
      );
    }
    const { cleanText } = cleanKnowledgeText(raw);
    if (!cleanText || cleanText.length < 20) {
      throw new Error(
        "Text extraction produced only noise after cleaning. Upload a clearer text-based PDF or DOCX."
      );
    }
    const chunks = splitIntoChunks(cleanText);
    await fs.writeFile(knowledgeTextPath(id), cleanText, "utf-8");
    await fs.writeFile(knowledgeChunksPath(id), JSON.stringify(chunks, null, 2), "utf-8");
    const updated = await updateKnowledgeDocument(id, {
      indexStatus: "indexed",
      chunkCount: chunks.length,
      charCount: cleanText.length,
      indexedAt: new Date().toISOString(),
      error: undefined,
    });
    await fs.writeFile(knowledgeManifestPath(id), JSON.stringify(updated, null, 2), "utf-8");
    return Response.json({ document: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const updated = await updateKnowledgeDocument(id, { indexStatus: "failed", error: message, chunkCount: 0 });
    return Response.json({ document: updated, error: message }, { status: 422 });
  }
}
