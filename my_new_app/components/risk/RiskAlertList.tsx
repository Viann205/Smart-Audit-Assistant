"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Card from "@/components/ui/Card";
import { RiskBadge } from "@/components/ui/Badge";
import { formatRiskScore } from "@/lib/utils/format";
import { useActiveAnalysis } from "@/lib/use-analysis";
import { deriveRiskAlerts } from "@/lib/analysis-derive";

type FilterLevel = "All" | "HIGH" | "MEDIUM";

const filters: FilterLevel[] = ["All", "HIGH", "MEDIUM"];
const PAGE_SIZE = 50;

export default function RiskAlertList() {
  const { analysis, ready } = useActiveAnalysis();
  const alerts = useMemo(() => deriveRiskAlerts(analysis), [analysis]);
  const [filter, setFilterRaw] = useState<FilterLevel>("All");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const setFilter = (f: FilterLevel) => { setFilterRaw(f); setLimit(PAGE_SIZE); };

  const filtered = useMemo(() => {
    if (filter === "All") return alerts;
    return alerts.filter((a) => a.riskLevel === filter);
  }, [alerts, filter]);

  const count = (f: FilterLevel) => (f === "All" ? alerts.length : alerts.filter((a) => a.riskLevel === f).length);

  return (
    <div>
      {analysis && (
        <p className="mb-3 text-xs text-zinc-500">
          From <span className="font-medium text-zinc-700">{analysis.fileName ?? "uploaded dataset"}</span> ·{" "}
          {alerts.length} alerts across {analysis.results.length} rows
        </p>
      )}

      {/* Filter tabs */}
      <div className="mb-4 flex gap-2">
        {filters.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
              filter === f
                ? "bg-zinc-900 text-white"
                : "bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-50"
            }`}
          >
            {f} ({count(f)})
          </button>
        ))}
      </div>

      {/* Alert cards */}
      <div className="space-y-3">
        {filtered.slice(0, limit).map((alert, i) => (
          <Card key={`${alert.poId}-${i}`} className="p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-3">
                  <RiskBadge level={alert.riskLevel} />
                  <span className="font-semibold text-zinc-900">{alert.poId}</span>
                </div>
                {alert.supplier && <p className="mt-1 text-sm text-zinc-700">{alert.supplier}</p>}
                {alert.department && <p className="text-xs text-zinc-500">{alert.department}</p>}
              </div>

              <div className="flex items-center gap-6">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                    Risk Score
                  </p>
                  <p className="mt-1 text-lg font-semibold text-zinc-900">
                    {formatRiskScore(alert.riskScore)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                    Primary Reason
                  </p>
                  <p className="mt-1 text-sm text-zinc-700">{alert.primaryReason}</p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                    Status
                  </p>
                  <p className="mt-1 text-sm text-zinc-700">{alert.status}</p>
                </div>
                <Link
                  href={`/investigation/${encodeURIComponent(alert.poId)}`}
                  className="rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
                >
                  Investigate
                </Link>
              </div>
            </div>
          </Card>
        ))}

        {filtered.length > limit && (
          <button
            type="button"
            onClick={() => setLimit((l) => l + PAGE_SIZE)}
            className="w-full rounded-md border border-zinc-200 bg-white py-2 text-xs font-medium text-blue-600 hover:bg-zinc-50"
          >
            Showing {limit} of {filtered.length} — show {Math.min(PAGE_SIZE, filtered.length - limit)} more
          </button>
        )}

        {filtered.length === 0 && (
          <Card className="p-8 text-center">
            <p className="text-sm text-zinc-500">
              {!ready
                ? "Loading analysis…"
                : !analysis
                  ? "No analysis yet. Upload a transaction file on the Transactions page to raise alerts."
                  : "No risk alerts match the current filter."}
            </p>
            {ready && !analysis && (
              <Link href="/transactions" className="mt-4 inline-block rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700">
                Upload transaction file
              </Link>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
