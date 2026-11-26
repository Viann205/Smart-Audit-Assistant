/**
 * Automatic three-way match: purchase order (the transaction row, or an
 * uploaded PO document) vs goods received note vs invoice(s), grouped by PO ID.
 *
 * Pure and dependency-free so the Evidence Matching page and the evaluation
 * script (scripts/evaluate-three-way.mjs) run exactly the same rules.
 */

/** Values the matcher needs from one uploaded document (see lib/services/three-way-facts.ts). */
export interface DocFacts {
  id: string;
  fileName: string;
  documentType: string;
  docNumber?: string;
  poId?: string;
  supplier?: string;
  date?: string;
  ocrStatus: string;
  /** Invoice: quantity invoiced. PO: quantity ordered. */
  quantity?: number;
  unitPrice?: number;
  negotiatedPrice?: number;
  amount?: number;
  orderStatus?: string;
  /** Goods received note. */
  quantityOrdered?: number;
  quantityReceived?: number;
  defectiveUnits?: number;
  quantityAccepted?: number;
  deliveryDate?: string;
  /** Labels of decisive values OCR read with low confidence and nobody verified. */
  lowConfidence: string[];
}

/** The purchase-order side of the match. */
export interface PoFacts {
  poId: string;
  supplier?: string;
  quantity?: number;
  /** Price the invoice must not exceed: negotiated price, else unit price. */
  agreedPrice?: number;
  totalAmount?: number;
  status?: string;
  source: "transaction" | "document";
}

export type MatchStatus = "Matched" | "Within tolerance" | "Exception" | "Needs review" | "Incomplete";

export type IssueCode =
  | "undelivered_order_billed"
  | "invoice_qty_above_ordered"
  | "rejected_units_invoiced"
  | "short_delivery_invoiced"
  | "invoice_price_above_po"
  | "invoice_amount_mismatch"
  | "duplicate_invoice"
  | "grn_missing_delivery_date"
  | "grn_po_quantity_mismatch"
  | "supplier_mismatch"
  | "missing_grn"
  | "missing_invoice";

export const ISSUE_LABELS: Record<IssueCode, string> = {
  undelivered_order_billed: "Billed / received on an undelivered order",
  invoice_qty_above_ordered: "Invoiced more than ordered",
  rejected_units_invoiced: "Rejected units invoiced",
  short_delivery_invoiced: "Short delivery invoiced in full",
  invoice_price_above_po: "Invoice price above PO price",
  invoice_amount_mismatch: "Invoice amount does not add up",
  duplicate_invoice: "Possible duplicate invoice",
  grn_missing_delivery_date: "GRN has no delivery date",
  grn_po_quantity_mismatch: "GRN ordered quantity differs from PO",
  supplier_mismatch: "Supplier differs between documents",
  missing_grn: "No goods received note",
  missing_invoice: "No invoice",
};

export type CheckStatus = "pass" | "tolerance" | "fail" | "review" | "na";

export interface MatchCheck {
  label: string;
  po: string;
  grn: string;
  invoice: string;
  status: CheckStatus;
  detail: string;
}

export interface ThreeWayResult {
  poId: string;
  status: MatchStatus;
  issues: IssueCode[];
  checks: MatchCheck[];
  po: PoFacts | null;
  grn: DocFacts | null;
  invoices: DocFacts[];
  /** Plain-language summary of the problems, empty when matched. */
  reasons: string[];
}

/** Tolerances: rounding on prices/amounts. Quantities must match exactly. */
export const PRICE_TOLERANCE_PCT = 0.5;
export const AMOUNT_TOLERANCE_PCT = 1;

/** Order statuses meaning nothing should have been delivered or billed yet. */
const UNDELIVERED_STATUSES = /^(cancelled|canceled|pending|open|draft|rejected)$/i;

const fmt = (n: number | undefined, money = false) =>
  n === undefined ? "—" : money ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : n.toLocaleString("en-US");

const normName = (s?: string) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Same PO, and either the same number with a suffix (INV-00130 / INV-00130A) or the same amount. */
function isDuplicateOf(a: DocFacts, b: DocFacts): boolean {
  const base = (d: DocFacts) => (d.docNumber ?? d.fileName.replace(/\.[a-z]+$/i, "")).toUpperCase().replace(/[^A-Z0-9-]/g, "");
  const ba = base(a), bb = base(b);
  if (ba && bb && ba !== bb && (ba.startsWith(bb) || bb.startsWith(ba))) return true;
  return a.amount !== undefined && b.amount !== undefined && Math.abs(a.amount - b.amount) < 0.01;
}

function pctDiff(actual: number, expected: number): number {
  return expected === 0 ? (actual === 0 ? 0 : Infinity) : ((actual - expected) / expected) * 100;
}

