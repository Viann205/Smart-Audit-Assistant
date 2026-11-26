"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Card from "@/components/ui/Card";
import Badge, { RiskBadge } from "@/components/ui/Badge";
import { useActiveAnalysis, useReviews } from "@/lib/use-analysis";
import {
  applyReviews,
  deriveFindings,
  reviewBucket,
  REVIEW_BUCKETS,
  type ReviewBucket,
  type ReviewedFinding,
} from "@/lib/analysis-derive";
import { deleteReview, saveReview, type ReviewDecision } from "@/lib/review-store";

const DECISIONS: ReviewDecision[] = ["Accept", "Modify", "Reject", "Request Additional Evidence"];
const PAGE_SIZE = 50;

const BUCKET_VARIANT: Record<ReviewBucket, "warning" | "info" | "success" | "danger" | "neutral"> = {
  Pending: "warning",
  "Evidence requested": "info",
  Accepted: "success",
  Modified: "neutral",
  Rejected: "danger",
};

export default function ReviewWorkspace() {
  const sp = useSearchParams();
  const { analysis, ready } = useActiveAnalysis();
  const analysisId = analysis?.id ?? analysis?.fileName ?? "";
  const reviews = useReviews(analysisId || undefined);
  const findings = useMemo(() => applyReviews(deriveFindings(analysis), reviews), [analysis, reviews]);

  const [bucket, setBucketRaw] = useState<ReviewBucket | "All">("Pending");
  const [search, setSearchRaw] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const setBucket = (b: ReviewBucket | "All") => { setBucketRaw(b); setLimit(PAGE_SIZE); };
  const setSearch = (s: string) => { setSearchRaw(s); setLimit(PAGE_SIZE); };

  // Finding opened from AI Findings (?finding=<row>) unless the auditor picks another one.
  const linked = sp.get("finding") ?? "";
  const [picked, setPicked] = useState<{ link: string; key: string } | null>(null);
  const selectedKey = picked && picked.link === linked ? picked.key : linked;
  const select = (key: string) => setPicked({ link: linked, key });
  const selected = findings.find((f) => f.poId === selectedKey) ?? null;

  const counts = useMemo(() => {
    const c = new Map<ReviewBucket, number>();
    for (const f of findings) c.set(reviewBucket(f), (c.get(reviewBucket(f)) ?? 0) + 1);
    return c;
  }, [findings]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return findings.filter((f) =>
      (bucket === "All" || reviewBucket(f) === bucket) &&
      (!q || f.poId.toLowerCase().includes(q) || f.findingId.toLowerCase().includes(q) || f.issue.toLowerCase().includes(q))
    );
  }, [findings, bucket, search]);

  function nextPending() {
    const start = selected ? findings.indexOf(selected) + 1 : 0;
    const next = [...findings.slice(start), ...findings.slice(0, start)]
      .find((f) => reviewBucket(f) === "Pending" && f !== selected);
    if (next) select(next.poId);
  }

  if (!ready) {
    return <Card className="p-8 text-center"><p className="text-sm text-zinc-500">Loading findings…</p></Card>;
  }
  if (findings.length === 0) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-zinc-500">
          {analysis
            ? "The active file has no anomalous rows, so there are no findings to review."
            : "No findings to review yet. Upload a transaction file on the Transactions page; its draft findings appear here."}
        </p>
        {!analysis && (
          <Link href="/transactions" className="mt-4 inline-block rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700">
            Upload transaction file
          </Link>
        )}
      </Card>
    );
  }

  const reviewed = findings.length - (counts.get("Pending") ?? 0);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-500">
        <span>
          <span className="font-medium text-zinc-700">{analysis?.fileName}</span> · {reviewed} of {findings.length} findings reviewed
        </span>
        <div className="h-1.5 w-40 overflow-hidden rounded-full bg-zinc-200">
          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${(reviewed / findings.length) * 100}%` }} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Finding queue */}
        <div className="lg:col-span-1">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {(["All", ...REVIEW_BUCKETS] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBucket(b)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  bucket === b ? "bg-zinc-900 text-white" : "border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                {b} ({b === "All" ? findings.length : counts.get(b) ?? 0})
              </button>
            ))}
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search finding, row or issue…"
            aria-label="Search findings"
            className="mb-3 h-9 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
          />
          <div className="space-y-2">
            {visible.slice(0, limit).map((f) => (
              <button
                key={f.poId}
                type="button"
                onClick={() => select(f.poId)}
                className={`w-full rounded-lg border p-3 text-left transition-colors ${
                  selected?.poId === f.poId ? "border-zinc-900 bg-zinc-50" : "border-zinc-200 bg-white hover:bg-zinc-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-zinc-900">{f.findingId}</span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant={BUCKET_VARIANT[reviewBucket(f)]}>{reviewBucket(f)}</Badge>
                    <RiskBadge level={f.riskLevel} />
                  </div>
                </div>
                <p className="mt-1.5 line-clamp-2 text-sm text-zinc-700">{f.issue}</p>
                <p className="mt-1 text-xs text-zinc-500">{f.poId}</p>
              </button>
            ))}
            {visible.length === 0 && (
              <p className="rounded-lg border border-dashed border-zinc-200 p-4 text-center text-xs text-zinc-500">
                No findings in this view.
              </p>
            )}
            {visible.length > limit && (
              <button
                type="button"
                onClick={() => setLimit((l) => l + PAGE_SIZE)}
                className="w-full rounded-md border border-zinc-200 bg-white py-2 text-xs font-medium text-blue-600 hover:bg-zinc-50"
              >
                Showing {limit} of {visible.length} — show more
              </button>
            )}
          </div>
        </div>

        {/* Finding detail + decision */}
        <div className="space-y-6 lg:col-span-2">
          {selected ? (
            <>
              <FindingDetail finding={selected} />
              <ReviewForm
                key={`${selected.poId}|${selected.review?.submittedAt ?? "new"}`}
                finding={selected}
                onSave={(decision, comments, editedIssue, editedProcedure) =>
                  saveReview({
                    analysisId,
                    rowKey: selected.poId,
                    findingId: selected.findingId,
                    decision,
                    comments,
                    ...(decision === "Modify" ? { editedIssue, editedProcedure } : {}),
                  })
                }
                onReopen={() => deleteReview(analysisId, selected.poId)}
                onNext={(counts.get("Pending") ?? 0) > (reviewBucket(selected) === "Pending" ? 1 : 0) ? nextPending : undefined}
              />
            </>
          ) : (
            <Card className="p-8 text-center">
              <p className="text-sm text-zinc-500">Select a finding from the queue to review it.</p>
              {(counts.get("Pending") ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={nextPending}
                  className="mt-4 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
                >
                  Start with the highest-risk pending finding
                </button>
              )}
            </Card>
          )}

          <div className="rounded-md border border-zinc-200 bg-zinc-50 p-4">
            <p className="text-xs text-zinc-500">
              AI-generated findings are recommendations only. Final decisions are made by the auditor.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function FindingDetail({ finding }: { finding: ReviewedFinding }) {
  const edited = finding.review?.decision === "Modify";
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-sm font-semibold text-zinc-900">{finding.findingId}</span>
        <RiskBadge level={finding.riskLevel} />
        <Badge variant={BUCKET_VARIANT[reviewBucket(finding)]}>{finding.status}</Badge>
        {finding.evidenceRequested && <Badge variant="info">Evidence requested</Badge>}
        <Link
          href={`/investigation/${encodeURIComponent(finding.poId)}`}
          className="ml-auto text-xs font-medium text-blue-600 hover:text-blue-700"
        >
          Open investigation ({finding.poId})
        </Link>
      </div>

      <div className="mt-4">
        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
          Issue{edited && finding.issue !== finding.originalIssue ? " — edited by auditor" : ""}
        </p>
        <p className="mt-1 text-sm font-medium text-zinc-900">{finding.issue}</p>
        {edited && finding.issue !== finding.originalIssue && (
          <p className="mt-1 text-xs text-zinc-500">AI draft: {finding.originalIssue}</p>
        )}
      </div>

      <div className="mt-4">
        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Evidence</p>
        <ul className="mt-1 space-y-1">
          {finding.evidence.map((item, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-zinc-600">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-zinc-400" />
              {item}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4">
        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
          Recommended Audit Procedure{edited && finding.recommendedProcedure !== finding.originalProcedure ? " — edited by auditor" : ""}
        </p>
        <p className="mt-1 text-sm text-zinc-700">{finding.recommendedProcedure}</p>
        {edited && finding.recommendedProcedure !== finding.originalProcedure && (
          <p className="mt-1 text-xs text-zinc-500">AI draft: {finding.originalProcedure}</p>
        )}
      </div>
    </Card>
  );
}

function ReviewForm({
  finding,
  onSave,
  onReopen,
  onNext,
}: {
  finding: ReviewedFinding;
  onSave: (decision: ReviewDecision, comments: string, editedIssue: string, editedProcedure: string) => void;
  onReopen: () => void;
  onNext?: () => void;
}) {
  const existing = finding.review;
  const [editing, setEditing] = useState(!existing);
  const [decision, setDecision] = useState<ReviewDecision | null>(existing?.decision ?? null);
  const [comments, setComments] = useState(existing?.comments ?? "");
  const [issue, setIssue] = useState(existing?.editedIssue ?? finding.originalIssue);
  const [procedure, setProcedure] = useState(existing?.editedProcedure ?? finding.originalProcedure);
  const [error, setError] = useState("");

  function handleSubmit(e: { preventDefault(): void }) {
    e.preventDefault();
    if (!decision) return;
    if (decision !== "Accept" && !comments.trim()) {
      setError(`Add a comment explaining the "${decision}" decision.`);
      return;
    }
    if (decision === "Modify" && (!issue.trim() || !procedure.trim())) {
      setError("The modified issue and procedure can't be empty.");
      return;
    }
    onSave(decision, comments.trim(), issue.trim(), procedure.trim());
  }

  if (existing && !editing) {
    return (
      <Card className="p-5">
        <h3 className="text-sm font-semibold text-zinc-900">AUDITOR DECISION</h3>
        <div className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-sm font-medium text-emerald-700">Decision: {existing.decision}</p>
          <p className="mt-1 text-xs text-emerald-700">{existing.comments || "No comments provided."}</p>
          <p className="mt-2 text-xs text-emerald-600">Saved {new Date(existing.submittedAt).toLocaleString()}</p>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing(true)} className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
            Change decision
          </button>
          <button type="button" onClick={onReopen} className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
            Reopen (back to pending)
          </button>
          {onNext && (
            <button type="button" onClick={onNext} className="ml-auto rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800">
              Next pending finding →
            </button>
          )}
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-zinc-900">AUDITOR DECISION</h3>
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {DECISIONS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => { setDecision(d); setError(""); }}
              aria-pressed={decision === d}
              className={`rounded-md border px-4 py-2.5 text-sm font-medium transition-colors ${
                decision === d ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              {d}
            </button>
          ))}
        </div>

        {decision === "Modify" && (
          <div className="space-y-3 rounded-md border border-zinc-200 bg-zinc-50 p-3">
            <p className="text-xs text-zinc-500">Edit the AI draft. Your wording replaces it on AI Findings; the original stays visible.</p>
            <div>
              <label htmlFor="edit-issue" className="mb-1 block text-xs font-medium text-zinc-500">Issue</label>
              <textarea
                id="edit-issue"
                value={issue}
                onChange={(e) => setIssue(e.target.value)}
                rows={2}
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
              />
            </div>
            <div>
              <label htmlFor="edit-procedure" className="mb-1 block text-xs font-medium text-zinc-500">Recommended audit procedure</label>
              <textarea
                id="edit-procedure"
                value={procedure}
                onChange={(e) => setProcedure(e.target.value)}
                rows={3}
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="comments" className="mb-1 block text-xs font-medium text-zinc-500">
            Auditor Comments{decision && decision !== "Accept" ? " (required)" : ""}
          </label>
          <textarea
            id="comments"
            value={comments}
            onChange={(e) => { setComments(e.target.value); setError(""); }}
            rows={4}
            placeholder="Add your professional assessment..."
            className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
          />
        </div>

        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={!decision}
            className="h-10 rounded-md bg-zinc-900 px-6 text-sm font-medium text-white hover:bg-zinc-800 disabled:pointer-events-none disabled:opacity-50"
          >
            {existing ? "Update Review" : "Submit Review"}
          </button>
          {existing && (
            <button type="button" onClick={() => setEditing(false)} className="h-10 rounded-md border border-zinc-300 bg-white px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
              Cancel
            </button>
          )}
        </div>
      </form>
    </Card>
  );
}
