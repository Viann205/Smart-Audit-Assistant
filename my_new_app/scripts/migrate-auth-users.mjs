#!/usr/bin/env node
/** Import existing local auditor accounts into Neon without exposing their hashes. */
import { readFile } from "fs/promises";
import path from "path";
import { neon } from "@neondatabase/serverless";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured.");

const usersFile = path.join(process.cwd(), "storage", "auth", "users.json");
const sql = neon(process.env.DATABASE_URL);

await sql`
  CREATE TABLE IF NOT EXISTS auth_users (
    email TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    last_login_at TIMESTAMPTZ
  )
`;

let file;
try {
  file = JSON.parse(await readFile(usersFile, "utf8"));
} catch (error) {
  if (error?.code === "ENOENT") {
    throw new Error("No local account file found at storage/auth/users.json.");
  }
  throw error;
}

if (!Array.isArray(file.users)) throw new Error("The local account file has an invalid format.");

let imported = 0;
let skipped = 0;
for (const user of file.users) {
  if (typeof user.email !== "string" || typeof user.passwordHash !== "string" || !user.passwordHash.startsWith("scrypt$")) {
    throw new Error("The local account file contains an invalid user record; nothing further was imported.");
  }
  const email = user.email.trim().toLowerCase();
  const createdAt = user.createdAt || new Date().toISOString();
  const failedAttempts = Number.isInteger(user.failedAttempts) && user.failedAttempts >= 0 ? user.failedAttempts : 0;
  const lockedUntil = user.lockedUntil || null;
  const lastLoginAt = user.lastLoginAt || null;
  const inserted = await sql`
    INSERT INTO auth_users (email, password_hash, created_at, failed_attempts, locked_until, last_login_at)
    VALUES (${email}, ${user.passwordHash}, ${createdAt}, ${failedAttempts}, ${lockedUntil}, ${lastLoginAt})
    ON CONFLICT (email) DO NOTHING
    RETURNING email
  `;
  if (inserted.length) imported += 1;
  else skipped += 1;
}

console.log(`Imported ${imported} account(s); left ${skipped} existing Neon account(s) unchanged.`);