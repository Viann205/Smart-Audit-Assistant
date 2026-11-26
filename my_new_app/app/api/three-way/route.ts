import type { NextRequest } from "next/server";
import { documentInScope, getExtraction, listDocuments } from "@/lib/services/document-store";
import { documentFacts } from "@/lib/services/three-way-facts";

const MATCHED_TYPES = new Set(["Purchase Order", "Goods Received Note", "Invoice"]);

/**
 * Three-way match inputs for the current department + audit: the PO / GRN /
 * invoice values of every processed document. The match itself runs in the
 * browser (lib/three-way.ts) against the loaded transaction rows.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const scope = { department: searchParams.get("department"), audit: searchParams.get("audit") };
  const docs = (await listDocuments()).filter((d) => documentInScope(d, scope) && MATCHED_TYPES.has(d.documentType));

  const facts = [];
  let pending = 0;
  for (const d of docs) {
    if (d.ocrStatus !== "completed") {
      pending++;
      continue;
    }
    facts.push(documentFacts(d, await getExtraction(d.id)));
  }
  return Response.json({ documents: facts, pending });
}
