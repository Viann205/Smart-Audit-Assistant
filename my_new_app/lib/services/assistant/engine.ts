import { listDocuments, documentInScope, getExtraction, type EvidenceScope } from "../document-store";
import { search_audit_knowledge } from "./tools-evidence";
import { getKnowledgeChunks } from "../knowledge-store";
import { RULE_PROCEDURES } from "@/lib/rule-procedures";
import type { AssistantContext, CompactRow } from "@/lib/assistant-context";
import type {
  AssistantBlock,
  AssistantFilters,
  AssistantReply,
  AssistantState,
} from "@/lib/assistant-types";
import type { DocumentType, UploadedDocument } from "@/lib/types";

/**
 * Deterministic audit assistant over every source the app has:
 *   transactions  - the active file's scored rows (risk level, rules, model signals)
 *   rules         - the procurement audit rules (description, rationale, hit counts)
 *   reviews       - the auditor's decisions on findings
 *   audit         - the current audit, its period and files
 *   documents     - evidence documents uploaded to this audit (OCR)
 *   knowledge     - the audit knowledge base (policies, procedures)
 * Every figure comes from these sources; nothing is invented.
 */

export interface HistMsg { role: "user" | "assistant"; content: string }

const DIMENSIONS = {
  supplier: { field: "supplier", label: "Supplier", words: ["supplier", "suppliers", "vendor", "vendors"] },
  department: { field: "department", label: "Department", words: ["department", "departments", "dept", "depts", "division"] },
  category: { field: "category", label: "Item category", words: ["category", "categories", "item category", "items"] },
  method: { field: "method", label: "Procurement method", words: ["method", "methods", "procurement method", "tender type"] },
  status: { field: "status", label: "Order status", words: ["status", "statuses"] },
  rule: { field: "rules", label: "Audit rule", words: ["rule", "rules", "violation", "violations", "issue type", "issues"] },
  month: { field: "orderDate", label: "Month", words: ["month", "monthly", "per month"] },
  year: { field: "orderDate", label: "Year", words: ["year", "yearly", "annual", "per year"] },
} as const;
type Dimension = keyof typeof DIMENSIONS;

/** "Missing dates" in general: both date rules apply (delivery date R03, order date R04). */
const GENERIC_DATE_GAPS = ["missing date", "missing dates", "dates missing", "date missing", "no date", "no dates", "blank date", "empty date", "without dates", "without a date"];

/** Plain-language triggers for each audit rule (model/audit_rules.yaml ids). */
const RULE_KEYWORDS: Record<string, string[]> = {
  R01: ["price above list", "priced above list", "above list", "above the list price", "overpric", "overbill", "higher than list", "negotiated price higher", "more than list"],
  R02: ["delivered before", "before it was ordered", "before order", "backdat"],
  R03: ["no delivery date", "missing delivery date", "without delivery date", "proof of receipt", "without a delivery", ...GENERIC_DATE_GAPS],
  R04: ["invalid order date", "missing order date", "undated", "no order date", ...GENERIC_DATE_GAPS],
  R05: ["no defect count", "not inspected", "never inspected", "without inspection", "no inspection", "uninspected"],
  R06: ["defect", "defective", "tolerance", "faulty"],
  R07: ["split purchase", "split order", "split purchases", "splitting", "split"],
  R08: ["over the tender limit", "over tender limit", "above the tender limit", "over the limit", "single source", "single-source", "sole source", "waiver"],
  R09: ["duplicate", "double order", "ordered twice", "double payment"],
  R10: ["unknown supplier", "unknown counterparty", "unregistered", "unapproved", "new supplier", "unknown department", "unknown vendor"],
};

const REQUIRED_DOC_TYPES: DocumentType[] = ["Purchase Requisition", "Quotation", "Purchase Order", "Goods Received Note", "Invoice", "Contract"];

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const DATA_WORDS = /\b(orders?|transactions?|purchases?|rows?|records?|pos?|how many|count|number of|list|show|which|total|sum|value|spend|spent|amount|flagged|risky|suspicious|anomal\w*|high[- ]risk|medium[- ]risk|low[- ]risk)\b/;
const POLICY_WORDS = /\b(polic(y|ies)|procedures?|controls?|guidance|guideline|isa|standards?|should (i|we)|how (do|should|can) (i|we)|requirements?|regulations?|best practice|what does .* (say|require)|recommend\w*|steps?)\b/;
const REVIEW_WORDS = /\b(reviews?|reviewed|decisions?|evidence requested|findings?|sign[- ]?off)\b/;

/**
 * Questions about the auditor's reviews. "Accept/reject" only count with a
 * person ("did I reject", "what we accepted"): rule R06 is "defects accepted".
 * "Pending" alone only when it isn't an order-status filter.
 */
const isReviewQuestion = (p: Parsed) =>
  REVIEW_WORDS.test(p.lq)
  || (/\b(reject\w*|accept\w*|modif\w*|decid\w*)\b/.test(p.lq) && /\b(i|my|we|our|did|have)\b/.test(p.lq))
  || (/\b(pending|outstanding|not yet reviewed)\b/.test(p.lq) && !p.filters.status);
const AUDIT_WORDS = /\b(files?|uploads?|uploaded|this audit|audit period|period|history|engagement)\b/;
const DOC_WORDS = /\b(documents?|docs|invoices?|grns?|goods received|receipts?|contracts?|quotations?|scans?|ocr|attachments?)\b/;
const CHART_WORDS = /\b(chart|charts|graph|graphs|plot|visuali[sz]\w*|visual|diagram|heat ?map|draw)\b/;
const VALUE_WORDS = /\b(value|amount|spend|spent|worth|cost|money|total value|sum)\b/;

const fmtNum = (n: number, digits = 0) => n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "0%");
const norm = (s: string) => s.toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// --------------------------------------------------------------------------- parsing

interface Parsed {
  q: string;
  lq: string;
  poId: string | null;
  filters: AssistantFilters;
  dimension: Dimension | null;
  metric: "count" | "value";
  top: number | null;
  ruleMentioned: boolean;
  /** Second grouping dimension ("by supplier and department") -> heatmap. */
  dimension2: Dimension | null;
  /** Chart form the question asks for, if any. */
  chart: "line" | "stacked" | "heatmap" | null;
  /** The question explicitly asks for a visual ("chart", "graph", "plot", "visualise"). */
  wantsChart: boolean;
}

function matchValue(question: string, lq: string, values: string[]): string | undefined {
  let best: string | undefined;
  for (const v of values) {
    if (!v) continue;
    const plain = norm(v);
    // Short values like "IT" must match case-sensitively as a whole word (avoid the pronoun "it").
    const hit = plain.length <= 3
      ? new RegExp(`\\b${escapeRe(v)}\\b`).test(question)
      : new RegExp(`\\b${escapeRe(plain)}\\b`).test(lq) || lq.includes(v.toLowerCase());
    if (hit && (!best || plain.length > norm(best).length)) best = v;
  }
  return best;
}

function distinct(rows: CompactRow[], key: keyof CompactRow): string[] {
  return [...new Set(rows.map((r) => String(r[key])).filter(Boolean))];
}

