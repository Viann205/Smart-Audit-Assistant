"use client";
import { useState } from "react";
import Button from "@/components/ui/Button";
import SelectFilter from "@/components/ui/SelectFilter";
import Card from "@/components/ui/Card";
import type { KnowledgeDocument } from "@/lib/types";
import { KNOWLEDGE_CATS, KnowledgeRow, useKnowledgeActions } from "./KnowledgeTableParts";

export default function KnowledgeTable({ docs, onRefresh, onError }: {
  docs: KnowledgeDocument[];
  onRefresh: () => void;
  onError: (m: string) => void;
}) {
  const [filter, setFilter] = useState("All");
  const { busyId, view, setView, doView, doDelete, doReprocess } = useKnowledgeActions(onRefresh, onError);
  const shown = docs.filter((d) => filter === "All" || d.category === filter);
  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <SelectFilter label="Category" value={filter} onChange={setFilter}
          options={["All", ...KNOWLEDGE_CATS].map((c) => ({ value: c, label: c }))} />
        <Button variant="outline" size="sm" onClick={onRefresh}>Refresh</Button>
      </div>
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-left">
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Document Name</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Category</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Upload Date</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Indexing Status</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {shown.map((d) => (
                <KnowledgeRow key={d.id} d={d} busyId={busyId}
                  onView={() => void doView(d.id)}
                  onReprocess={() => void doReprocess(d.id)}
                  onDelete={() => void doDelete(d.id)} />
              ))}
              {shown.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-zinc-500">No documents yet. Upload a PDF or DOCX above.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-3 text-xs text-zinc-500">Showing {shown.length} of {docs.length} documents</p>
      {view && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setView(null)}>
          <div className="max-h-[80vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-semibold text-zinc-900">{view.name}</h3>
            <p className="mt-3 whitespace-pre-wrap text-sm text-zinc-700">{view.text}</p>
            <div className="mt-4 text-right"><Button variant="outline" size="sm" onClick={() => setView(null)}>Close</Button></div>
          </div>
        </div>
      )}
    </div>
  );
}
