import type { ExtractionResult, UploadedDocument } from "@/lib/types";
import type { DocFacts } from "@/lib/three-way";
import { cleanLines, findDateByLabel, findSupplier, numberByLabel, textByLabel } from "./extract/common";

/**
 * Reduces a document's extraction to the values the three-way match needs.
 * Auditor corrections win over OCR values; documents extracted before these
 * fields existed are read from their cleaned OCR text with the same labels.
 */

/** OCR confidence below which an unverified decisive value is flagged for review. */
const REVIEW_CONFIDENCE = 70;

type NumKey = "quantity" | "unitPrice" | "negotiatedPrice" | "amount" | "quantityOrdered" | "quantityReceived" | "defectiveUnits" | "quantityAccepted";

/** Facts key -> extraction field keys (first found wins) + label for old extractions. */
const NUMBERS: Record<string, { key: NumKey; fields: string[]; label: RegExp; name: string }[]> = {
  Invoice: [
    { key: "quantity", fields: ["quantityInvoiced", "invoicedQuantity", "invoiceQuantity", "qtyInvoiced", "quantity", "qty"], label: /quantity\s*(?:invoiced|billed)|qty\s*(?:invoiced|billed)|billed\s*quantity|quantity|qty/, name: "Quantity invoiced" },
    { key: "unitPrice", fields: ["unitPrice", "agreedUnitPrice", "pricePerUnit", "unitCost", "rate"], label: /agreed\s*unit\s*price|unit\s*price|price\s*per\s*unit|unit\s*cost|rate/, name: "Unit price" },
    { key: "amount", fields: ["totalAmount", "invoiceAmount", "grandTotal", "amountDue", "amountPayable", "netAmount"], label: /invoice\s*amount|total\s*amount|amount\s*due|amount\s*payable|grand\s*total|net\s*amount|total/, name: "Invoice amount" },
  ],
  "Goods Received Note": [
    { key: "quantityOrdered", fields: ["quantityOrdered", "orderedQuantity", "orderQuantity", "qtyOrdered"], label: /quantity\s*ordered|qty\s*ordered|ordered\s*quantity/, name: "Quantity ordered" },
    { key: "quantityReceived", fields: ["quantityReceived", "receivedQuantity", "quantityDelivered", "deliveredQuantity", "qtyReceived", "qtyDelivered"], label: /quantity\s*(?:received|delivered)|qty\s*(?:received|delivered)|received\s*quantity|delivered\s*quantity|units\s*received/, name: "Quantity received" },
    { key: "defectiveUnits", fields: ["defectiveUnits", "rejectedUnits", "quantityRejected", "qtyRejected"], label: /defective\s*units|rejected\s*units|quantity\s*rejected|qty\s*rejected|rejected/, name: "Defective units" },
    { key: "quantityAccepted", fields: ["quantityAccepted", "acceptedQuantity", "qtyAccepted"], label: /quantity\s*accepted|qty\s*accepted|accepted\s*quantity|units\s*accepted/, name: "Quantity accepted" },
  ],
  "Purchase Order": [
    { key: "quantity", fields: ["quantity", "quantityOrdered", "orderedQuantity", "orderQuantity", "qty", "qtyOrdered"], label: /quantity\s*ordered|order\s*quantity|ordered\s*quantity|quantity|qty/, name: "Quantity" },
    { key: "unitPrice", fields: ["unitPrice", "agreedUnitPrice", "pricePerUnit", "unitCost", "rate"], label: /unit\s*price|price\s*per\s*unit|unit\s*cost|rate/, name: "Unit price" },
    { key: "negotiatedPrice", fields: ["negotiatedPrice", "agreedPrice", "contractPrice"], label: /negotiated\s*(?:unit\s*)?price|agreed\s*(?:unit\s*)?price|contract\s*price/, name: "Negotiated price" },
    { key: "amount", fields: ["totalAmount", "orderAmount", "grandTotal", "netAmount"], label: /total\s*amount|grand\s*total|net\s*amount|total/, name: "Total amount" },
  ],
};

function toNumber(v: string | undefined): number | undefined {
  if (!v) return undefined;
  const m = v.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : undefined;
}

export function documentFacts(doc: UploadedDocument, ext: ExtractionResult | null): DocFacts {
  const lines = ext ? cleanLines(ext.cleanText) : [];
  const lineItems = ext?.lineItems ?? [];
  const itemQuantity = lineItems.reduce((sum, item) => sum + (item.quantity ?? 0), 0);
  const itemAmount = lineItems.reduce((sum, item) => sum + (item.amount ?? 0), 0);
  const hasItemQuantity = lineItems.some((item) => item.quantity !== null);
  const hasItemAmount = lineItems.some((item) => item.amount !== null);
  const itemUnitPrice = hasItemQuantity && itemQuantity > 0 && hasItemAmount
    ? itemAmount / itemQuantity
    : lineItems.length === 1 ? lineItems[0].unitPrice ?? undefined : undefined;
  const field = (key: string) => ext?.fields.find((f) => f.key === key);
  const value = (key: string) => {
    const f = field(key);
    return f ? (f.corrected ?? f.value) : undefined;
  };
  const lowConfidence: string[] = [];

  const facts: DocFacts = {
    id: doc.id,
    fileName: doc.fileName,
    documentType: doc.documentType,
    docNumber: value("documentNumber") ?? doc.fileName.replace(/\.[a-z0-9]+$/i, ""),
    poId: value("poId") ?? doc.poId,
    // Re-read rather than trusting stored values: older extractions took headings such as "SUPPLIER INVOICE".
    supplier: findSupplier(lines, new Map())?.value ?? value("supplier") ?? doc.supplier,
    date: value("invoiceDate") ?? value("issueDate"),
    ocrStatus: doc.ocrStatus,
    lowConfidence,
  };
  // OCR of scans misreads "PO-000048" as "P0O-000048" / "PQ-000048": the PO link must survive that.
  if (!facts.poId) {
    for (const l of lines) {
      const m = l.match(/\bP[O0Q][O0]?\s*[-–:.]?\s*(\d{6})\b/i);
      if (m) { facts.poId = `PO-${m[1]}`; break; }
    }
  }
  // An auditor-corrected supplier beats the label read above.
  if (field("supplier")?.corrected) facts.supplier = field("supplier")!.corrected;

  for (const spec of NUMBERS[doc.documentType] ?? []) {
    const f = spec.fields.map(field).find(Boolean);
    let n = f ? toNumber(f.corrected ?? f.value) : undefined;
    if (n === undefined) n = toNumber(numberByLabel(lines, spec.label)?.value);
    if (n === undefined && (spec.key === "quantity" || spec.key === "quantityReceived") && hasItemQuantity) n = itemQuantity;
    if (n === undefined && (spec.key === "unitPrice" || spec.key === "negotiatedPrice") && itemUnitPrice !== undefined) n = itemUnitPrice;
    if (n === undefined && spec.key === "amount" && hasItemAmount) n = itemAmount;
    if (n === undefined) continue;
    facts[spec.key] = n;
    if (f && !f.corrected && !f.verified && f.confidence < REVIEW_CONFIDENCE) lowConfidence.push(spec.name);
  }

  if (doc.documentType === "Goods Received Note") {
    facts.deliveryDate = value("deliveryDate") ?? findDateByLabel(lines, /delivery\s*date|date\s*received|received\s*on/i)?.value;
  }
  if (doc.documentType === "Purchase Order") {
    facts.orderStatus = value("orderStatus") ?? textByLabel(lines, /order\s*status|po\s*status/)?.value;
  }
  return facts;
}