function extractId(q: string, rows: CompactRow[]): string | null {
  const m = q.match(/\bPO[-\s]?0*(\d{3,})\b/i);
  if (m) {
    const want = `PO-${m[1].padStart(6, "0")}`;
    const hit = rows.find((r) => r.id.toUpperCase() === want || r.id.toUpperCase() === `PO-${m[1]}`);
    return hit?.id ?? want;
  }
  const tokens = q.split(/[\s,;?!]+/).map((t) => t.replace(/^[("']+|[)"'.]+$/g, ""));
  const ids = new Set(rows.map((r) => r.id.toUpperCase()));
  for (const t of tokens) if (t.length > 2 && ids.has(t.toUpperCase())) return rows.find((r) => r.id.toUpperCase() === t.toUpperCase())!.id;
  return null;
}

function parse(q: string, ctx: AssistantContext): Parsed {
  const lq = norm(q);
  const rows = ctx.rows;
  const filters: AssistantFilters = {};

  const notRisk = "(?!\\s+(value|values|price|prices|quantity|quantities|amount|amounts|defect|discount|spend|cost))";
  if (new RegExp(`\\bhigh(\\s|-)?risk\\b|\\bhigh\\b${notRisk}`).test(lq)) filters.level = "HIGH";
  else if (new RegExp(`\\bmedium(\\s|-)?risk\\b|\\bmedium\\b${notRisk}|\\bmoderate\\b`).test(lq)) filters.level = "MEDIUM";
  else if (new RegExp(`\\blow(\\s|-)?risk\\b|\\blow\\b${notRisk}`).test(lq)) filters.level = "LOW";
  if (/\b(flagged|anomal\w*|suspicious|risky|exceptions?|red flags?)\b/.test(lq)) filters.flaggedOnly = true;

  const rules = new Set<string>();
  for (const m of q.matchAll(/\bR\s?(\d{1,2})\b/gi)) rules.add(`R${m[1].padStart(2, "0")}`);
  for (const [id, words] of Object.entries(RULE_KEYWORDS)) if (words.some((w) => lq.includes(w))) rules.add(id);
  // "defect" also appears in R05 phrasing; prefer the more specific rule.
  if (rules.has("R05") && rules.has("R06") && /inspect|defect count/.test(lq)) rules.delete("R06");
  if (rules.size) filters.rules = [...rules].filter((id) => ctx.rules.length === 0 || ctx.rules.some((r) => r.id === id));

  filters.supplier = matchValue(q, lq, distinct(rows, "supplier"));
  filters.department = matchValue(q, lq, distinct(rows, "department"));
  filters.category = matchValue(q, lq, distinct(rows, "category"));
  filters.method = matchValue(q, lq, distinct(rows, "method"));
  filters.status = matchValue(q, lq, distinct(rows, "status"));
  // "pending" in review questions means unreviewed findings, not the order status.
  if (filters.status && /\b(review|finding|decision)/.test(lq)) delete filters.status;

  const year = lq.match(/\b(20\d{2})\b/);
  if (year) filters.year = Number(year[1]);
  const month = MONTHS.findIndex((m) => m === "may"
    ? /\b(in|during|of|for) may\b|\bmay 20\d{2}\b/.test(lq)
    : new RegExp(`\\b${m}\\b|\\b${m.slice(0, 3)}\\b`).test(lq));
  if (month >= 0) filters.month = month + 1;
  const quarter = lq.match(/\bq([1-4])\b/);
  if (quarter) filters.quarter = Number(quarter[1]);

  let dimension: Dimension | null = null;
  let dimension2: Dimension | null = null;
  const wantsChart = CHART_WORDS.test(lq);
  const grouping = wantsChart || /\b(by|per|each|which|what|top|most|least|highest|lowest|breakdown|distribution|split by|group|compare|ranking|rank|across|versus|vs)\b/.test(lq);
  if (grouping) {
    // Dimensions in the order they appear in the question ("by supplier and department").
    const found: { dim: Dimension; at: number }[] = [];
    for (const [dim, d] of Object.entries(DIMENSIONS) as [Dimension, (typeof DIMENSIONS)[Dimension]][]) {
      let at = -1;
      for (const w of d.words) {
        const m = new RegExp(`\\b${escapeRe(w)}\\b`).exec(lq);
        if (m && (at < 0 || m.index < at)) at = m.index;
      }
      if (at >= 0) found.push({ dim, at });
    }
    found.sort((a, b) => a.at - b.at);
    dimension = found[0]?.dim ?? null;
    dimension2 = found.find((f) => f.dim !== dimension && !(f.dim === "year" && dimension === "month") && !(f.dim === "month" && dimension === "year"))?.dim ?? null;
  }
  // Trend questions group by month even without "by month".
  if (!dimension && /\b(trend|over time|monthly|timeline|time series)\b/.test(lq)) dimension = "month";
  const chart: Parsed["chart"] = /\b(heat ?map|matrix|grid)\b/.test(lq) || dimension2 ? "heatmap"
    : /\b(breakdown|composition|share|proportion|mix|split by|risk levels?|risk profile|stacked|distribution)\b/.test(lq) && dimension !== "month" && dimension !== "year" ? "stacked"
    : dimension === "month" || dimension === "year" ? "line" : null;
  // A specific value already chosen for the dimension means "filter", not "group".
  if (dimension && dimension !== "rule" && dimension !== "month" && dimension !== "year" && !dimension2) {
    const f = DIMENSIONS[dimension].field as keyof AssistantFilters;
    if (filters[f] && !/\b(by|per|each|breakdown|distribution)\b/.test(lq)) dimension = null;
  }

  const top = lq.match(/\b(top|first|largest|biggest|highest)\s+(\d{1,3})\b/);
  return {
    q, lq,
    poId: extractId(q, rows),
    filters: Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined)) as AssistantFilters,
    dimension,
    metric: VALUE_WORDS.test(lq) ? "value" : "count",
    top: top ? Math.min(200, Number(top[2])) : null,
    ruleMentioned: rules.size > 0,
    dimension2,
    chart,
    wantsChart,
  };
}

// --------------------------------------------------------------------------- filtering

function applyFilters(rows: CompactRow[], f: AssistantFilters): CompactRow[] {
  return rows.filter((r) => {
    if (f.level && r.level !== f.level) return false;
    if (f.flaggedOnly && !f.level && !r.flagged) return false;
    if (f.rules?.length && !f.rules.some((id) => r.rules.includes(id))) return false;
    if (f.supplier && r.supplier !== f.supplier) return false;
    if (f.department && r.department !== f.department) return false;
    if (f.category && r.category !== f.category) return false;
    if (f.method && r.method !== f.method) return false;
    if (f.status && r.status !== f.status) return false;
    if (f.year || f.month || f.quarter) {
      const d = new Date(r.orderDate);
      if (Number.isNaN(d.getTime())) return false;
      if (f.year && d.getFullYear() !== f.year) return false;
      if (f.month && d.getMonth() + 1 !== f.month) return false;
      if (f.quarter && Math.floor(d.getMonth() / 3) + 1 !== f.quarter) return false;
    }
    return true;
  });
}

function describeFilters(f: AssistantFilters, ctx: AssistantContext): string {
  const parts: string[] = [];
  if (f.level) parts.push(`${f.level.toLowerCase()}-risk`);
  else if (f.flaggedOnly) parts.push("flagged");
  const rules = (f.rules ?? []).map((id) => ctx.rules.find((r) => r.id === id)?.label ?? id);
  const where: string[] = [];
  if (f.supplier) where.push(`supplier ${f.supplier}`);
  if (f.department) where.push(`department ${f.department}`);
  if (f.category) where.push(`category ${f.category}`);
  if (f.method) where.push(`method ${f.method}`);
  if (f.status) where.push(`status ${f.status}`);
  const when: string[] = [];
  if (f.month) when.push(MONTHS[f.month - 1].replace(/^./, (c) => c.toUpperCase()));
  if (f.quarter) when.push(`Q${f.quarter}`);
  if (f.year) when.push(String(f.year));
  let s = `${parts.join(" ")} orders`.trim();
  if (rules.length) s += ` that break "${rules.join('" or "')}"`;
  if (where.length) s += ` for ${where.join(", ")}`;
  if (when.length) s += ` in ${when.join(" ")}`;
  return s;
}

/** Drop unset keys so "no filters" really is empty. */
const clean = (f: AssistantFilters): AssistantFilters =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== false && !(Array.isArray(v) && !v.length))) as AssistantFilters;
const hasDataFilters = (f: AssistantFilters) => Object.keys(clean(f)).length > 0;

// --------------------------------------------------------------------------- blocks

