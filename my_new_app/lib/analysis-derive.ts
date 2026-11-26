import { analysisAuditId, type AnalysisResult, type PeriodCheck, type ScoredTx } from "@/lib/analysis-store";
import type { AuditFinding, RiskAlert, RiskLevel } from "@/lib/types";
import type { ReviewDecision, StoredReview } from "@/lib/review-store";
import { RULE_PROCEDURES } from "@/lib/rule-procedures";

/**
 * Views derived from the active transaction analysis, so Risk Alerts,
 * AI Findings and Investigation all reflect the uploaded dataset.
 */

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Stable row id used in links (/investigation/<id>), matching the transaction table. */
export function rowKey(r: ScoredTx): string {
  return str(r.poId) || str(r.rowLabel) || `ROW-${r.rowIndex}`;
}

export function findRow(a: AnalysisResult | null, id: string): ScoredTx | null {
  return a?.results.find((r) => rowKey(r) === id) ?? null;
}

function level(r: ScoredTx): RiskLevel {
  const l = str(r.riskLevel);
  return l === "HIGH" || l === "MEDIUM" ? l : "LOW";
}

/** Individual scorer reasons ("Amount: negative value"), minus placeholders. */
export function rowReasons(r: ScoredTx): string[] {
  return str(r.riskReason)
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s && s !== "None" && s !== "Flagged by dynamic model");
}

/** First two category values: the closest generic stand-ins for supplier / department. */
function groupLabels(r: ScoredTx): [string, string] {
  const cats = r.categoryColumns ?? [];
  return [
    str(r.supplier) || str(r[`col:${cats[0]}`]),
    str(r.department) || str(r[`col:${cats[1]}`]),
  ];
}

/** Original cells as "Header: value" pairs, in file order. */
export function rowCells(a: AnalysisResult | null, r: ScoredTx): { column: string; value: string }[] {
  const cols = a?.columnsDetected?.length
    ? a.columnsDetected
    : Object.keys(r).filter((k) => k.startsWith("col:")).map((k) => k.slice(4));
  return cols.map((c) => ({ column: c, value: str(r[`col:${c}`]) }));
}

function byScore(a: ScoredTx, b: ScoredTx) {
  return num(b.riskScore) - num(a.riskScore);
}

export function deriveRiskAlerts(a: AnalysisResult | null): RiskAlert[] {
  if (!a) return [];
  const raised = (a.analyzedAt ?? new Date().toISOString()).slice(0, 10);
  return a.results
    .filter((r) => level(r) !== "LOW")
    .sort(byScore)
    .map((r) => {
      const [g1, g2] = groupLabels(r);
      return {
        poId: rowKey(r),
        supplier: g1,
        department: g2,
        riskScore: num(r.riskScore),
        riskLevel: level(r),
        primaryReason: rowReasons(r)[0] ?? "Statistical outlier across numeric measures",
        status: "Open",
        dateRaised: raised,
      };
    });
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Audit procedure suggested for one scorer reason ("<column>: <kind>"). */
export function procedureFor(reason: string): string {
  const [col, kind = ""] = reason.split(/:\s*/, 2);
  if (kind.includes("negative")) return `Vouch the negative ${col} to source documents (credit note, reversal, refund) and confirm it was authorised.`;
  if (kind.includes("zero")) return `Confirm why ${col} is zero: check for unrecorded amounts, free-of-charge items or data-entry errors.`;
  if (kind.includes("rare")) return `Confirm the unusual ${col} value is valid against master data and that the transaction was approved.`;
  if (kind.includes("future")) return `Investigate the future-dated ${col}: check for pre-dating, cut-off errors or data-entry mistakes.`;
  return "Vouch the transaction to supporting documents (PO, invoice, GRN, approval) and confirm amounts against agreed terms.";
}

/** Draft findings for every anomalous row, highest risk first. */
const SEVERITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2 };

