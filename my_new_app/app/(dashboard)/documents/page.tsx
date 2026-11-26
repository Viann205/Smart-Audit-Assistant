"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/ui/PageHeader";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import SearchInput from "@/components/ui/SearchInput";
import SelectFilter from "@/components/ui/SelectFilter";
import Badge from "@/components/ui/Badge";
import { formatDate } from "@/lib/utils/format";
import type { UploadedDocument } from "@/lib/types";
import { currentAuditId, currentDepartment, scopeQuery } from "@/lib/session";

const documentTypes = [
  "All",
  "Purchase Requisition",
  "Quotation",
  "Purchase Order",
  "Goods Received Note",
  "Invoice",
  "Contract",
];

function initialUploadParam(name: string): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get(name)?.trim() ?? "";
}

export function UploadCard({ onUploaded, onRefresh }: { onUploaded?: (id: string) => void; onRefresh?: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const initialType = initialUploadParam("documentType");
  const [docType, setDocType] = useState(documentTypes.includes(initialType) && initialType !== "All" ? initialType : "Invoice");
  const [poId, setPoId] = useState(initialUploadParam("poId"));
  const [supplier, setSupplier] = useState(initialUploadParam("supplier"));
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [itemStatus, setItemStatus] = useState<{ name: string; state: "queued" | "uploading" | "done" | "error"; detail?: string }[]>([]);

  function pickList(list: FileList | null) {
    if (!list) return;
    // Snapshot the File objects before the input is cleared in onChange.
    const selectedFiles = Array.from(list);
    setFiles((prev) => {
      // Append new picks, skipping exact duplicates (name+size+lastModified).
      const seen = new Set(prev.map((f) => `${f.name}|${f.size}|${f.lastModified}`));
      const next = [...prev];
      for (const f of selectedFiles) {
        const key = `${f.name}|${f.size}|${f.lastModified}`;
        if (!seen.has(key)) {
          seen.add(key);
          next.push(f);
        }
      }
      return next;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (files.length === 0 || busy) return;
    setBusy(true);
    setMsg(null);
    setProgress({ done: 0, total: files.length });
    setItemStatus(files.map((f) => ({ name: f.name, state: "queued" as const })));
    const uploadedIds: string[] = [];
    const failed: string[] = [];
    try {
      // One POST per file: gives accurate per-file progress, keeps each
      // request small, and isolates failures so one bad file never blocks
      // the rest of the batch.
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setItemStatus((prev) => prev.map((s, idx) => (idx === i ? { ...s, state: "uploading" } : s)));
        try {
          const form = new FormData();
          form.append("file", file);
          form.append("documentType", docType);
          if (poId.trim()) form.append("poId", poId.trim());
          if (supplier.trim()) form.append("supplier", supplier.trim());
          form.append("department", currentDepartment());
          form.append("audit", currentAuditId());
          const res = await fetch("/api/documents", { method: "POST", body: form });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(body.error ?? `Upload failed (${res.status})`);
          const id = (body.document?.id ?? body.documents?.[0]?.id) as string | undefined;
          if (id) uploadedIds.push(id);
          setItemStatus((prev) => prev.map((s, idx) => (idx === i ? { ...s, state: "done", detail: id } : s)));
        } catch (err) {
          const detail = err instanceof Error ? err.message : "Upload failed.";
          failed.push(`${file.name}: ${detail}`);
          setItemStatus((prev) => prev.map((s, idx) => (idx === i ? { ...s, state: "error", detail } : s)));
        } finally {
          setProgress({ done: i + 1, total: files.length });
        }
      }
      if (uploadedIds.length > 0) {
        setMsg(
          failed.length === 0
            ? `Uploaded ${uploadedIds.length} file${uploadedIds.length === 1 ? "" : "s"} — processing started.`
            : `Uploaded ${uploadedIds.length} of ${files.length}; ${failed.length} failed: ${failed.slice(0, 3).join(" · ")}${failed.length > 3 ? "…" : ""}`
        );
        setFiles([]);
      } else {
        setMsg(failed.length > 0 ? `All uploads failed: ${failed.slice(0, 3).join(" · ")}` : "Upload failed.");
      }
      if (uploadedIds.length === 1) onUploaded?.(uploadedIds[0]);
      // Notify parent to refresh its list (works for 1 or many files).
      onRefresh?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-4 p-4">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-600">Files (PDF / PNG / JPG — select many, max 25MB each)</label>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              {files.length > 0 ? `Choose more… (${files.length})` : "Choose files…"}
            </Button>
            <input ref={fileInputRef} type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.tiff,.bmp,.webp" onChange={(e) => { pickList(e.target.files); e.target.value = ""; }} className="hidden" />
            <span className="text-xs text-zinc-500">{files.length === 0 ? "No files chosen" : `${files.length} file${files.length === 1 ? "" : "s"} selected`}</span>
          </div>
          {files.length > 0 && (
            <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-xs text-zinc-600">
              {files.map((f, i) => (
                <li key={`${f.name}|${f.size}|${f.lastModified}`} className="flex items-center gap-2">
                  <span className="max-w-56 truncate font-medium text-zinc-800">{f.name}</span>
                  <span className="text-zinc-400">{(f.size / 1024).toFixed(0)} KB</span>
                  {!busy && (
                    <button type="button" onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))} className="text-red-500 hover:text-red-700">remove</button>
                  )}
                  {itemStatus[i]?.state === "uploading" && <span className="text-blue-600">…uploading</span>}
                  {itemStatus[i]?.state === "done" && <span className="text-green-600">✓</span>}
                  {itemStatus[i]?.state === "error" && <span className="text-red-600" title={itemStatus[i].detail}>✗ {itemStatus[i].detail?.slice(0, 80)}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-600">Type</label>
          <select value={docType} onChange={(e) => setDocType(e.target.value)} className="h-9 rounded-md border border-zinc-300 text-sm">
            {documentTypes.filter((t) => t !== "All").map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-600">PO ID (optional)</label>
          <input value={poId} onChange={(e) => setPoId(e.target.value)} placeholder="PO-..." className="h-9 rounded-md border border-zinc-300 px-2 text-sm" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-600">Supplier (optional)</label>
          <input value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Supplier" className="h-9 rounded-md border border-zinc-300 px-2 text-sm" />
        </div>
        <Button type="submit" disabled={files.length === 0 || busy}>{busy && progress ? `Uploading ${progress.done}/${progress.total}…` : busy ? "Uploading…" : files.length > 1 ? `Upload ${files.length} files` : "Upload"}</Button>
      </form>
      {busy && progress && progress.total > 1 && (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
          <div className="h-full rounded-full bg-zinc-900 transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
        </div>
      )}
      {msg && <p className="mt-2 text-xs text-zinc-600">{msg}</p>}
    </Card>
  );
}

export default function DocumentsPage() {
  const router = useRouter();
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [search, setSearch] = useState("");
  const [docType, setDocType] = useState("All");
  const [status, setStatus] = useState("All");

  useEffect(() => {
    void refresh();
  }, []);

  async function refresh() {
    try {
      const r = await fetch(`/api/documents?${scopeQuery()}`, { headers: { Accept: "application/json" } });
      const b = await r.json();
      setDocuments(b.documents ?? []);
    } catch {
      setDocuments([]);
    }
  }

  const filtered = useMemo(() => {
    return documents.filter((d) => {
      if (search) {
        const q = search.toLowerCase();
        if (
          !d.id.toLowerCase().includes(q) &&
          !(d.poId ?? "").toLowerCase().includes(q) &&
          !(d.supplier ?? "").toLowerCase().includes(q) &&
          !d.fileName.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      if (docType !== "All" && d.documentType !== docType) return false;
      if (status !== "All" && d.ocrStatus !== status) return false;
      return true;
    });
  }, [documents, search, docType, status]);

  return (
    <div>
      <PageHeader
        title="SUPPORTING DOCUMENTS"
        subtitle="Review supporting documentation and evidence availability."
      />

      <UploadCard onUploaded={(id) => router.push(`/documents/intelligence?id=${encodeURIComponent(id)}`)} onRefresh={() => void refresh()} />

      {/* Filters */}
      <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        <SearchInput
          placeholder="Search by Document ID, PO ID, or Supplier..."
          value={search}
          onChange={setSearch}
          className="md:col-span-1"
        />
        <SelectFilter
          label="Document Type"
          value={docType}
          onChange={setDocType}
          options={documentTypes.map((t) => ({ value: t, label: t }))}
        />
        <SelectFilter
          label="Status"
          value={status}
          onChange={setStatus}
          options={["All", "queued", "processing", "completed", "failed"].map((a) => ({ value: a, label: a }))}
        />
      </div>

      {/* Documents table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-left">
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Document ID</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Document Type</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">PO ID</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Supplier</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Date</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Status</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filtered.map((d) => (
                <tr key={d.id} className="hover:bg-zinc-50">
                  <td className="px-4 py-3 font-medium text-zinc-900">{d.fileName}</td>
                  <td className="px-4 py-3 text-zinc-700">{d.documentType}</td>
                  <td className="px-4 py-3 text-zinc-700">{d.poId ?? "—"}</td>
                  <td className="px-4 py-3 text-zinc-700">{d.supplier ?? "—"}</td>
                  <td className="px-4 py-3 text-zinc-700">{formatDate(d.uploadedAt)}</td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        d.ocrStatus === "completed"
                          ? "success"
                          : d.ocrStatus === "failed"
                            ? "danger"
                            : d.ocrStatus === "processing"
                              ? "info"
                              : "warning"
                      }
                    >
                      {d.ocrStatus}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => router.push(`/documents/intelligence?id=${encodeURIComponent(d.id)}`)}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-zinc-500">
                    {documents.length === 0 ? "No documents uploaded yet. Upload a file above to begin." : "No documents match the current filters."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="mt-3 text-xs text-zinc-500">
        Showing {filtered.length} of {documents.length} documents
      </p>
    </div>
  );
}