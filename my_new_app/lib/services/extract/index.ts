import type {
  DocumentType,
  ExtractedField,
  ExtractedLineItem,
  ExtractionResult,
} from "@/lib/types";
import type { CleanResult } from "../ocr/clean";
import type { OcrFullResult } from "../ocr/types";
import {
  cleanLines,
  estimateConfidence,
  findDateByLabel,
  findDateOnLine,
  findDocumentIds,
  findMoneyCandidates,
  findSupplier,
  lineConfidenceMap,
  matchByLabel,
  numberByLabel,
  textByLabel,
  valueAfterLabel,
  type ExtractedSource,
  type MoneyCandidate,
} from "./common";
import { extractTable } from "./table";

const TYPE_PREFIX: Record<DocumentType, string> = {
  "Purchase Requisition": "REQ",
  Quotation: "QUO",
  "Purchase Order": "PO",
  "Goods Received Note": "GRN",
  Invoice: "INV",
  Contract: "CON",
};

function makeField(
  key: string,
  label: string,
  src: ExtractedSource | null,
  confMap: Map<string, number>,
  hint?: string
): ExtractedField | null {
  if (!src || !src.value.trim()) return null;
  const confidence =
    src.confidence > 0 ? src.confidence : estimateConfidence(src.source, confMap);
  return {
    key,
    label,
    value: src.value,
    confidence,
    source: src.source,
    verified: false,
    hint,
  };
}

