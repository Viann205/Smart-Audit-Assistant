import { persist, withStore } from "@/lib/idb";
import { deleteReviewsFor } from "@/lib/review-store";
import { currentAuditId, currentDepartment, LEGACY_DEPARTMENT, legacyAuditId } from "@/lib/session";

export interface ScoredTx {
  rowIndex: number;
  /** Display id of the row: PO number for procurement, else the detected id column value. */
  poId: string;
  prId: string; supplier: string;
  department: string; itemCategory: string; quantity: number;
  unitPrice: number; negotiatedPrice: number; totalAmount: number;
  orderDate: string; deliveryDate: string; procurementMethod: string;
  status: string; riskScore: number; riskLevel: "HIGH" | "MEDIUM" | "LOW";
  isAnomaly: boolean; riskReason: string;
  /** Dynamic-dataset extras: present when the upload is not the procurement template. */
  rowLabel?: string; idColumn?: string;
  measures?: Record<string, number | null>;
  numericColumns?: string[]; categoryColumns?: string[]; dateColumns?: string[];
  /** Procurement audit model only: audit rules this row violates. */
  rules?: RuleHit[];
  /** Procurement audit model only: plain-language reasons from the detector ensemble. */
  modelReasons?: string[];
  /** Procurement audit model only: how many of the 4 detectors call the row unusual. */
  detectorsAgreeing?: number;
  /** Every original cell, keyed `col:<Header>`, so any dataset renders fully. */
  [key: string]: unknown;
}
/** One audit rule (audit_rules.yaml) violated by a row. */
export interface RuleHit {
  id: string;
  label: string;
  description: string;
  severity: "critical" | "high" | "medium" | string;
  category: string;
  rationale: string;
  /** Excused by an approved exception (lowers the risk by one level). */
  excused: boolean;
  /** Unknown-counterparty rule only: the field values that were not recognised. */
  unknownValues?: Record<string, string>;
}

/** Which model scored the file (present when the procurement audit model was used). */
export interface ModelInfo {
  name: string;
  version: string;
  threshold: number;
  highThreshold: number;
  contamination: number;
  rulesFile: string;
  rules: (Omit<RuleHit, "excused" | "unknownValues"> & { hits: number })[];
  /** Orders the split-purchase / duplicate rules compared against (training + department). */
  historyRows?: number;
  /** Of those, earlier orders from the department's previous uploads. */
  departmentHistoryRows?: number;
  /** Approved counterparty values applied to the unknown-counterparty rule. */
  approvedValuesAdded?: number;
}

export interface DatasetSchema {
  idColumns: string[]; numericColumns: string[];
  categoryColumns: string[]; dateColumns: string[]; textColumns: string[];
}
export interface AnalysisResult {
  threshold: number; count: number; anomalies: number;
  results: ScoredTx[]; fileName?: string; analyzedAt?: string;
  /** Stable id for multi-file libraries. Defaults to fileName when absent. */
  id?: string;
  /** True when scored by the dynamic generic engine (any dataset). */
  dynamic?: boolean;
  schema?: DatasetSchema;
  columnsDetected?: string[];
  notes?: string[];
  warnings?: string[];
  /** Department the analysis belongs to; absent on data saved before departments existed. */
  department?: string;
  /** Audit (engagement) it belongs to; absent on data saved before audits existed. */
  auditId?: string;
  /** Rows whose date falls outside the audit period (checked at upload). */
  periodCheck?: PeriodCheck;
  /** Present when the procurement audit model scored the file. */
  model?: ModelInfo;
}

export interface PeriodCheck {
  column: string;
  outside: number;
  checked: number;
  periodStart: string;
  periodEnd: string;
}

export interface StoredAnalysis extends AnalysisResult {
  id: string;
}

