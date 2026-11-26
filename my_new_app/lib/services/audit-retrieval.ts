import { searchKnowledge } from "./knowledge-search";
import type { KnowledgeSearchHit } from "@/lib/types";
import type { RowHint } from "./finding-context";

/**
 * LangChain-compatible retrieval layer over the local Audit Knowledge Base
 * (storage knowledge chunks.json indexed by knowledge-store).
 *
 * Works with zero API keys (local scored search). If `langchain` is installed,
 * you can wrap `AuditKnowledgeRetriever` with LangChain chains/tools directly
 * because it exposes `getRelevantDocuments(query)` / `invoke(query)`.
 * Any suspicious transaction can trigger `retrieveGuidanceForInvestigation(poId, k, hint)`.
 * Every search is limited to one department's documents plus shared ones.
 */

export interface InvestigationContext {
  poId: string;
  supplier?: string;
  riskReason?: string;
  issue?: string;
  riskLevel?: string;
  procurementMethod?: string;
}

export class AuditKnowledgeRetriever {
  k: number;
  department: string | null;
  constructor(k = 5, department: string | null = null) {
    this.k = k;
    this.department = department;
  }
  /** LangChain Retriever interface: return relevant docs for a query. */
  async getRelevantDocuments(query: string): Promise<KnowledgeSearchHit[]> {
    return searchKnowledge(query, this.k, this.department);
  }
  /** LangChain Runnable interface alias. */
  async invoke(query: string): Promise<KnowledgeSearchHit[]> {
    return this.getRelevantDocuments(query);
  }
  /** Describe as a LangChain tool definition (for agents). */
  asTool() {
    return {
      name: "audit_knowledge_search",
      description:
        "Search uploaded audit guidance (ISA, department policies, internal controls). Input: natural-language audit question or risk reason. Returns cited passages.",
      func: (q: string) => this.getRelevantDocuments(q),
    };
  }
}

export const auditRetriever = new AuditKnowledgeRetriever(5);

/** Generic document retrieval — test any audit question against the KB. */
export async function retrieveGuidance(query: string, k = 5, department: string | null = null): Promise<KnowledgeSearchHit[]> {
  if (!query?.trim()) return [];
  return searchKnowledge(query.trim(), k, department);
}

/** Build a retrieval query from a suspicious transaction / alert / finding. */
export function buildInvestigationQuery(ctx: InvestigationContext): string {
  const parts = [
    ctx.riskReason ?? "",
    ctx.issue ?? "",
    ctx.procurementMethod ? `${ctx.procurementMethod} procurement compliance` : "",
    ctx.riskLevel === "HIGH" ? "high risk audit procedure internal control" : "audit procedure",
  ];
  const q = parts.filter(Boolean).join(". ");
  return q || `${ctx.poId} audit investigation guidance`;
}

/**
 * Core link: investigation -> retrieval.
 * Any suspicious transaction (poId) auto-triggers a KB search for relevant guidance.
 */
export async function retrieveGuidanceForInvestigation(poId: string, k: number, hint: RowHint) {
  // Built from the uploaded row's scorer reasons (the server holds no analyses).
  const query = buildInvestigationQuery({ poId, riskReason: hint.reason, riskLevel: hint.level });
  const results = await searchKnowledge(query, k, hint.department);
  return { poId, query, results };
}

/**
 * Test an audit question against the KB: retrieve passages + synthesize a
 * grounded answer with citations (no LLM key required; template synthesis).
 */
export async function answerAuditQuestion(question: string, k = 5, department: string | null = null) {
  const results = await retrieveGuidance(question, k, department);
  if (results.length === 0) {
    return {
      question,
      answer:
        "No indexed audit guidance matched. Upload ISA / policy documents on the Audit Knowledge page, then retry.",
      results,
    };
  }
  const bullets = results
    .slice(0, 3)
    .map((r, i) => `${i + 1}. [${r.fileName} · chunk ${r.chunkIndex}] ${r.text.slice(0, 280)}`)
    .join("\n");
  const answer =
    `Based on ${results.length} indexed guidance passage(s) for "${question}":\n${bullets}\n\n` +
    `Auditor next steps: (1) verify the transaction evidence against the cited procedure, ` +
    `(2) document the test + result in working papers, (3) escalate if the control exception is confirmed. ` +
    `Review full passages on the Audit Knowledge page (sources cited above).`;
  return { question, answer, results };
}
