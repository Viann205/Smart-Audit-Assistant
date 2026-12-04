import type { NextRequest } from "next/server";
import { getDocument } from "@/lib/services/document-store";
import { readOriginalDocument } from "@/lib/services/blob-store";

type RouteContext = { params: Promise<{ id: string; page: string }> };

export async function GET(_request: NextRequest, ctx: RouteContext) {
  const { id, page } = await ctx.params;
  const document = await getDocument(id);
  if (!document) return Response.json({ error: "Document not found" }, { status: 404 });
  if (!document.originalBlobUrl) {
    return Response.json({ error: "Original file is missing from storage." }, { status: 404 });
  }

  if (page === "1" && !document.mimeType.includes("pdf")) {
    let original: Awaited<ReturnType<typeof readOriginalDocument>>;
    try {
      original = await readOriginalDocument(document.originalBlobUrl);
    } catch {
      return Response.json({ error: "Page image not found" }, { status: 404 });
    }
    return new Response(new Uint8Array(original.bytes), {
      headers: {
        "Content-Type": document.mimeType || original.contentType || "application/octet-stream",
        "Cache-Control": "private, max-age=86400",
      },
    });
  }

  return Response.json(
    { error: "Rendered PDF page images are not available yet. Add page Blob storage to enable page previews." },
    { status: 404 }
  );
}