export function deriveFindings(a: AnalysisResult | null): AuditFinding[] {
  if (!a) return [];
  const numCols = a.schema?.numericColumns ?? [];
  const medians = new Map<string, number | null>();
  for (const c of numCols) {
    medians.set(c, median(a.results.map((r) => Number(r[`col:${c}`])).filter(Number.isFinite)));
  }
  return a.results
    .filter((r) => r.isAnomaly)
    .sort(byScore)
    .map((r, i) => {
      const reasons = rowReasons(r);
      const rules = [...(r.rules ?? [])].sort((x, y) => (SEVERITY_ORDER[x.severity] ?? 9) - (SEVERITY_ORDER[y.severity] ?? 9));
      const evidence = r.rules
        ? [
            `Anomaly score ${num(r.riskScore).toFixed(3)} (${level(r)}); model flag threshold ${a.threshold.toFixed(3)}${r.detectorsAgreeing !== undefined ? `; ${r.detectorsAgreeing} of 4 detectors agree` : ""}.`,
            ...rules.map((h) => `Audit rule ${h.id} (${h.severity}${h.excused ? ", excused by an approved exception" : ""}) — ${h.description}. ${h.rationale}`),
            ...(r.modelReasons ?? []).map((x) => `Model signal — ${x}.`),
          ]
        : [
            `Anomaly score ${num(r.riskScore).toFixed(3)} (${level(r)}) against threshold ${a.threshold.toFixed(2)}.`,
            ...reasons.map((x) => `Scorer flag — ${x}.`),
          ];
      for (const c of numCols) {
        const v = Number(r[`col:${c}`]);
        const m = medians.get(c);
        if (Number.isFinite(v) && m !== null && m !== undefined) {
          evidence.push(`${c} = ${v.toLocaleString()} (dataset median ${m.toLocaleString()}).`);
        }
      }
      const procedures = rules.length
        ? Array.from(new Set(rules.map((h) => RULE_PROCEDURES[h.id] ?? procedureFor(""))))
        : Array.from(new Set((reasons.length ? reasons : [""]).map(procedureFor)));
      const issue = rules.length
        ? rules[0].description + (rules.length > 1 ? ` (+${rules.length - 1} more rule${rules.length > 2 ? "s" : ""})` : "")
        : r.modelReasons?.length
          ? `Unusual transaction: ${r.modelReasons[0]}`
          : reasons[0]
            ? `Unusual ${reasons[0].replace(/:\s*/, " — ")}`
            : "Statistical outlier across numeric measures";
      return {
        findingId: `FND-${String(i + 1).padStart(4, "0")}`,
        poId: rowKey(r),
        riskLevel: level(r),
        issue,
        evidence,
        recommendedProcedure: procedures.join(" "),
        status: "Pending Auditor Review",
      };
    });
}

/** A draft finding with the auditor's review (if any) applied. */
export interface ReviewedFinding extends AuditFinding {
  review: StoredReview | null;
  evidenceRequested: boolean;
  /** AI wording before an auditor "Modify" edit. */
  originalIssue: string;
  originalProcedure: string;
}

export type ReviewBucket = "Pending" | "Evidence requested" | "Accepted" | "Modified" | "Rejected";
export const REVIEW_BUCKETS: ReviewBucket[] = ["Pending", "Evidence requested", "Accepted", "Modified", "Rejected"];

const STATUS_BY_DECISION: Record<ReviewDecision, AuditFinding["status"]> = {
  Accept: "Accepted",
  Modify: "Modified",
  Reject: "Rejected",
  "Request Additional Evidence": "Pending Auditor Review",
};

export function applyReviews(findings: AuditFinding[], reviews: Map<string, StoredReview>): ReviewedFinding[] {
  return findings.map((f) => {
    const review = reviews.get(f.poId) ?? null;
    const modified = review?.decision === "Modify";
    return {
      ...f,
      status: review ? STATUS_BY_DECISION[review.decision] : f.status,
      issue: (modified && review?.editedIssue) || f.issue,
      recommendedProcedure: (modified && review?.editedProcedure) || f.recommendedProcedure,
      review,
      evidenceRequested: review?.decision === "Request Additional Evidence",
      originalIssue: f.issue,
      originalProcedure: f.recommendedProcedure,
    };
  });
}

export function reviewBucket(f: ReviewedFinding): ReviewBucket {
  if (f.evidenceRequested) return "Evidence requested";
  if (!f.review) return "Pending";
  return f.status === "Accepted" ? "Accepted" : f.status === "Modified" ? "Modified" : "Rejected";
}

/** Date columns that may legitimately fall after the audit period. */
const SECONDARY_DATE = /deliver|due|expir|settle|receiv|paid|payment_date|closed/i;

/**
 * Rows dated outside the audit period, using the file's transaction date:
 * the first date column that isn't a delivery / due / expiry style date
 * (those may legitimately fall after the period). Unparseable dates are not counted.
 */
export function checkPeriod(a: AnalysisResult, periodStart?: string, periodEnd?: string): PeriodCheck | null {
  const dateCols = a.schema?.dateColumns ?? [];
  const column = dateCols.find((c) => !SECONDARY_DATE.test(c)) ?? dateCols[0];
  if (!column || !periodStart || !periodEnd) return null;
  const start = Date.parse(`${periodStart}T00:00:00`);
  const end = Date.parse(`${periodEnd}T23:59:59`);
  let outside = 0;
  let checked = 0;
  for (const r of a.results) {
    const t = Date.parse(str(r[`col:${column}`]));
    if (Number.isNaN(t)) continue;
    checked++;
    if (t < start || t > end) outside++;
  }
  return { column, outside, checked, periodStart, periodEnd };
}

