"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/ui/PageHeader";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import { deleteAnalysis, setActiveAnalysis, type StoredAnalysis } from "@/lib/analysis-store";
import { useAnalysisLibrary, useReviewCounts } from "@/lib/use-analysis";
import { useSession } from "@/lib/session";
import { formatPeriod, getAudit, useAllAudits } from "@/lib/audit-store";

function levelCounts(a: StoredAnalysis) {
  let high = 0;
  let medium = 0;
  for (const r of a.results) {
    if (r.riskLevel === "HIGH") high++;
    else if (r.riskLevel === "MEDIUM") medium++;
  }
  return { high, medium };
}

export default function HistoryPage() {
  const router = useRouter();
  const session = useSession();
  useAllAudits(); // re-render when the audit is renamed / its period changes
  const audit = getAudit(session?.auditId);
  const { analyses, activeId, ready } = useAnalysisLibrary();
  const reviewed = useReviewCounts(analyses.map((a) => a.id));
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const rows = useMemo(() => analyses.map((a) => ({ a, ...levelCounts(a) })), [analyses]);

  function open(id: string, href: string) {
    setActiveAnalysis(id);
    router.push(href);
  }

  return (
    <div>
      <PageHeader
        title="ANALYSIS HISTORY"
        subtitle={`Every transaction file analysed in ${audit?.name ?? "this audit"}${formatPeriod(audit) ? ` (${formatPeriod(audit)})` : ""}, newest first.`}
      />
      <p className="-mt-2 mb-4 text-xs text-zinc-500">
        Earlier or later audits of {session?.department} are on the{" "}
        <Link href="/audits" className="font-medium text-blue-600 hover:text-blue-700">Audits</Link> page.
      </p>

      {!ready ? (
        <Card className="p-8 text-center"><p className="text-sm text-zinc-500">Loading history…</p></Card>
      ) : rows.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm text-zinc-500">No files analysed in this audit yet. Upload a transaction file to start.</p>
          <Link href="/transactions" className="mt-4 inline-block rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700">
            Upload transaction file
          </Link>
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-left">
                {["File", "Analysed", "Rows", "High", "Medium", "Reviewed", ""].map((h) => (
                  <th key={h} className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map(({ a, high, medium }) => {
                const done = reviewed.get(a.id) ?? 0;
                const isActive = a.id === activeId;
                return (
                  <tr key={a.id} className="hover:bg-zinc-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="max-w-72 truncate font-medium text-zinc-900" title={a.fileName}>{a.fileName ?? a.id}</span>
                        {isActive && <Badge variant="success">ACTIVE</Badge>}
                        {!a.model && (
                          <span title="Analysed by the earlier generic scorer, not the procurement audit model. Re-upload to score it with the model.">
                            <Badge variant="warning">OLD SCORER</Badge>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-zinc-700">
                      {a.analyzedAt ? new Date(a.analyzedAt).toLocaleString() : "—"}
                    </td>
                    <td className="px-4 py-3 text-zinc-700">{a.count.toLocaleString()}</td>
                    <td className="px-4 py-3 font-medium text-red-600">{high.toLocaleString()}</td>
                    <td className="px-4 py-3 text-amber-600">{medium.toLocaleString()}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-zinc-200">
                          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${a.anomalies ? (done / a.anomalies) * 100 : 0}%` }} />
                        </div>
                        <span className="whitespace-nowrap text-xs text-zinc-600">{done} / {a.anomalies}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-3 whitespace-nowrap text-xs font-medium">
                        <button type="button" onClick={() => open(a.id, "/dashboard")} className="text-blue-600 hover:text-blue-700">
                          Open
                        </button>
                        <button type="button" onClick={() => open(a.id, "/ai-findings")} className="text-blue-600 hover:text-blue-700">
                          Findings
                        </button>
                        {confirmDelete === a.id ? (
                          <>
                            <button type="button" onClick={() => { deleteAnalysis(a.id); setConfirmDelete(null); }} className="text-red-600 hover:text-red-700">
                              Confirm delete
                            </button>
                            <button type="button" onClick={() => setConfirmDelete(null)} className="text-zinc-500 hover:text-zinc-700">
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button type="button" onClick={() => setConfirmDelete(a.id)} className="text-red-600 hover:text-red-700">
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
