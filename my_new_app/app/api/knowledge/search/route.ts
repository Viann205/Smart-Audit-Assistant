import type { NextRequest } from "next/server";
import { searchKnowledge } from "@/lib/services/knowledge-search";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (!q) return Response.json({ query: q, results: [] });
  const results = await searchKnowledge(q, 8, request.nextUrl.searchParams.get("department"));
  return Response.json({ query: q, results });
}