function rowsTable(title: string, rows: CompactRow[], total: number, ctx: AssistantContext, sortBy: "score" | "value" = "score", limit = 25): AssistantBlock {
  const sorted = [...rows].sort((a, b) => (sortBy === "value" ? b.value - a.value : b.score - a.score)).slice(0, limit);
  const reviewOf = new Map(ctx.reviews.map((r) => [r.id, r.decision]));
  return {
    type: "table", title, total, linkKey: "id",
    columns: [
      { key: "id", label: "Order" }, { key: "level", label: "Risk" }, { key: "reason", label: "Main reason" },
      { key: "supplier", label: "Supplier" }, { key: "department", label: "Department" },
      { key: "value", label: "Order value", align: "right" }, { key: "date", label: "Order date" }, { key: "review", label: "Review" },
    ],
    rows: sorted.map((r) => ({
      id: r.id, level: r.level, reason: r.short || (r.flagged ? "Flagged" : "—"), supplier: r.supplier, department: r.department,
      value: fmtNum(r.value), date: r.orderDate, review: reviewOf.get(r.id) ?? (r.flagged ? "Pending" : "—"),
    })),
  };
}

function statsFor(rows: CompactRow[]): AssistantBlock {
  const flagged = rows.filter((r) => r.flagged);
  return {
    type: "stats",
    items: [
      { label: "Orders", value: fmtNum(rows.length) },
      { label: "Flagged", value: fmtNum(flagged.length), tone: flagged.length ? "warning" : "default" },
      { label: "High risk", value: fmtNum(rows.filter((r) => r.level === "HIGH").length), tone: "danger" },
      { label: "Total value", value: fmtNum(rows.reduce((a, r) => a + r.value, 0)) },
    ],
  };
}

function ruleBlock(ids: string[], ctx: AssistantContext): AssistantBlock | null {
  const rules = ctx.rules.filter((r) => ids.includes(r.id));
  if (!rules.length) return null;
  return {
    type: "list",
    title: "Audit rule" + (rules.length > 1 ? "s" : ""),
    items: rules.map((r) => `${r.id} (${r.severity}) — ${r.description}. Why it matters: ${r.rationale} [${fmtNum(r.hits)} order(s) in this file]`),
  };
}

/** Question words that say *what kind* of answer is wanted, not what it is about. */
const GENERIC_TERMS = new Set([
  "what", "whats", "which", "how", "should", "would", "could", "do", "does", "did", "we", "i", "you", "is", "are", "there", "any",
  "the", "a", "an", "on", "for", "of", "to", "in", "with", "about", "and", "or", "me", "tell", "give", "show", "explain",
  "procedure", "procedures", "policy", "policies", "control", "controls", "guidance", "guideline", "guidelines", "step", "steps",
  "rule", "rules", "audit", "auditor", "apply", "applies", "check", "say", "says", "require", "requires", "requirement", "requirements",
  "best", "practice", "handle", "deal", "when", "where", "why", "recommend", "recommended", "process",
  // Filler in rule descriptions that says nothing about the topic.
  "cannot", "marked", "within", "together", "exceeding", "same", "each", "just", "two", "more", "short", "has", "but", "not", "than", "seen",
]);

const stem = (w: string) => w.toLowerCase().replace(/(ies)$/, "y").replace(/(es|s)$/, "");

/** Topic words of a text: no question/answer-type words, stemmed. */
function topicWords(text: string, minLen = 3): string[] {
  return [...new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= minLen && !GENERIC_TERMS.has(w)).map(stem))];
}

/** "3. Suggested result classifications Flagged for review: ..." -> "Flagged for review: ..." (a heading run into its text). */
function stripRunInHeading(sentence: string): string {
  const m = sentence.match(/^(?:\d+\.\s*)?[A-Z][\w-]*(?:\s+[a-z][\w-]*){0,4}\s+(?=[A-Z][a-z])/);
  const rest = m ? sentence.slice(m[0].length) : sentence;
  return rest.length >= 25 ? rest : sentence;
}

const KB_SOURCE = (fileName: string) => fileName.replace(/\.(docx|pdf)$/i, "").replace(/^\d+_/, "").replace(/_/g, " ");

/**
 * Whole sentences from the knowledge base that answer the question: search on
 * the question's topic words (and, separately, on the matched rules' wording),
 * read each matching section in full, and keep complete sentences that share
 * at least two topic words, the question's own words counting double.
 */
