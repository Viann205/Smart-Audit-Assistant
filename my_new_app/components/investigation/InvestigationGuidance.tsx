"use client";
import { useEffect, useState } from "react";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import type { KnowledgeSearchHit } from "@/lib/types";

/** Auto-triggered panel: suspicious transaction -> relevant audit guidance. */
export default function InvestigationGuidance({ poId, hint = "" }: { poId: string; hint?: string }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<KnowledgeSearchHit[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/investigations/${encodeURIComponent(poId)}/guidance${hint ? `?${hint}` : ""}`);
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `Failed (${res.status})`);
        if (!cancelled) {
          setQuery(body.query ?? "");
          setHits(body.results ?? []);
          setErr(null);
        }
      } catch (e) {
        if (!cancelled) {
          setErr(e instanceof Error ? e.message : "Guidance retrieval failed.");
          setHits([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [poId, hint]);

  return (
    <Card className="mt-6 p-5">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-zinc-900">RELEVANT AUDIT GUIDANCE</h3>
        <Badge variant="info">AUTO-RETRIEVED</Badge>
      </div>
      {query && <p className="mt-1 text-xs text-zinc-500">Triggered by risk profile: &ldquo;{query}&rdquo;</p>}
      {err && <p className="mt-2 text-xs text-red-600">{err}</p>}
      {hits === null && <p className="mt-3 text-sm text-zinc-500">Retrieving guidance from knowledge base…</p>}
      {hits !== null && hits.length === 0 && (
        <p className="mt-3 text-sm text-zinc-500">No indexed guidance matched. Upload ISA/policy docs on Audit Knowledge.</p>
      )}
      <div className="mt-3 space-y-3">
        {(hits ?? []).map((h) => (
          <div key={`${h.documentId}-${h.chunkIndex}`} className="rounded-md border border-zinc-200 p-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-zinc-900">{h.fileName}</span>
              <Badge variant="info">{h.category}</Badge>
              <span className="text-zinc-400">chunk {h.chunkIndex} · score {h.score}</span>
            </div>
            <p className="mt-1 text-sm text-zinc-600">{h.text}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
