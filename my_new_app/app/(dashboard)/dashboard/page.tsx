"use client";
import Link from "next/link";
import Card from "@/components/ui/Card";
import StatCard from "@/components/ui/StatCard";
import PageHeader from "@/components/ui/PageHeader";
import { RiskBadge } from "@/components/ui/Badge";
import RiskOverviewChart from "@/components/dashboard/RiskOverviewChart";
import { formatUGX } from "@/lib/utils/format";
import { useActiveAnalysis } from "@/lib/use-analysis";
import { shortReason } from "@/lib/analysis-derive";
import type { ScoredTx } from "@/lib/analysis-store";
import { useSession } from "@/lib/session";
import { formatPeriod, getAudit, useAllAudits } from "@/lib/audit-store";

export default function DashboardPage() {
  const session = useSession();
  const department = session?.department ?? "";
  useAllAudits(); // re-render when the audit is renamed / its period changes
  const audit = getAudit(session?.auditId);
  const auditLabel = audit ? `${audit.name}${formatPeriod(audit) ? ` (${formatPeriod(audit)})` : ""}` : "";
  const { analysis } = useActiveAnalysis();
  const rows = (analysis?.results ?? []) as unknown as Record<string, unknown>[];
  const sstr = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const snum = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const rowLabel = (r: Record<string, unknown>) =>
    sstr(r.poId ?? r.rowLabel ?? r["col:PO_ID"] ?? r.rowIndex ?? "");
  const highRisk = rows.filter((r) => sstr(r.riskLevel) === "HIGH");
  const mediumRisk = rows.filter((r) => sstr(r.riskLevel) === "MEDIUM");
  const lowRisk = rows.filter((r) => sstr(r.riskLevel) === "LOW");
  const totalValue = rows.reduce((a, r) => a + snum(r.totalAmount), 0);
  const avgValue = rows.length ? totalValue / rows.length : 0;
  const distinctFirstCat = new Set(
    rows.map((r) => {
      const cats = (r.categoryColumns as string[] | undefined) ?? [];
      if (cats.length > 0) return sstr(r[`col:${cats[0]}`]);
      return sstr(r.supplier ?? r.department ?? "");
    }).filter(Boolean)
  ).size;
  const anomalies = analysis?.anomalies ?? highRisk.length;
  const recentHighRisk = [...highRisk].sort((a, b) => snum(b.riskScore) - snum(a.riskScore)).slice(0, 8);
  const complianceExceptions = rows.filter((r) => sstr(r.riskLevel) !== "LOW").length;

  return (
    <div>
      <PageHeader
        title={`${department.toUpperCase()} AUDIT`}
        subtitle={`${auditLabel ? `${auditLabel} · ` : ""}${analysis ? `Analysis of ${analysis.fileName ?? "uploaded dataset"} — ${rows.length} rows, threshold ${analysis.threshold}` : "Upload a transaction file to see results"}`}
      />

      {analysis && !analysis.model && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="font-medium">{analysis.fileName ?? "This file"}</span> was analysed before the app switched to the procurement audit model, by the earlier generic scorer: its risk levels and reasons (e.g. &ldquo;Flagged by dynamic model&rdquo;) are not from your model. Re-upload it on the Transactions page (choose &ldquo;Replace existing&rdquo;) to score it with the model.
        </div>
      )}

      {analysis?.periodCheck && analysis.periodCheck.outside > 0 && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {analysis.periodCheck.outside.toLocaleString()} of {analysis.periodCheck.checked.toLocaleString()} rows in this file have{" "}
          <span className="font-medium">{analysis.periodCheck.column}</span> outside the audit period
          ({formatPeriod(analysis.periodCheck)}). Check that the right export was uploaded for this audit.
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Rows" value={String(rows.length)} sublabel="Dataset total" />
        <StatCard
          label="Potential Anomalies"
          value={String(anomalies)}
          accent="warning"
          sublabel="Require review"
        />
        <StatCard
          label="High Risk"
          value={String(highRisk.length)}
          accent="danger"
          sublabel="Priority attention"
        />
        <StatCard
          label="Anomaly Rate"
          value={rows.length ? `${Math.round((anomalies / rows.length) * 100)}%` : "0%"}
          accent="default"
          sublabel={analysis?.analyzedAt ? `Scored ${new Date(analysis.analyzedAt).toLocaleString()}` : "No analysis yet"}
        />
      </div>

      {/* Risk Overview + department overview */}
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <RiskOverviewChart
          low={lowRisk.length}
          medium={mediumRisk.length}
          high={highRisk.length}
        />

        <Card className="p-5">
          <h3 className="text-sm font-semibold text-zinc-900">
            {department.toUpperCase()} OVERVIEW
          </h3>
          <p className="mt-1 text-xs text-zinc-500">
            Key {department} metrics for the audit period
          </p>
          <div className="mt-6 grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                Total Value
              </p>
              <p className="mt-1 text-lg font-semibold text-zinc-900">
                {formatUGX(totalValue)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                Average Row Value
              </p>
              <p className="mt-1 text-lg font-semibold text-zinc-900">
                {formatUGX(Math.round(avgValue))}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                Distinct Groups
              </p>
              <p className="mt-1 text-lg font-semibold text-zinc-900">
                {distinctFirstCat}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                Compliance Exceptions
              </p>
              <p className="mt-1 text-lg font-semibold text-red-600">
                {complianceExceptions}
              </p>
            </div>
          </div>
          {!analysis && (<Link href="/transactions" className="mt-6 inline-block rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700">Upload transaction file</Link>)}
        </Card>
      </div>

      {/* Recent High-Risk Transactions */}
      <Card className="mt-6">
        <div className="border-b border-zinc-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-zinc-900">
            RECENT HIGH-RISK TRANSACTIONS
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-left">
                <th className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Row</th>
                <th className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Detail</th>
                <th className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Group</th>
                <th className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Amount</th>
                <th className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Risk</th>
                <th className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Reason</th>
                <th className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Score</th>
                <th className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {recentHighRisk.map((t) => (
                <tr key={rowLabel(t)} className="hover:bg-zinc-50">
                  <td className="px-5 py-3 font-medium text-zinc-900">{rowLabel(t)}</td>
                  <td className="px-5 py-3 text-zinc-700">{sstr(t.supplier ?? t.department ?? t.itemCategory ?? "")}</td>
                  <td className="px-5 py-3 text-zinc-700">{sstr(t.department ?? "")}</td>
                  <td className="px-5 py-3 text-zinc-700">{formatUGX(snum(t.totalAmount))}</td>
                  <td className="px-5 py-3">
                    <RiskBadge level={(sstr(t.riskLevel) === "HIGH" || sstr(t.riskLevel) === "MEDIUM" ? sstr(t.riskLevel) : "LOW") as "HIGH" | "MEDIUM" | "LOW"} />
                  </td>
                  <td className="px-5 py-3 text-zinc-700" title={sstr(t.riskReason)}>{shortReason(t as ScoredTx)}</td>
                  <td className="px-5 py-3 text-zinc-700">{snum(t.riskScore).toFixed(3)}</td>
                  <td className="px-5 py-3">
                    <Link
                      href={`/evidence-matching?poId=${encodeURIComponent(rowLabel(t))}`}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      Cross-check
                    </Link>
                  </td>
                </tr>
              ))}
              {recentHighRisk.length === 0 && (
                <tr><td colSpan={8} className="px-5 py-8 text-center text-sm text-zinc-500">{analysis ? "No high-risk rows in this dataset." : "No analysis yet. Upload a procurement transaction file on the Transactions page."}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}