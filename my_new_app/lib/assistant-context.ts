import { listAnalyses, loadAnalysis, whenAnalysesReady, type AnalysisResult, type ScoredTx } from "@/lib/analysis-store";
import { reviewsFor, whenReviewsReady } from "@/lib/review-store";
import { getAudit } from "@/lib/audit-store";
import { currentAuditId, currentDepartment } from "@/lib/session";
import { rowKey, shortReason } from "@/lib/analysis-derive";

/**
 * Everything the audit assistant may answer from that lives in the browser:
 * the current audit, its files, the active file's rows (compact) and the
 * auditor's reviews. The server adds evidence documents + the knowledge base.
 * Compact rows keep the request small (~250 bytes/row instead of the full
 * analysis with every original cell).
 */
export interface CompactRow {
  id: string;
  supplier: string;
  department: string;
  category: string;
  method: string;
  status: string;
  orderDate: string;
  deliveryDate: string;
  qty: number;
  unitPrice: number;
  negPrice: number;
  value: number;
  level: "HIGH" | "MEDIUM" | "LOW";
  score: number;
  flagged: boolean;
  /** Audit rule ids violated (R01...). */
  rules: string[];
  /** Model signals, e.g. "total order value unusually high (top 0.6% of history)". */
  reasons: string[];
  short: string;
}

export interface AssistantContext {
  department: string;
  audit: { id: string; name: string; periodStart?: string; periodEnd?: string } | null;
  activeFile: { fileName: string; analyzedAt?: string; count: number; flagged: number; threshold: number; model: boolean } | null;
  files: { fileName: string; analyzedAt?: string; count: number; flagged: number; high: number; medium: number; reviewed: number; active: boolean }[];
  rules: { id: string; label: string; description: string; severity: string; rationale: string; hits: number }[];
  rows: CompactRow[];
  reviews: { id: string; decision: string; comments: string; submittedAt: string }[];
}

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

function compact(r: ScoredTx): CompactRow {
  return {
    id: rowKey(r),
    supplier: str(r.supplier),
    department: str(r.department),
    category: str(r.itemCategory),
    method: str(r.procurementMethod),
    status: str(r.status),
    orderDate: str(r.orderDate),
    deliveryDate: str(r.deliveryDate),
    qty: num(r.quantity),
    unitPrice: num(r.unitPrice),
    negPrice: num(r.negotiatedPrice),
    value: num(r.totalAmount),
    level: r.riskLevel === "HIGH" || r.riskLevel === "MEDIUM" ? r.riskLevel : "LOW",
    score: num(r.riskScore),
    flagged: !!r.isAnomaly,
    rules: (r.rules ?? []).map((h) => h.id),
    reasons: r.modelReasons ?? [],
    short: r.isAnomaly ? shortReason(r) : "",
  };
}

const idOf = (a: AnalysisResult) => a.id ?? a.fileName ?? "";

/** Build the assistant context for the signed-in department's current audit. */
export async function buildAssistantContext(): Promise<AssistantContext> {
  await Promise.all([whenAnalysesReady(), whenReviewsReady()]);
  const active = loadAnalysis();
  const audit = getAudit(currentAuditId());
  const files = listAnalyses().map((a) => {
    let high = 0, medium = 0;
    for (const r of a.results) {
      if (r.riskLevel === "HIGH") high++;
      else if (r.riskLevel === "MEDIUM") medium++;
    }
    return {
      fileName: a.fileName ?? a.id, analyzedAt: a.analyzedAt, count: a.count, flagged: a.anomalies,
      high, medium, reviewed: reviewsFor(a.id).size, active: !!active && idOf(active) === a.id,
    };
  });
  const reviews = active
    ? [...reviewsFor(idOf(active)).values()].map((r) => ({ id: r.rowKey, decision: r.decision, comments: r.comments, submittedAt: r.submittedAt }))
    : [];
  return {
    department: currentDepartment(),
    audit: audit ? { id: audit.id, name: audit.name, periodStart: audit.periodStart, periodEnd: audit.periodEnd } : null,
    activeFile: active
      ? { fileName: active.fileName ?? "uploaded file", analyzedAt: active.analyzedAt, count: active.count, flagged: active.anomalies, threshold: active.threshold, model: !!active.model }
      : null,
    files,
    rules: active?.model?.rules.map((r) => ({ id: r.id, label: r.label, description: r.description, severity: r.severity, rationale: r.rationale, hits: r.hits })) ?? [],
    rows: active ? active.results.map(compact) : [],
    reviews,
  };
}
