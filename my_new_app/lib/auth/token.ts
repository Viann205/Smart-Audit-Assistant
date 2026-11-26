import { createHmac, timingSafeEqual } from "crypto";

/**
 * Signed session tokens: `base64url(payload).base64url(HMAC-SHA256)`.
 * Stateless, so proxy.ts can check them without touching the user store.
 * The signing key is SESSION_SECRET (.env.local); without it nobody can sign in.
 */
export const SESSION_COOKIE = "audit_auth";

/** Lifetime of a normal sign-in, and of one with "Remember me" ticked. */
export const SESSION_TTL_S = 8 * 60 * 60;
export const REMEMBER_TTL_S = 7 * 24 * 60 * 60;

export interface TokenPayload {
  /** User email. */
  sub: string;
  /** Issued at / expires at, seconds since epoch. */
  iat: number;
  exp: number;
}

function secret(): string {
  const s = process.env.SESSION_SECRET?.trim() ?? "";
  if (s.length < 32) {
    throw new Error("SESSION_SECRET is missing or shorter than 32 characters (set it in .env.local).");
  }
  return s;
}

function sign(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

export function createToken(email: string, ttlSeconds: number): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: TokenPayload = { sub: email, iat: now, exp: now + ttlSeconds };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

/** Payload of a valid, unexpired token; null for anything else. */
export function verifyToken(token: string | undefined): TokenPayload | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1), "base64url");
  let expected: Buffer;
  try {
    expected = Buffer.from(sign(body), "base64url");
  } catch {
    return null; // no usable SESSION_SECRET: treat as signed out
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TokenPayload;
    if (typeof p.sub !== "string" || typeof p.exp !== "number") return null;
    return p.exp > Date.now() / 1000 ? p : null;
  } catch {
    return null;
  }
}
