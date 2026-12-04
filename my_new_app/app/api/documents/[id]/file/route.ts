import type { NextRequest } from "next/server";
import { getDocument } from "@/lib/services/document-store";
import { readOriginalDocument } from "@/lib/services/blob-store";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const document = await getDocument(id);
  if (!document) return Response.json({ error: "Document not found" }, { status: 404 });
  if (!document.originalBlobUrl) {
    return Response.json({ error: "Original file is missing from storage." }, { status: 404 });
  }

  let original: Awaited<ReturnType<typeof readOriginalDocument>>;
  try {
    original = await readOriginalDocument(document.originalBlobUrl);
  } catch {
    return Response.json({ error: "Could not retrieve original file." }, { status: 404 });
  }

  const bytes = original.bytes;
  const download = request.nextUrl.searchParams.get("download") === "1";
  const safeName = document.fileName.replace(/["\\\r\n]/g, "");
  const disposition = download ? "attachment" : "inline";

  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": document.mimeType || original.contentType || "application/octet-stream",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `${disposition}; filename="${safeName}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}