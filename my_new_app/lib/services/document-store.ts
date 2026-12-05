import path from "path";
import type {
  DocumentType,
  ExtractionResult,
  OCRStatus,
  UploadedDocument,
} from "@/lib/types";
import { ensureDocumentSchema, getSql } from "@/lib/db/postgres";

export const STORAGE_ROOT = path.join(process.cwd(), "storage");
export const TESSERACT_CACHE_DIR = path.join(STORAGE_ROOT, ".tcache");

let schemaReady: Promise<void> | null = null;

export async function ensureStorage(): Promise<void> {
  if (!schemaReady) schemaReady = ensureDocumentSchema();
  await schemaReady;
}

export function generateDocumentId(now = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let suffix = "";
  for (let i = 0; i < 4; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
  return `DOC-${yyyy}${mm}${dd}-${hh}${min}${ss}-${suffix}`;
}

export interface CreateDocumentInput {
  fileName: string;
  mimeType: string;
  size: number;
  documentType: DocumentType;
  poId?: string;
  supplier?: string;
  title?: string;
  department?: string;
  auditId?: string;
  originalBlobUrl?: string;
}

interface DocumentRow {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  document_type: DocumentType;
  po_id: string | null;
  supplier: string | null;
  title: string | null;
  department: string | null;
  audit_id: string | null;
  ocr_status: OCRStatus;
  progress: UploadedDocument["progress"];
  review_status: UploadedDocument["reviewStatus"];
  uploaded_at: Date | string;
  processed_at: Date | string | null;
  page_count: number | null;
  avg_confidence: number | null;
  error: string | null;
  reprocess_count: number;
  original_blob_url: string | null;
  extraction_json: ExtractionResult | null;
}

function toDocument(row: DocumentRow): UploadedDocument {
  return {
    id: row.id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    size: Number(row.size_bytes),
    documentType: row.document_type,
    poId: row.po_id ?? undefined,
    supplier: row.supplier ?? undefined,
    title: row.title ?? undefined,
    department: row.department ?? undefined,
    auditId: row.audit_id ?? undefined,
    ocrStatus: row.ocr_status,
    progress: row.progress,
    reviewStatus: row.review_status,
    uploadedAt: new Date(row.uploaded_at).toISOString(),
    processedAt: row.processed_at ? new Date(row.processed_at).toISOString() : undefined,
    pageCount: row.page_count ?? undefined,
    avgConfidence: row.avg_confidence,
    error: row.error ?? undefined,
    reprocessCount: Number(row.reprocess_count),
    originalBlobUrl: row.original_blob_url ?? undefined,
  };
}

/** Registers a document record in Neon. */
export async function createDocumentRecord(input: CreateDocumentInput): Promise<UploadedDocument> {
  await ensureStorage();
  const sql = getSql();
  const id = generateDocumentId();
  const rows = await sql`
    INSERT INTO document_intelligence (
      id, file_name, mime_type, size_bytes, document_type, po_id, supplier, title,
      department, audit_id, original_blob_url
    ) VALUES (
      ${id}, ${input.fileName}, ${input.mimeType}, ${input.size}, ${input.documentType},
      ${input.poId ?? null}, ${input.supplier ?? null}, ${input.title ?? null},
      ${input.department ?? null}, ${input.auditId ?? null}, ${input.originalBlobUrl ?? null}
    )
    RETURNING *
  `;
  return toDocument(rows[0] as unknown as DocumentRow);
}

export async function updateDocument(id: string, patch: Partial<UploadedDocument>): Promise<UploadedDocument> {
  await ensureStorage();
  const current = await getDocument(id);
  if (!current) throw new Error(`Document ${id} not found`);
  const updated = { ...current, ...patch, id };
  const sql = getSql();
  const rows = await sql`
    UPDATE document_intelligence SET
      file_name = ${updated.fileName}, mime_type = ${updated.mimeType}, size_bytes = ${updated.size},
      document_type = ${updated.documentType}, po_id = ${updated.poId ?? null}, supplier = ${updated.supplier ?? null},
      title = ${updated.title ?? null}, department = ${updated.department ?? null}, audit_id = ${updated.auditId ?? null},
      ocr_status = ${updated.ocrStatus}, progress = ${JSON.stringify(updated.progress)},
      processing_started_at = CASE
        WHEN ${updated.ocrStatus} = 'processing' THEN COALESCE(processing_started_at, NOW())
        ELSE NULL
      END,
      review_status = ${updated.reviewStatus}, uploaded_at = ${updated.uploadedAt},
      processed_at = ${updated.processedAt ?? null}, page_count = ${updated.pageCount ?? null},
      avg_confidence = ${updated.avgConfidence ?? null}, error = ${updated.error ?? null},
      reprocess_count = ${updated.reprocessCount ?? 0}, original_blob_url = ${updated.originalBlobUrl ?? null}
    WHERE id = ${id}
    RETURNING *
  `;
  return toDocument(rows[0] as unknown as DocumentRow);
}

export async function getDocument(id: string): Promise<UploadedDocument | null> {
  await ensureStorage();
  const rows = await getSql()`SELECT * FROM document_intelligence WHERE id = ${id}`;
  return rows[0] ? toDocument(rows[0] as unknown as DocumentRow) : null;
}

export async function listDocuments(): Promise<UploadedDocument[]> {
  await ensureStorage();
  const rows = await getSql()`SELECT * FROM document_intelligence ORDER BY uploaded_at DESC`;
  return (rows as unknown as DocumentRow[]).map(toDocument);
}

/** Atomically claims queued work, or reclaims processing work with an expired lease. */
export async function claimDocumentForProcessing(id: string): Promise<boolean> {
  await ensureStorage();
  const rows = await getSql()`
    UPDATE document_intelligence
    SET ocr_status = 'processing', progress = NULL, error = NULL, processing_started_at = NOW()
    WHERE id = ${id}
      AND (
        ocr_status = 'queued'
        OR (
          ocr_status = 'processing'
          AND (processing_started_at IS NULL OR processing_started_at < NOW() - INTERVAL '30 minutes')
        )
      )
    RETURNING id
  `;
  return rows.length > 0;
}

/** Lists queued work and processing jobs whose lease expired. */
export async function listPendingDocumentIds(): Promise<string[]> {
  await ensureStorage();
  const rows = await getSql()`
    SELECT id
    FROM document_intelligence
    WHERE ocr_status = 'queued'
      OR (
        ocr_status = 'processing'
        AND (processing_started_at IS NULL OR processing_started_at < NOW() - INTERVAL '30 minutes')
      )
  `;
  return rows.map((row) => String(row.id));
}

export async function saveExtraction(id: string, result: ExtractionResult): Promise<void> {
  await ensureStorage();
  await getSql()`
    UPDATE document_intelligence SET
      extraction_json = ${JSON.stringify(result)}, clean_text = ${result.cleanText}, raw_text = ${result.rawText}
    WHERE id = ${id}
  `;
}

export async function getExtraction(id: string): Promise<ExtractionResult | null> {
  await ensureStorage();
  const rows = await getSql()`
    SELECT extraction_json FROM document_intelligence WHERE id = ${id}
  `;
  const row = rows[0] as unknown as { extraction_json: ExtractionResult | null } | undefined;
  return row?.extraction_json ?? null;
}

export async function deleteDocument(id: string): Promise<void> {
  await ensureStorage();
  await getSql()`DELETE FROM document_intelligence WHERE id = ${id}`;
}

export async function setOCRStatus(id: string, ocrStatus: OCRStatus, extra: Partial<UploadedDocument> = {}) {
  return updateDocument(id, { ocrStatus, ...extra });
}

export function documentDepartment(d: UploadedDocument): string {
  return d.department ?? "Procurement";
}

export function documentAudit(d: UploadedDocument): string {
  return d.auditId ?? `legacy::${documentDepartment(d)}`;
}

export interface EvidenceScope {
  department: string | null;
  audit: string | null;
}

export function documentInScope(d: UploadedDocument, scope: EvidenceScope): boolean {
  if (scope.department && documentDepartment(d) !== scope.department) return false;
  if (scope.audit && documentAudit(d) !== scope.audit) return false;
  return true;
}