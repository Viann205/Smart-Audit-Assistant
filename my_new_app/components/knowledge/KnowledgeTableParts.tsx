"use client";
import { useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import SelectFilter from "@/components/ui/SelectFilter";
import Badge from "@/components/ui/Badge";
import { formatDate } from "@/lib/utils/format";
import type { KnowledgeDocument } from "@/lib/types";
import { KNOWLEDGE_CATS } from "./KnowledgeUpload";

export function statusVariant(s: KnowledgeDocument["indexStatus"]) {
  if (s === "indexed") return "success";
  if (s === "failed") return "danger";
  if (s === "processing") return "info";
  return "warning";
}

export function useKnowledgeActions(onRefresh: () => void, onError: (m: string) => void) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [view, setView] = useState<{ name: string; text: string } | null>(null);

  async function doView(id: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/knowledge/${encodeURIComponent(id)}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Failed (${res.status})`);
      setView({ name: body.document.fileName, text: body.excerpt ?? "No text available." });
    } catch (e) {
      onError(e instanceof Error ? e.message : "View failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function doDelete(id: string) {
    if (!confirm("Delete this document and its index?")) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/knowledge/${encodeURIComponent(id)}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Delete failed (${res.status})`);
      onRefresh();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function doReprocess(id: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/knowledge/${encodeURIComponent(id)}`, { method: "PATCH" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? body.document?.error ?? `Reprocess failed (${res.status})`);
      onRefresh();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Reprocess failed.");
    } finally {
      setBusyId(null);
    }
  }

  return { busyId, view, setView, doView, doDelete, doReprocess };
}

export function KnowledgeRow({ d, busyId, onView, onReprocess, onDelete }: {
  d: KnowledgeDocument;
  busyId: string | null;
  onView: () => void;
  onReprocess: () => void;
  onDelete: () => void;
}) {
  return (
    <tr className="hover:bg-zinc-50">
      <td className="px-4 py-3">
        <p className="font-medium text-zinc-900">{d.fileName}</p>
        <p className="text-xs text-zinc-500">{d.chunkCount} chunks · {(d.size / 1024).toFixed(0)} KB</p>
        {d.error && <p className="mt-1 text-xs text-red-600">{d.error}</p>}
      </td>
      <td className="px-4 py-3 text-zinc-700">{d.category}</td>
      <td className="px-4 py-3 text-zinc-700">{formatDate(d.uploadedAt)}</td>
      <td className="px-4 py-3"><Badge variant={statusVariant(d.indexStatus)}>{d.indexStatus}</Badge></td>
      <td className="px-4 py-3">
        <div className="flex gap-3">
          <button onClick={onView} disabled={busyId === d.id} className="text-xs font-medium text-blue-600 hover:text-blue-700 disabled:opacity-50">View</button>
          <button onClick={onReprocess} disabled={busyId === d.id} className="text-xs font-medium text-amber-700 hover:text-amber-800 disabled:opacity-50">Reprocess</button>
          <button onClick={onDelete} disabled={busyId === d.id} className="text-xs font-medium text-red-600 hover:text-red-700 disabled:opacity-50">Delete</button>
        </div>
      </td>
    </tr>
  );
}

export { Card, Button, SelectFilter, KNOWLEDGE_CATS };
export type { KnowledgeDocument };
