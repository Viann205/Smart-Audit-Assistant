"use client";

import { useEffect, useState } from "react";
import type { UploadedDocument, ExtractionResult, DocumentProgress } from "@/lib/types";
import PageHeader from "@/components/ui/PageHeader";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { FileIcon, AlertIcon, EyeIcon, XIcon } from "@/components/ui/icons";
import FieldRow from "./FieldRow";

type OcrStatus = "queued" | "processing" | "completed" | "failed";

interface Props {
  document: UploadedDocument;
  extraction: ExtractionResult | null;
}

function statusVariant(status: OcrStatus): "default" | "info" | "success" | "danger" {
  switch (status) {
    case "processing": return "info";
    case "completed": return "success";
    case "failed": return "danger";
    default: return "default";
  }
}

function ProgressRing({ stage, page, total }: { stage: DocumentProgress["stage"]; page: number | null; total: number | null }) {
  const label = { rasterize: "Rasterizing PDF", ocr: "Running OCR (tesseract.js)", clean: "Cleaning text", extract: "Extracting fields" } as const;
  const bar = { rasterize: "bg-blue-600", ocr: "bg-amber-500", clean: "bg-emerald-500", extract: "bg-violet-500" } as const;
  return (
    <div className="flex items-center gap-3 text-xs text-zinc-500">
      <span className={`inline-flex h-2 w-2 rounded-full ${bar[stage]}`} />
      <span className="text-zinc-600">{label[stage]}</span>
      {stage === "ocr" && page !== null && total !== null && (
        <span className="font-medium text-zinc-700">{page}/{total}</span>
      )}
    </div>
  );
}

