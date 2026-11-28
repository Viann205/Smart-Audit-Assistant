#!/usr/bin/env node
/** Create an auditor account, or reset its password and unlock it. */
import { randomBytes, scryptSync } from "crypto";
import { neon } from "@neondatabase/serverless";
import readline from "readline";

const N = 16384, R = 8, P = 1, KEYLEN = 64;
const MIN_LENGTH = 12;

function getSql() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured.");
  return neon(process.env.DATABASE_URL);
}

async function ensureSchema(sql) {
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
}

function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

function passwordProblem(password, email) {
  if (password.length < MIN_LENGTH) return `must be at least ${MIN_LENGTH} characters`;
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((re) => re.test(password)).length;
  if (classes < 3) return "must mix at least three of: lowercase, uppercase, digits, symbols";
  if (password.toLowerCase().includes(email.split("@")[0].toLowerCase())) return "must not contain the username";
  return null;
}

const pipedLines = [];
const pipedWaiters = [];
function pipedLine() {
  return pipedLines.length ? Promise.resolve(pipedLines.shift()) : new Promise((resolve) => pipedWaiters.push(resolve));
}

function ask(question, rl) {
  if (!process.stdin.isTTY) {
    process.stdout.write(question + "\n");
    return pipedLine();
  }
  return new Promise((resolve) => {
    const write = rl._writeToOutput.bind(rl);
    rl._writeToOutput = (text) => write(text.startsWith(question) ? text : text.replace(/[^\r\n]/g, "*"));
    rl.question(question, (answer) => {
      rl._writeToOutput = write;
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function main() {
  const sql = getSql();
  await ensureSchema(sql);
  const args = process.argv.slice(2);

  if (args[0] === "--list") {
    const users = await sql`SELECT email, created_at, last_login_at, locked_until FROM auth_users ORDER BY email`;
    if (!users.length) console.log("No accounts yet.");
    for (const user of users) {
      const locked = user.locked_until && Date.parse(String(user.locked_until)) > Date.now() ? "  [locked]" : "";
      console.log(`${user.email}  created ${user.created_at}  last login ${user.last_login_at ?? "never"}${locked}`);
    }
    return;
  }

  if (args[0] === "--delete") {
    const email = (args[1] ?? "").trim().toLowerCase();
    const deleted = await sql`DELETE FROM auth_users WHERE email = ${email} RETURNING email`;
    if (!deleted.length) throw new Error(`No account for ${email}.`);
    console.log(`Deleted ${email}.`);
    return;
  }

  const email = (args[0] ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !/^[a-z0-9._-]{3,}$/.test(email)) {
    throw new Error("Usage: npm run create-user -- <email-or-username>");
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
  if (!process.stdin.isTTY) {
    rl.on("line", (line) => (pipedWaiters.length ? pipedWaiters.shift()(line) : pipedLines.push(line)));
    rl.on("close", () => pipedWaiters.splice(0).forEach((resolve) => resolve("")));
  }
  try {
    const password = await ask(`Password for ${email}: `, rl);
    const problem = passwordProblem(password, email);
    if (problem) throw new Error(`Password ${problem}.`);
    const confirm = await ask("Repeat password: ", rl);
    if (confirm !== password) throw new Error("Passwords do not match.");

    const existing = await sql`SELECT email FROM auth_users WHERE email = ${email} LIMIT 1`;
    await sql`
      INSERT INTO auth_users (email, password_hash, created_at)
      VALUES (${email}, ${hashPassword(password)}, NOW())
      ON CONFLICT (email) DO UPDATE
      SET password_hash = EXCLUDED.password_hash, failed_attempts = 0, locked_until = NULL
    `;
    console.log(existing.length ? `Password reset for ${email} (account unlocked).` : `Created account ${email}.`);
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});