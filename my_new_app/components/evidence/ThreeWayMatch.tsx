"use client";
import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import StatCard from "@/components/ui/StatCard";
import { useActiveAnalysis } from "@/lib/use-analysis";
import { scopeQuery } from "@/lib/session";
import {
  ISSUE_LABELS,
  runThreeWayMatch,
  type CheckStatus,
  type DocFacts,
  type IssueCode,
  type MatchStatus,
  type PoFacts,
  type ThreeWayResult,
} from "@/lib/three-way";

const STATUS_VARIANT: Record<MatchStatus, "success" | "info" | "danger" | "warning" | "neutral"> = {
  Matched: "success",
  "Within tolerance": "info",
  Exception: "danger",
  "Needs review": "warning",
  Incomplete: "neutral",
};

const CHECK_BADGE: Record<CheckStatus, { label: string; variant: "success" | "info" | "danger" | "warning" | "neutral" }> = {
  pass: { label: "Match", variant: "success" },
  tolerance: { label: "Within tolerance", variant: "info" },
  fail: { label: "Mismatch", variant: "danger" },
  review: { label: "Review", variant: "warning" },
  na: { label: "—", variant: "neutral" },
};

const num = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

/** Transaction rows from the active analysis, as the PO side of the match. */
function posFromAnalysis(rows: Record<string, unknown>[]): PoFacts[] {
  return rows
    .filter((r) => r.poId)
    .map((r) => ({
      poId: String(r.poId),
      supplier: r.supplier ? String(r.supplier) : undefined,
      quantity: num(r.quantity),
      agreedPrice: num(r.negotiatedPrice) ?? num(r.unitPrice),
      totalAmount: num(r.totalAmount),
      status: r.status ? String(r.status) : undefined,
      source: "transaction" as const,
    }));
}

function toCsv(results: ThreeWayResult[]): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const head = ["PO", "Status", "Issues", "GRN", "Invoices", "Reasons"];
  const rows = results.map((r) => [
    r.poId,
    r.status,
    r.issues.map((i) => ISSUE_LABELS[i]).join("; "),
    r.grn?.docNumber ?? "",
    r.invoices.map((i) => i.docNumber ?? i.fileName).join("; "),
    r.reasons.join(" "),
  ]);
  return [head, ...rows].map((row) => row.map(esc).join(",")).join("\r\n");
}