export function matchPurchaseOrder(po: PoFacts | null, grn: DocFacts | null, allInvoices: DocFacts[]): ThreeWayResult {
  const poId = po?.poId ?? grn?.poId ?? allInvoices[0]?.poId ?? "";
  const issues = new Set<IssueCode>();
  const checks: MatchCheck[] = [];
  const reasons: string[] = [];
  let review = false;
  const flag = (code: IssueCode, reason: string) => {
    if (!issues.has(code)) reasons.push(reason);
    issues.add(code);
  };

  // Duplicates are reported, then left out of the quantity/amount totals so one
  // resubmitted invoice is not also counted as over-billing.
  const invoices: DocFacts[] = [];
  for (const inv of allInvoices) {
    const dup = invoices.find((x) => isDuplicateOf(x, inv));
    if (dup) flag("duplicate_invoice", `${inv.docNumber ?? inv.fileName} looks like a resubmission of ${dup.docNumber ?? dup.fileName} (same PO${dup.amount === inv.amount ? " and amount" : ""}).`);
    else invoices.push(inv);
  }
  const invNames = allInvoices.map((i) => i.docNumber ?? i.fileName).join(", ") || "—";
  const sum = (k: "quantity" | "amount") =>
    invoices.some((i) => i[k] !== undefined) ? invoices.reduce((s, i) => s + (i[k] ?? 0), 0) : undefined;
  const invQty = sum("quantity");
  const invAmount = sum("amount");

  for (const d of [grn, ...allInvoices]) if (d && d.lowConfidence.length) review = true;

  // 1. Order status: nothing should be received or billed on a cancelled / pending order.
  if (po?.status && UNDELIVERED_STATUSES.test(po.status.trim()) && (grn || allInvoices.length)) {
    flag("undelivered_order_billed", `Order status is "${po.status}" but ${[grn && "a GRN", allInvoices.length && "an invoice"].filter(Boolean).join(" and ")} exist${grn && allInvoices.length ? "" : "s"}.`);
    checks.push({ label: "Order status", po: po.status, grn: grn ? "GRN on file" : "—", invoice: allInvoices.length ? "Invoice on file" : "—", status: "fail", detail: "Goods received / billed on an order that is not delivered." });
  } else if (po?.status) {
    checks.push({ label: "Order status", po: po.status, grn: grn ? "GRN on file" : "—", invoice: allInvoices.length ? "Invoice on file" : "—", status: "pass", detail: "" });
  }

  // 2. Documents present.
  if (!grn) flag("missing_grn", "No goods received note for this PO.");
  if (!allInvoices.length) flag("missing_invoice", "No invoice for this PO.");
  if (grn && !grn.deliveryDate) flag("grn_missing_delivery_date", "The GRN has no delivery date, so receipt cannot be confirmed.");

  // 3. Quantities: ordered vs received/accepted vs invoiced.
  const accepted = grn?.quantityAccepted ?? (grn?.quantityReceived !== undefined ? grn.quantityReceived - (grn.defectiveUnits ?? 0) : undefined);
  if (po?.quantity !== undefined && grn?.quantityOrdered !== undefined && grn.quantityOrdered !== po.quantity) {
    flag("grn_po_quantity_mismatch", `The GRN records ${fmt(grn.quantityOrdered)} ordered, but the PO is for ${fmt(po.quantity)}.`);
  }
  checks.push({
    label: "Quantity ordered",
    po: fmt(po?.quantity),
    grn: fmt(grn?.quantityOrdered),
    invoice: "",
    status: po?.quantity === undefined || grn?.quantityOrdered === undefined ? "na" : grn.quantityOrdered === po.quantity ? "pass" : "fail",
    detail: issues.has("grn_po_quantity_mismatch") ? "GRN and PO disagree on the order quantity." : "",
  });

  let qtyStatus: CheckStatus = "na";
  let qtyDetail = "";
  if (invQty !== undefined) {
    const ordered = po?.quantity ?? grn?.quantityOrdered;
    if (ordered !== undefined && invQty > ordered) {
      qtyStatus = "fail";
      qtyDetail = `${fmt(invQty)} invoiced against ${fmt(ordered)} ordered.`;
      flag("invoice_qty_above_ordered", `Invoiced ${fmt(invQty)} units but only ${fmt(ordered)} were ordered.`);
    } else if (accepted !== undefined && invQty > accepted) {
      qtyStatus = "fail";
      const short = grn?.quantityReceived !== undefined && grn.quantityOrdered !== undefined && grn.quantityReceived < grn.quantityOrdered;
      qtyDetail = `${fmt(invQty)} invoiced, only ${fmt(accepted)} accepted after inspection.`;
      if (short) flag("short_delivery_invoiced", `Only ${fmt(grn!.quantityReceived)} of ${fmt(grn!.quantityOrdered)} were delivered (${fmt(accepted)} accepted), but ${fmt(invQty)} were invoiced.`);
      else flag("rejected_units_invoiced", `${fmt(grn?.defectiveUnits ?? invQty - accepted)} units were rejected at inspection (${fmt(accepted)} accepted), but ${fmt(invQty)} were invoiced.`);
    } else if (accepted !== undefined || ordered !== undefined) {
      qtyStatus = "pass";
    }
  }
  checks.push({
    label: "Quantity received / accepted vs invoiced",
    po: fmt(po?.quantity),
    grn: grn ? `${fmt(grn.quantityReceived)} received · ${fmt(accepted)} accepted` : "—",
    invoice: fmt(invQty),
    status: qtyStatus,
    detail: qtyDetail,
  });

  // 4. Price: invoice unit price vs agreed PO price.
  let worstPrice: number | undefined;
  for (const inv of invoices) {
    if (inv.unitPrice === undefined || po?.agreedPrice === undefined) continue;
    const diff = pctDiff(inv.unitPrice, po.agreedPrice);
    if (worstPrice === undefined || diff > worstPrice) worstPrice = diff;
  }
  const invPrice = invoices.find((i) => i.unitPrice !== undefined)?.unitPrice;
  let priceStatus: CheckStatus = "na";
  if (worstPrice !== undefined) {
    if (worstPrice > PRICE_TOLERANCE_PCT) {
      priceStatus = "fail";
      flag("invoice_price_above_po", `Invoice unit price is ${worstPrice.toFixed(1)}% above the agreed PO price (${fmt(po?.agreedPrice, true)}).`);
    } else priceStatus = worstPrice > 0.0001 ? "tolerance" : "pass";
  }
  checks.push({
    label: "Unit price",
    po: fmt(po?.agreedPrice, true),
    grn: "",
    invoice: fmt(invPrice, true),
    status: priceStatus,
    detail: priceStatus === "fail" ? `${worstPrice!.toFixed(1)}% above agreed price.` : priceStatus === "tolerance" ? `Within ${PRICE_TOLERANCE_PCT}% rounding tolerance.` : "",
  });

  // 5. Amount: invoice total vs invoiced quantity × agreed price.
  let amountStatus: CheckStatus = "na";
  let expected: number | undefined;
  if (invAmount !== undefined && invQty !== undefined && po?.agreedPrice !== undefined) {
    expected = invQty * po.agreedPrice;
    const diff = Math.abs(pctDiff(invAmount, expected));
    if (diff > AMOUNT_TOLERANCE_PCT && !issues.has("invoice_price_above_po")) {
      amountStatus = "fail";
      flag("invoice_amount_mismatch", `Invoice total ${fmt(invAmount, true)} differs from ${fmt(invQty)} × ${fmt(po.agreedPrice, true)} = ${fmt(expected, true)}.`);
    } else amountStatus = issues.has("invoice_price_above_po") ? "fail" : diff > 0.0001 ? "tolerance" : "pass";
  }
  checks.push({
    label: "Invoice amount",
    po: expected !== undefined ? `${fmt(expected, true)} expected` : fmt(po?.totalAmount, true),
    grn: "",
    invoice: fmt(invAmount, true),
    status: amountStatus,
    detail: amountStatus === "tolerance" ? `Within ${AMOUNT_TOLERANCE_PCT}% rounding tolerance.` : "",
  });

  // 6. Supplier consistency (OCR may garble names, so this asks for review).
  const names = [po?.supplier, grn?.supplier, ...allInvoices.map((i) => i.supplier)].filter((s): s is string => !!s);
  const distinct = new Set(names.map(normName));
  if (distinct.size > 1) {
    review = true;
    flag("supplier_mismatch", `Supplier names differ: ${[...new Set(names)].join(" / ")}.`);
  }
  checks.push({
    label: "Supplier",
    po: po?.supplier ?? "—",
    grn: grn?.supplier ?? "—",
    invoice: [...new Set(allInvoices.map((i) => i.supplier).filter(Boolean))].join(", ") || "—",
    status: names.length < 2 ? "na" : distinct.size > 1 ? "review" : "pass",
    detail: distinct.size > 1 ? "Check the names: may be an OCR misread or a different supplier." : "",
  });

  checks.push({ label: "Documents", po: po ? (po.source === "transaction" ? "Transaction row" : "PO document") : "—", grn: grn ? grn.docNumber ?? grn.fileName : "—", invoice: invNames, status: grn && allInvoices.length ? "pass" : "fail", detail: "" });

  const hard = [...issues].filter((i) => i !== "missing_grn" && i !== "missing_invoice" && i !== "supplier_mismatch");
  const status: MatchStatus = hard.length
    ? "Exception"
    : issues.has("missing_grn") || issues.has("missing_invoice")
      ? "Incomplete"
      : review
        ? "Needs review"
        : checks.some((c) => c.status === "tolerance")
          ? "Within tolerance"
          : "Matched";
  if (review && !reasons.length) reasons.push("Some values were read by OCR with low confidence — verify them on the Documents page.");

  return { poId, status, issues: [...issues], checks, po, grn, invoices: allInvoices, reasons };
}

