"use client";
import Link from "next/link";
import Card from "@/components/ui/Card";
import Badge, { RiskBadge } from "@/components/ui/Badge";
import { useActiveAnalysis, useReviews } from "@/lib/use-analysis";
import { findRow, investigationHint, rowCells, rowReasons } from "@/lib/analysis-derive";
import { useSession } from "@/lib/session";
import { APPROVAL_FIELD_LABELS, approveValue, useApprovals, type ApprovalField } from "@/lib/approvals";
import FindingExplanation from "./FindingExplanation";
import InvestigationGuidance from "./InvestigationGuidance";

/** Investigation for one row of the active analysis: original cells + score + finding + guidance. */
export default function InvestigationView({ poId }: { poId: string }) {
  const { analysis, ready } = useActiveAnalysis();
  const row = findRow(analysis, poId);
  const hint = row ? investigationHint(analysis, row).toString() : "";
  const review = useReviews(analysis?.id ?? analysis?.fileName).get(poId) ?? null;
  const department = useSession()?.department ?? "";
  const approvals = useApprovals(department);

  if (!ready) {
    return <Card className="p-8 text-center"><p className="text-sm text-zinc-500">Loading analysis…</p></Card>;
  }

  return (
    <>
      {row ? (
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-3">
            <RiskBadge level={row.riskLevel} />
            <span className="text-sm text-zinc-700">
              Score <span className="font-semibold text-zinc-900">{Number(row.riskScore).toFixed(3)}</span>
            </span>
            <span className="text-xs text-zinc-500">
              {analysis?.fileName} · row {row.rowIndex + 1}
            </span>
          </div>
          {row.rules ? (
            <>
              <div className="mt-3">
                <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                  Audit rules triggered ({row.rules.length})
                </p>
                {row.rules.length === 0 ? (
                  <p className="mt-1 text-sm text-zinc-500">None — no deterministic audit rule is violated.</p>
                ) : (
                  <ul className="mt-1 space-y-2">
                    {row.rules.map((h) => (
                      <li key={h.id} className="text-sm text-zinc-700">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-zinc-900">{h.id}</span>
                          <Badge variant={h.severity === "medium" ? "warning" : "danger"}>{h.severity}</Badge>
                          {h.excused && <Badge variant="neutral">excused</Badge>}
                          <span className="font-medium text-zinc-900">{h.description}</span>
                        </div>
                        {h.rationale && <p className="mt-0.5 text-xs text-zinc-500">{h.rationale}</p>}
                        {h.unknownValues && Object.entries(h.unknownValues).map(([field, value]) => {
                          const approved = (approvals[field as ApprovalField] ?? []).includes(value);
                          return (
                            <div key={field} className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                              <span className="text-zinc-600">
                                {APPROVAL_FIELD_LABELS[field as ApprovalField] ?? field} <span className="font-medium text-zinc-900">“{value}”</span> is not in the approved history.
                              </span>
                              {approved ? (
                                <span className="text-emerald-700">Approved for {department} — re-upload the file to apply.</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => approveValue(department, field as ApprovalField, value)}
                                  className="font-medium text-blue-600 hover:text-blue-700"
                                >
                                  Approve for {department}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="mt-3">
                <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                  Model signals{row.detectorsAgreeing !== undefined ? ` · ${row.detectorsAgreeing} of 4 detectors agree` : ""}
                </p>
                <ul className="mt-1 space-y-1">
                  {(row.modelReasons?.length ? row.modelReasons : ["No single field is extreme for this row"]).map((r) => (
                    <li key={r} className="flex items-start gap-2 text-sm text-zinc-700">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-zinc-400" />{r}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Why it was flagged</p>
              <ul className="mt-1 space-y-1">
                {(rowReasons(row).length ? rowReasons(row) : ["Statistical outlier across numeric measures"]).map((r) => (
                  <li key={r} className="flex items-start gap-2 text-sm text-zinc-700">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-zinc-400" />{r}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            {rowCells(analysis, row).map((c) => (
              <div key={c.column}>
                <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{c.column}</p>
                <p className="text-sm text-zinc-900 break-words">{c.value || "—"}</p>
              </div>
            ))}
          </div>
          {review && (
            <div className="mt-4 rounded-md border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                Auditor review · {review.decision} · {new Date(review.submittedAt).toLocaleDateString()}
              </p>
              <p className="mt-1 text-sm text-zinc-700">{review.comments || "No comments provided."}</p>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-4">
            <Link
              href={`/evidence-matching?poId=${encodeURIComponent(poId)}`}
              className="text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              Cross-check against documents
            </Link>
            {row.isAnomaly && (
              <Link
                href={`/auditor-reviews?finding=${encodeURIComponent(poId)}`}
                className="text-xs font-medium text-blue-600 hover:text-blue-700"
              >
                {review ? "View / change review" : "Review this finding"}
              </Link>
            )}
          </div>
        </Card>
      ) : (
        <Card className="p-8 text-center">
          <p className="text-sm text-zinc-500">
            {analysis
              ? `Row "${poId}" is not in the active file (${analysis.fileName ?? "uploaded dataset"}). Switch files on the Transactions page.`
              : "No transaction data available. Upload a transaction file on the Transactions page."}
          </p>
        </Card>
      )}

      {/* Only for a real row of this department's active file: the server has no other data. */}
      {row && (
        <>
          {/* Full-context finding: row + anomaly + OCR + guidance */}
          <FindingExplanation poId={poId} hint={hint} />

          {/* Suspicious transaction -> auto audit-guidance retrieval */}
          <InvestigationGuidance poId={poId} hint={hint} />
        </>
      )}
    </>
  );
}