async function keyGuidance(question: string, rules: AssistantContext["rules"], department: string | null, max = 4): Promise<{ source: string; text: string }[]> {
  const qTerms = topicWords(question);
  const rTerms = topicWords(rules.map((r) => `${r.label} ${r.description}`).join(" "), 4).filter((t) => !qTerms.includes(t));
  if (!qTerms.length && !rTerms.length) return [];

  const searches = [search_audit_knowledge(qTerms.join(" ") || question, 6, department)];
  if (rules.length) searches.push(search_audit_knowledge(rules.map((r) => `${r.label}. ${r.description}`).join(" "), 4, department));
  const hits = (await Promise.all(searches.map((x) => x.catch(() => [])))).flat();

  const out: { source: string; text: string; score: number }[] = [];
  const seen: string[] = [];
  const done = new Set<string>();
  for (const h of hits) {
    const id = `${h.documentId}#${h.chunkIndex}`;
    if (done.has(id)) continue;
    done.add(id);
    const chunk = (await getKnowledgeChunks(h.documentId).catch(() => [])).find((c) => c.index === h.chunkIndex);
    const text = (chunk?.text ?? h.text).replace(/\s+/g, " ");
    text.split(/(?<=[.!?;])\s+(?=[A-Z0-9])/).forEach((raw, i) => {
      const sentence = stripRunInHeading(raw.trim());
      // Chunks overlap: skip a first piece that starts mid-sentence and any piece cut off at the end.
      if (i === 0 && !/^[A-Z0-9]/.test(raw.trim())) return;
      if (!/[.!?;)]$/.test(sentence) || sentence.length < 25 || sentence.length > 420) return;
      const words = new Set(sentence.toLowerCase().split(/[^a-z0-9]+/).map(stem));
      const q = qTerms.filter((t) => words.has(t)).length;
      const r = rTerms.filter((t) => words.has(t)).length;
      const needed = Math.min(2, qTerms.length + (rTerms.length ? 1 : 0));
      if (q + r < needed || q + r === 0) return;
      const key = sentence.toLowerCase().slice(0, 60);
      if (seen.includes(key)) return;
      seen.push(key);
      out.push({ source: KB_SOURCE(h.fileName), text: sentence, score: q * 2 + r });
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max).map(({ source, text }) => ({ source, text }));
}

async function guidance(query: string, department: string | null, k = 3, rules: AssistantContext["rules"] = []): Promise<AssistantBlock | null> {
  const items = await keyGuidance(query, rules, department, k);
  if (!items.length) return null;
  return { type: "passages", title: "What the knowledge base says", items };
}

async function scopedDocuments(scope: EvidenceScope): Promise<UploadedDocument[]> {
  return (await listDocuments().catch(() => [] as UploadedDocument[])).filter((d) => documentInScope(d, scope));
}

// --------------------------------------------------------------------------- intents

type Out = Omit<AssistantReply, "state" | "intent"> & { intent: string };

function noData(ctx: AssistantContext): Out {
  return {
    intent: "no-data",
    answer: ctx.audit
      ? `No transaction file has been analysed in "${ctx.audit.name}" yet. Upload one on the Transactions page and I'll answer from it.`
      : "No audit is open. Choose an audit first.",
    blocks: [], sources: [{ kind: "audit", label: ctx.audit?.name ?? "No audit" }], followUps: [],
  };
}

function help(ctx: AssistantContext): Out {
  return {
    intent: "help",
    answer: `I answer from this audit's transactions, audit rules, your reviews, uploaded evidence documents and the knowledge base${ctx.activeFile ? ` (active file: ${ctx.activeFile.fileName})` : ""}.`,
    blocks: [{
      type: "list", title: "Things you can ask",
      items: [
        "Counts and lists: \"How many high-risk orders are there?\", \"List flagged orders for Gamma_Co in 2023\"",
        "Rankings: \"Which supplier has the most flagged orders?\", \"Flagged value by department\"",
        "Audit rules: \"How many split purchases?\", \"Show orders priced above list\"",
        "One order: \"Why was PO-000804 flagged?\"",
        "Reviews: \"How many findings are still pending?\", \"What did I reject?\"",
        "Evidence and files: \"What documents are uploaded?\", \"What files are in this audit?\"",
        "Guidance: \"What controls apply to split purchases?\"",
        "Charts: \"Trend of flagged orders over time\", \"Risk breakdown by supplier\", \"Heatmap of flagged orders by supplier and department\", or add \"chart\" / \"graph\" to any question",
      ],
    }],
    sources: [], followUps: [],
  };
}

async function orderDetail(p: Parsed, ctx: AssistantContext, scope: EvidenceScope): Promise<Out> {
  const r = ctx.rows.find((x) => x.id === p.poId);
  if (!r) {
    return {
      intent: "order", answer: `${p.poId} is not in the active file${ctx.activeFile ? ` (${ctx.activeFile.fileName})` : ""}. Check the id or switch to the file that contains it.`,
      blocks: [], sources: [{ kind: "transactions", label: ctx.activeFile?.fileName ?? "transactions" }], followUps: [],
    };
  }
  const review = ctx.reviews.find((x) => x.id === r.id);
  const blocks: AssistantBlock[] = [
    {
      type: "stats", items: [
        { label: "Risk", value: r.level, tone: r.level === "HIGH" ? "danger" : r.level === "MEDIUM" ? "warning" : "success" },
        { label: "Anomaly score", value: r.score.toFixed(3) },
        { label: "Order value", value: fmtNum(r.value) },
        { label: "Review", value: review?.decision ?? (r.flagged ? "Pending" : "Not flagged") },
      ],
    },
    {
      type: "table", title: "Order details", total: 10,
      columns: [{ key: "field", label: "Field" }, { key: "value", label: "Value" }],
      rows: [
        ["Supplier", r.supplier], ["Department", r.department], ["Item category", r.category], ["Procurement method", r.method],
        ["Status", r.status], ["Order date", r.orderDate], ["Delivery date", r.deliveryDate || "—"], ["Quantity", fmtNum(r.qty)],
        ["Unit (list) price", fmtNum(r.unitPrice, 2)], ["Negotiated price", fmtNum(r.negPrice, 2)],
      ].map(([field, value]) => ({ field, value })),
    },
  ];
  const rb = ruleBlock(r.rules, ctx);
  if (rb) blocks.push(rb);
  if (r.reasons.length) blocks.push({ type: "list", title: "Model signals", items: r.reasons });
  if (review) blocks.push({ type: "list", title: "Auditor review", items: [`${review.decision} on ${new Date(review.submittedAt).toLocaleDateString()}: ${review.comments || "no comment"}`] });

  const docs = (await scopedDocuments(scope)).filter((d) => (d.poId ?? "").toUpperCase() === r.id.toUpperCase());
  if (docs.length) {
    const rowsOut: Record<string, string>[] = [];
    for (const d of docs) {
      const ex = await getExtraction(d.id).catch(() => null);
      rowsOut.push({ type: d.documentType, file: d.fileName, ocr: d.ocrStatus, fields: (ex?.fields ?? []).slice(0, 4).map((f) => `${f.label}: ${f.corrected ?? f.value}`).join("; ") || "—" });
    }
    blocks.push({ type: "table", title: "Supporting documents", total: docs.length, columns: [{ key: "type", label: "Type" }, { key: "file", label: "File" }, { key: "ocr", label: "OCR" }, { key: "fields", label: "Key fields" }], rows: rowsOut });
  }

  const present = new Set(docs.map((d) => d.documentType));
  const missing = REQUIRED_DOC_TYPES.filter((t) => !present.has(t));
  const completedDocs = docs.filter((d) => d.ocrStatus === "completed");
  const evidenceTone = completedDocs.length >= 3 ? "success" : completedDocs.length > 0 ? "warning" : docs.length > 0 ? "warning" : "danger";
  const evidenceStatus = completedDocs.length >= 3
    ? "Broader evidence coverage"
    : completedDocs.length > 0
      ? "Partial evidence coverage"
      : docs.length > 0
        ? "Evidence uploaded; OCR pending or unavailable"
        : "Insufficient evidence uploaded";
  blocks.push({
    type: "stats",
    items: [
      { label: "Evidence status", value: evidenceStatus, tone: evidenceTone },
      { label: "Uploaded types", value: `${present.size} of ${REQUIRED_DOC_TYPES.length}`, tone: present.size ? "default" : "danger" },
      { label: "OCR completed", value: `${completedDocs.length} document${completedDocs.length === 1 ? "" : "s"}`, tone: completedDocs.length ? "success" : "warning" },
      { label: "Review", value: review?.decision ?? (r.flagged ? "Pending" : "Not applicable"), tone: review ? "success" : r.flagged ? "warning" : "default" },
    ],
  });

  if (missing.length) {
    blocks.push({
      type: "list",
      title: "Evidence gaps",
      items: [
        `Document types not uploaded: ${missing.join(", ")}.`,
        "Not every type applies to every order. Check relevance before drawing a conclusion.",
      ],
    });
  } else {
    blocks.push({ type: "list", title: "Evidence coverage", items: ["All six supported procurement document types are linked. Confirm that each document belongs to this order before relying on it."] });
  }

  const g = r.rules.length ? await guidance(ctx.rules.filter((x) => r.rules.includes(x.id)).map((x) => x.description).join(". "), scope.department, 3, ctx.rules.filter((x) => r.rules.includes(x.id))) : null;
  if (g) blocks.push(g);

  const short = r.short ? r.short.charAt(0).toLowerCase() + r.short.slice(1) : "anomalous pattern";
  const why = r.flagged ? `flagged ${r.level.toLowerCase()} risk — ${short}` : "not flagged";
  return {
    intent: "order",
    answer: `${r.id} (${r.supplier}, ${r.department}) is ${why}. ${r.rules.length ? `It breaks ${r.rules.length} audit rule${r.rules.length > 1 ? "s" : ""}. ` : ""}${docs.length ? `${docs.length} supporting document(s) are linked; ${completedDocs.length} have completed OCR.` : "No supporting documents are linked to it yet."} Evidence coverage is ${evidenceStatus.toLowerCase()}; this status does not replace auditor judgment.`,
    blocks,
    sources: [
      { kind: "transactions", label: ctx.activeFile!.fileName },
      ...(r.rules.length ? [{ kind: "rules" as const, label: "Audit rules" }] : []),
      ...(review ? [{ kind: "reviews" as const, label: "Your review" }] : []),
      ...(docs.length ? [{ kind: "documents" as const, label: `${docs.length} document(s)` }] : []),
      ...(g ? [{ kind: "knowledge" as const, label: "Knowledge base" }] : []),
    ],
    links: [
      { label: `Open ${r.id} investigation`, href: `/investigation/${encodeURIComponent(r.id)}` },
      { label: "Cross-check documents", href: `/evidence-matching?poId=${encodeURIComponent(r.id)}` },
      ...(r.flagged ? [{ label: "Review this finding", href: `/auditor-reviews?finding=${encodeURIComponent(r.id)}` }] : []),
      ...(r.flagged ? [{ label: "Request evidence", href: `/documents?poId=${encodeURIComponent(r.id)}&supplier=${encodeURIComponent(r.supplier)}&documentType=Invoice` }] : []),
    ],
    followUps: missing.length
      ? [`What evidence is missing for ${r.id}?`, `Cross-check evidence for ${r.id}`, ...(r.rules.length ? [`How many other orders break ${r.rules[0]}?`] : [])]
      : [`Cross-check evidence for ${r.id}`, ...(r.rules.length ? [`How many other orders break ${r.rules[0]}?`] : []), `Show other flagged orders for ${r.supplier}`],
  };
}

function reviewsAnswer(p: Parsed, ctx: AssistantContext): Out {
  const flagged = ctx.rows.filter((r) => r.flagged);
  const byDecision = new Map<string, number>();
  for (const r of ctx.reviews) byDecision.set(r.decision, (byDecision.get(r.decision) ?? 0) + 1);
  const reviewedIds = new Set(ctx.reviews.map((r) => r.id));
  const pending = flagged.filter((r) => !reviewedIds.has(r.id));
  const blocks: AssistantBlock[] = [{
    type: "stats", items: [
      { label: "Findings (flagged orders)", value: fmtNum(flagged.length) },
      { label: "Reviewed", value: `${fmtNum(ctx.reviews.length)} (${pct(ctx.reviews.length, flagged.length)})`, tone: "success" },
      { label: "Pending", value: fmtNum(pending.length), tone: pending.length ? "warning" : "default" },
      { label: "Accepted / Rejected", value: `${byDecision.get("Accept") ?? 0} / ${byDecision.get("Reject") ?? 0}` },
    ],
  }];
  const wanted = /reject/.test(p.lq) ? "Reject" : /accept/.test(p.lq) ? "Accept" : /modif/.test(p.lq) ? "Modify" : /evidence/.test(p.lq) ? "Request Additional Evidence" : null;
  let answer: string;
  if (/\bpending|not (yet )?reviewed|outstanding|left|remaining|to do\b/.test(p.lq)) {
    blocks.push(rowsTable("Pending findings, highest risk first", pending, pending.length, ctx));
    answer = `${fmtNum(pending.length)} of ${fmtNum(flagged.length)} findings are still pending review.`;
  } else {
    const list = ctx.reviews.filter((r) => !wanted || r.decision === wanted).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    if (list.length) {
      blocks.push({
        type: "table", title: wanted ? `Findings you marked "${wanted}"` : "Reviewed findings, newest first", total: list.length, linkKey: "id",
        columns: [{ key: "id", label: "Order" }, { key: "decision", label: "Decision" }, { key: "comments", label: "Comment" }, { key: "date", label: "Date" }],
        rows: list.slice(0, 50).map((r) => ({ id: r.id, decision: r.decision, comments: r.comments || "—", date: new Date(r.submittedAt).toLocaleDateString() })),
      });
    }
    answer = `You have reviewed ${fmtNum(ctx.reviews.length)} of ${fmtNum(flagged.length)} findings in ${ctx.activeFile?.fileName ?? "this file"}`
      + (wanted ? `; ${fmtNum(list.length)} marked "${wanted}".` : `: ${[...byDecision].map(([d, n]) => `${n} ${d}`).join(", ") || "none yet"}.`);
  }
  return { intent: "reviews", answer, blocks, sources: [{ kind: "reviews", label: "Auditor reviews" }, { kind: "transactions", label: ctx.activeFile?.fileName ?? "transactions" }], followUps: ["Which pending findings are highest risk?", "What did I reject?"] };
}

function auditAnswer(ctx: AssistantContext): Out {
  const a = ctx.audit;
  const period = a?.periodStart && a.periodEnd ? `covers ${a.periodStart} to ${a.periodEnd}` : "has no period set";
  return {
    intent: "audit",
    answer: `"${a?.name ?? "This audit"}" ${period} and has ${ctx.files.length} analysed file${ctx.files.length === 1 ? "" : "s"}${ctx.activeFile ? `; the active one is ${ctx.activeFile.fileName}` : ""}.`,
    blocks: [{
      type: "table", title: "Files in this audit", total: ctx.files.length,
      columns: [{ key: "file", label: "File" }, { key: "date", label: "Analysed" }, { key: "rows", label: "Orders", align: "right" }, { key: "flagged", label: "Flagged", align: "right" }, { key: "high", label: "High", align: "right" }, { key: "reviewed", label: "Reviewed", align: "right" }],
      rows: ctx.files.map((f) => ({ file: f.fileName + (f.active ? " (active)" : ""), date: f.analyzedAt ? new Date(f.analyzedAt).toLocaleString() : "—", rows: fmtNum(f.count), flagged: fmtNum(f.flagged), high: fmtNum(f.high), reviewed: fmtNum(f.reviewed) })),
    }],
    sources: [{ kind: "audit", label: a?.name ?? "Audit" }],
    followUps: ["How many high-risk orders are there?", "How many findings are still pending?"],
  };
}

async function documentsAnswer(p: Parsed, ctx: AssistantContext, scope: EvidenceScope): Promise<Out> {
  const docs = await scopedDocuments(scope);
  const byType = new Map<string, number>();
  for (const d of docs) byType.set(d.documentType, (byType.get(d.documentType) ?? 0) + 1);
  const flaggedIds = new Set(ctx.rows.filter((r) => r.flagged).map((r) => r.id.toUpperCase()));
  const linkedFlagged = new Set(docs.filter((d) => d.poId && flaggedIds.has(d.poId.toUpperCase())).map((d) => d.poId!.toUpperCase()));
  const blocks: AssistantBlock[] = [
    { type: "stats", items: [
      { label: "Documents", value: fmtNum(docs.length) },
      { label: "OCR completed", value: fmtNum(docs.filter((d) => d.ocrStatus === "completed").length) },
      { label: "Linked to an order", value: fmtNum(docs.filter((d) => d.poId).length) },
      { label: "Flagged orders with evidence", value: `${fmtNum(linkedFlagged.size)} of ${fmtNum(flaggedIds.size)}`, tone: linkedFlagged.size < flaggedIds.size ? "warning" : "success" },
    ] },
  ];
  if (byType.size) blocks.push({ type: "bars", title: "Documents by type", items: [...byType].sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label, value: n, display: fmtNum(n) })) });
  if (/\b(no|without|missing|lack\w*|none)\b/.test(p.lq)) {
    const without = ctx.rows.filter((r) => r.flagged && !linkedFlagged.has(r.id.toUpperCase()));
    blocks.push(rowsTable("Flagged orders with no supporting document, highest risk first", without, without.length, ctx));
    return {
      intent: "documents",
      answer: `${fmtNum(without.length)} of ${fmtNum(flaggedIds.size)} flagged orders have no supporting document uploaded to this audit.`,
      blocks, sources: [{ kind: "documents", label: "Evidence documents" }, { kind: "transactions", label: ctx.activeFile?.fileName ?? "transactions" }],
      followUps: ["What documents are uploaded?"],
    };
  }
  if (docs.length) {
    blocks.push({
      type: "table", title: "Uploaded documents", total: docs.length, linkKey: "order",
      columns: [{ key: "type", label: "Type" }, { key: "file", label: "File" }, { key: "order", label: "Linked order" }, { key: "ocr", label: "OCR" }, { key: "conf", label: "Confidence", align: "right" }],
      rows: docs.slice(0, 50).map((d) => ({ type: d.documentType, file: d.fileName, order: d.poId ?? "—", ocr: d.ocrStatus, conf: d.avgConfidence != null ? `${Math.round(d.avgConfidence)}%` : "—" })),
    });
  }
  return {
    intent: "documents",
    answer: docs.length
      ? `${fmtNum(docs.length)} evidence document${docs.length === 1 ? " is" : "s are"} uploaded to this audit (${[...byType].map(([t, n]) => `${n} ${t}`).join(", ")}). ${fmtNum(linkedFlagged.size)} of ${fmtNum(flaggedIds.size)} flagged orders have at least one linked document.`
      : "No evidence documents are uploaded to this audit yet. Add them on the Documents page, linked to an order id.",
    blocks, sources: [{ kind: "documents", label: "Evidence documents" }],
    followUps: ["Which flagged orders have no documents?", "What does the knowledge base say about missing evidence?"],
  };
}