/** Combines every distinct GRN for a PO instead of silently ignoring later deliveries. */
function combineGoodsReceivedNotes(notes: DocFacts[]): DocFacts | null {
  const distinct = new Map<string, DocFacts>();
  for (const note of notes) {
    const key = (note.docNumber || note.fileName).trim().toUpperCase();
    if (key && !distinct.has(key)) distinct.set(key, note);
  }
  const all = [...distinct.values()];
  if (all.length === 0) return null;
  if (all.length === 1) return all[0];

  const sum = (field: "quantityReceived" | "defectiveUnits" | "quantityAccepted") => {
    const values = all.map((note) => note[field]).filter((n): n is number => n !== undefined);
    return values.length ? values.reduce((total, n) => total + n, 0) : undefined;
  };
  const orderedValues = all.map((note) => note.quantityOrdered).filter((n): n is number => n !== undefined);
  const suppliers = [...new Set(all.map((note) => note.supplier).filter((s): s is string => !!s))];
  const hasAcceptedQuantity = all.some((note) => note.quantityAccepted !== undefined || note.quantityReceived !== undefined);
  const acceptedQuantity = hasAcceptedQuantity
    ? all.reduce((total, note) => total + (note.quantityAccepted ?? (note.quantityReceived !== undefined ? note.quantityReceived - (note.defectiveUnits ?? 0) : 0)), 0)
    : undefined;

  return {
    ...all[0],
    id: all.map((note) => note.id).join(","),
    fileName: all.map((note) => note.fileName).join(", "),
    docNumber: all.map((note) => note.docNumber ?? note.fileName).join(", "),
    supplier: suppliers.length ? suppliers.join(" / ") : undefined,
    quantityOrdered: orderedValues.length ? Math.max(...orderedValues) : undefined,
    quantityReceived: sum("quantityReceived"),
    defectiveUnits: sum("defectiveUnits"),
    quantityAccepted: acceptedQuantity,
    // Missing a date on any contributing receipt should remain visible for review.
    deliveryDate: all.every((note) => note.deliveryDate) ? all.map((note) => note.deliveryDate!).sort().at(-1) : undefined,
    lowConfidence: [...new Set(all.flatMap((note) => note.lowConfidence))],
  };
}

