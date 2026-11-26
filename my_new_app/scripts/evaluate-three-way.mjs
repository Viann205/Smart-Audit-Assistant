#!/usr/bin/env node
/**
 * Scores the automatic three-way match against the planted issues answer key.
 *
 *   set AUDIT_EMAIL=... & set AUDIT_PASSWORD=...
 *   node scripts/evaluate-three-way.mjs --audit <auditId> [--base http://localhost:3000]
 *        [--transactions ../model-dev/transactions_with_all_supporting_document_columns.csv]
 *        [--issues "../model-dev/SUPPORTING DOCUMENTS/planted_issues.csv"]
 *
 * Uses the running app: documents come from /api/three-way (the real OCR
 * extraction), POs from the transaction CSV, and the rules from lib/three-way.ts.
 */
import { readFileSync } from "fs";
import { runThreeWayMatch } from "../lib/three-way.ts";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), [])
);
const BASE = args.base ?? "http://localhost:3000";
const TX = args.transactions ?? "../model-dev/transactions_with_all_supporting_document_columns.csv";
const ISSUES = args.issues ?? "../model-dev/SUPPORTING DOCUMENTS/planted_issues.csv";
const DEPARTMENT = args.department ?? "Procurement";
const AUDIT = args.audit ?? `legacy::${DEPARTMENT}`;

/** Planted issue type -> matcher issue code. */
const SCORED = {
  invoice_for_undelivered_order: "undelivered_order_billed",
  rejected_units_invoiced: "rejected_units_invoiced",
  short_delivery_invoiced_in_full: "short_delivery_invoiced",
  invoice_price_above_po: "invoice_price_above_po",
  invoice_qty_above_ordered: "invoice_qty_above_ordered",
  grn_missing_delivery_date: "grn_missing_delivery_date",
  duplicate_invoice_resubmitted: "duplicate_invoice",
};

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some(Boolean));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

async function main() {
  const email = process.env.AUDIT_EMAIL, password = process.env.AUDIT_PASSWORD;
  if (!email || !password) throw new Error("Set AUDIT_EMAIL and AUDIT_PASSWORD to an account created with npm run create-user.");
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!login.ok) throw new Error(`Sign-in failed: ${(await login.json()).error}`);
  const cookie = login.headers.get("set-cookie").split(";")[0];

  const res = await fetch(`${BASE}/api/three-way?department=${encodeURIComponent(DEPARTMENT)}&audit=${encodeURIComponent(AUDIT)}`, { headers: { cookie } });
  if (!res.ok) throw new Error(`/api/three-way returned ${res.status}`);
  const { documents, pending } = await res.json();
  if (pending) console.warn(`Warning: ${pending} documents are still processing and not included.`);

  const pos = parseCsv(readFileSync(TX, "utf8")).map((r) => ({
    poId: r.PO_ID,
    supplier: r.Supplier,
    quantity: Number(r.Quantity),
    agreedPrice: Number(r.Negotiated_Price || r.Unit_Price),
    status: r.Order_Status,
    source: "transaction",
  }));
  const results = runThreeWayMatch(pos, documents);
  const byPo = new Map(results.map((r) => [r.poId, r]));

  const truth = new Map(); // "PO|code" -> issue id
  for (const r of parseCsv(readFileSync(ISSUES, "utf8"))) {
    const code = SCORED[r.issue_type];
    if (!code) continue;
    for (const po of r.po_ids.split(";")) if (byPo.has(po) || documents.some((d) => d.poId === po)) truth.set(`${po}|${code}`, r.issue_id);
  }
  const scoredCodes = new Set(Object.values(SCORED));
  const predicted = new Set();
  const unscored = new Map();
  for (const r of results) {
    for (const code of r.issues) {
      if (scoredCodes.has(code)) predicted.add(`${r.poId}|${code}`);
      else unscored.set(code, (unscored.get(code) ?? 0) + 1);
    }
  }

  const perType = {};
  let tp = 0, fp = 0, fn = 0;
  const misses = [], falseAlarms = [];
  for (const code of scoredCodes) perType[code] = { tp: 0, fp: 0, fn: 0 };
  for (const k of new Set([...truth.keys(), ...predicted])) {
    const code = k.split("|")[1];
    if (truth.has(k) && predicted.has(k)) { tp++; perType[code].tp++; }
    else if (predicted.has(k)) { fp++; perType[code].fp++; falseAlarms.push(k); }
    else { fn++; perType[code].fn++; misses.push(`${k} (${truth.get(k)})`); }
  }

  const statuses = {};
  for (const r of results) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
  const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + "%" : "n/a");

  console.log(`\nDocuments: ${documents.length} (${documents.filter((d) => d.documentType === "Goods Received Note").length} GRNs, ${documents.filter((d) => d.documentType === "Invoice").length} invoices)`);
  console.log(`POs matched: ${results.length}  ${JSON.stringify(statuses)}\n`);
  console.log("Issue type".padEnd(28), "TP".padStart(4), "FP".padStart(4), "FN".padStart(4), "Precision".padStart(10), "Recall".padStart(8));
  for (const [code, s] of Object.entries(perType)) {
    console.log(code.padEnd(28), String(s.tp).padStart(4), String(s.fp).padStart(4), String(s.fn).padStart(4), pct(s.tp, s.tp + s.fp).padStart(10), pct(s.tp, s.tp + s.fn).padStart(8));
  }
  console.log("TOTAL".padEnd(28), String(tp).padStart(4), String(fp).padStart(4), String(fn).padStart(4), pct(tp, tp + fp).padStart(10), pct(tp, tp + fn).padStart(8));
  if (misses.length) console.log(`\nMissed: ${misses.join(", ")}`);
  if (falseAlarms.length) console.log(`False alarms: ${falseAlarms.join(", ")}`);
  if (unscored.size) console.log(`\nOther findings (not in the answer key): ${[...unscored].map(([c, n]) => `${c}=${n}`).join(", ")}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
