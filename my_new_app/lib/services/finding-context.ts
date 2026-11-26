import { searchKnowledge } from "./knowledge-search";
import { documentInScope, listDocuments, getExtraction, type EvidenceScope } from "./document-store";
import type { KnowledgeSearchHit } from "@/lib/types";

// FULL AUDIT CONTEXT fed to the finding generator (and to any LLM later).
// 1. transaction  - the flagged row from the uploaded analysis (sent by the page)
// 2. anomaly      - score / level / scorer reasons from score_api
// 3. ocr          - OCR extractions linked to this row id, same department + audit only
// 4. guidance     - audit-guidance passages visible to the department
// The server never holds analyses (they live in the browser), so every
// investigation needs the row hint; there is no built-in dataset to fall back on.

/** Row context from the uploaded analysis (browser storage), sent by the investigation page. */
export interface RowHint {
  reason: string;
  level: string;
  score: number | null;
  summary: string;
  /** Audited department: OCR evidence and guidance are limited to it. */
  department: string | null;
  /** Audit: OCR evidence is limited to its documents. */
  audit: string | null;
}

export function parseRowHint(sp: URLSearchParams): RowHint | null {
  const reason = sp.get("reason");
  if (!reason) return null;
  const score = Number(sp.get("score"));
  return {
    reason,
    level: sp.get("level") ?? "MEDIUM",
    score: Number.isFinite(score) ? score : null,
    summary: sp.get("summary") ?? "",
    department: sp.get("department"),
    audit: sp.get("audit"),
  };
}

export interface OcrEvidence {
  documentId: string;
  fileName: string;
  poId?: string;
  avgConfidence: number | null;
  fields: { key: string; label: string; value: string; confidence: number; source: string }[];
  warnings: string[];
}

export interface FullAuditContext {
  poId: string;
  rowSummary: string;
  anomaly: { riskScore: number | null; riskLevel: string; riskReason: string; isAnomaly: boolean };
  ocr: OcrEvidence[];
  guidance: KnowledgeSearchHit[];
  guidanceQuery: string;
}

// Collect OCR extractions whose manifest poId matches this row (same department + audit only).
export async function collectOcrEvidence(poId: string, scope: EvidenceScope): Promise<OcrEvidence[]> {
  const out: OcrEvidence[] = [];
  try {
    const docs = await listDocuments();
    const linked = docs.filter((d) => d.poId === poId && documentInScope(d, scope));
    for (const d of linked) {
      if (d.ocrStatus !== "completed") {
        out.push({ documentId: d.id, fileName: d.fileName, poId: d.poId, avgConfidence: d.avgConfidence ?? null, fields: [], warnings: ["OCR status is " + d.ocrStatus] });
        continue;
      }
      const ext = await getExtraction(d.id);
      if (!ext) continue;
      out.push({
        documentId: d.id, fileName: d.fileName, poId: d.poId, avgConfidence: ext.avgConfidence,
        fields: ext.fields.slice(0, 12).map((f) => ({ key: f.key, label: f.label, value: f.corrected ?? f.value, confidence: f.confidence, source: f.source })),
        warnings: ext.warnings ?? [],
      });
    }
  } catch { /* empty store */ }
  return out;
}

// Assemble the FULL audit context for one flagged row.
export async function buildFullAuditContext(poId: string, hint: RowHint, k = 5): Promise<FullAuditContext> {
  const anomaly = {
    riskScore: hint.score, riskLevel: hint.level, riskReason: hint.reason,
    isAnomaly: hint.level === "HIGH",
  };
  const ocr = await collectOcrEvidence(poId, { department: hint.department, audit: hint.audit });
  const guidanceQuery = [hint.reason, "audit procedure internal control evidence"].join(". ");
  const guidance = await searchKnowledge(guidanceQuery, k, hint.department);
  return { poId, rowSummary: hint.summary, anomaly, ocr, guidance, guidanceQuery };
}

