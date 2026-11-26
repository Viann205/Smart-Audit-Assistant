import { promises as fs } from "fs";
import type { NextRequest } from "next/server";
import { getDocument, originalFilePath } from "@/lib/services/document-store";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const document = await getDocument(id);
  if (!document) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  const filePath = originalFilePath(id, document.fileName);
  let buffer: Buffer;
  try {
    buffer = await fs.readFile(filePath);
  } catch {
    return Response.json({ error: "Original file is missing from storage." }, { status: 404 });
  }

  const download = request.nextUrl.searchParams.get("download") === "1";
  const safeName = document.fileName.replace(/["\\\r\n]/g, "");
  const disposition = download ? "attachment" : "inline";

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": document.mimeType || "application/octet-stream",
      "Content-Length": String(buffer.length),
      "Content-Disposition": `${disposition}; filename="${safeName}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}