/** Group key(s) of a row for a dimension (rules: one per rule broken). */
function keysFor(dim: Dimension, r: CompactRow): string[] {
  if (dim === "rule") return r.rules;
  if (dim === "month") return r.orderDate ? [r.orderDate.slice(0, 7)] : [];
  if (dim === "year") return r.orderDate ? [r.orderDate.slice(0, 4)] : [];
  return [String(r[DIMENSIONS[dim].field as keyof CompactRow]) || "(blank)"];
}

/** Every month from the first to the last key, so gaps show as zero instead of being skipped. */
function monthRange(keys: string[]): string[] {
  if (!keys.length) return [];
  const sorted = [...keys].sort();
  const [y0, m0] = sorted[0].split("-").map(Number);
  const [y1, m1] = sorted[sorted.length - 1].split("-").map(Number);
  const out: string[] = [];
  for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1); m === 12 ? (y++, m = 1) : m++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  return out;
}

/** High / Medium / Low split, the segments of every risk-mix chart. */
const RISK_SEGMENTS: Extract<AssistantBlock, { type: "stacked" }>["segments"] = [
  { key: "HIGH", label: "High risk", tone: "critical" },
  { key: "MEDIUM", label: "Medium risk", tone: "warning" },
  { key: "LOW", label: "Low risk", tone: "neutral" },
];
const riskSplit = (rows: CompactRow[]) => [
  rows.filter((r) => r.level === "HIGH").length,
  rows.filter((r) => r.level === "MEDIUM").length,
  rows.filter((r) => r.level === "LOW").length,
];

