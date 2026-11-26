import { promises as fs } from "fs";
import type { Dirent } from "fs";
import path from "path";
import type {
  DocumentType,
  ExtractionResult,
  OCRStatus,
  UploadedDocument,
} from "@/lib/types";

/**
 * Local filesystem-backed document store for the Document Intelligence
 * feature. All uploaded files, rasters, raw OCR output and extracted
 * structures live under the git-ignored `storage/` folder:
 *
 *   storage/
 *     .tcache/                       tesseract.js traineddata cache
 *     documents/<id>/
 *       original.<ext>               uploaded file (as-is)
 *       page-1.png ...               rasterized pages (300 DPI)
 *       ocr/raw.txt                  raw tesseract text
 *       ocr/words.json               word-level data (text, conf, bbox)
 *       ocr/clean.txt                cleaned text
 *       extracted.json               structured extraction result
 *       manifest.json                UploadedDocument metadata
 */

export const STORAGE_ROOT = path.join(process.cwd(), "storage");
export const DOCUMENTS_DIR = path.join(STORAGE_ROOT, "documents");
export const TESSERACT_CACHE_DIR = path.join(STORAGE_ROOT, ".tcache");

let storageReady: Promise<void> | null = null;

function ensureStorageLocked(): Promise<void> {
  let promise = storageReady;
  if (!promise) {
    promise = (async () => {
      try {
        await fs.mkdir(DOCUMENTS_DIR, { recursive: true });
        await fs.mkdir(TESSERACT_CACHE_DIR, { recursive: true });
      } catch (err) {
        if (storageReady === promise) storageReady = null;
        throw err;
      }
    })();
    storageReady = promise;
  }
  return promise;
}

/** Make sure the storage directories exist (idempotent, cached promise). */
export async function ensureStorage(): Promise<void> {
  await ensureStorageLocked();
}

export function documentDir(id: string): string {
  return path.join(DOCUMENTS_DIR, id);
}

export function originalFilePath(id: string, fileName: string): string {
  return path.join(DOCUMENTS_DIR, id, `original${path.extname(fileName)}`);
}

export function ocrDir(id: string): string {
  return path.join(DOCUMENTS_DIR, id, "ocr");
}

export function cleanTextPath(id: string): string {
  return path.join(ocrDir(id), "clean.txt");
}

export function rawTextPath(id: string): string {
  return path.join(ocrDir(id), "raw.txt");
}

export function extractionPath(id: string): string {
  return path.join(DOCUMENTS_DIR, id, "extracted.json");
}

export function manifestPath(id: string): string {
  return path.join(DOCUMENTS_DIR, id, "manifest.json");
}

function randomSuffix(len = 4): string {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function generateDocumentId(now = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `DOC-${yyyy}${mm}${dd}-${hh}${min}${ss}-${randomSuffix()}`;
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
}
function toManifest(input: CreateDocumentInput, id: string): UploadedDocument {
  const now = new Date().toISOString();
  return {
    id,
    fileName: input.fileName,
    mimeType: input.mimeType,
    size: input.size,
    documentType: input.documentType,
    poId: input.poId,
    supplier: input.supplier,
    title: input.title,
    department: input.department,
    auditId: input.auditId,
    ocrStatus: "queued",
    progress: null,
    reviewStatus: "unreviewed",
    uploadedAt: now,
    avgConfidence: null,
  };
}

/**
 * Registers a new document in the store. Callers are responsible for writing
 * the original file bytes to `originalFilePath(id, fileName)` afterwards.
 */
export async function createDocumentRecord(
  input: CreateDocumentInput
): Promise<UploadedDocument> {
  await ensureStorageLocked();
  const id = generateDocumentId();
  const manifest = toManifest(input, id);
  await fs.mkdir(documentDir(id), { recursive: true });
  await fs.mkdir(ocrDir(id), { recursive: true });
  await writeManifest(manifest);
  return manifest;
}

async function writeManifest(doc: UploadedDocument): Promise<void> {
  await fs.writeFile(manifestPath(doc.id), JSON.stringify(doc, null, 2), "utf-8");
}

export async function updateDocument(
  id: string,
  patch: Partial<UploadedDocument>
): Promise<UploadedDocument> {
  await ensureStorageLocked();
  const current = await getDocument(id);
  if (!current) {
    throw new Error(`Document ${id} not found`);
  }
  const updated: UploadedDocument = { ...current, ...patch, id };
  await writeManifest(updated);
  return updated;
}

export async function getDocument(id: string): Promise<UploadedDocument | null> {
  await ensureStorageLocked();
  try {
    const raw = await fs.readFile(manifestPath(id), "utf-8");
    return JSON.parse(raw) as UploadedDocument;
  } catch {
    return null;
  }
}

/** Department a document belongs to (pre-department uploads count as procurement). */
export function documentDepartment(d: UploadedDocument): string {
  return d.department ?? "Procurement";
}

/** Audit a document belongs to (pre-audit uploads: the department's "existing work" audit). */
export function documentAudit(d: UploadedDocument): string {
  return d.auditId ?? `legacy::${documentDepartment(d)}`;
}

/** Department + audit an evidence lookup is limited to (null = no limit). */
export interface EvidenceScope {
  department: string | null;
  audit: string | null;
}

export function documentInScope(d: UploadedDocument, scope: EvidenceScope): boolean {
  if (scope.department && documentDepartment(d) !== scope.department) return false;
  if (scope.audit && documentAudit(d) !== scope.audit) return false;
  return true;
}

/** Lists every uploaded document (newest first). */
export async function listDocuments(): Promise<UploadedDocument[]> {
  await ensureStorageLocked();
  let entries: Dirent[];
  try {
    entries = await fs.readdir(DOCUMENTS_DIR, { withFileTypes: true });
  } catch {
    return [];
  }
  const docs: UploadedDocument[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const manifest = await readManifestSafe(entry.name);
    if (manifest) docs.push(manifest);
  }
  return docs.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

async function readManifestSafe(id: string): Promise<UploadedDocument | null> {
  try {
    const raw = await fs.readFile(manifestPath(id), "utf-8");
    return JSON.parse(raw) as UploadedDocument;
  } catch {
    return null;
  }
}
export async function saveExtraction(
  id: string,
  result: ExtractionResult
): Promise<void> {
  await ensureStorageLocked();
  await fs.mkdir(ocrDir(id), { recursive: true });
  await fs.writeFile(extractionPath(id), JSON.stringify(result, null, 2), "utf-8");
  await fs.writeFile(cleanTextPath(id), result.cleanText, "utf-8");
  await fs.writeFile(rawTextPath(id), result.rawText, "utf-8");
}

export async function getExtraction(id: string): Promise<ExtractionResult | null> {
  try {
    const raw = await fs.readFile(extractionPath(id), "utf-8");
    return JSON.parse(raw) as ExtractionResult;
  } catch {
    return null;
  }
}

export async function deleteDocument(id: string): Promise<void> {
  await ensureStorageLocked();
  await fs.rm(documentDir(id), { recursive: true, force: true });
}

/** Atomically update OCR status plus optional extra manifest fields. */
export async function setOCRStatus(
  id: string,
  ocrStatus: OCRStatus,
  extra: Partial<UploadedDocument> = {}
): Promise<UploadedDocument> {
  return updateDocument(id, { ocrStatus, ...extra });
}