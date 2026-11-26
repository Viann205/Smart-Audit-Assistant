import type { NextRequest } from "next/server";
import { generateFindingWithContext, parseRowHint } from "@/lib/services/finding-context";

// GET /api/investigations/[poId]/finding -> full-context finding with explanation
export async function GET(request: NextRequest, { params }: { params: Promise<{ poId: string }> }) {
  const { poId } = await params;
  if (!poId) return Response.json({ error: "Missing poId." }, { status: 400 });
  try {
    const hint = parseRowHint(request.nextUrl.searchParams);
    if (!hint) {
      return Response.json({ error: "This row is not in the active analysis for your department." }, { status: 404 });
    }
    const finding = await generateFindingWithContext(poId, hint);
    return Response.json(finding);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Finding generation failed." }, { status: 500 });
  }
}