/** Plain wording for each audit rule (model/audit_rules.yaml ids). */
const RULE_SHORT: Record<string, string> = {
  R01: "Price above list price",
  R02: "Delivered before it was ordered",
  R03: "Delivered, no delivery date",
  R04: "Missing or invalid order date",
  R05: "Delivered, never inspected",
  R06: "Defective goods accepted",
  R07: "Possible split purchase",
  R08: "Direct purchase over tender limit",
  R09: "Possible duplicate order",
  R10: "Unknown counterparty",
};

const UNKNOWN_FIELD_SHORT: Record<string, string> = {
  Supplier: "Unknown supplier",
  Department: "Unknown department",
  Item_Category: "Unknown item category",
  Procurement_Method: "Unknown procurement method",
};

/** Plain wording for the model's "<feature> unusually high/low" reasons (audit_model.FEATURE_LABELS). */
const SIGNAL_SHORT: Record<string, [high: string, low: string]> = {
  "delivery lead time": ["Very slow delivery", "Unusually fast delivery"],
  "order quantity": ["Unusually large quantity", "Unusually small quantity"],
  "unit (list) price": ["Unusually high unit price", "Unusually low unit price"],
  "negotiated discount": ["Unusually large discount", "Little or no discount"],
  "total order value": ["Unusually high order value", "Unusually low order value"],
  "defective-unit rate": ["High defect rate", "Unusually low defect rate"],
  "price vs. same supplier/category": ["Priced above similar orders", "Priced below similar orders"],
};

function shortSignal(reason: string): string {
  if (reason.startsWith("unusual combination")) return "Unusual mix of values";
  for (const [feature, [high, low]] of Object.entries(SIGNAL_SHORT)) {
    if (reason.startsWith(`${feature} unusually high`)) return high;
    if (reason.startsWith(`${feature} unusually low`)) return low;
  }
  return reason.replace(/\s*\(.*\)$/, "");
}

/**
 * One short, plain reason a row was flagged, e.g. "Price above list price"
 * or "Unusually high order value (+2 more)". The most severe audit rule wins;
 * otherwise the model's strongest signal. Full detail stays in riskReason.
 */
export function shortReason(r: ScoredTx): string {
  const rules = [...(r.rules ?? [])].sort((x, y) => (SEVERITY_ORDER[x.severity] ?? 9) - (SEVERITY_ORDER[y.severity] ?? 9));
  const signals = r.modelReasons ?? [];
  const total = rules.length + signals.length;
  let main: string;
  if (rules.length) {
    const top = rules[0];
    const unknownField = top.unknownValues ? Object.keys(top.unknownValues)[0] : undefined;
    main = (unknownField && UNKNOWN_FIELD_SHORT[unknownField]) || RULE_SHORT[top.id] || top.label;
  } else if (signals.length) {
    main = shortSignal(signals[0]);
  } else {
    // Older analyses (before the procurement audit model) have only free-text reasons.
    const first = rowReasons(r)[0];
    return first ? first.charAt(0).toUpperCase() + first.slice(1) : "Statistical outlier";
  }
  return total > 1 ? `${main} (+${total - 1} more)` : main;
}

/** Order fields the procurement audit model's group rules compare (rule_engine.HISTORY_COLUMNS). */
const HISTORY_COLUMNS = ["PO_ID", "Department", "Supplier", "Item_Category", "Order_Date", "Quantity", "Unit_Price", "Negotiated_Price"];

/**
 * Earlier orders from analyses the procurement audit model scored, so its
 * split-purchase / duplicate rules can see orders from previous uploads.
 */
export function orderHistory(analyses: AnalysisResult[]): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const a of analyses) {
    if (!a.model) continue;
    for (const r of a.results) {
      if (!str(r["col:PO_ID"])) continue;
      out.push(Object.fromEntries(HISTORY_COLUMNS.map((c) => [c, str(r[`col:${c}`])])));
    }
  }
  return out;
}

/** Compact row context sent to the investigation APIs (server can't read browser storage). */
export function investigationHint(a: AnalysisResult | null, r: ScoredTx): URLSearchParams {
  const cells = rowCells(a, r).filter((c) => c.value).slice(0, 12);
  return new URLSearchParams({
    reason: rowReasons(r).join("; ") || "Statistical outlier across numeric measures",
    level: level(r),
    score: String(num(r.riskScore)),
    summary: cells.map((c) => `${c.column}: ${c.value}`).join(" | "),
    department: a?.department ?? "Procurement",
    audit: a ? analysisAuditId(a) : "",
  });
}
