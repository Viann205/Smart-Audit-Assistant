"use client";
import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/ui/PageHeader";
import KnowledgeUpload from "@/components/knowledge/KnowledgeUpload";
import KnowledgeSearch from "@/components/knowledge/KnowledgeSearch";
import AuditQuestionTester from "@/components/knowledge/AuditQuestionTester";
import KnowledgeTable from "@/components/knowledge/KnowledgeTable";
import type { KnowledgeDocument } from "@/lib/types";
import { currentDepartment } from "@/lib/session";

/** The audit knowledge base (procurement documents plus any shared ones). */
async function fetchKnowledge(): Promise<{ docs: KnowledgeDocument[] } | { error: string }> {
  try {
    const res = await fetch(`/api/knowledge?department=${encodeURIComponent(currentDepartment())}`);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? `Failed (${res.status})`);
    return { docs: body.documents ?? [] };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Failed to load." };
  }
}

export default function AuditKnowledgePage() {
  const [docs, setDocs] = useState<KnowledgeDocument[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchKnowledge>>) => {
    if ("docs" in r) { setDocs(r.docs); setErr(null); } else setErr(r.error);
  }, []);
  const refresh = useCallback(() => fetchKnowledge().then(apply), [apply]);

  useEffect(() => {
    let alive = true;
    fetchKnowledge().then((r) => { if (alive) apply(r); });
    return () => { alive = false; };
  }, [apply]);

  return (
    <div>
      <PageHeader
        title="AUDIT KNOWLEDGE"
        subtitle="Upload audit guidance (PDF/DOCX), track indexing, and retrieve relevant passages."
      />
      <KnowledgeUpload onDone={() => void refresh()} />
      <AuditQuestionTester />
      <KnowledgeSearch />
      {err && <p className="mb-3 text-xs text-red-600">{err}</p>}
      <KnowledgeTable docs={docs} onRefresh={() => void refresh()} onError={setErr} />
    </div>
  );
}
