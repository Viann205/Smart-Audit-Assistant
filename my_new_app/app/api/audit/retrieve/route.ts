import type { NextRequest } from "next/server";
import { retrieveGuidance, answerAuditQuestion } from "@/lib/services/audit-retrieval";

/**
 * POST /api/audit/retrieve  { query, k? }  -> passages
 * POST /api/audit/retrieve  { question, k? } -> passages + grounded answer
 * Also accepts ?q= for quick GET testing.
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (!q) return Response.json({ query: q, results: [] });
  const r = await retrieveGuidance(q, 8, request.nextUrl.searchParams.get("department"));
  return Response.json({ query: q, results: r });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const text = String(body.query ?? body.question ?? "").trim();
  if (!text) return Response.json({ error: "Provide 'query' or 'question'." }, { status: 400 });
  const k = Math.min(Math.max(Number(body.k ?? 5) || 5, 1), 10);
  const department = typeof body.department === "string" ? body.department : null;
  if (body.question) {
    const out = await answerAuditQuestion(text, k, department);
    return Response.json({ ...out, mode: "qa" });
  }
  const results = await retrieveGuidance(text, k, department);
  return Response.json({ query: text, results, mode: "retrieve" });
}
