import { searchKnowledge } from "../knowledge-search";

/**
 * Knowledge-base retrieval for the audit assistant (engine.ts): the
 * department's visible audit guidance only, so nothing from another
 * department or a demo dataset can surface.
 */

/** Improved RAG: phrase bonus + relevance gate (no fixed-k padding). */
export async function search_audit_knowledge(question: string, k = 5, department: string | null = null) {
  const raw = await searchKnowledge(question, 10, department);
  const words = question.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  const scored = raw.map((h) => {
    let bonus = 0;
    const tl = h.text.toLowerCase();
    for (let i = 0; i < words.length - 1; i++) {
      const phrase = `${words[i]} ${words[i + 1]}`;
      if (phrase.length > 7 && tl.includes(phrase)) bonus += 4;
    }
    return { ...h, score: h.score + bonus };
  }).sort((x, y) => y.score - x.score);
  const top = scored[0]?.score ?? 0;
  return scored.filter((h) => h.score >= Math.max(2, top * 0.35)).slice(0, Math.min(k, 5));
}
