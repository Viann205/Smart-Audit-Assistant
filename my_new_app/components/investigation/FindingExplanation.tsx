"use client";
import { useEffect, useState } from "react";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";

interface FindingData {
  findingId: string;
  issue: string;
  riskLevel: string;
  explanation: string;
  evidence: string[];
  recommendedProcedure: string;
  guidanceSources: { fileName: string; chunkIndex: number; score: number }[];
}

// Detailed finding: explanation grounded in transaction + anomaly + rules + OCR + evidence + guidance.
export default function FindingExplanation({ poId, hint = "" }: { poId: string; hint?: string }) {
  const [data, setData] = useState<FindingData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/investigations/${encodeURIComponent(poId)}/finding${hint ? `?${hint}` : ""}`);
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `Failed (${res.status})`);
        if (!cancelled) { setData(body); setErr(null); }
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Finding failed.");
      }
    })();
    return () => { cancelled = true; };
  }, [poId, hint]);

  return (
    <Card className="mt-6 p-5">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-zinc-900">AUDIT FINDING — DETAILED EXPLANATION</h3>
        <Badge variant="warning">DRAFT — REQUIRES AUDITOR REVIEW</Badge>
      </div>
      {err && <p className="mt-2 text-xs text-red-600">{err}</p>}
      {!data && !err && <p className="mt-3 text-sm text-zinc-500">Generating finding from full audit context…</p>}
      {data && (
        <div className="mt-3 space-y-4">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono font-semibold text-zinc-900">{data.findingId}</span>
            <Badge variant="info">{data.riskLevel}</Badge>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Issue</p>
            <p className="mt-1 text-sm font-medium text-zinc-900">{data.issue}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Explanation (evidence-linked)</p>
            <p className="mt-1 text-sm text-zinc-700 whitespace-pre-line">{data.explanation}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Underlying evidence</p>
            <ul className="mt-1 space-y-1">
              {data.evidence.map((e, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-zinc-600">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-zinc-400" />{e}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Suggested procedure</p>
            <p className="mt-1 text-sm text-zinc-700">{data.recommendedProcedure}</p>
          </div>
          {data.guidanceSources.length > 0 && (
            <p className="text-xs text-zinc-500">
              Guidance sources: {data.guidanceSources.slice(0, 3).map((g) => `${g.fileName} #${g.chunkIndex}`).join(", ")}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
