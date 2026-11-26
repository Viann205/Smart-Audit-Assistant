import { promises as fs } from "fs";
import path from "path";
import type { NextRequest } from "next/server";
import {
  getDocument,
  ocrDir,
  originalFilePath,
} from "@/lib/services/document-store";

type RouteContext = { params: Promise<{ id: string; page: string }> };

export async function GET(_request: NextRequest, ctx: RouteContext) {
  const { id, page } = await ctx.params;
  const document = await getDocument(id);
  if (!document) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  let target = path.join(ocrDir(id), `page-${page}.png`);

  // For direct image uploads there are no rasters — serve the original.
  if (page === "1" && !document.mimeType.includes("pdf")) {
    target = originalFilePath(id, document.fileName);
  }

  try {
    const buffer = await fs.readFile(target);
    const isPng = target.toLowerCase().endsWith(".png");
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": isPng ? "image/png" : document.mimeType || "application/octet-stream",
        "Cache-Control": "private, max-age=86400",
      },
    });
  } catch {
    return Response.json({ error: "Page image not found" }, { status: 404 });
  }
}