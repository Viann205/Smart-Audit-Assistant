"use client";
import { useRef, useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import type { KnowledgeCategory, KnowledgeDocument } from "@/lib/types";
import { currentDepartment } from "@/lib/session";

export const KNOWLEDGE_CATS: KnowledgeCategory[] = [
  "Audit Policies",
  "Procurement Procedures",
  "Internal Controls",
  "Audit Rules",
];

export default function KnowledgeUpload({ onDone }: { onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<KnowledgeCategory>("Audit Policies");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("category", category);
      form.append("department", currentDepartment());
      const res = await fetch("/api/knowledge", { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Upload failed (${res.status})`);
      const doc = body.document as KnowledgeDocument;
      if (doc.indexStatus === "failed") setErr(doc.error ?? "Uploaded but indexing failed.");
      else setMsg(`Uploaded and indexed — ${doc.chunkCount} chunks from ${doc.fileName}.`);
      setFile(null);
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-4 p-4">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-600">File (PDF / DOCX, max 25MB)</label>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              {file ? "Change file…" : "Choose file…"}
            </Button>
            <input ref={fileInputRef} type="file" accept=".pdf,.docx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="hidden" />
            <span className="max-w-64 truncate text-xs text-zinc-600">{file ? file.name : "No file chosen"}</span>
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-600">Category</label>
          <select value={category} onChange={(e) => setCategory(e.target.value as KnowledgeCategory)} className="h-9 rounded-md border border-zinc-300 text-sm">
            {KNOWLEDGE_CATS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <Button type="submit" disabled={!file || busy}>{busy ? "Uploading…" : "Upload"}</Button>
      </form>
      {msg && <p className="mt-2 text-xs text-emerald-700">{msg}</p>}
      {err && <p className="mt-2 text-xs text-red-600">{err}</p>}
    </Card>
  );
}