function heatmapAnswer(p: Parsed, ctx: AssistantContext): Out {
  const yDim = p.dimension!;
  const xDim = p.dimension2!;
  const scopeFilters = clean({ ...p.filters, flaggedOnly: undefined, level: undefined });
  const base = applyFilters(ctx.rows, scopeFilters);
  const flaggedFocus = p.filters.flaggedOnly || !!p.filters.level || /\b(flag|risk|anomal|suspicious|issue|finding)/.test(p.lq) || yDim === "rule" || xDim === "rule";
  const counts = (r: CompactRow) => (p.filters.level ? r.level === p.filters.level : flaggedFocus ? r.flagged : true);
  const cell = new Map<string, number>();
  const yTotals = new Map<string, number>();
  const xTotals = new Map<string, number>();
  for (const r of base) {
    if (!counts(r)) continue;
    const v = p.metric === "value" ? r.value : 1;
    for (const y of keysFor(yDim, r)) for (const x of keysFor(xDim, r)) {
      cell.set(`${y}\u0000${x}`, (cell.get(`${y}\u0000${x}`) ?? 0) + v);
      yTotals.set(y, (yTotals.get(y) ?? 0) + v);
      xTotals.set(x, (xTotals.get(x) ?? 0) + v);
    }
  }
  const byTotal = (m: Map<string, number>, dim: Dimension) => dim === "month" || dim === "year"
    ? [...m.keys()].sort()
    : [...m].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const yLabels = byTotal(yTotals, yDim).slice(0, 15);
  const xLabels = byTotal(xTotals, xDim).slice(0, 15);
  const values = yLabels.map((y) => xLabels.map((x) => cell.get(`${y}\u0000${x}`) ?? 0));
  let hot = { y: "", x: "", v: -1 };
  values.forEach((row, i) => row.forEach((v, j) => { if (v > hot.v) hot = { y: yLabels[i], x: xLabels[j], v }; }));
  const kind = p.filters.level ? `${p.filters.level.toLowerCase()}-risk orders` : flaggedFocus ? "flagged orders" : "orders";
  const measure = p.metric === "value" ? `value of ${kind}` : kind;
  const label = (dim: Dimension, k: string) => (dim === "rule" ? `${k} ${ctx.rules.find((r) => r.id === k)?.label ?? ""}`.trim() : k);
  const cells = [...cell].map(([k, v]) => { const [y, x] = k.split("\u0000"); return { y, x, v }; }).sort((a, b) => b.v - a.v);
  return {
    intent: "heatmap",
    answer: hot.v > 0
      ? `${label(yDim, hot.y)} × ${label(xDim, hot.x)} has the ${p.metric === "value" ? "highest" : "most"} ${measure}: ${fmtNum(hot.v)}.`
      : `No ${measure} to compare across ${DIMENSIONS[yDim].label.toLowerCase()} and ${DIMENSIONS[xDim].label.toLowerCase()}.`,
    blocks: [
      {
        type: "heatmap", title: `${measure.replace(/^./, (c) => c.toUpperCase())} by ${DIMENSIONS[yDim].label.toLowerCase()} and ${DIMENSIONS[xDim].label.toLowerCase()}`,
        measure, yLabels: yLabels.map((k) => label(yDim, k)), xLabels: xLabels.map((k) => label(xDim, k)), values,
      },
      {
        type: "table", title: "Largest combinations", total: cells.length,
        columns: [{ key: "y", label: DIMENSIONS[yDim].label }, { key: "x", label: DIMENSIONS[xDim].label }, { key: "v", label: measure.replace(/^./, (c) => c.toUpperCase()), align: "right" }],
        rows: cells.slice(0, 25).map((c) => ({ y: label(yDim, c.y), x: label(xDim, c.x), v: fmtNum(c.v) })),
      },
    ],
    sources: [{ kind: "transactions", label: ctx.activeFile!.fileName }, ...(yDim === "rule" || xDim === "rule" ? [{ kind: "rules" as const, label: "Audit rules" }] : [])],
    followUps: hot.v > 0 && yDim !== "month" && yDim !== "rule" ? [`List flagged orders for ${hot.y}`] : [],
  };
}