/** Groups all known POs and supporting documents by PO ID. */
export function runThreeWayMatch(pos: PoFacts[], docs: DocFacts[]): ThreeWayResult[] {
  const key = (s?: string) => (s ?? "").toUpperCase().replace(/\s+/g, "");
  const poById = new Map(pos.map((p) => [key(p.poId), p]));
  const grns = new Map<string, DocFacts[]>();
  const invs = new Map<string, DocFacts[]>();
  for (const d of docs) {
    const k = key(d.poId);
    if (!k) continue;
    if (d.documentType === "Goods Received Note") {
      grns.set(k, [...(grns.get(k) ?? []), d]);
    } else if (d.documentType === "Invoice") {
      invs.set(k, [...(invs.get(k) ?? []), d]);
    } else if (d.documentType === "Purchase Order" && !poById.has(k)) {
      poById.set(k, {
        poId: d.poId!,
        supplier: d.supplier,
        quantity: d.quantity,
        agreedPrice: d.negotiatedPrice ?? d.unitPrice,
        totalAmount: d.amount,
        status: d.orderStatus,
        source: "document",
      });
    }
  }
  // Include PO-only and transaction-only orders too, so missing GRNs/invoices
  // are reported as incomplete rather than disappearing from the match.
  const ids = new Set([...poById.keys(), ...grns.keys(), ...invs.keys()]);
  const out: ThreeWayResult[] = [];
  for (const k of ids) {
    const r = matchPurchaseOrder(poById.get(k) ?? null, combineGoodsReceivedNotes(grns.get(k) ?? []), invs.get(k) ?? []);
    if (!r.po) {
      r.reasons.push("No purchase order found: load the transaction file on Transactions or upload the PO document.");
      if (r.status === "Matched" || r.status === "Within tolerance") r.status = "Incomplete";
    }
    out.push(r);
  }
  const rank: Record<MatchStatus, number> = { Exception: 0, "Needs review": 1, Incomplete: 2, "Within tolerance": 3, Matched: 4 };
  return out.sort((a, b) => rank[a.status] - rank[b.status] || a.poId.localeCompare(b.poId));
}