/*
 * Persistence: analyses live in IndexedDB (no practical size cap) and are
 * mirrored in an in-memory cache so the read API stays synchronous.
 * localStorage (~5 MB per origin) silently failed for real datasets, so a file
 * vanished as soon as the user navigated away. Only the small active-id
 * pointer stays in localStorage.
 *
 * On a full page load the cache starts empty; hydration from IndexedDB runs
 * on first access and then re-fires "transactions:scored" /
 * "transactions:library", so every listening view refreshes itself.
 *
 * Scoping: every read/write only sees analyses of the signed-in department
 * AND the selected audit (see lib/session.ts, lib/audit-store.ts); ids are
 * prefixed with both, so the same file name in two departments or two audits
 * never collides.
 */
const LEGACY_KEY = "tx-analysis";
const LEGACY_LIB_KEY = "tx-analysis-library";
const ACTIVE_KEY = "tx-analysis-active-id";

let cache: StoredAnalysis[] = [];
let hydrated = false;
let hydrating: Promise<void> | null = null;

function toStored(d: AnalysisResult): StoredAnalysis {
  return {
    ...d,
    id: d.id ?? d.fileName ?? `analysis-${d.analyzedAt ?? Date.now()}`,
  };
}

const deptOf = (a: AnalysisResult) => a.department ?? LEGACY_DEPARTMENT;
/** Audit an analysis belongs to (pre-audit data: the department's "existing work" audit). */
export const analysisAuditId = (a: AnalysisResult) => a.auditId ?? legacyAuditId(deptOf(a));
const inScope = (a: AnalysisResult) => deptOf(a) === currentDepartment() && analysisAuditId(a) === currentAuditId();

const byNewest = (a: StoredAnalysis, b: StoredAnalysis) =>
  String(b.analyzedAt ?? "").localeCompare(String(a.analyzedAt ?? ""));

function readLegacy(): StoredAnalysis[] {
  const out: StoredAnalysis[] = [];
  try {
    const lib = JSON.parse(localStorage.getItem(LEGACY_LIB_KEY) ?? "[]");
    if (Array.isArray(lib)) out.push(...lib.map(toStored));
    const single = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? "null");
    if (single && Array.isArray(single.results)) {
      const s = toStored(single);
      if (!out.some((x) => x.id === s.id)) out.push(s);
    }
  } catch { /* corrupt legacy data: ignore */ }
  return out;
}

function emit() {
  window.dispatchEvent(new CustomEvent("transactions:scored", { detail: loadAnalysis() }));
  window.dispatchEvent(new CustomEvent("transactions:library", { detail: listAnalyses() }));
}

/** Resolves once stored analyses are loaded from IndexedDB into memory. */
export function whenAnalysesReady(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (hydrated) return Promise.resolve();
  if (!hydrating) {
    hydrating = (async () => {
      let stored: StoredAnalysis[] = [];
      try {
        stored = ((await withStore<StoredAnalysis[]>("analyses", "readonly", (s) => s.getAll())) ?? []).map(toStored);
        // One-time migration of analyses saved by the old localStorage store.
        const legacy = readLegacy().filter((l) => !stored.some((s) => s.id === l.id));
        if (legacy.length > 0) {
          await withStore("analyses", "readwrite", (s) => { for (const l of legacy) s.put(l); });
          stored.push(...legacy);
        }
        localStorage.removeItem(LEGACY_LIB_KEY);
        localStorage.removeItem(LEGACY_KEY);
      } catch (e) {
        console.warn("analysis-store: IndexedDB unavailable, using memory only", e);
        stored = readLegacy();
      }
      // Anything saved while hydration was in flight wins over the DB copy.
      const pending = new Set(cache.map((c) => c.id));
      cache = [...cache, ...stored.filter((s) => !pending.has(s.id))];
      hydrated = true;
      emit();
    })();
  }
  return hydrating;
}

/** Every analysis of a department across all its audits (for per-audit counts). */
export function listDepartmentAnalyses(department: string): StoredAnalysis[] {
  if (typeof window === "undefined") return [];
  void whenAnalysesReady();
  return cache.filter((a) => deptOf(a) === department);
}

/** Every analyzed transaction file of the current department + audit, newest first. */
export function listAnalyses(): StoredAnalysis[] {
  if (typeof window === "undefined") return [];
  void whenAnalysesReady();
  return cache.filter(inScope).sort(byNewest);
}

