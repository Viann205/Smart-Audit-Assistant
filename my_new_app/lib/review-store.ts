import { persist, withStore } from "@/lib/idb";

export type ReviewDecision = "Accept" | "Modify" | "Reject" | "Request Additional Evidence";

/**
 * An auditor's decision on one AI finding. Keyed by analysis file + row (not
 * the FND number, which follows risk rank and can shift if a file is re-scored).
 */
export interface StoredReview {
  key: string;
  analysisId: string;
  rowKey: string;
  /** FND number at the time of review, for display only. */
  findingId: string;
  decision: ReviewDecision;
  comments: string;
  /** Auditor-edited wording, set when decision is "Modify". */
  editedIssue?: string;
  editedProcedure?: string;
  submittedAt: string;
}

/*
 * Same pattern as analysis-store: IndexedDB-backed with a synchronous
 * in-memory cache; hydration and every change fire "reviews:changed".
 */
let cache = new Map<string, StoredReview>();
let hydrated = false;
let hydrating: Promise<void> | null = null;

export const reviewKey = (analysisId: string, rowKey: string) => `${analysisId}::${rowKey}`;

function emit() {
  window.dispatchEvent(new CustomEvent("reviews:changed"));
}

export function whenReviewsReady(): Promise<void> {
  if (typeof window === "undefined" || hydrated) return Promise.resolve();
  if (!hydrating) {
    hydrating = (async () => {
      let stored: StoredReview[] = [];
      try {
        stored = (await withStore<StoredReview[]>("reviews", "readonly", (s) => s.getAll())) ?? [];
      } catch (e) {
        console.warn("review-store: IndexedDB unavailable, using memory only", e);
      }
      // Reviews saved while hydration was in flight win over the DB copy.
      const merged = new Map(stored.map((r) => [r.key, r]));
      for (const [k, r] of cache) merged.set(k, r);
      cache = merged;
      hydrated = true;
      emit();
    })();
  }
  return hydrating;
}

/** Reviews for one analysis file, keyed by row key. */
export function reviewsFor(analysisId: string): Map<string, StoredReview> {
  if (typeof window === "undefined") return new Map();
  void whenReviewsReady();
  const out = new Map<string, StoredReview>();
  for (const r of cache.values()) if (r.analysisId === analysisId) out.set(r.rowKey, r);
  return out;
}

export function saveReview(r: Omit<StoredReview, "key" | "submittedAt">): StoredReview {
  const stored: StoredReview = { ...r, key: reviewKey(r.analysisId, r.rowKey), submittedAt: new Date().toISOString() };
  cache.set(stored.key, stored);
  persist("review-store", withStore("reviews", "readwrite", (s) => s.put(stored)));
  emit();
  return stored;
}

/** Reopen a finding: drop its review so it goes back to pending. */
export function deleteReview(analysisId: string, rowKey: string) {
  const key = reviewKey(analysisId, rowKey);
  cache.delete(key);
  persist("review-store", withStore("reviews", "readwrite", (s) => s.delete(key)));
  emit();
}

/** Remove every review of a file (when the file is deleted or replaced by a re-upload). */
export async function deleteReviewsFor(analysisId: string) {
  await whenReviewsReady();
  const keys = [...cache.values()].filter((r) => r.analysisId === analysisId).map((r) => r.key);
  if (keys.length === 0) return;
  for (const k of keys) cache.delete(k);
  persist("review-store", withStore("reviews", "readwrite", (s) => { for (const k of keys) s.delete(k); }));
  emit();
}
