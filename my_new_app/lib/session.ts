"use client";
import { useSyncExternalStore } from "react";

/**
 * Signed-in auditor + the audit (engagement) being worked on. The app is
 * procurement-only (the trained audit model scores procurement transactions),
 * so the department is always PROCUREMENT. Stores remain keyed by department +
 * audit, which keeps data saved under other departments by earlier versions
 * hidden (not deleted) and leaves room for further department models later.
 *
 * Kept in localStorage when "Remember me" is ticked, otherwise in
 * sessionStorage (cleared when the browser closes).
 *
 * This is only the client-side view of the sign-in. Authentication itself is
 * the httpOnly session cookie set by /api/auth/login and checked by proxy.ts;
 * syncWithServer() keeps the two in step.
 */
export interface Session {
  email: string;
  department: string;
  signedInAt: string;
  /** Audit being worked on (see lib/audit-store.ts); chosen after sign-in. */
  auditId?: string;
}

/** The only audited department: the audit model is trained on procurement data. */
export const PROCUREMENT = "Procurement";

/** Department for data saved before departments existed (also procurement). */
export const LEGACY_DEPARTMENT = PROCUREMENT;

const KEY = "audit-session";
const EVENT = "session:changed";

let cachedRaw: string | null = null;
let cachedSession: Session | null = null;

function readRaw(): string | null {
  try {
    return sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function getSession(): Session | null {
  if (typeof window === "undefined") return null;
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const s = raw ? (JSON.parse(raw) as Session) : null;
      // Sessions from the multi-department version count as signed out.
      cachedSession = s && s.email && s.department === PROCUREMENT ? s : null;
    } catch {
      cachedSession = null;
    }
  }
  return cachedSession;
}

/** Department the current data belongs to (legacy department when signed out). */
export function currentDepartment(): string {
  return getSession()?.department ?? LEGACY_DEPARTMENT;
}

/** Audit id that holds a department's work from before audits existed. */
export function legacyAuditId(department: string): string {
  return `legacy::${department}`;
}

/** Audit the current data belongs to (the department's pre-audit work when none is chosen). */
export function currentAuditId(): string {
  const s = getSession();
  return s?.auditId ?? legacyAuditId(s?.department ?? LEGACY_DEPARTMENT);
}

/** Query string scoping evidence documents to the current department + audit. */
export function scopeQuery(): string {
  return `department=${encodeURIComponent(currentDepartment())}&audit=${encodeURIComponent(currentAuditId())}`;
}

function writeSession(s: Session, storage: Storage) {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
    storage.setItem(KEY, JSON.stringify(s));
  } catch { /* storage blocked: session lasts for this page only */ }
  window.dispatchEvent(new Event(EVENT));
}

/** Records the sign-in locally, after /api/auth/login accepted the credentials. */
export function signIn(email: string, remember: boolean) {
  const s: Session = { email: email.trim(), department: PROCUREMENT, signedInAt: new Date().toISOString() };
  writeSession(s, remember ? localStorage : sessionStorage);
}

/** Switch the audit being worked on, keeping the sign-in where it is stored. */
export function selectAudit(auditId: string | null) {
  const s = getSession();
  if (!s) return;
  let remembered = false;
  try { remembered = localStorage.getItem(KEY) !== null; } catch { /* ignore */ }
  const next: Session = { ...s };
  if (auditId) next.auditId = auditId;
  else delete next.auditId;
  writeSession(next, remembered ? localStorage : sessionStorage);
}

function clearLocal() {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT));
}

/** Ends the server session (clears the cookie) and the local one. */
export async function signOut() {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } catch { /* offline: the cookie still expires on its own */ }
  clearLocal();
}

/**
 * Aligns the local session with the server cookie: drops a local session whose
 * cookie has expired, and restores one when the cookie is valid but local
 * storage was cleared. Returns whether the user is signed in.
 */
export async function syncWithServer(): Promise<boolean> {
  let email: string | null = null;
  try {
    const res = await fetch("/api/auth/me", { cache: "no-store" });
    if (res.ok) email = ((await res.json()) as { email: string }).email;
    else if (res.status !== 401) return getSession() !== null; // server trouble: leave as is
  } catch {
    return getSession() !== null;
  }
  const local = getSession();
  if (!email) {
    if (local) clearLocal();
    return false;
  }
  if (!local || local.email.toLowerCase() !== email) signIn(email, false);
  return true;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/**
 * Current session. `undefined` while rendering on the server / hydrating
 * (unknown yet), `null` when signed out.
 */
export function useSession(): Session | null | undefined {
  return useSyncExternalStore(subscribe, getSession, () => undefined);
}

/** Initials for the avatar, from the email/username. */
export function initials(email: string): string {
  const name = email.split("@")[0].replace(/[^a-zA-Z0-9]+/g, " ").trim();
  const parts = name.split(/\s+/).filter(Boolean);
  const out = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return out.toUpperCase() || "AU";
}
