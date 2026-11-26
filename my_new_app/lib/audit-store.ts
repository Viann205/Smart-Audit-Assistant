"use client";
import { useSyncExternalStore } from "react";
import { legacyAuditId } from "@/lib/session";

/**
 * Audits (engagements) inside a department: a name + the period under audit.
 * Each audit has its own files, findings, reviews and evidence documents, so a
 * new audit for the same department starts empty and old ones stay as they
 * were. Audits stay editable (rename / change period) at any time.
 *
 * Metadata is small, so it lives in localStorage (this browser only, like the
 * analyses). Work saved before audits existed belongs to the department's
 * "existing work" audit (id from legacyAuditId), created on first sight.
 */
export interface Audit {
  id: string;
  department: string;
  name: string;
  /** Inclusive period under audit, YYYY-MM-DD; absent on the "existing work" audit. */
  periodStart?: string;
  periodEnd?: string;
  createdAt: string;
}

const KEY = "audit-engagements";
const EVENT = "audits:changed";

let cachedRaw: string | null | undefined;
let cachedAll: Audit[] = [];

function readAll(): Audit[] {
  if (typeof window === "undefined") return [];
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { /* ignore */ }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const parsed = raw ? JSON.parse(raw) : [];
      cachedAll = Array.isArray(parsed) ? parsed : [];
    } catch {
      cachedAll = [];
    }
  }
  return cachedAll;
}

function writeAll(list: Audit[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT));
}

/** A department's audits, newest first. */
export function listAudits(department: string): Audit[] {
  return readAll()
    .filter((a) => a.department === department)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getAudit(id: string | undefined | null): Audit | null {
  return (id && readAll().find((a) => a.id === id)) || null;
}

export function createAudit(department: string, name: string, periodStart: string, periodEnd: string): Audit {
  const audit: Audit = {
    id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    department,
    name: name.trim(),
    periodStart,
    periodEnd,
    createdAt: new Date().toISOString(),
  };
  writeAll([...readAll(), audit]);
  return audit;
}

export function updateAudit(id: string, patch: Pick<Audit, "name" | "periodStart" | "periodEnd">) {
  writeAll(readAll().map((a) => (a.id === id ? { ...a, ...patch, name: patch.name.trim() } : a)));
}

/** Make sure the department's "existing work" audit exists (call when pre-audit data is found). */
export function ensureLegacyAudit(department: string): Audit {
  const id = legacyAuditId(department);
  const existing = getAudit(id);
  if (existing) return existing;
  const audit: Audit = { id, department, name: `${department} — existing work`, createdAt: "0000" };
  writeAll([...readAll(), audit]);
  return audit;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

const EMPTY: Audit[] = [];

/** All audits (every department); filter with listAudits-style logic in the caller. */
export function useAllAudits(): Audit[] {
  return useSyncExternalStore(subscribe, readAll, () => EMPTY);
}

/** "1 Jan 2026 – 31 Mar 2026", or "" when the audit has no period. */
export function formatPeriod(a: Pick<Audit, "periodStart" | "periodEnd"> | null): string {
  if (!a?.periodStart || !a.periodEnd) return "";
  const f = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  return `${f(a.periodStart)} – ${f(a.periodEnd)}`;
}
