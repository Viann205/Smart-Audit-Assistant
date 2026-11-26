import { getKnowledgeChunks, knowledgeVisibleTo, listKnowledgeDocuments } from "./knowledge-store";
import type { KnowledgeSearchHit } from "@/lib/types";

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with",
  "is", "are", "what", "how", "when", "where", "which", "who", "does",
  "do", "about", "audit",
]);

function tokenize(s: string): string[] {
  return s.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOP_WORDS.has(t));
}

/**
 * Scored keyword search over indexed chunks. Top hits with excerpts.
 * `department` limits it to that department's documents plus shared ones.
 */
export async function searchKnowledge(query: string, limit = 8, department: string | null = null): Promise<KnowledgeSearchHit[]> {
  const terms = tokenize(query);
  if (terms.length === 0) return [];
  const docs = await listKnowledgeDocuments();
  const indexed = docs.filter((d) => d.indexStatus === "indexed" && knowledgeVisibleTo(d, department));
  const hits: KnowledgeSearchHit[] = [];
  for (const doc of indexed) {
    const chunks = await getKnowledgeChunks(doc.id);
    for (const chunk of chunks) {
      const lower = chunk.text.toLowerCase();
      let score = 0;
      for (const t of terms) {
        const occ = lower.split(t).length - 1;
        if (occ > 0) score += occ * (t.length >= 6 ? 2 : 1);
      }
      if (score > 0) {
        const positions = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0);
        const first = positions.length ? Math.min(...positions) : 0;
        const start = Math.max(0, first - 120);
        hits.push({
          documentId: doc.id,
          fileName: doc.fileName,
          category: doc.category,
          chunkIndex: chunk.index,
          text: (start > 0 ? "..." : "") + chunk.text.slice(start, start + 420) + (chunk.text.length > start + 420 ? "..." : ""),
          score,
        });
      }
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