export default function DocumentIntelligence({ document: doc, extraction: initial }: Props) {
  const [status, setStatus] = useState<OcrStatus>(doc.ocrStatus);
  const [progress, setProgress] = useState<DocumentProgress | null>(doc.progress);
  const [error, setError] = useState<string | null>(doc.error ?? null);
  const [reprocessBusy, setReprocessBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [extraction, setExtraction] = useState<ExtractionResult | null>(initial);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    setStatus(doc.ocrStatus);
    setProgress(doc.progress);
    setError(doc.error ?? null);
    setExtraction(initial);
  }, [doc, initial]);

  useEffect(() => {
    if (status !== "queued" && status !== "processing") return;
    let cancelled = false;
    const t = setInterval(async () => {
      try {
        const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}`, { headers: { Accept: "application/json" } });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        setStatus(data.document.ocrStatus as OcrStatus);
        setProgress(data.document.progress ?? null);
        setError(data.document.error ?? null);
        if (data.extraction) setExtraction(data.extraction as ExtractionResult);
      } catch {
        /* ignore transient poll errors */
      }
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [status, doc.id]);

  const handleReprocess = async () => {
    if (reprocessBusy) return;
    setReprocessBusy(true);
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}/reprocess`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? "Reprocess failed"); return; }
      setStatus(data.document.ocrStatus as OcrStatus);
      setProgress(data.document.progress ?? null);
      setError(null);
    } catch {
      setError("Network error while reprocessing.");
    } finally {
      setReprocessBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm("Permanently delete this document and all its artifacts?")) return;
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        window.alert((data as { error?: string }).error ?? "Failed to delete document.");
        return;
      }
      setDeleted(true);
    } catch {
      window.alert("Failed to delete document.");
    }
  };

  const handleVerify = async (key: string, verified: boolean) => {
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: verified ? "verify" : "unverify", key }),
      });
      const data = await res.json();
      if (!res.ok) { window.alert(data.error ?? "Failed to update field."); return; }
      if (data.extraction) setExtraction(data.extraction as ExtractionResult);
    } catch {
      window.alert("Network error while verifying field.");
    }
  };

  const handleCorrect = async (key: string, value: string) => {
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "correct", key, value }),
      });
      const data = await res.json();
      if (!res.ok) { window.alert(data.error ?? "Failed to correct field."); return; }
      if (data.extraction) setExtraction(data.extraction as ExtractionResult);
    } catch {
      window.alert("Network error while correcting field.");
    }
  };

  if (deleted) {
    return (
      <div>
        <PageHeader title="Document Intelligence" subtitle="Document deleted." />
        <Card className="p-6 text-sm text-zinc-600">This document was permanently deleted.</Card>
      </div>
    );
  }

  const fileUrl = `/api/documents/${encodeURIComponent(doc.id)}/file`;
  const rows = extraction?.fields ?? [];
  const items = extraction?.lineItems ?? [];
  const lowWords = extraction?.cleanSegments?.filter((s) => s.low).length ?? 0;
  const warnings = extraction?.warnings ?? [];

  return (
    <div>
      <div>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <PageHeader
              title={`INTELLIGENCE · ${doc.fileName}`}
              subtitle={`ID: ${doc.id} · ${doc.documentType}`}
              badge={<Badge variant={statusVariant(status)}>{status}</Badge>}
            />
          </div>
          <div className="flex shrink-0 gap-2">
            {(status === "queued" || status === "processing" || status === "failed") && (
              <Button variant="outline" onClick={handleReprocess} disabled={reprocessBusy}>
                <EyeIcon className="h-3.5 w-3.5" />
                {reprocessBusy ? "Requeuing…" : status === "failed" ? "Retry processing" : "Reprocess"}
              </Button>
            )}
            <Button variant="outline" onClick={() => setPreviewOpen((v) => !v)}>
              <EyeIcon className="h-3.5 w-3.5" />
              {previewOpen ? "Hide preview" : "Preview original"}
            </Button>
            <a href={fileUrl} download={doc.fileName} className="inline-flex h-10 items-center rounded-md border border-zinc-300 bg-white px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-50">Download original</a>
            {status === "completed" && (
              <>
                <Button variant="danger" onClick={handleDelete}>
                  <XIcon className="h-3.5 w-3.5" />
                  Delete
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
      {previewOpen && (
        <div className="mt-4 overflow-hidden rounded border border-zinc-200 bg-zinc-50">
          <iframe src={fileUrl} title="Document preview" className="h-[480px] w-full bg-white" />
        </div>
      )}

      {status === "failed" && (
        <Card className="mt-4 border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">Document processing failed</p>
          <p className="mt-1 break-words">{error || "No failure details were saved. Check the Vercel and Render runtime logs."}</p>
          <p className="mt-2 text-xs text-red-700">The original file is still available above. Fix the worker/configuration issue, then choose Retry processing.</p>
        </Card>
      )}

    {status === "completed" && extraction && (
      <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-900">Clean text</h3>
            <Badge variant="neutral">{extraction.pageCount} pages</Badge>
          </div>
          <p className="mt-1 text-xs text-zinc-500">
            {lowWords > 0
              ? `${lowWords} low-confidence word(s) are highlighted.`
              : "No low-confidence words flagged."
            }
          </p>
          <div className="mt-3 max-h-[320px] overflow-auto rounded border border-zinc-100 p-3 text-xs leading-relaxed text-zinc-700">
            {extraction.cleanText.split("\n").map((line, idx) => (
              <div key={idx} className="whitespace-pre-wrap">{line}</div>
            ))}
          </div>
          {extraction.cleanSegments.length > 0 && (
            <div className="mt-3">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Low-confidence segments ({lowWords})
              </p>
              <div className="max-h-[120px] overflow-auto rounded border border-zinc-100 p-2 font-mono text-[10px] text-red-700">
                {extraction.cleanSegments.map((seg, idx) => (
                  <span key={idx} className={seg.low ? "text-red-500" : ""}>{seg.text}</span>
                ))}
              </div>
            </div>
          )}
          {warnings.length > 0 && (
            <div className="mt-3 flex flex-col gap-1 rounded bg-amber-50 p-3 text-xs text-amber-800">
              <AlertIcon className="h-3.5 w-3.5 shrink-0" />
              <ul>
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-900">Extracted fields</h3>
              <Badge variant="success">{rows.length} fields</Badge>
            </div>
            <div className="mt-3 max-h-[280px] overflow-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-left text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <th className="pb-2 pr-2">Field</th>
                    <th className="pb-2 px-2">Value</th>
                    <th className="pb-2 px-2">Source line</th>
                    <th className="pb-2 px-2">Confidence</th>
                    <th className="pb-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {rows.map((f) => (
                    <FieldRow key={f.key} field={f} onVerify={handleVerify} onCorrect={handleCorrect} />
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-900">Line items</h3>
              <Badge variant="info">{items.length}</Badge>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-700">
                <span className="font-medium text-zinc-900">{it.index}. {it.description}</span>
                <span>Qty: {it.quantity ?? "—"}</span>
                <span>Unit: {it.unitPrice ?? "—"}</span>
                <span>Amt: {it.amount ?? "—"}</span>
                <span className="font-mono text-zinc-500">{Math.round(it.confidence)}%</span>
              </div>
            ))}
            {items.length === 0 && <p className="text-xs text-zinc-500">No line items detected.</p>}
          </Card>
        </div>
      </div>
    )}

    <Card className="mt-4 p-4">
      <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
        <span className="font-medium text-zinc-700">{doc.id}</span>
        <span>•</span>
        <span>{doc.documentType}</span>
        {doc.poId && (<><span>•</span><span>PO: {doc.poId}</span></>)}
        {doc.supplier && (<><span>•</span><span>Supplier: {doc.supplier}</span></>)}
        <span>•</span>
        <span>Uploaded {new Date(doc.uploadedAt).toLocaleString()}</span>
        {doc.avgConfidence != null && (
          <>
            <span>•</span>
            <span className="text-zinc-700">Avg OCR confidence {Math.round(doc.avgConfidence)}%</span>
          </>
        )}
      </div>
    </Card>
  </div>
  );
}
