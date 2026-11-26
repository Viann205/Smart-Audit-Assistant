"use client";
import { useEffect, useState } from "react";
import {
  listAnalyses,
  loadAnalysis,
  whenAnalysesReady,
  type AnalysisResult,
  type StoredAnalysis,
} from "@/lib/analysis-store";
import { reviewsFor, whenReviewsReady, type StoredReview } from "@/lib/review-store";

/**
 * Active transaction analysis, kept in sync with uploads / file switches.
 * `ready` is false until stored analyses have loaded from IndexedDB, so views
 * can tell "still loading" apart from "nothing uploaded".
 */
export function useActiveAnalysis(): { analysis: AnalysisResult | null; ready: boolean } {
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const h = (e: Event) => setAnalysis((e as CustomEvent).detail as AnalysisResult | null);
    window.addEventListener("transactions:scored", h);
    whenAnalysesReady().then(() => {
      if (!alive) return;
      setAnalysis(loadAnalysis());
      setReady(true);
    });
    return () => {
      alive = false;
      window.removeEventListener("transactions:scored", h);
    };
  }, []);
  return { analysis, ready };
}

/** Every analysis of the signed-in department (newest first) + which one is active. */
export function useAnalysisLibrary(): { analyses: StoredAnalysis[]; activeId: string | null; ready: boolean } {
  const [state, setState] = useState<{ analyses: StoredAnalysis[]; activeId: string | null; ready: boolean }>(
    { analyses: [], activeId: null, ready: false }
  );
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (!alive) return;
      const analyses = listAnalyses();
      const active = loadAnalysis() as StoredAnalysis | null;
      setState({ analyses, activeId: active?.id ?? null, ready: true });
    };
    window.addEventListener("transactions:library", load);
    window.addEventListener("transactions:scored", load);
    whenAnalysesReady().then(load);
    return () => {
      alive = false;
      window.removeEventListener("transactions:library", load);
      window.removeEventListener("transactions:scored", load);
    };
  }, []);
  return state;
}

/** Number of reviewed findings per analysis id. */
export function useReviewCounts(analysisIds: string[]): Map<string, number> {
  const key = analysisIds.join("\u0000");
  const [counts, setCounts] = useState<Map<string, number>>(() => new Map());
  useEffect(() => {
    let alive = true;
    const ids = key ? key.split("\u0000") : [];
    const load = () => { if (alive) setCounts(new Map(ids.map((id) => [id, reviewsFor(id).size]))); };
    window.addEventListener("reviews:changed", load);
    whenReviewsReady().then(load);
    return () => {
      alive = false;
      window.removeEventListener("reviews:changed", load);
    };
  }, [key]);
  return counts;
}

/** Auditor reviews of one analysis file (by row key), kept in sync with saves. */
export function useReviews(analysisId: string | undefined): Map<string, StoredReview> {
  const [reviews, setReviews] = useState<Map<string, StoredReview>>(() => new Map());
  useEffect(() => {
    let alive = true;
    const load = () => { if (alive) setReviews(analysisId ? reviewsFor(analysisId) : new Map()); };
    window.addEventListener("reviews:changed", load);
    whenReviewsReady().then(load);
    return () => {
      alive = false;
      window.removeEventListener("reviews:changed", load);
    };
  }, [analysisId]);
  return reviews;
}
