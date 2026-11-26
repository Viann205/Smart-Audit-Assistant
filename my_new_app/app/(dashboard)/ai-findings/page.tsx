"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import Card from "@/components/ui/Card";
import PageHeader from "@/components/ui/PageHeader";
import Badge, { RiskBadge } from "@/components/ui/Badge";
import { useActiveAnalysis, useReviews } from "@/lib/use-analysis";
import { applyReviews, deriveFindings, reviewBucket, REVIEW_BUCKETS, type ReviewBucket } from "@/lib/analysis-derive";

const PAGE_SIZE = 25;

const BUCKET_VARIANT: Record<ReviewBucket, "warning" | "info" | "success" | "danger" | "neutral"> = {
  Pending: "warning",
  "Evidence requested": "info",
  Accepted: "success",
  Modified: "neutral",
  Rejected: "danger",
};

export default function AIFindingsPage() {
  const { analysis, ready } = useActiveAnalysis();
  const reviews = useReviews(analysis?.id ?? analysis?.fileName);
  const findings = useMemo(() => applyReviews(deriveFindings(analysis), reviews), [analysis, reviews]);
  const [bucket, setBucketRaw] = useState<ReviewBucket | "All">("All");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const setBucket = (b: ReviewBucket | "All") => { setBucketRaw(b); setLimit(PAGE_SIZE); };

  const counts = useMemo(() => {
    const c = new Map<ReviewBucket, number>();
    for (const f of findings) c.set(reviewBucket(f), (c.get(reviewBucket(f)) ?? 0) + 1);
    return c;
  }, [findings]);
  const visible = useMemo(
    () => (bucket === "All" ? findings : findings.filter((f) => reviewBucket(f) === bucket)),
    [findings, bucket]
  );

  return (
    <div>
      <PageHeader
        title="AI FINDINGS"
        subtitle={
          analysis
            ? `Draft findings for ${findings.length} anomalous rows in ${analysis.fileName ?? "the uploaded dataset"}.`
            : "Draft findings generated from transaction risk analysis."
        }
        badge={
          <Badge variant="warning">DRAFT — REQUIRES AUDITOR REVIEW</Badge>
        }
      />

      {findings.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {(["All", ...REVIEW_BUCKETS] as const).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBucket(b)}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                bucket === b ? "bg-zinc-900 text-white" : "border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              {b} ({b === "All" ? findings.length : counts.get(b) ?? 0})
            </button>
          ))}
        </div>
      )}

      <div className="space-y-4">
        {visible.length === 0 && (
          <Card className="p-8 text-center">
            <p className="text-sm text-zinc-500">
              {!ready
                ? "Loading analysis…"
                : findings.length > 0
                  ? "No findings with this review status."
                  : analysis
                    ? "No anomalous rows in the active dataset, so no findings were drafted."
                    : "No findings yet. Upload a transaction file on the Transactions page; findings are drafted for every anomalous row."}
            </p>
          </Card>
        )}
        {visible.slice(0, limit).map((finding) => {
          const b = reviewBucket(finding);
          const edited = finding.review?.decision === "Modify";
          return (
            <Card key={finding.findingId} className="p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-sm font-semibold text-zinc-900">
                      {finding.findingId}
                    </span>
                    <RiskBadge level={finding.riskLevel} />
                    <Badge variant={BUCKET_VARIANT[b]}>{b === "Pending" ? finding.status : b}</Badge>
                  </div>

                  <div className="mt-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                      Transaction
                    </p>
                    <Link
                      href={`/investigation/${encodeURIComponent(finding.poId)}`}
                      className="mt-1 text-sm font-medium text-blue-600 hover:text-blue-700"
                    >
                      {finding.poId}
                    </Link>
                  </div>

                  <div className="mt-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                      Issue{edited && finding.issue !== finding.originalIssue ? " — edited by auditor" : ""}
                    </p>
                    <p className="mt-1 text-sm font-medium text-zinc-900">
                      {finding.issue}
                    </p>
                  </div>

                  <div className="mt-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                      Evidence
                    </p>
                    <ul className="mt-1 space-y-1">
                      {finding.evidence.map((item, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm text-zinc-600">
                          <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-zinc-400" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                      Recommended Audit Procedure{edited && finding.recommendedProcedure !== finding.originalProcedure ? " — edited by auditor" : ""}
                    </p>
                    <p className="mt-1 text-sm text-zinc-700">
                      {finding.recommendedProcedure}
                    </p>
                  </div>

                  {finding.review && (
                    <div className="mt-3 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                        Auditor review · {finding.review.decision} · {new Date(finding.review.submittedAt).toLocaleDateString()}
                      </p>
                      <p className="mt-1 text-sm text-zinc-700">{finding.review.comments || "No comments provided."}</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 border-t border-zinc-100 pt-4">
                <Link
                  href={`/auditor-reviews?finding=${encodeURIComponent(finding.poId)}`}
                  className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-medium ${
                    finding.review
                      ? "border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"
                      : "bg-zinc-900 text-white hover:bg-zinc-800"
                  }`}
                >
                  {finding.review ? "View / change review" : "Review Finding"}
                </Link>
              </div>
            </Card>
          );
        })}
        {visible.length > limit && (
          <button
            type="button"
            onClick={() => setLimit((l) => l + PAGE_SIZE)}
            className="w-full rounded-md border border-zinc-200 bg-white py-2 text-xs font-medium text-blue-600 hover:bg-zinc-50"
          >
            Showing {limit} of {visible.length} — show {Math.min(PAGE_SIZE, visible.length - limit)} more
          </button>
        )}
      </div>
    </div>
  );
}
