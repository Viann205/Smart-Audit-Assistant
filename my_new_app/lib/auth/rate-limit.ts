/**
 * In-memory fixed-window limiter for login attempts per client IP. Resets when
 * the server restarts; the per-account lockout in users.ts is the durable guard.
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 20;

const hits = new Map<string, { count: number; resetAt: number }>();

/** Records an attempt; returns seconds to wait when the limit is exceeded, else 0. */
export function hitLoginLimit(key: string): number {
  const now = Date.now();
  let entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + WINDOW_MS };
    hits.set(key, entry);
  }
  entry.count++;
  if (hits.size > 10_000) {
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }
  return entry.count > MAX_ATTEMPTS ? Math.ceil((entry.resetAt - now) / 1000) : 0;
}

export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0].trim() || headers.get("x-real-ip") || "local";
}
