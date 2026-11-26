/**
 * Shape of an audit-assistant reply (shared by the API route and the page).
 * `answer` is a short summary; the detail lives in typed blocks the page
 * renders as figures, tables, bar charts and quoted guidance.
 */
export type AssistantBlock =
  | { type: "stats"; items: { label: string; value: string; tone?: "danger" | "warning" | "success" | "default" }[] }
  | {
      type: "table";
      title: string;
      columns: { key: string; label: string; align?: "right" }[];
      rows: Record<string, string | number>[];
      /** Rows matching in total (the table may show fewer). */
      total: number;
      /** Column holding a transaction id to link to its Investigation page. */
      linkKey?: string;
    }
  | { type: "bars"; title: string; items: { label: string; value: number; display: string; sub?: string }[] }
  /** Trend over time: one series, x in order (e.g. "2023-04"). */
  | { type: "line"; title: string; series: string; points: { x: string; value: number }[] }
  /** Part-to-whole per group: each row's risk-level split (High / Medium / Low). */
  | {
      type: "stacked";
      title: string;
      segments: { key: string; label: string; tone: "critical" | "warning" | "neutral" }[];
      rows: { label: string; values: number[] }[];
    }
  /** Magnitude over a grid of two dimensions (sequential, one hue). */
  | { type: "heatmap"; title: string; measure: string; xLabels: string[]; yLabels: string[]; values: number[][] }
  | { type: "passages"; title: string; items: { source: string; text: string }[] }
  | { type: "list"; title: string; items: string[] };

export type SourceKind = "transactions" | "rules" | "reviews" | "documents" | "knowledge" | "audit";

export interface AssistantSource {
  kind: SourceKind;
  label: string;
}

export interface AssistantFilters {
  level?: "HIGH" | "MEDIUM" | "LOW";
  flaggedOnly?: boolean;
  rules?: string[];
  supplier?: string;
  department?: string;
  category?: string;
  method?: string;
  status?: string;
  year?: number;
  month?: number;
  quarter?: number;
}

/** Conversation state echoed back by the client so follow-ups ("and for Gamma_Co?") work. */
export interface AssistantState {
  intent: string;
  filters: AssistantFilters;
  poId: string | null;
  dimension: string | null;
  metric: "count" | "value";
}

export interface AssistantReply {
  answer: string;
  /** Optional model-generated explanation grounded in the deterministic evidence blocks. */
  explanation?: string;
  blocks: AssistantBlock[];
  sources: AssistantSource[];
  intent: string;
  state: AssistantState;
  followUps: string[];
  /** Pages to open from the answer (e.g. the order's Investigation page). */
  links?: { label: string; href: string }[];
  /** True when the configured LLM generated an evidence-grounded explanation. */
  llm?: boolean;
}
