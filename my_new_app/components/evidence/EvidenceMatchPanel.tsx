"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Card from "@/components/ui/Card";
import Badge, { RiskBadge } from "@/components/ui/Badge";
import { useActiveAnalysis } from "@/lib/use-analysis";
import type { UploadedDocument, ExtractionResult, DocumentType } from "@/lib/types";
import { scopeQuery } from "@/lib/session";

/** Every supported document type, in procurement-cycle order. */
const DOC_TYPES: DocumentType[] = [
  "Purchase Requisition", "Quotation", "Purchase Order", "Goods Received Note", "Invoice", "Contract",
];

export function num(v: string | undefined): number | null {
  if (!v) return null;
  const n = parseFloat(v.replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}
export function field(ext: ExtractionResult | null, ...keys: string[]): string {
  if (!ext) return "—";
  const k = keys.map((x) => x.toLowerCase());
  const f = ext.fields.find((x) => k.some((kk) => x.key.toLowerCase().includes(kk) || x.label.toLowerCase().includes(kk)));
  return f ? (f.corrected ?? f.value) : "—";
}
export function Row({ label, txVal, docVal }: { label: string; txVal: string; docVal: string }) {
  const txN = num(txVal); const docN = num(docVal);
  let res: "Match" | "Mismatch" | "—" = "—";
  if (txN !== null && docN !== null) res = Math.abs(txN - docN) < 0.01 ? "Match" : "Mismatch";
  else if (txVal !== "—" && docVal !== "—") res = txVal.trim().toLowerCase() === docVal.trim().toLowerCase() ? "Match" : "Mismatch";
  return (
    <tr className={res === "Mismatch" ? "bg-red-50" : undefined}>
      <td className="px-4 py-2 text-zinc-700">{label}</td>
      <td className="px-4 py-2 font-medium text-zinc-900">{txVal}</td>
      <td className="px-4 py-2 text-zinc-700">{docVal}</td>
      <td className="px-4 py-2"><Badge variant={res === "Match" ? "success" : res === "Mismatch" ? "danger" : "warning"}>{res}</Badge></td>
    </tr>
  );
}
export default function EvidenceMatchPanel() {
  const sp = useSearchParams();
  const { analysis } = useActiveAnalysis();
  const txs = useMemo(() => (analysis?.results ?? []) as Record<string, unknown>[], [analysis]);
  const [docs, setDocs] = useState<UploadedDocument[]>([]);
  // Row chosen in the dropdown; a new ?poId= link (e.g. from the dashboard) takes over again.
  const linkedPoId = sp.get("poId") ?? "";
  const [picked, setPicked] = useState<{ link: string; id: string } | null>(null);
  const poId = picked && picked.link === linkedPoId ? picked.id : linkedPoId;
  const setPoId = (id: string) => setPicked({ link: linkedPoId, id });
  const [docType, setDocType] = useState("");
  const [docId, setDocId] = useState("");
  const [ext, setExt] = useState<ExtractionResult | null>(null);
  const [loading, setLoading] = useState(false);
  const latestDoc = useRef("");
  useEffect(() => {
    fetch(`/api/documents?${scopeQuery()}`, { headers: { Accept: "application/json" } }).then((r) => r.json()).then((b) => setDocs(b.documents ?? [])).catch(() => {});
  }, []);
  /** Select a document and load its OCR extraction (ignores responses for stale picks). */
  function selectDoc(id: string) {
    setDocId(id);
    setExt(null);
    latestDoc.current = id;
    if (!id) { setLoading(false); return; }
    setLoading(true);
    fetch(`/api/documents/${encodeURIComponent(id)}`, { headers: { Accept: "application/json" } })
      .then((r) => r.json())
      .then((b) => { if (latestDoc.current === id) setExt(b.extraction ?? null); })
      .catch(() => { if (latestDoc.current === id) setExt(null); })
      .finally(() => { if (latestDoc.current === id) setLoading(false); });
  }
  const tx = useMemo(() => txs.find((t) => String(t.poId ?? t.rowLabel ?? t.rowIndex ?? "") === poId) ?? null, [txs, poId]);
  const doc = useMemo(() => docs.find((d) => d.id === docId) ?? null, [docs, docId]);
  const typeCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of docs) m.set(d.documentType, (m.get(d.documentType) ?? 0) + 1);
    return m;
  }, [docs]);
  // Files of the chosen type; ones linked to the selected transaction first.
  const docsOfType = useMemo(
    () => docs
      .filter((d) => d.documentType === docType)
      .sort((a, b) => Number(b.poId === poId && !!poId) - Number(a.poId === poId && !!poId) || a.fileName.localeCompare(b.fileName)),
    [docs, docType, poId]
  );
  function pickType(t: string) {
    setDocType(t);
    const files = docs.filter((d) => d.documentType === t);
    // Only one file of that type: select it straight away.
    selectDoc(files.length === 1 ? files[0].id : "");
  }
  const txStr = (v: unknown) => (v === null || v === undefined ? "—" : String(v));
  const rowCells = (t: Record<string, unknown>): [string, string][] =>
    Object.keys(t)
      .filter((k) => k.startsWith("col:"))
      .map((k) => [k.slice(4), txStr(t[k])] as [string, string]);
  const procPairs: [string, string, string][] = tx && ext ? [
    ["Row ID", txStr(tx.poId ?? tx.rowLabel), field(ext, "purchase_order", "po")],
    ["Detail", txStr(tx.supplier ?? tx.department ?? ""), field(ext, "supplier", "vendor")],
    ["Quantity", txStr(tx.quantity), field(ext, "quantity", "qty")],
    ["Unit price", txStr(tx.unitPrice), field(ext, "unit_price", "price")],
    ["Total", txStr(tx.totalAmount), field(ext, "total", "amount")],
    ["Date", txStr(tx.orderDate), field(ext, "date", "invoice_date")],
  ] : [];
  const dynPairs: [string, string, string][] = tx && ext
    ? rowCells(tx).slice(0, 8).map(([label, a]) => [label, a, field(ext, label.toLowerCase().replace(/[^a-z0-9]+/g, "_"), label.toLowerCase())])
    : [];
  // Prefer dynamic row cells when the upload is not the procurement template.
  const pairs: [string, string, string][] = tx && ext
    ? (txStr(tx.supplier ?? tx.department ?? "") === "" && rowCells(tx).length > 0 ? dynPairs : procPairs)
    : [];
  let mism = 0;
  for (const [, a, b] of pairs) {
    const an = num(a); const bn = num(b);
    if (an !== null && bn !== null) { if (Math.abs(an - bn) >= 0.01) mism++; }
    else if (a !== "—" && b !== "—" && a.trim().toLowerCase() !== b.trim().toLowerCase()) mism++;
  }
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="p-4">
        <h3 className="text-sm font-semibold text-zinc-900">1 · TRANSACTION (CSV / EXCEL)</h3>
        <select value={poId} onChange={(e) => setPoId(e.target.value)} className="mt-3 h-10 w-full rounded-md border border-zinc-300 px-2 text-sm">
          <option value="">Select a row…</option>
          {txs.map((t) => {
            const id = String(t.poId ?? t.rowLabel ?? t.rowIndex ?? "");
            return <option key={`${id}-${String(t.rowIndex ?? "")}`} value={id}>{id} — {String(t.riskLevel ?? "")}</option>;
          })}
        </select>
        {tx ? (
          <div className="mt-3 rounded-md border border-zinc-200 p-3 text-sm">
            <div className="flex items-center gap-2"><span className="font-mono font-semibold">{String(tx.poId ?? tx.rowLabel ?? "")}</span><RiskBadge level={(["HIGH", "MEDIUM", "LOW"].includes(String(tx.riskLevel)) ? String(tx.riskLevel) : "LOW") as "HIGH" | "MEDIUM" | "LOW"} /><span className="text-zinc-500">score {Number(tx.riskScore ?? 0).toFixed(3)}</span></div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-zinc-700">
              <dt className="text-zinc-500">Detail</dt><dd>{String(tx.supplier ?? tx.department ?? "")}</dd>
              <dt className="text-zinc-500">Quantity</dt><dd>{String(tx.quantity ?? "")}</dd>
              <dt className="text-zinc-500">Unit price</dt><dd>{String(tx.unitPrice ?? "")}</dd>
              <dt className="text-zinc-500">Total</dt><dd>{String(tx.totalAmount ?? "")}</dd>
              <dt className="text-zinc-500">Date</dt><dd>{String(tx.orderDate ?? "")}</dd>
              <dt className="text-zinc-500">Reason</dt><dd>{String(tx.riskReason ?? "")}</dd>
            </dl>
          </div>
        ) : (<p className="mt-3 text-sm text-zinc-500">{txs.length ? "Pick a row." : "Upload a procurement transaction file on Transactions first."}</p>)}
      </Card>
      <Card className="p-4">
        <h3 className="text-sm font-semibold text-zinc-900">2 · SUPPORTING DOCUMENT</h3>
        <label className="mt-3 block text-xs font-medium uppercase tracking-wide text-zinc-500" htmlFor="ev-doc-type">Document type</label>
        <select id="ev-doc-type" value={docType} onChange={(e) => pickType(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-zinc-300 px-2 text-sm">
          <option value="">Select a document type…</option>
          {DOC_TYPES.map((t) => {
            const n = typeCounts.get(t) ?? 0;
            return <option key={t} value={t} disabled={n === 0}>{t} ({n})</option>;
          })}
        </select>
        <label className="mt-3 block text-xs font-medium uppercase tracking-wide text-zinc-500" htmlFor="ev-doc-file">File</label>
        <select id="ev-doc-file" value={docId} onChange={(e) => selectDoc(e.target.value)} disabled={!docType} className="mt-1 h-10 w-full rounded-md border border-zinc-300 px-2 text-sm disabled:bg-zinc-50 disabled:text-zinc-400">
          <option value="">{docType ? `Select a file (${docsOfType.length} available)…` : "Choose a document type first"}</option>
          {docsOfType.map((d) => (
            <option key={d.id} value={d.id}>
              {d.fileName}{d.poId ? ` — ${d.poId}` : ""}{poId && d.poId === poId ? " (linked)" : ""}
            </option>
          ))}
        </select>
        {doc && (<p className="mt-2 text-xs text-zinc-500">{doc.documentType} · OCR: {doc.ocrStatus}{loading ? " — loading…" : ""}</p>)}
        {!doc && (
          <p className="mt-3 text-sm text-zinc-500">
            {docs.length === 0
              ? "No documents uploaded yet. Add invoices / GRNs / POs on the Documents page."
              : docType
                ? `${docsOfType.length} ${docType.toLowerCase()} file${docsOfType.length === 1 ? "" : "s"} available.`
                : "Pick a document type to see the available files."}
          </p>
        )}
      </Card>
      <Card className="p-0 lg:col-span-2">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-zinc-900">FIELD-BY-FIELD COMPARISON</h3>
          {tx && ext && (<Badge variant={mism === 0 ? "success" : "danger"}>{mism === 0 ? "All match" : `${mism} mismatch${mism > 1 ? "es" : ""}`}</Badge>)}
        </div>
        {tx && ext ? (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="border-b border-zinc-200 bg-zinc-50 text-left">
              <th className="px-4 py-2 text-xs font-semibold uppercase text-zinc-500">Field</th>
              <th className="px-4 py-2 text-xs font-semibold uppercase text-zinc-500">Transaction</th>
              <th className="px-4 py-2 text-xs font-semibold uppercase text-zinc-500">Document</th>
              <th className="px-4 py-2 text-xs font-semibold uppercase text-zinc-500">Result</th>
            </tr></thead>
            <tbody className="divide-y divide-zinc-100">
              {pairs.map(([label, a, b]) => <Row key={label} label={label} txVal={a} docVal={b} />)}
            </tbody>
          </table></div>
        ) : (<p className="px-5 py-8 text-center text-sm text-zinc-500">Select a transaction (left) and document (right) to compare.</p>)}
      </Card>
    </div>
  );
}