/** Returns the single currency code most commonly seen on the document. */
function detectCurrency(lines: string[], money: MoneyCandidate[]): string | null {
  const counts = new Map<string, number>();
  const direct = lines.find((l) => /(currency|ccy|cur)\s*[:.]/i.test(l));
  if (direct) {
    const m = direct.match(/\b(UGX|USD|KES|RWF|TZS|EUR|GBP|SAR|ZAR)\b/i);
    if (m) return m[1].toUpperCase();
  }
  for (const c of money) {
    if (!c.currency) continue;
    const clean = c.currency.replace(/\s|\$/g, "");
    if (/^[A-Z]{3}$/.test(clean)) {
      counts.set(clean, (counts.get(clean) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [code, n] of counts) {
    if (n > bestCount) {
      best = code;
      bestCount = n;
    }
  }
  return best;
}

/** Amount on the first line that matches a label (e.g. "Total", "VAT"). */
function findLabeledAmount(
  lines: string[],
  money: MoneyCandidate[],
  label: RegExp
): ExtractedSource | null {
  for (const line of lines) {
    if (!label.test(line)) continue;
    const candidates = money.filter((m) => m.source === line);
    if (candidates.length > 0) {
      const value = candidates[candidates.length - 1].raw.replace(/,/g, "");
      return { value, source: line, confidence: 0 };
    }
  }
  return null;
}

/** Fallback "total" — the largest amount when no labelled total exists. */
function findLargestAmount(money: MoneyCandidate[]): ExtractedSource | null {
  if (money.length === 0) return null;
  const max = money.reduce((a, b) => (b.value > a.value ? b : a));
  return { value: max.raw, source: max.source, confidence: 0 };
}

const NUMBER_LABELS: Record<string, RegExp> = {
  REQ: /(requisition|pr|req)\s*(no|num|number|#)?\.?\s*[:#]?/i,
  QUO: /(quotation|quote|qtn|quo)\s*(no|num|number|#)?\.?\s*[:#]?/i,
  PO: /(purchase\s*order|po|order)\s*(no|num|number|#)?\.?\s*[:#]?/i,
  GRN: /(goods\s*received|grn|g\.?r\.?n|receiving)\s*(no|num|number|#)?\.?\s*[:#]?/i,
  INV: /(invoice|inv)\s*(no|num|number|#)?\.?\s*[:#]?/i,
  CON: /(contract|agreement)\s*(no|num|number|#|ref)?\.?\s*[:#]?/i,
};
interface Ctx {
  lines: string[];
  confMap: Map<string, number>;
  money: MoneyCandidate[];
  ids: Record<string, string[]>;
  fields: ExtractedField[];
  warnings: string[];
  push: (
    key: string,
    label: string,
    src: ExtractedSource | null,
    hint?: string
  ) => ExtractedField | null;
}

function extractInvoice(ctx: Ctx): void {
  const { lines } = ctx;
  ctx.push(
    "invoiceDate",
    "Invoice Date",
    findDateByLabel(lines, /invoice\s*date|document\s*date|date/i) ??
      findDateOnLine(lines)
  );
  ctx.push(
    "dueDate",
    "Due Date",
    findDateByLabel(lines, /due\s*date|payment\s*due|payable\s*on/i)
  );
  ctx.push(
    "vatAmount",
    "VAT / Tax",
    findLabeledAmount(lines, ctx.money, /(vat|tax)\b/i)
  );
}

function extractPurchaseOrder(ctx: Ctx): void {
  const { lines } = ctx;
  ctx.push(
    "poDate",
    "Order Date",
    findDateByLabel(lines, /order\s*date|po\s*date|date\s*issued|date/i) ??
      findDateOnLine(lines)
  );
  ctx.push(
    "deliveryDate",
    "Delivery Date",
    findDateByLabel(lines, /delivery\s*date|expected\s*delivery|ship\s*date|need\s*by/i)
  );
  ctx.push(
    "deliveryTerms",
    "Delivery Terms",
    valueAfterLabel(lines, /delivery\s*terms|shipping\s*terms/i)
  );
  ctx.push("orderStatus", "Order Status", textByLabel(lines, /order\s*status|po\s*status|status/));
  ctx.push("quantity", "Quantity Ordered", numberByLabel(lines, /quantity\s*ordered|order\s*quantity|quantity|qty/));
  ctx.push("unitPrice", "Unit Price", numberByLabel(lines, /unit\s*price|unit\s*cost/));
  ctx.push("negotiatedPrice", "Negotiated Price", numberByLabel(lines, /negotiated\s*(?:unit\s*)?price|agreed\s*(?:unit\s*)?price/));
}

function extractGoodsReceived(ctx: Ctx): void {
  const { lines } = ctx;
  ctx.push(
    "grnDate",
    "GRN Date",
    findDateByLabel(lines, /grn\s*date|received\s*date|date/i) ??
      findDateOnLine(lines)
  );
  ctx.push(
    "receiptNo",
    "Receipt / Delivery Note",
    valueAfterLabel(lines, /receipt\s*no|delivery\s*note|waybill/i)
  );
  ctx.push(
    "receivedBy",
    "Received By",
    valueAfterLabel(lines, /received\s*by|checked\s*by|inspected\s*by|authorized\s*by/i)
  );
  // Three-way match inputs (see lib/three-way.ts). No delivery date field = none on the note.
  ctx.push("deliveryDate", "Delivery Date", findDateByLabel(lines, /delivery\s*date|date\s*received|received\s*on/i));
  ctx.push("quantityOrdered", "Quantity Ordered", numberByLabel(lines, /quantity\s*ordered|qty\s*ordered/));
  ctx.push("quantityReceived", "Quantity Received", numberByLabel(lines, /quantity\s*received|qty\s*received|quantity\s*delivered/));
  ctx.push("defectiveUnits", "Defective / Rejected Units", numberByLabel(lines, /defective\s*units|rejected\s*units|quantity\s*rejected|qty\s*rejected|rejected/));
  ctx.push("quantityAccepted", "Quantity Accepted", numberByLabel(lines, /quantity\s*accepted|qty\s*accepted|accepted\s*quantity/));
  ctx.push("inspectionStatus", "Inspection Status", textByLabel(lines, /inspection\s*status|inspection\s*result/));
}

function extractQuotation(ctx: Ctx): void {
  const { lines } = ctx;
  ctx.push(
    "quotationDate",
    "Quotation Date",
    findDateByLabel(lines, /quotation\s*date|quote\s*date|date/i) ??
      findDateOnLine(lines)
  );
  ctx.push(
    "validity",
    "Validity",
    valueAfterLabel(lines, /valid\s*(ity|until|for|till)|offer\s*valid/i)
  );
  ctx.push(
    "paymentTerms",
    "Payment Terms",
    valueAfterLabel(lines, /payment\s*terms|terms\s*of\s*payment/i)
  );
}

function extractRequisition(ctx: Ctx): void {
  const { lines } = ctx;
  ctx.push(
    "prDate",
    "Requisition Date",
    findDateByLabel(lines, /requisition\s*date|pr\s*date|date/i) ??
      findDateOnLine(lines)
  );
  ctx.push(
    "requester",
    "Requested By",
    valueAfterLabel(lines, /requested\s*by|requester|initiated\s*by|raised\s*by/i)
  );
  ctx.push(
    "department",
    "Department",
    valueAfterLabel(lines, /department|division|cost\s*center|unit|section/i)
  );
  ctx.push(
    "budgetRef",
    "Budget Reference",
    valueAfterLabel(lines, /budget|cost\s*code|line\s*item\s*ref|ledger/i)
  );
}

function extractContract(ctx: Ctx): void {
  const { lines } = ctx;
  ctx.push(
    "contractDate",
    "Contract Date",
    findDateByLabel(lines, /contract\s*date|agreement\s*date|date/i) ??
      findDateOnLine(lines)
  );
  ctx.push(
    "effectiveDate",
    "Effective Date",
    findDateByLabel(lines, /effective\s*date|commencement|commences?\s*on/i)
  );
  ctx.push(
    "expiryDate",
    "Expiry Date",
    findDateByLabel(lines, /expiry\s*date|expiration|terminat|end\s*date|valid\s*until/i)
  );
  ctx.push(
    "partyA",
    "Party A",
    valueAfterLabel(lines, /between|party\s*a|client|employer|the\s+company/i)
  );
  ctx.push(
    "partyB",
    "Party B",
    valueAfterLabel(lines, /party\s*b|contractor|consultant|service\s*provider|second\s*party/i)
  );
  ctx.push(
    "renewalTerm",
    "Renewal Term",
    valueAfterLabel(lines, /renew|extension\s*term/i)
  );
  ctx.push(
    "paymentTerms",
    "Payment Terms",
    valueAfterLabel(lines, /payment\s*terms|terms\s*of\s*payment/i)
  );
}

function extractTypeSpecific(documentType: DocumentType, ctx: Ctx): void {
  switch (documentType) {
    case "Invoice":
      extractInvoice(ctx);
      break;
    case "Purchase Order":
      extractPurchaseOrder(ctx);
      break;
    case "Goods Received Note":
      extractGoodsReceived(ctx);
      break;
    case "Quotation":
      extractQuotation(ctx);
      break;
    case "Purchase Requisition":
      extractRequisition(ctx);
      break;
    case "Contract":
      extractContract(ctx);
      break;
  }
}
function normalizeRefId(raw: string): string {
  const clean = raw.toUpperCase().replace(/\s+/g, "");
  const m = clean.match(/^([A-Z]{2,8})-?(\d{4,8})$/);
  if (m) return `${m[1]}-${m[2]}`;
  return clean;
}

export interface ExtractionInput {
  ocr: OcrFullResult;
  clean: CleanResult;
  documentType: DocumentType;
  /** PO ID entered at upload time (used as a cross-check). */
  poIdOverride?: string;
  /** Supplier entered at upload time (fallback when not detectable). */
  supplierOverride?: string;
  /** Text source label; defaults to Tesseract OCR. */
  engine?: string;
}

export function extractDocument(input: ExtractionInput): ExtractionResult {
  const { ocr, clean, documentType, poIdOverride, supplierOverride } = input;
  const lines = cleanLines(clean.cleanText);
  const confMap = lineConfidenceMap(ocr.pages);
  const money = findMoneyCandidates(lines);
  const ids = findDocumentIds(lines);
  const prefix = TYPE_PREFIX[documentType];

  const fields: ExtractedField[] = [];
  const warnings: string[] = [...clean.warnings];

  const push = (
    key: string,
    label: string,
    src: ExtractedSource | null,
    hint?: string
  ): ExtractedField | null => {
    const f = makeField(key, label, src, confMap, hint);
    if (f) fields.push(f);
    return f;
  };

  // --- Base fields -----------------------------------------------------
  push(
    "documentType",
    "Document Type",
    { value: documentType, source: "Upload metadata", confidence: 100 }
  );

  const ownMatch = matchByLabel(
    lines,
    NUMBER_LABELS[prefix],
    /([A-Za-z]{2,8}[-:.#]?\s*\d{4,8})/i
  );
  const ownId =
    ids[prefix]?.[0] ?? (ownMatch ? normalizeRefId(ownMatch.value) : undefined);
  if (ownId) {
    push("documentNumber", `${documentType} Number`, {
      value: ownId,
      source:
        lines.find((l) =>
          l.toUpperCase().includes(ownId.split("-")[1] ?? ownId)
        ) ?? "",
      confidence: ownMatch?.confidence ?? 0,
    });
  } else {
    warnings.push(`Could not auto-detect the ${documentType} number — enter it manually.`);
  }

  const poId =
    prefix === "PO"
      ? ownId
      : ids.PO?.[0] ??
        matchByLabel(lines, NUMBER_LABELS.PO, /(PO[-:.#]?\s*\d{4,8})/i)?.value ??
        poIdOverride;
  if (poId) {
    push("poId", "Purchase Order Reference", {
      value: normalizeRefId(poId),
      source:
        lines.find((l) => l.toUpperCase().includes(poId.replace(/\s+/g, ""))) ??
        "Upload metadata",
      confidence: 0,
    });
    if (
      poIdOverride &&
      ids.PO?.[0] &&
      normalizeRefId(poIdOverride) !== normalizeRefId(ids.PO[0])
    ) {
      warnings.push(
        `Upload PO ID (${poIdOverride}) differs from the detected PO reference (${ids.PO[0]}).`
      );
    }
  } else {
    warnings.push("No PO reference detected on the document.");
  }

  const supplier =
    findSupplier(lines, confMap) ??
    (supplierOverride
      ? { value: supplierOverride, source: "Upload metadata", confidence: 100 }
      : null);
  if (supplier) {
    push("supplier", "Supplier / Vendor", supplier);
  } else {
    warnings.push("Supplier could not be detected — enter it manually.");
  }

  const issueDate =
    findDateOnLine(lines) ??
    findDateByLabel(lines, /(invoice|document|order|date)\s*[:.]?\s/i);
  if (issueDate) {
    push("issueDate", "Issue Date", issueDate);
  } else {
    warnings.push("No date detected on the document.");
  }

  // --- Document-type-specific fields ----------------------------------
  extractTypeSpecific(documentType, { lines, confMap, money, ids, fields, warnings, push });

  // --- Currency & monetary summary ------------------------------------
  const currencyCode = detectCurrency(lines, money);
  if (currencyCode) {
    const direct = lines.find((l) => /(currency|ccy)\s*[:.]/i.test(l));
    push("currency", "Currency", {
      value: currencyCode,
      source: direct ?? "Detected from figures",
      confidence: 60,
    });
  }

  const totalSource =
    findLabeledAmount(
      lines,
      money,
      /(grand\s*total|total\s*amount|invoice\s*amount|subtotal|amount\s*due|amount\s*payable|net\s*amount|total)/i
    ) ?? findLargestAmount(money);
  if (totalSource) {
    const isFallback = totalSource.source === findLargestAmount(money)?.source;
    push(
      "totalAmount",
      "Total Amount",
      totalSource,
      isFallback ? "Largest detected figure — confirm it is the total." : undefined
    );
  } else {
    warnings.push("No total amount detected.");
  }

  // --- Line items ------------------------------------------------------
  const table = extractTable(ocr.pages);
  const lineItems: ExtractedLineItem[] = table.items;
  if (lineItems.length > 0 && !table.headerFound) {
    warnings.push(
      "Line items were extracted using a numeric heuristic (no table header detected)."
    );
  }

  const totalField = fields.find((f) => f.key === "totalAmount");
  const itemSum = lineItems.reduce((sum, it) => sum + (it.amount ?? 0), 0);
  const totalVal = totalField ? parseFloat(totalField.value.replace(/,/g, "")) : NaN;
  if (
    Number.isFinite(totalVal) &&
    itemSum > 0 &&
    lineItems.length > 0 &&
    Math.abs(itemSum - totalVal) / totalVal > 0.02
  ) {
    warnings.push(
      `Sum of line items (${itemSum.toLocaleString()}) differs from the document total (${totalVal.toLocaleString()}) by more than 2%.`
    );
  }

  return {
    engine: input.engine ?? "Tesseract 5 LSTM (tesseract.js v7)",
    pageCount: ocr.pages.length,
    avgConfidence: ocr.avgWordConfidence,
    fields,
    lineItems,
    cleanText: clean.cleanText,
    cleanSegments: clean.cleanSegments,
    rawText: ocr.rawText,
    warnings,
  };
}