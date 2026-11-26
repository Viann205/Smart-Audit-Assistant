export type DocumentType =
  | "Purchase Requisition"
  | "Quotation"
  | "Purchase Order"
  | "Goods Received Note"
  | "Invoice"
  | "Contract";

export type DocumentStatus = "Available" | "Missing" | "Under Review" | "Requested";

export interface SupportingDocument {
  documentId: string;
  documentType: DocumentType;
  poId: string;
  supplier: string;
  date: string;
  status: DocumentStatus;
}

/* ------------------------------------------------------------------ */
/* Document Intelligence (OCR upload, storage & extraction)            */
/* ------------------------------------------------------------------ */

export type OCRStatus = "queued" | "processing" | "completed" | "failed";

export type ReviewStatus = "unreviewed" | "reviewed";

export type DocumentSource = "Register" | "Uploaded";

export interface DocumentProgress {
  page: number;
  total: number;
  stage: "rasterize" | "ocr" | "clean" | "extract";
}

/** A single structured field extracted from a document. */
export interface ExtractedField {
  key: string;
  label: string;
  value: string;
  /** OCR confidence 0..100 attached to the extracted value. */
  confidence: number;
  /** Raw text snippet the value was derived from. */
  source: string;
  /** Set when an auditor has reviewed this field. */
  verified: boolean;
  /** Auditor correction; when present it takes precedence over `value`. */
  corrected?: string;
  /** Extra context (e.g. why confidence is low). */
  hint?: string;
}

/** A row in a document line-item table (invoice, PO, GRN, quotation...). */
export interface ExtractedLineItem {
  index: number;
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number | null;
  confidence: number;
}

/** One cleaned segment; used to render per-word confidence highlights. */
export interface CleanSegment {
  text: string;
  confidence: number | null;
  low: boolean;
}

export interface ExtractionResult {
  engine: string;
  pageCount: number;
  avgConfidence: number;
  fields: ExtractedField[];
  lineItems: ExtractedLineItem[];
  cleanText: string;
  cleanSegments: CleanSegment[];
  rawText: string;
  warnings: string[];
}

export interface UploadedDocument {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  documentType: DocumentType;
  poId?: string;
  supplier?: string;
  title?: string;
  ocrStatus: OCRStatus;
  progress: DocumentProgress | null;
  reviewStatus: ReviewStatus;
  uploadedAt: string;
  processedAt?: string;
  pageCount?: number;
  avgConfidence?: number | null;
  error?: string;
  /** Durable Vercel Blob URL for the original upload. */
  originalBlobUrl?: string;
  /** Number of times reprocessing has been requested. */
  reprocessCount?: number;
  /** Audited department that uploaded it; absent on documents from before departments. */
  department?: string;
  /** Audit (engagement) it belongs to; absent on documents from before audits. */
  auditId?: string;
}