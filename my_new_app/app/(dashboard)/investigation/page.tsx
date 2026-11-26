"use client";

import { useMemo } from "react";
import Link from "next/link";
import PageHeader from "@/components/ui/PageHeader";
import Card from "@/components/ui/Card";
import { RiskBadge } from "@/components/ui/Badge";
import { useActiveAnalysis } from "@/lib/use-analysis";
import { deriveRiskAlerts } from "@/lib/analysis-derive";

/** Investigation landing: pick one of the active file's highest-risk rows. */
export default function InvestigationIndexPage() {
  const { analysis, ready } = useActiveAnalysis();
  const top = useMemo(() => deriveRiskAlerts(analysis).filter((a) => a.riskLevel === "HIGH").slice(0, 20), [analysis]);

  return (
    <div>
      <PageHeader
        title="INVESTIGATION"
        subtitle={analysis ? `Highest-risk rows in ${analysis.fileName ?? "the active file"}. Pick one to investigate.` : "Pick a transaction to investigate."}
      />
      {!ready ? (
        <Card className="p-8 text-center"><p className="text-sm text-zinc-500">Loading analysis…</p></Card>
      ) : top.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm text-zinc-500">
            {analysis ? "No high-risk rows in the active file." : "No analysis yet. Upload a transaction file on the Transactions page."}
          </p>
        </Card>
      ) : (
        <div className="space-y-2">
          {top.map((a, i) => (
            <Link
              key={`${a.poId}-${i}`}
              href={`/investigation/${encodeURIComponent(a.poId)}`}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-3 hover:bg-zinc-50"
            >
              <RiskBadge level={a.riskLevel} />
              <span className="font-mono text-sm font-semibold text-zinc-900">{a.poId}</span>
              <span className="text-sm text-zinc-600">{a.primaryReason}</span>
              <span className="ml-auto text-xs text-zinc-500">score {a.riskScore.toFixed(3)}</span>
            </Link>
          ))}
          <p className="pt-2 text-xs text-zinc-500">
            All flagged rows are on <Link href="/risk-alerts" className="text-blue-600 hover:text-blue-700">Risk Alerts</Link>.
          </p>
        </div>
      )}
    </div>
  );
}
