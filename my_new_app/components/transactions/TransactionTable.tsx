"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import SearchInput from "@/components/ui/SearchInput";
import SelectFilter from "@/components/ui/SelectFilter";
import { RiskBadge } from "@/components/ui/Badge";
import { formatUGX, formatDate } from "@/lib/utils/format";
import { loadAnalysis, type AnalysisResult, type DatasetSchema } from "@/lib/analysis-store";
import type { Transaction } from "@/lib/types";

const KNOWN_METHODS = ["Open Tender", "Restricted Tender", "Direct Procurement", "Framework Agreement", "Request for Quotation"];
const KNOWN_STATUSES = ["Open", "Completed", "Pending", "Cancelled"];
const KNOWN_COMPLIANCE = ["Compliant", "Non-Compliant", "Pending"];

function normMethod(v: unknown): string {
  const s = String(v ?? "").trim();
  return KNOWN_METHODS.includes(s) ? s : s || "Open Tender";
}
function normStatus(v: unknown): string {
  const s = String(v ?? "").trim();
  return KNOWN_STATUSES.includes(s) ? s : s || "Open";
}
function normCompliance(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s) return "Pending";
  const lower = s.toLowerCase();
  if (lower === "yes") return "Compliant";
  if (lower === "no") return "Non-Compliant";
  return KNOWN_COMPLIANCE.includes(s) ? s : s;
}

/** Dynamic-table helpers: column metadata, string/num display, row id, money/number cells. */
function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}
const numericSet = new Set<string>(["quantity", "unitPrice", "negotiatedPrice", "totalAmount", "riskScore"]);
const moneyCell = (v: unknown): string => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? formatUGX(n) : "—";
};
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const rowId = (r: Record<string, unknown>): string => {
  const poId = str(r.poId ?? r.id ?? r.rowLabel ?? r["col:PO_ID"] ?? r.rowIndex ?? "");
  return poId || `row-${Math.random().toString(36).slice(2)}`;
};

/** Rows rendered per "page"; rendering 10k+ rows at once freezes the browser. */
const PAGE_SIZE = 200;

