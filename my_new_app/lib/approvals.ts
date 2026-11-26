"use client";
import { useSyncExternalStore } from "react";

/**
 * Counterparties a department has approved (e.g. a supplier formally
 * onboarded after the model was trained). Sent with every upload so the
 * procurement audit model's unknown-counterparty rule (R10) treats them as
 * known. Per department, kept in this browser like the audits.
 * Takes effect on the next upload (or re-upload) of a file.
 */
export type ApprovalField = "Supplier" | "Department" | "Item_Category" | "Procurement_Method";
export type Approvals = Partial<Record<ApprovalField, string[]>>;

export const APPROVAL_FIELD_LABELS: Record<ApprovalField, string> = {
  Supplier: "Supplier",
  Department: "Department",
  Item_Category: "Item category",
  Procurement_Method: "Procurement method",
};

const KEY = "approved-counterparties";
const EVENT = "approvals:changed";

let cachedRaw: string | null | undefined;
let cachedAll: Record<string, Approvals> = {};

function readAll(): Record<string, Approvals> {
  if (typeof window === "undefined") return {};
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { /* ignore */ }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const parsed = raw ? JSON.parse(raw) : {};
      cachedAll = parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      cachedAll = {};
    }
  }
  return cachedAll;
}

function writeAll(all: Record<string, Approvals>) {
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT));
}

export function getApprovals(department: string): Approvals {
  return readAll()[department] ?? {};
}

export function approveValue(department: string, field: ApprovalField, value: string) {
  const all = readAll();
  const dept = { ...(all[department] ?? {}) };
  const list = new Set(dept[field] ?? []);
  list.add(value);
  dept[field] = [...list].sort();
  writeAll({ ...all, [department]: dept });
}

export function revokeValue(department: string, field: ApprovalField, value: string) {
  const all = readAll();
  const dept = { ...(all[department] ?? {}) };
  dept[field] = (dept[field] ?? []).filter((v) => v !== value);
  writeAll({ ...all, [department]: dept });
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

const EMPTY: Approvals = {};

/** A department's approvals, re-rendering when they change. */
export function useApprovals(department: string): Approvals {
  return useSyncExternalStore(subscribe, () => readAll()[department] ?? EMPTY, () => EMPTY);
}
