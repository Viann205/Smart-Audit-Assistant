import { randomBytes, scrypt, timingSafeEqual } from "crypto";
import { ensureAuthSchema, getSql } from "@/lib/db/postgres";

/**
 * Auditor accounts are kept in Neon. Accounts are created with
 * `npm run create-user <email>` (scripts/create-user.mjs); there is no sign-up page.
 *
 * Password hashes use `scrypt$N$r$p$salt$hash` (base64).
 */
/** Failed attempts in a row before the account is locked, and for how long. */
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60 * 1000;

export type LoginResult =
  | { ok: true; email: string }
  | { ok: false; reason: "invalid" | "locked" };

function scryptAsync(password: string, salt: Buffer, keylen: number, N: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, keylen, { N, r, p, maxmem: 256 * N * r }, (err, key) => (err ? reject(err) : resolve(key)))
  );
}

async function verifyHash(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scryptAsync(password, Buffer.from(salt, "base64"), expected.length, +n, +r, +p);
  return timingSafeEqual(actual, expected);
}

/** Hash checked when the email is unknown, so both cases take the same time. */
const DUMMY_HASH = `scrypt$16384$8$1$${randomBytes(16).toString("base64")}$${randomBytes(64).toString("base64")}`;

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function verifyLogin(emailInput: string, password: string): Promise<LoginResult> {
  await ensureAuthSchema();
  const email = normaliseEmail(emailInput);
  const sql = getSql();
  const [user] = await sql`
    SELECT email, password_hash, failed_attempts, locked_until
    FROM auth_users
    WHERE email = ${email}
    LIMIT 1
  `;

  if (!user) {
    await verifyHash(password, DUMMY_HASH);
    return { ok: false, reason: "invalid" };
  }

  if (user.locked_until && Date.parse(String(user.locked_until)) > Date.now()) {
    return { ok: false, reason: "locked" };
  }

  if (!(await verifyHash(password, String(user.password_hash)))) {
    const [updated] = await sql`
      UPDATE auth_users
      SET failed_attempts = CASE
            WHEN locked_until IS NOT NULL AND locked_until <= NOW() THEN 1
            ELSE failed_attempts + 1
          END,
          locked_until = CASE
            WHEN (CASE
              WHEN locked_until IS NOT NULL AND locked_until <= NOW() THEN 1
              ELSE failed_attempts + 1
            END) >= ${MAX_FAILED}
            THEN NOW() + (${LOCK_MS} * INTERVAL '1 millisecond')
            ELSE NULL
          END
      WHERE email = ${email}
      RETURNING locked_until
    `;
    return {
      ok: false,
      reason: updated?.locked_until && Date.parse(String(updated.locked_until)) > Date.now() ? "locked" : "invalid",
    };
  }

  await sql`
    UPDATE auth_users
    SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW()
    WHERE email = ${email}
  `;
  return { ok: true, email: String(user.email) };
}
