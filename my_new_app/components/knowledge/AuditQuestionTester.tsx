"use client";
import { useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import type { KnowledgeSearchHit } from "@/lib/types";
import { currentDepartment } from "@/lib/session";

/** Test any audit question against the knowledge base (retrieval + grounded answer). */
export default function AuditQuestionTester() {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [hits, setHits] = useState<KnowledgeSearchHit[]>([]);
  const [err, setErr] = useState<string | null>(null);

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    if (!question.trim() || busy) return;
    setBusy(true);
    setErr(null);
    setAnswer(null);
    try {
      const res = await fetch("/api/audit/retrieve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: question.trim(), k: 5, department: currentDepartment() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Failed (${res.status})`);
      setAnswer(body.answer ?? null);
      setHits(body.results ?? []);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Test failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-6 p-5">
      <h3 className="text-sm font-semibold text-zinc-900">TEST AUDIT QUESTIONS AGAINST KNOWLEDGE BASE</h3>
      <p className="mt-1 text-xs text-zinc-500">Document retrieval + grounded answer with cited passages.</p>
      <form onSubmit={run} className="mt-3 flex gap-2">
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="e.g. What is the audit procedure for quantity discrepancy?"
          className="h-11 flex-1 rounded-md border border-zinc-300 bg-white px-4 text-sm placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
        />
        <Button type="submit" disabled={!question.trim() || busy}>{busy ? "Testing…" : "Test"}</Button>
      </form>
      {err && <p className="mt-2 text-xs text-red-600">{err}</p>}
      {answer && (
        <div className="mt-3 rounded-md bg-zinc-50 p-3 text-sm text-zinc-800 whitespace-pre-line">{answer}</div>
      )}
      {answer && (
        <div className="mt-3 space-y-2">
          {hits.map((h) => (
            <div key={`${h.documentId}-${h.chunkIndex}`} className="flex items-center gap-2 text-xs text-zinc-500">
              <Badge variant="info">{h.category}</Badge>
              <span className="font-medium text-zinc-700">{h.fileName}</span>
              <span>chunk {h.chunkIndex} · score {h.score}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
