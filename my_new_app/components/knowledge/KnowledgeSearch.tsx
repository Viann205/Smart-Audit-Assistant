"use client";
import { useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import SearchInput from "@/components/ui/SearchInput";
import Badge from "@/components/ui/Badge";
import type { KnowledgeSearchHit } from "@/lib/types";
import { currentDepartment } from "@/lib/session";

export default function KnowledgeSearch() {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hits, setHits] = useState<KnowledgeSearchHit[] | null>(null);
  const [q, setQ] = useState("");

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/knowledge/search?q=${encodeURIComponent(query.trim())}&department=${encodeURIComponent(currentDepartment())}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Search failed (${res.status})`);
      setHits(body.results ?? []);
      setQ(body.query ?? query.trim());
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Search failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <form onSubmit={run} className="mb-4 flex max-w-2xl gap-2">
        <SearchInput placeholder="Search audit guidance…" value={query} onChange={setQuery} className="flex-1" />
        <Button type="submit" disabled={!query.trim() || busy}>{busy ? "Searching…" : "Search"}</Button>
      </form>
      {err && <p className="mb-4 text-xs text-red-600">{err}</p>}
      {hits !== null && (
        <div className="mb-6 space-y-3">
          <p className="text-xs text-zinc-500">{hits.length} result(s) for &ldquo;{q}&rdquo; from indexed documents.</p>
          {hits.map((h) => (
            <Card key={`${h.documentId}-${h.chunkIndex}`} className="p-5">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-zinc-900">{h.fileName}</h3>
                <Badge variant="info">{h.category}</Badge>
                <span className="text-xs text-zinc-400">chunk {h.chunkIndex}</span>
              </div>
              <p className="mt-2 text-sm text-zinc-600">{h.text}</p>
              <p className="mt-2 text-xs text-zinc-500">Source: <span className="font-medium">{h.fileName}</span> · score {h.score}</p>
            </Card>
          ))}
          {hits.length === 0 && (
            <Card className="p-8 text-center">
              <p className="text-sm text-zinc-500">No indexed passages match. Upload and index a document first.</p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
