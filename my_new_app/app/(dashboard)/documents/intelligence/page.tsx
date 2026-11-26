"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { UploadedDocument, ExtractionResult } from "@/lib/types";
import DocumentIntelligence from "@/components/dashboard/DocumentIntelligence";
import { scopeQuery } from "@/lib/session";

interface DocumentWithExtraction {
  document: UploadedDocument;
  extraction: ExtractionResult | null;
}

export default function IntelligencePage() {
  return (
    <Suspense fallback={<div className="flex min-h-[400px] items-center justify-center"><span className="text-sm text-zinc-500">Loading document intelligence…</span></div>}>
      <IntelligenceInner />
    </Suspense>
  );
}

function IntelligenceInner() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id");
  const [data, setData] = useState<DocumentWithExtraction | null>(null);
  const [docs, setDocs] = useState<UploadedDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError(null);
        setData(null);
        if (!id) {
          const res = await fetch(`/api/documents?${scopeQuery()}`, { headers: { Accept: "application/json" } });
          if (!res.ok) throw new Error(`Request failed (${res.status})`);
          const payload = await res.json();
          if (!cancelled) setDocs(payload.documents ?? []);
        } else {
          const res = await fetch(`/api/documents/${encodeURIComponent(id)}`, {
            headers: { Accept: "application/json" },
          });
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw new Error(body.error ?? `Request failed (${res.status})`);
          }
          const payload = await res.json();
          if (!cancelled) setData(payload);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load document.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <span className="text-sm text-zinc-500">Loading document intelligence…</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        <span className="font-semibold">Unable to load document.</span>{" "}
        <span>{error}</span>
      </div>
    );
  }

  if (!id) {
    if (docs.length === 0) {
      return (
        <div className="rounded border border-zinc-200 bg-white p-6 text-sm text-zinc-600">
          No documents uploaded yet. Go to Documents and upload a PDF/image first.
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-lg font-semibold">Document Intelligence — select a document</h1>
        {docs.map((d) => (
          <a key={d.id} href={`/documents/intelligence?id=${encodeURIComponent(d.id)}`} className="rounded border border-zinc-200 bg-white p-4 text-sm hover:border-zinc-400">
            <span className="font-medium">{d.fileName}</span> <span className="text-zinc-500">· {d.ocrStatus} · {d.id}</span>
          </a>
        ))}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        <span className="font-semibold">Unable to load document.</span>{" "}
        <span>Document not found.</span>
      </div>
    );
  }

  return <DocumentIntelligence document={data.document} extraction={data.extraction ?? null} />;
}
