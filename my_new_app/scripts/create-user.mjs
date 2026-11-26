#!/usr/bin/env node
/**
 * Create an auditor account, or reset its password (which also unlocks it).
 *
 *   npm run create-user auditor@bank.co.ug
 *   npm run create-user -- --list
 *   npm run create-user -- --delete auditor@bank.co.ug
 *
 * The password is asked for twice, hidden. Accounts live in
 * storage/auth/users.json in the format lib/auth/users.ts reads.
 */
import { randomBytes, scryptSync } from "crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import path from "path";
import readline from "readline";

const USERS_FILE = path.join(process.cwd(), "storage", "auth", "users.json");
const N = 16384, R = 8, P = 1, KEYLEN = 64;
const MIN_LENGTH = 12;

function load() {
  try {
    const data = JSON.parse(readFileSync(USERS_FILE, "utf8"));
    return Array.isArray(data.users) ? data : { users: [] };
  } catch {
    return { users: [] };
  }
}

function save(data) {
  mkdirSync(path.dirname(USERS_FILE), { recursive: true });
  const tmp = `${USERS_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  renameSync(tmp, USERS_FILE);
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

/** Piped (non-terminal) input, read line by line as it arrives. */
const pipedLines = [];
const pipedWaiters = [];
function pipedLine() {
  return pipedLines.length ? Promise.resolve(pipedLines.shift()) : new Promise((r) => pipedWaiters.push(r));
}

/** Reads a line; hides typing when run in a terminal, reads piped input otherwise. */
function ask(question, rl) {
  if (!process.stdin.isTTY) {
    process.stdout.write(question + "\n");
    return pipedLine();
  }
  return new Promise((resolve) => {
    const write = rl._writeToOutput.bind(rl);
    rl._writeToOutput = (s) => write(s.startsWith(question) ? s : s.replace(/[^\r\n]/g, "*"));
    rl.question(question, (answer) => {
      rl._writeToOutput = write;
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const data = load();

  if (args[0] === "--list") {
    if (!data.users.length) console.log("No accounts yet.");
    for (const u of data.users) {
      const locked = u.lockedUntil && Date.parse(u.lockedUntil) > Date.now() ? "  [locked]" : "";
      console.log(`${u.email}  created ${u.createdAt}  last login ${u.lastLoginAt ?? "never"}${locked}`);
    }
    return;
  }

  if (args[0] === "--delete") {
    const email = (args[1] ?? "").trim().toLowerCase();
    const before = data.users.length;
    data.users = data.users.filter((u) => u.email !== email);
    if (data.users.length === before) throw new Error(`No account for ${email}.`);
    save(data);
    console.log(`Deleted ${email}.`);
    return;
  }

  const email = (args[0] ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !/^[a-z0-9._-]{3,}$/.test(email)) {
    throw new Error("Usage: npm run create-user <email-or-username>");
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
  if (!process.stdin.isTTY) {
    rl.on("line", (l) => (pipedWaiters.length ? pipedWaiters.shift()(l) : pipedLines.push(l)));
    rl.on("close", () => pipedWaiters.splice(0).forEach((r) => r("")));
  }
  try {
    const password = await ask(`Password for ${email}: `, rl);
    const problem = passwordProblem(password, email);
    if (problem) throw new Error(`Password ${problem}.`);
    const confirm = await ask("Repeat password: ", rl);
    if (confirm !== password) throw new Error("Passwords do not match.");

    const existing = data.users.find((u) => u.email === email);
    if (existing) {
      existing.passwordHash = hashPassword(password);
      delete existing.failedAttempts;
      delete existing.lockedUntil;
    } else {
      data.users.push({ email, passwordHash: hashPassword(password), createdAt: new Date().toISOString() });
    }
    save(data);
    console.log(existing ? `Password reset for ${email} (account unlocked).` : `Created account ${email}.`);
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
