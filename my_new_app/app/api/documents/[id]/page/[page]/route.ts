import type { NextRequest } from "next/server";
import { getDocument } from "@/lib/services/document-store";

type RouteContext = { params: Promise<{ id: string; page: string }> };

export async function GET(_request: NextRequest, ctx: RouteContext) {
  const { id, page } = await ctx.params;
  const document = await getDocument(id);
  if (!document) return Response.json({ error: "Document not found" }, { status: 404 });
  if (!document.originalBlobUrl) {
    return Response.json({ error: "Original file is missing from storage." }, { status: 404 });
  }

  if (page === "1" && !document.mimeType.includes("pdf")) {
    const blobResponse = await fetch(document.originalBlobUrl);
    if (!blobResponse.ok) {
      return Response.json({ error: "Page image not found" }, { status: 404 });
    }
    const bytes = await blobResponse.arrayBuffer();
    return new Response(bytes, {
      headers: {
        "Content-Type": document.mimeType || "application/octet-stream",
        "Cache-Control": "private, max-age=86400",
      },
    });
  }

  return Response.json(
    { error: "Rendered PDF page images are not available yet. Add page Blob storage to enable page previews." },
    { status: 404 }
  );
}