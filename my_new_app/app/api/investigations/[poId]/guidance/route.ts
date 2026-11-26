import type { NextRequest } from "next/server";
import { retrieveGuidanceForInvestigation } from "@/lib/services/audit-retrieval";
import { parseRowHint } from "@/lib/services/finding-context";

/** GET /api/investigations/[poId]/guidance -> auto-retrieved audit guidance for a suspicious transaction. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ poId: string }> }) {
  const { poId } = await params;
  if (!poId) return Response.json({ error: "Missing poId." }, { status: 400 });
  const hint = parseRowHint(request.nextUrl.searchParams);
  if (!hint) {
    return Response.json({ error: "This row is not in the active analysis for your department." }, { status: 404 });
  }
  const out = await retrieveGuidanceForInvestigation(poId, 5, hint);
  return Response.json(out);
}