// The exact prompt/payload the LLM receives.
export function buildFindingPrompt(ctx: FullAuditContext): string {
  const L = (v: unknown) => (v === null || v === undefined || v === "" ? "not available" : String(v));
  const txB = ctx.rowSummary || "No row details for " + ctx.poId;
  const anB = "score " + L(ctx.anomaly.riskScore) + " | level " + L(ctx.anomaly.riskLevel) + " | reason " + L(ctx.anomaly.riskReason);
  const ocB = ctx.ocr.length ? ctx.ocr.map((o) => "- " + o.fileName + " conf " + L(o.avgConfidence) + ": " + (o.fields.map((f) => f.label + "=" + f.value).join("; ") || "no fields")).join("\n") : "- No OCR docs linked.";
  const guB = ctx.guidance.length ? ctx.guidance.map((g, i) => "[G" + (i + 1) + " " + g.fileName + "] " + g.text.slice(0, 300)).join("\n") : "No guidance.";
  return ["You are an internal audit assistant. Use ONLY the context. Do not invent facts.", "Return: (1) finding title, (2) detailed explanation with evidence links, (3) procedure grounded in guidance, (4) evidence list.", "", "1. TRANSACTION: " + txB, "2. ANOMALY: " + anB, "3. OCR:\n" + ocB, "4. GUIDANCE (q: " + ctx.guidanceQuery + "):\n" + guB].join("\n");
}

export interface GeneratedFinding {
  poId: string;
  findingId: string;
  riskLevel: string;
  issue: string;
  explanation: string;
  evidence: string[];
  recommendedProcedure: string;
  guidanceSources: { fileName: string; chunkIndex: number; score: number }[];
  prompt: string;
}

// Deterministic generator: full-context into detailed finding.
export async function generateFindingWithContext(poId: string, hint: RowHint): Promise<GeneratedFinding> {
  const ctx = await buildFullAuditContext(poId, hint, 5);
  const prompt = buildFindingPrompt(ctx);
  const expl: string[] = [];
  if (ctx.rowSummary) expl.push("Transaction " + poId + ": " + ctx.rowSummary + ".");
  expl.push("Anomaly: score " + (ctx.anomaly.riskScore ?? "n/a") + " (" + ctx.anomaly.riskLevel + ") - " + ctx.anomaly.riskReason + ".");
  expl.push("The flag rests on the anomaly score; it is a signal for review, not proof of wrongdoing.");
  if (ctx.ocr.length) expl.push("OCR (" + ctx.ocr[0].fileName + "): " + (ctx.ocr[0].fields.slice(0, 4).map((f) => f.label + " " + f.value).join(", ") || "pending") + ".");
  else expl.push("No OCR-linked scans for this row; link supporting documents on the Documents page to strengthen the evidence.");
  if (ctx.guidance.length) expl.push("Guidance: " + ctx.guidance.slice(0, 2).map((g) => g.fileName + " #" + g.chunkIndex).join(", ") + ".");
  const gp = ctx.guidance[0]?.text.slice(0, 220) ?? "ISA evidence procedures";
  const recommendedProcedure = "1) Vouch the transaction to its supporting documents and quantify any variance. 2) Inspect approval and authorisation records. 3) Confirm with the counterparty in writing where needed. 4) Per " + (ctx.guidance[0]?.fileName ?? "guidance") + ": \"" + gp + "...\" 5) Document the test and its limitations; escalate if an exception is confirmed.";
  return {
    poId, findingId: "FND-" + (poId.replace(/[^0-9]/g, "").slice(-6) || "000000"),
    riskLevel: ctx.anomaly.riskLevel,
    issue: hint.reason.split("; ")[0] || "Flagged for review",
    explanation: expl.join("\n\n"),
    evidence: hint.reason.split("; ").map((r) => "Scorer flag: " + r),
    recommendedProcedure,
    guidanceSources: ctx.guidance.map((g) => ({ fileName: g.fileName, chunkIndex: g.chunkIndex, score: g.score })),
    prompt,
  };
}
