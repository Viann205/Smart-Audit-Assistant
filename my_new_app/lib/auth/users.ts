import { randomBytes, scrypt, timingSafeEqual } from "crypto";
import { mkdir, readFile, rename, writeFile } from "fs/promises";
import path from "path";

/**
 * Auditor accounts, kept in storage/auth/users.json. Accounts are created with
 * `npm run create-user <email>` (scripts/create-user.mjs); there is no sign-up page.
 *
 * Password hashes are `scrypt$N$r$p$salt$hash` (base64), so the parameters
 * travel with the hash and the script and this module stay compatible.
 */
export const USERS_FILE = path.join(process.cwd(), "storage", "auth", "users.json");

/** Failed attempts in a row before the account is locked, and for how long. */
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60 * 1000;

interface UserRecord {
  email: string;
  passwordHash: string;
  createdAt: string;
  failedAttempts?: number;
  lockedUntil?: string;
  lastLoginAt?: string;
}

type UserFile = { users: UserRecord[] };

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

async function load(): Promise<UserFile> {
  try {
    const data = JSON.parse(await readFile(USERS_FILE, "utf8")) as UserFile;
    return Array.isArray(data.users) ? data : { users: [] };
  } catch {
    return { users: [] };
  }
}

async function save(data: UserFile) {
  await mkdir(path.dirname(USERS_FILE), { recursive: true });
  const tmp = `${USERS_FILE}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await rename(tmp, USERS_FILE);
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function verifyLogin(emailInput: string, password: string): Promise<LoginResult> {
  const email = normaliseEmail(emailInput);
  const data = await load();
  const user = data.users.find((u) => u.email === email);

  if (!user) {
    await verifyHash(password, DUMMY_HASH);
    return { ok: false, reason: "invalid" };
  }

  if (user.lockedUntil && Date.parse(user.lockedUntil) > Date.now()) {
    return { ok: false, reason: "locked" };
  }

  if (!(await verifyHash(password, user.passwordHash))) {
    // A lock that has run out starts a fresh count.
    const expired = user.lockedUntil && Date.parse(user.lockedUntil) <= Date.now();
    user.failedAttempts = (expired ? 0 : user.failedAttempts ?? 0) + 1;
    if (user.failedAttempts >= MAX_FAILED) {
      user.lockedUntil = new Date(Date.now() + LOCK_MS).toISOString();
      user.failedAttempts = 0;
    } else {
      delete user.lockedUntil;
    }
    await save(data);
    return { ok: false, reason: user.lockedUntil ? "locked" : "invalid" };
  }

  delete user.failedAttempts;
  delete user.lockedUntil;
  user.lastLoginAt = new Date().toISOString();
  await save(data);
  return { ok: true, email: user.email };
}