export default function ThreeWayMatch() {
  const { analysis, ready } = useActiveAnalysis();
  const [docs, setDocs] = useState<DocFacts[] | null>(null);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState<MatchStatus | "All">("All");
  const [issueFilter, setIssueFilter] = useState<IssueCode | "">("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let activeRequest: AbortController | null = null;
    const refreshDocuments = () => {
      activeRequest?.abort();
      activeRequest = new AbortController();
      fetch(`/api/three-way?${scopeQuery()}`, { cache: "no-store", signal: activeRequest.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((b: { documents: DocFacts[]; pending: number }) => {
          if (cancelled) return;
          setDocs(b.documents);
          setPending(b.pending);
          setError("");
        })
        .catch((e: unknown) => {
          if (!cancelled && !(e instanceof DOMException && e.name === "AbortError")) {
            setError("Could not load the supporting documents.");
          }
        });
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") refreshDocuments();
    };
    refreshDocuments();
    const timer = window.setInterval(refreshWhenVisible, 10_000);
    window.addEventListener("focus", refreshDocuments);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      cancelled = true;
      activeRequest?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshDocuments);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [reload]);

  const results = useMemo(() => {
    if (!docs) return [];
    const rows = (analysis?.results ?? []) as Record<string, unknown>[];
    return runThreeWayMatch(posFromAnalysis(rows), docs);
  }, [docs, analysis]);

  const counts = useMemo(() => {
    const c: Record<MatchStatus, number> = { Matched: 0, "Within tolerance": 0, Exception: 0, "Needs review": 0, Incomplete: 0 };
    const issues = new Map<IssueCode, number>();
    for (const r of results) {
      c[r.status]++;
      for (const i of r.issues) issues.set(i, (issues.get(i) ?? 0) + 1);
    }
    return { status: c, issues: [...issues.entries()].sort((a, b) => b[1] - a[1]) };
  }, [results]);

  const shown = results.filter(
    (r) =>
      (statusFilter === "All" || r.status === statusFilter) &&
      (!issueFilter || r.issues.includes(issueFilter)) &&
      (!query || r.poId.toLowerCase().includes(query.toLowerCase()) || (r.po?.supplier ?? r.grn?.supplier ?? "").toLowerCase().includes(query.toLowerCase()))
  );

  function exportCsv() {
    const blob = new Blob([toCsv(shown)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "three-way-match.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (!docs && !error) return <Card className="p-6 text-sm text-zinc-500">Running three-way match…</Card>;

  return (
    <div className="space-y-4">
      {error && <Card className="p-4 text-sm text-red-700">{error}</Card>}
      {ready && !analysis && (
        <Card className="border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          No transaction file loaded, so purchase orders come only from uploaded PO documents.{" "}
          <Link href="/transactions" className="font-medium underline">Load transactions</Link> to match against the PO records.
        </Card>
      )}
      {pending > 0 && (
        <Card className="p-4 text-sm text-zinc-600">
          {pending} document{pending === 1 ? " is" : "s are"} still being processed and not yet included.{" "}
          <button onClick={() => setReload((n) => n + 1)} className="font-medium text-blue-600 hover:underline">Refresh</button>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="POs matched" value={String(results.length)} sublabel="with a GRN or invoice on file" />
        <StatCard label="Exceptions" value={String(counts.status.Exception)} accent="danger" />
        <StatCard label="Needs review" value={String(counts.status["Needs review"])} accent="warning" />
        <StatCard label="Incomplete" value={String(counts.status.Incomplete)} sublabel="missing GRN, invoice or PO" />
        <StatCard label="Matched" value={String(counts.status.Matched + counts.status["Within tolerance"])} accent="success" sublabel={counts.status["Within tolerance"] ? `${counts.status["Within tolerance"]} within tolerance` : undefined} />
      </div>

      {counts.issues.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {counts.issues.map(([code, n]) => (
            <button
              key={code}
              onClick={() => setIssueFilter(issueFilter === code ? "" : code)}
              className={`rounded-full border px-3 py-1 text-xs ${issueFilter === code ? "border-blue-600 bg-blue-600 text-white" : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400"}`}
            >
              {ISSUE_LABELS[code]} · {n}
            </button>
          ))}
        </div>
      )}

      <Card className="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-5 py-3">
          <h3 className="mr-auto text-sm font-semibold text-zinc-900">THREE-WAY MATCH RESULTS</h3>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search PO or supplier"
            className="h-9 w-48 rounded-md border border-zinc-300 px-2 text-sm"
          />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as MatchStatus | "All")} className="h-9 rounded-md border border-zinc-300 px-2 text-sm">
            {(["All", "Exception", "Needs review", "Incomplete", "Within tolerance", "Matched"] as const).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <button onClick={exportCsv} disabled={!shown.length} className="h-9 rounded-md border border-zinc-300 px-3 text-sm text-zinc-700 hover:bg-zinc-50 disabled:opacity-50">
            Export CSV
          </button>
        </div>

        {results.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-zinc-500">
            No goods received notes or invoices uploaded for this audit yet. Upload them on the{" "}
            <Link href="/documents" className="text-blue-600 hover:underline">Documents</Link> page; they are matched to POs automatically.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs font-semibold uppercase text-zinc-500">
                  <th className="px-4 py-2">PO</th>
                  <th className="px-4 py-2">Supplier</th>
                  <th className="px-4 py-2">GRN</th>
                  <th className="px-4 py-2">Invoice(s)</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2">Findings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {shown.map((r) => (
                  <Fragment key={r.poId}>
                    <tr onClick={() => setOpen(open === r.poId ? null : r.poId)} className="cursor-pointer hover:bg-zinc-50">
                      <td className="px-4 py-2 font-mono font-medium text-zinc-900">{open === r.poId ? "▾" : "▸"} {r.poId}</td>
                      <td className="px-4 py-2 text-zinc-700">{r.po?.supplier ?? r.grn?.supplier ?? r.invoices[0]?.supplier ?? "—"}</td>
                      <td className="px-4 py-2 text-zinc-700">{r.grn?.docNumber ?? "—"}</td>
                      <td className="px-4 py-2 text-zinc-700">{r.invoices.map((i) => i.docNumber ?? i.fileName).join(", ") || "—"}</td>
                      <td className="px-4 py-2"><Badge variant={STATUS_VARIANT[r.status]}>{r.status}</Badge></td>
                      <td className="px-4 py-2 text-xs text-zinc-600">
                        {r.issues.filter((i) => i !== "missing_grn" && i !== "missing_invoice").map((i) => ISSUE_LABELS[i]).join(" · ") ||
                          (r.issues.length ? r.issues.map((i) => ISSUE_LABELS[i]).join(" · ") : "")}
                      </td>
                    </tr>
                    {open === r.poId && (
                      <tr>
                        <td colSpan={6} className="bg-zinc-50 px-6 py-4">
                          {r.reasons.length > 0 && (
                            <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-zinc-800">
                              {r.reasons.map((m) => <li key={m}>{m}</li>)}
                            </ul>
                          )}
                          <table className="w-full rounded-md border border-zinc-200 bg-white text-sm">
                            <thead>
                              <tr className="border-b border-zinc-200 text-left text-xs font-semibold uppercase text-zinc-500">
                                <th className="px-3 py-2">Check</th>
                                <th className="px-3 py-2">Purchase order</th>
                                <th className="px-3 py-2">Goods received</th>
                                <th className="px-3 py-2">Invoice</th>
                                <th className="px-3 py-2">Result</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-100">
                              {r.checks.map((c) => (
                                <tr key={c.label} className={c.status === "fail" ? "bg-red-50" : undefined}>
                                  <td className="px-3 py-2 text-zinc-700">{c.label}{c.detail && <p className="text-xs text-zinc-500">{c.detail}</p>}</td>
                                  <td className="px-3 py-2 text-zinc-900">{c.po}</td>
                                  <td className="px-3 py-2 text-zinc-900">{c.grn}</td>
                                  <td className="px-3 py-2 text-zinc-900">{c.invoice}</td>
                                  <td className="px-3 py-2"><Badge variant={CHECK_BADGE[c.status].variant}>{CHECK_BADGE[c.status].label}</Badge></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <div className="mt-3 flex gap-4 text-xs">
                            <Link href={`/evidence-matching?poId=${encodeURIComponent(r.poId)}#manual`} className="font-medium text-blue-600 hover:underline">Compare a document field by field</Link>
                            <Link href={`/investigation/${encodeURIComponent(r.poId)}`} className="font-medium text-blue-600 hover:underline">Open investigation</Link>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
            {shown.length === 0 && <p className="px-5 py-6 text-center text-sm text-zinc-500">No POs match these filters.</p>}
          </div>
        )}
      </Card>
    </div>
  );
}