function groupAnswer(p: Parsed, ctx: AssistantContext): Out {
  const dim = p.dimension!;
  const d = DIMENSIONS[dim];
  const scopeFilters = clean({ ...p.filters, flaggedOnly: undefined, level: undefined });
  const base = applyFilters(ctx.rows, scopeFilters);
  const flaggedFocus = p.filters.flaggedOnly || !!p.filters.level || /\b(flag|risk|anomal|suspicious|issue|finding)/.test(p.lq) || dim === "rule";
  // A risk level narrows what is counted ("most high-risk orders"); otherwise flagged.
  const counts = (r: CompactRow) => (p.filters.level ? r.level === p.filters.level : r.flagged);
  const groups = new Map<string, { total: number; flagged: number; high: number; medium: number; value: number; flaggedValue: number }>();
  for (const r of base) {
    for (const k of keysFor(dim, r)) {
      const g = groups.get(k) ?? { total: 0, flagged: 0, high: 0, medium: 0, value: 0, flaggedValue: 0 };
      g.total++; g.value += r.value;
      if (counts(r)) { g.flagged++; g.flaggedValue += r.value; }
      if (r.level === "HIGH") g.high++;
      else if (r.level === "MEDIUM") g.medium++;
      groups.set(k, g);
    }
  }
  const measure = (g: { total: number; flagged: number; value: number; flaggedValue: number }) =>
    p.metric === "value" ? (flaggedFocus ? g.flaggedValue : g.value) : (flaggedFocus ? g.flagged : g.total);
  const ascending = /\b(least|lowest|fewest)\b/.test(p.lq);
  let entries = [...groups].sort((a, b) => (ascending ? measure(a[1]) - measure(b[1]) : measure(b[1]) - measure(a[1])));
  if (dim === "month" || dim === "year") entries = [...groups].sort((a, b) => a[0].localeCompare(b[0]));
  const labelOf = (k: string) => (dim === "rule" ? `${k} ${ctx.rules.find((r) => r.id === k)?.label ?? ""}`.trim() : k);
  const limit = p.top ?? (dim === "month" ? 36 : 15);
  const shown = entries.slice(0, limit);
  const kind = p.filters.level ? `${p.filters.level.toLowerCase()}-risk` : "flagged";
  const what = p.metric === "value" ? `${flaggedFocus ? `${kind} ` : ""}order value` : `${flaggedFocus ? `${kind} ` : ""}orders`;
  const top = entries[0];
  const title = `${what.replace(/^./, (c) => c.toUpperCase())} by ${d.label.toLowerCase()}`;
  let chart: AssistantBlock;
  if (dim === "month") {
    chart = { type: "line", title, series: what, points: monthRange([...groups.keys()]).map((m) => ({ x: m, value: groups.has(m) ? measure(groups.get(m)!) : 0 })) };
  } else if (dim === "year") {
    chart = { type: "line", title, series: what, points: entries.map(([k, g]) => ({ x: k, value: measure(g) })) };
  } else if (p.chart === "stacked" && p.metric === "count") {
    chart = {
      type: "stacked", title: `Risk mix by ${d.label.toLowerCase()}`, segments: RISK_SEGMENTS,
      rows: shown.map(([k, g]) => ({ label: labelOf(k), values: [g.high, g.medium, g.total - g.high - g.medium] })),
    };
  } else {
    chart = {
      type: "bars", title,
      items: shown.map(([k, g]) => ({
        label: labelOf(k), value: measure(g), display: fmtNum(measure(g)),
        sub: flaggedFocus ? `${pct(g.flagged, g.total)} of ${fmtNum(g.total)} orders ${kind} · ${fmtNum(g.high)} high` : `${fmtNum(g.flagged)} flagged`,
      })),
    };
  }
  const blocks: AssistantBlock[] = [
    chart,
    {
      type: "table", title: `${d.label} breakdown`, total: entries.length,
      columns: [{ key: "k", label: d.label }, { key: "total", label: "Orders", align: "right" }, { key: "flagged", label: "Flagged", align: "right" }, { key: "rate", label: "Flag rate", align: "right" }, { key: "high", label: "High", align: "right" }, { key: "value", label: "Total value", align: "right" }, { key: "fvalue", label: "Flagged value", align: "right" }],
      rows: shown.map(([k, g]) => ({ k: labelOf(k), total: fmtNum(g.total), flagged: fmtNum(g.flagged), rate: pct(g.flagged, g.total), high: fmtNum(g.high), value: fmtNum(g.value), fvalue: fmtNum(g.flaggedValue) })),
    },
  ];
  const filtered = hasDataFilters(scopeFilters);
  const scopeText = filtered && flaggedFocus ? ` among ${describeFilters(scopeFilters, ctx)}` : "";
  // Counting filtered orders themselves ("split purchases by department"): name them directly.
  const subject = filtered && !flaggedFocus && p.metric === "count" ? describeFilters(scopeFilters, ctx) : `${what}${scopeText}`;
  const most = p.metric === "value" ? (ascending ? "lowest" : "highest") : (ascending ? "fewest" : "most");
  const answer = top && dim !== "month" && dim !== "year"
    ? `${labelOf(top[0])} has the ${most} ${subject}: ${fmtNum(measure(top[1]))}${flaggedFocus && p.metric === "count" ? ` (${pct(top[1].flagged, top[1].total)} of its ${fmtNum(top[1].total)} orders)` : ""}.`
    : `${what.replace(/^./, (c) => c.toUpperCase())} by ${d.label.toLowerCase()}${scopeText}, across ${entries.length} group(s).`;
  return {
    intent: "group", answer, blocks,
    sources: [{ kind: "transactions", label: ctx.activeFile!.fileName }, ...(dim === "rule" ? [{ kind: "rules" as const, label: "Audit rules" }] : [])],
    followUps: top && dim !== "month" && dim !== "year" ? [`List flagged orders for ${labelOf(top[0]).replace(/^R\d\d /, "")}`, `Flagged value by ${d.label.toLowerCase()}`] : [],
  };
}

async function dataAnswer(p: Parsed, ctx: AssistantContext): Promise<Out> {
  const f = { ...p.filters };
  // "List the transactions" with no risk words lists flagged ones first; counts cover everything asked.
  const rows = applyFilters(ctx.rows, f);
  const label = describeFilters(f, ctx);
  const valueTotal = rows.reduce((a, r) => a + r.value, 0);
  const blocks: AssistantBlock[] = [statsFor(rows)];
  if (rows.length && !f.level) {
    blocks.push({ type: "stacked", title: "Risk mix of these orders", segments: RISK_SEGMENTS, rows: [{ label: "Matching orders", values: riskSplit(rows) }] });
  }
  const listRows = f.flaggedOnly || f.level || f.rules?.length ? rows : rows.filter((r) => r.flagged).concat(rows.filter((r) => !r.flagged));
  if (rows.length) blocks.push(rowsTable(p.top ? `Top ${p.top}` : `Matching orders${p.metric === "value" ? ", largest value first" : ", highest risk first"}`, listRows, rows.length, ctx, p.metric === "value" ? "value" : "score", p.top ?? 25));
  const rb = f.rules?.length ? ruleBlock(f.rules, ctx) : null;
  if (rb) blocks.push(rb);
  const g = f.rules?.length ? await guidance(ctx.rules.filter((r) => f.rules!.includes(r.id)).map((r) => `${r.description} ${r.label}`).join(". "), ctx.department, 3, ctx.rules.filter((r) => f.rules!.includes(r.id))) : null;
  if (g) blocks.push(g);
  const answer = p.metric === "value"
    ? `${fmtNum(rows.length)} ${label}, worth ${fmtNum(valueTotal)} in total.`
    : `There ${rows.length === 1 ? "is" : "are"} ${fmtNum(rows.length)} ${label}${f.flaggedOnly || f.level || f.rules?.length ? ` (${pct(rows.length, ctx.rows.length)} of all ${fmtNum(ctx.rows.length)} orders)` : `, of which ${fmtNum(rows.filter((r) => r.flagged).length)} are flagged`}.`;
  const supplierTop = (() => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.flagged) m.set(r.supplier, (m.get(r.supplier) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
  })();
  return {
    intent: "data", answer, blocks,
    sources: [{ kind: "transactions", label: ctx.activeFile!.fileName }, ...(rb ? [{ kind: "rules" as const, label: "Audit rules" }] : []), ...(g ? [{ kind: "knowledge" as const, label: "Knowledge base" }] : [])],
    followUps: [
      ...(f.supplier ? [] : [`Which supplier has the most ${f.rules?.length ? "of these" : "flagged orders"}?`]),
      ...(supplierTop && !f.supplier ? [`Show these for ${supplierTop}`] : []),
      ...(p.metric === "value" ? [] : ["What is their total value?"]),
    ].slice(0, 3),
  };
}

async function policyAnswer(p: Parsed, ctx: AssistantContext): Promise<Out> {
  const rules = p.filters.rules?.length ? ctx.rules.filter((r) => p.filters.rules!.includes(r.id)) : [];
  const kb = await keyGuidance(p.q, rules, ctx.department, 4);
  const blocks: AssistantBlock[] = [];

  // 1) The procedure: the specific steps for each matching rule, then the knowledge base's general rules.
  const steps = [
    ...rules.map((r) => `${r.description} (${r.id}): ${RULE_PROCEDURES[r.id] ?? "vouch the order to its supporting documents."}`),
    ...kb.slice(0, 2).map((g) => `Per ${g.source}: ${g.text}`),
    "Record the test, the evidence inspected and the result in your working papers; escalate only confirmed exceptions.",
  ];
  if (rules.length || kb.length) blocks.push({ type: "list", title: "Recommended procedure", items: steps.map((x, i) => `${i + 1}. ${x}`) });

  // 2) How much of this file it applies to (every source, not just the documents).
  const affected = rules.length ? ctx.rows.filter((r) => rules.some((x) => r.rules.includes(x.id))) : [];
  if (affected.length) blocks.push(rowsTable("Orders in this file it applies to, highest risk first", affected, affected.length, ctx));
  if (kb.length) blocks.push({ type: "passages", title: "What the knowledge base says", items: kb });
  const rb = rules.length ? ruleBlock(rules.map((r) => r.id), ctx) : null;
  if (rb) blocks.push(rb);

  const ruleText = rules.map((r) => `${r.id} "${r.label}" (${fmtNum(ctx.rows.filter((x) => x.rules.includes(r.id)).length)} order${ctx.rows.filter((x) => x.rules.includes(r.id)).length === 1 ? "" : "s"} in this file)`).join(" and ");
  const answer = rules.length
    ? `This is covered by audit rule${rules.length > 1 ? "s" : ""} ${ruleText}. ${RULE_PROCEDURES[rules[0].id] ?? ""}${kb.length ? " Your knowledge base adds the general guidance below." : ""}`
    : kb.length
      ? `Here is what your knowledge base says about this, with the steps to follow.`
      : "I found no matching policy or procedure in the knowledge base, and no audit rule covers it. I won't invent one — upload the relevant ISA or policy document on Audit Knowledge.";
  return {
    intent: "policy", answer, blocks,
    sources: [
      ...(rules.length ? [{ kind: "rules" as const, label: "Audit rules" }] : []),
      ...(affected.length ? [{ kind: "transactions" as const, label: ctx.activeFile?.fileName ?? "transactions" }] : []),
      ...(kb.length ? [{ kind: "knowledge" as const, label: "Knowledge base" }] : []),
    ],
    followUps: rules.length ? [`List the orders that break ${rules[0].id}`, ...(rules[1] ? [`List the orders that break ${rules[1].id}`] : [])] : [],
  };
}