/** Active-file pointer, one per department + audit. */
const activeKey = () => `${ACTIVE_KEY}::${currentDepartment()}::${currentAuditId()}`;

export function getActiveId(): string | null {
  try {
    const id = localStorage.getItem(activeKey());
    if (id !== null || currentAuditId() !== legacyAuditId(currentDepartment())) return id;
    // "Existing work" audit: fall back to the pointers saved before audits / departments.
    return localStorage.getItem(`${ACTIVE_KEY}::${currentDepartment()}`)
      ?? (currentDepartment() === LEGACY_DEPARTMENT ? localStorage.getItem(ACTIVE_KEY) : null);
  } catch { return null; }
}

function setActiveId(id: string | null) {
  try {
    if (id) localStorage.setItem(activeKey(), id);
    else localStorage.removeItem(activeKey());
  } catch { /* ignore */ }
}

/** Add (or replace by id) an analysis in the current department + audit and make it active. */
export function saveAnalysis(d: AnalysisResult) {
  const department = currentDepartment();
  const auditId = currentAuditId();
  const name = d.fileName ?? d.id ?? `analysis-${d.analyzedAt ?? Date.now()}`;
  const stored: StoredAnalysis = { ...d, department, auditId, id: `${department}::${auditId}::${name}` };
  // A re-upload under the same id is new content: earlier reviews no longer apply.
  if (cache.some((x) => x.id === stored.id)) void deleteReviewsFor(stored.id);
  cache = [...cache.filter((x) => x.id !== stored.id), stored];
  setActiveId(stored.id);
  persist("analysis-store", withStore("analyses", "readwrite", (s) => s.put(stored)));
  window.dispatchEvent(new CustomEvent("transactions:scored", { detail: stored }));
  window.dispatchEvent(new CustomEvent("transactions:library", { detail: listAnalyses() }));
}

/** Switch which file's rows drive the dashboard / tables / evidence panels. */
export function setActiveAnalysis(id: string): StoredAnalysis | null {
  const found = cache.find((x) => x.id === id && inScope(x)) ?? null;
  if (found) {
    setActiveId(id);
    window.dispatchEvent(new CustomEvent("transactions:scored", { detail: found }));
  }
  return found;
}

/** Delete one file's analysis. If it was active, activate the newest remaining. */
export function deleteAnalysis(id: string): StoredAnalysis | null {
  if (!cache.some((x) => x.id === id && inScope(x))) return null;
  cache = cache.filter((x) => x.id !== id);
  persist("analysis-store", withStore("analyses", "readwrite", (s) => s.delete(id)));
  void deleteReviewsFor(id);
  let active: StoredAnalysis | null = null;
  if (getActiveId() === id) {
    const next = listAnalyses()[0] ?? null;
    setActiveId(next?.id ?? null);
    active = next;
    window.dispatchEvent(new CustomEvent("transactions:scored", { detail: active }));
  }
  window.dispatchEvent(new CustomEvent("transactions:library", { detail: listAnalyses() }));
  return active;
}

/** Remove every stored analysis of the current department + audit (everything else is untouched). */
export function clearAnalyses() {
  for (const a of listAnalyses()) deleteAnalysis(a.id);
  setActiveId(null);
  window.dispatchEvent(new CustomEvent("transactions:scored", { detail: null }));
  window.dispatchEvent(new CustomEvent("transactions:library", { detail: [] }));
}

/** The active analysis (or the newest one). Null until hydration on a fresh page load. */
export function loadAnalysis(): AnalysisResult | null {
  const lib = listAnalyses();
  const activeId = getActiveId();
  return (activeId && lib.find((x) => x.id === activeId)) || lib[0] || null;
}

/** Like loadAnalysis, but waits for IndexedDB first (use outside render). */
export async function loadAnalysisAsync(): Promise<AnalysisResult | null> {
  await whenAnalysesReady();
  return loadAnalysis();
}
