import { after, type NextRequest } from "next/server";
import { getDocument } from "@/lib/services/document-store";
import { requeueDocument } from "@/lib/services/queue";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const document = await getDocument(id);
  if (!document) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }
  after(() => requeueDocument(id));
  const refreshed = await getDocument(id);
  return Response.json({ document: refreshed }, { status: 202 });
}