async function searchEverything(p: Parsed, ctx: AssistantContext, scope: EvidenceScope): Promise<Out> {
  const terms = p.lq.split(/[^a-z0-9]+/).filter((t) => t.length > 3 && !["what", "which", "about", "with", "this", "that", "there", "have", "show", "tell", "does", "from", "were", "they"].includes(t));
  const rowHits = terms.length ? ctx.rows.filter((r) => {
    const hay = `${r.id} ${r.supplier} ${r.department} ${r.category} ${r.method} ${r.status} ${r.short} ${r.reasons.join(" ")}`.toLowerCase();
    return terms.some((t) => hay.includes(t));
  }) : [];
  const docs = (await scopedDocuments(scope)).filter((d) => terms.some((t) => `${d.fileName} ${d.documentType} ${d.poId ?? ""} ${d.supplier ?? ""}`.toLowerCase().includes(t)));
  const kb = await keyGuidance(p.q, [], ctx.department, 4);
  const ruleHits = ctx.rules.filter((r) => terms.some((t) => `${r.label} ${r.description} ${r.rationale}`.toLowerCase().includes(t)));
  const blocks: AssistantBlock[] = [];
  if (rowHits.length) blocks.push(rowsTable("Matching transactions", rowHits, rowHits.length, ctx));
  if (ruleHits.length) blocks.push(ruleBlock(ruleHits.map((r) => r.id), ctx)!);
  if (docs.length) blocks.push({ type: "table", title: "Matching documents", total: docs.length, linkKey: "order", columns: [{ key: "type", label: "Type" }, { key: "file", label: "File" }, { key: "order", label: "Linked order" }], rows: docs.slice(0, 25).map((d) => ({ type: d.documentType, file: d.fileName, order: d.poId ?? "—" })) });
  if (kb.length) blocks.push({ type: "passages", title: "What the knowledge base says", items: kb });
  const found = [
    rowHits.length && `${fmtNum(rowHits.length)} transaction(s)`,
    ruleHits.length && `${ruleHits.length} audit rule(s)`,
    docs.length && `${docs.length} document(s)`,
    kb.length && `${kb.length} relevant guidance point(s)`,
  ].filter(Boolean);
  return {
    intent: "search",
    answer: found.length ? `I searched every source and found ${found.join(", ")} related to your question.` : "I searched the transactions, audit rules, reviews, documents and knowledge base but found nothing related. Try naming a supplier, department, order id, rule, or risk level.",
    blocks,
    sources: [
      { kind: "transactions", label: ctx.activeFile?.fileName ?? "transactions" }, { kind: "rules", label: "Audit rules" },
      { kind: "documents", label: "Evidence documents" }, { kind: "knowledge", label: "Knowledge base" },
    ],
    followUps: ["What can I ask?"],
  };
}

// --------------------------------------------------------------------------- entry point

const EMPTY_STATE: AssistantState = { intent: "", filters: {}, poId: null, dimension: null, metric: "count" };

function isFollowUp(lq: string): boolean {
  if (/^(and|what about|how about|also|only|just|now|same for|those|them|for|in|what of|then|but)\b/.test(lq)) return true;
  if (/\b(their|those|them|these|they|of them)\b/.test(lq)) return true;
  return lq.split(" ").length <= 3 && !/\b(how many|list|show|which|what|why)\b/.test(lq);
}

export async function answer(question: string, history: HistMsg[], ctx: AssistantContext, prev: AssistantState | null): Promise<AssistantReply> {
  const scope: EvidenceScope = { department: ctx.department, audit: ctx.audit?.id ?? null };
  const p = parse(question, ctx);
  const prior = prev ?? EMPTY_STATE;

  // Short follow-ups ("and for Gamma_Co?", "only high risk", "by department") inherit the last question.
  const explicitIntent = p.poId || isReviewQuestion(p) || DOC_WORDS.test(p.lq) || POLICY_WORDS.test(p.lq) || AUDIT_WORDS.test(p.lq);
  if (prior.intent && (prior.intent === "data" || prior.intent === "group") && isFollowUp(p.lq) && !explicitIntent) {
    p.filters = { ...prior.filters, ...p.filters };

    if (!p.dimension && prior.intent === "group" && !/\b(list|show)\b/.test(p.lq)) p.dimension = prior.dimension as Dimension | null;
  }
  if (!p.poId && /\b(it|this order|that order|this one|that one)\b/.test(p.lq) && prior.poId) p.poId = prior.poId;

  // "Chart / graph / visualise ..." with nothing to group by: trend for time questions, else risk mix by supplier.
  if (p.wantsChart && !p.dimension && !p.poId && ctx.rows.length && !POLICY_WORDS.test(p.lq) && !DOC_WORDS.test(p.lq)) {
    if (/\b(time|trend|month|monthly|year|over)\b/.test(p.lq)) { p.dimension = "month"; p.chart = "line"; }
    // A risk mix only makes sense when no single level was asked for; otherwise rank that level.
    else { p.dimension = "supplier"; p.chart = p.chart ?? (p.metric === "count" && !p.filters.level ? "stacked" : null); }
  }

  let out: Out;
  if (/^(hi|hello|hey|help|what can (you|i) (do|ask)|who are you)\b/.test(p.lq) || /what can i ask/.test(p.lq)) out = help(ctx);
  else if (AUDIT_WORDS.test(p.lq) && !DOC_WORDS.test(p.lq) && !p.poId && !hasDataFilters(p.filters) && !isReviewQuestion(p)) out = auditAnswer(ctx);
  else if (!ctx.rows.length && !POLICY_WORDS.test(p.lq) && !DOC_WORDS.test(p.lq)) out = noData(ctx);
  else if (p.poId) out = await orderDetail(p, ctx, scope);
  else if (isReviewQuestion(p) && !p.dimension) out = reviewsAnswer(p, ctx);
  else if (DOC_WORDS.test(p.lq) && !POLICY_WORDS.test(p.lq)) out = await documentsAnswer(p, ctx, scope);
  else if (POLICY_WORDS.test(p.lq) && !(DATA_WORDS.test(p.lq) && /\b(how many|count|list|which orders)\b/.test(p.lq))) out = await policyAnswer(p, ctx);
  else if (p.dimension && p.dimension2 && ctx.rows.length) out = heatmapAnswer(p, ctx);
  else if (p.dimension && ctx.rows.length) out = groupAnswer(p, ctx);
  else if ((hasDataFilters(p.filters) || DATA_WORDS.test(p.lq)) && ctx.rows.length) out = await dataAnswer(p, ctx);
  else out = await searchEverything(p, ctx, scope);

  void history;
  return {
    ...out,
    state: { intent: out.intent, filters: p.filters, poId: p.poId ?? (out.intent === "order" ? prior.poId : null), dimension: p.dimension, metric: p.metric },
  };
}