export default function TransactionTable() {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [schema, setSchema] = useState<DatasetSchema | null>(null);
  const [detected, setDetected] = useState<string[]>([]);
  const [fileLabel, setFileLabel] = useState("");
  // Analysed before the switch to the procurement audit model (no `model` info saved).
  const [oldScorer, setOldScorer] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  useEffect(() => {
    const apply = (d: AnalysisResult | null) => {
      setRows(
        ((d?.results ?? []) as unknown as Record<string, unknown>[]).map(
          (r) => ({ ...r })
        )
      );
      setSchema((d?.schema as DatasetSchema | undefined) ?? null);
      setDetected(d?.columnsDetected ?? []);
      setFileLabel(d?.fileName ?? "");
      setOldScorer(!!d && !d.model);
      setLimit(PAGE_SIZE);
    };
    apply(loadAnalysis());
    const h = (e: Event) => apply((e as CustomEvent).detail as AnalysisResult | null);
    window.addEventListener("transactions:scored", h);
    window.addEventListener("storage", () => apply(loadAnalysis()));
    return () => {
      window.removeEventListener("transactions:scored", h);
    };
  }, []);

  /** Dataset headers in file order (Risk/Score/Reason/Action are rendered separately). */
  const columns = useMemo(() => {
    if (detected.length > 0) return detected;
    const first = rows[0] ?? {};
    return Object.keys(first).filter((k) => k.startsWith("col:")).map((k) => k.slice(4));
  }, [rows, detected]);
  const [search, setSearchRaw] = useState("");
  const [catFilter, setCatFilterRaw] = useState("All");
  const [risk, setRiskRaw] = useState("All");
  // Any filter change starts back at the first page.
  const setSearch = (v: string) => { setSearchRaw(v); setLimit(PAGE_SIZE); };
  const setCatFilter = (v: string) => { setCatFilterRaw(v); setLimit(PAGE_SIZE); };
  const setRisk = (v: string) => { setRiskRaw(v); setLimit(PAGE_SIZE); };

  // First category column drives the single dynamic dropdown filter.
  const filterCol = schema?.categoryColumns?.[0] ?? "";
  const filterOptions = useMemo(() => {
    if (!filterCol) return ["All"];
    const vals = Array.from(new Set(rows.map((r) => str(r[`col:${filterCol}`])).filter(Boolean))).sort();
    return ["All", ...vals];
  }, [rows, filterCol]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (risk !== "All" && str(r.riskLevel) !== risk) return false;
      if (filterCol && catFilter !== "All" && str(r[`col:${filterCol}`]) !== catFilter) return false;
      if (!q) return true;
      return (
        rowId(r).toLowerCase().includes(q) ||
        str(r.riskReason).toLowerCase().includes(q) ||
        Object.keys(r).some((k) => k.startsWith("col:") && str(r[k]).toLowerCase().includes(q))
      );
    });
  }, [rows, search, risk, filterCol, catFilter]);

  return (
    <div>
      {/* Search + Filters (dynamic: built from the uploaded dataset) */}
      <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
        <SearchInput
          placeholder={fileLabel ? `Search ${fileLabel}...` : "Search rows..."}
          value={search}
          onChange={setSearch}
          className="md:col-span-2"
        />
        {filterCol && (
          <SelectFilter
            label={filterCol}
            value={catFilter}
            onChange={setCatFilter}
            options={filterOptions.map((v) => ({ value: v, label: v }))}
          />
        )}
        <SelectFilter
          label="Risk"
          value={risk}
          onChange={setRisk}
          options={["All", "HIGH", "MEDIUM", "LOW"].map((r) => ({ value: r, label: r }))}
        />
      </div>

      {oldScorer && (
        <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="font-medium">{fileLabel || "This file"}</span> was analysed before the app switched to the procurement audit model, by the earlier generic scorer: its risk levels and reasons (e.g. &ldquo;Flagged by dynamic model&rdquo;) are not from your model. Re-upload it on the Transactions page (choose &ldquo;Replace existing&rdquo;) to score it with the model.
        </div>
      )}

      {schema && (
        <p className="mb-2 text-xs text-zinc-500">
          {columns.length} columns · {schema.numericColumns.length} numeric ·{" "}
          {schema.categoryColumns.length} category · {schema.dateColumns.length} date
          {fileLabel ? ` · ${fileLabel}` : ""}
        </p>
      )}

      {/* Table: every uploaded column + risk columns */}
      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-left">
              {columns.map((c) => (
                <th key={c} className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">{c}</th>
              ))}
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Risk</th>
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Score</th>
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Reason</th>
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {filtered.slice(0, limit).map((r, idx) => (
              <tr key={`${rowId(r)}-${idx}`} className="hover:bg-zinc-50">
                {columns.map((c) => (
                  <td key={c} className="px-4 py-3 text-zinc-700">
                    {numericSet.has(c) ? moneyCell(r[`col:${c}`]) : (str(r[`col:${c}`]) || "—")}
                  </td>
                ))}
                <td className="px-4 py-3">
                  <RiskBadge level={(["HIGH", "MEDIUM", "LOW"].includes(str(r.riskLevel)) ? str(r.riskLevel) : "LOW") as "HIGH" | "MEDIUM" | "LOW"} />
                </td>
                <td className="px-4 py-3 text-zinc-700">{num(r.riskScore).toFixed(3)}</td>
                <td className="max-w-64 truncate px-4 py-3 text-zinc-700" title={str(r.riskReason)}>{str(r.riskReason) || "—"}</td>
                <td className="px-4 py-3">
                  <Link
                    href={`/investigation/${encodeURIComponent(rowId(r))}`}
                    className="text-xs font-medium text-blue-600 hover:text-blue-700"
                  >
                    View Investigation
                  </Link>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={columns.length + 4} className="px-4 py-8 text-center text-sm text-zinc-500">
                  {rows.length === 0 ? "No file uploaded yet. Upload a procurement transaction file above to begin." : "No rows match the current filters."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex items-center gap-3 text-xs text-zinc-500">
        <span>
          Showing {Math.min(limit, filtered.length)} of {filtered.length} matching rows
          {filtered.length !== rows.length ? ` (${rows.length} total)` : ""}
        </span>
        {filtered.length > limit && (
          <button
            type="button"
            onClick={() => setLimit((l) => l + PAGE_SIZE)}
            className="font-medium text-blue-600 hover:text-blue-700"
          >
            Show {Math.min(PAGE_SIZE, filtered.length - limit)} more
          </button>
        )}
      </div>
    </div>
  );
}