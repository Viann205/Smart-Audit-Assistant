import { promises as fs } from "fs";
import path from "path";
import type {
  KnowledgeCategory,
  KnowledgeChunk,
  KnowledgeDocument,
  KnowledgeIndexStatus,
} from "@/lib/types";
import { SHARED_KNOWLEDGE } from "@/lib/types";

/**
 * Filesystem-backed knowledge base for the Audit Knowledge page.
 * Pipeline (all local, no external keys):
 *   upload (PDF/DOCX) -> extract text -> split into chunks -> index as JSON
 * Retrieval is scored keyword search over indexed chunks (RAG-lite).
 */

export const KNOWLEDGE_ROOT = path.join(process.cwd(), "storage", "knowledge");

export const KNOWLEDGE_CATEGORIES: KnowledgeCategory[] = [
  "Audit Policies",
  "Procurement Procedures",
  "Internal Controls",
  "Audit Rules",
];

const CHUNK_SIZE = 1200;
const CHUNK_OVERLAP = 200;
const MAX_FILE_SIZE = 25 * 1024 * 1024;

export function knowledgeDir(id: string): string {
  return path.join(KNOWLEDGE_ROOT, id);
}
export function knowledgeOriginalPath(id: string, fileName: string): string {
  return path.join(knowledgeDir(id), `original${path.extname(fileName)}`);
}
export function knowledgeTextPath(id: string): string {
  return path.join(knowledgeDir(id), "text.txt");
}
export function knowledgeChunksPath(id: string): string {
  return path.join(knowledgeDir(id), "chunks.json");
}
export function knowledgeManifestPath(id: string): string {
  return path.join(knowledgeDir(id), "manifest.json");
}

function randomSuffix(len = 4): string {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function generateKnowledgeId(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `KNOW-${y}${m}${d}-${hh}${mm}${ss}-${randomSuffix()}`;
}

export function isSupportedKnowledgeFile(fileName: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  return ext === ".pdf" || ext === ".docx";
}

export function maxKnowledgeFileSize(): number {
  return MAX_FILE_SIZE;
}

/** Split text into overlapping chunks for retrieval. */
export function splitIntoChunks(text: string, chunkSize = CHUNK_SIZE, overlap = CHUNK_OVERLAP): KnowledgeChunk[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const chunks: KnowledgeChunk[] = [];
  let start = 0;
  let index = 0;
  while (start < clean.length) {
    const end = Math.min(start + chunkSize, clean.length);
    chunks.push({ index: index++, text: clean.slice(start, end), charStart: start, charEnd: end });
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

export async function getKnowledgeDocument(id: string): Promise<KnowledgeDocument | null> {
  try {
    const raw = await fs.readFile(knowledgeManifestPath(id), "utf-8");
    return JSON.parse(raw) as KnowledgeDocument;
  } catch {
    return null;
  }
}

/** Owner of a knowledge document; pre-department uploads belong to procurement. */
export function knowledgeDepartment(doc: KnowledgeDocument): string {
  return doc.department ?? "Procurement";
}

/** Whether a department may see/search a document: its own, or shared ones. No department = everything. */
export function knowledgeVisibleTo(doc: KnowledgeDocument, department: string | null | undefined): boolean {
  if (!department) return true;
  const owner = knowledgeDepartment(doc);
  return owner === SHARED_KNOWLEDGE || owner === department;
}

export async function listKnowledgeDocuments(): Promise<KnowledgeDocument[]> {
  try {
    await fs.mkdir(KNOWLEDGE_ROOT, { recursive: true });
  } catch {
    return [];
  }
  let entries;
  try {
    entries = await fs.readdir(KNOWLEDGE_ROOT, { withFileTypes: true });
  } catch {
    return [];
  }
  const docs: KnowledgeDocument[] = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const doc = await getKnowledgeDocument(e.name);
    if (doc) docs.push(doc);
  }
  return docs.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export async function updateKnowledgeDocument(id: string, patch: Partial<KnowledgeDocument>): Promise<KnowledgeDocument> {
  const current = await getKnowledgeDocument(id);
  if (!current) throw new Error(`Knowledge document ${id} not found`);
  const updated: KnowledgeDocument = { ...current, ...patch, id };
  await fs.writeFile(knowledgeManifestPath(id), JSON.stringify(updated, null, 2), "utf-8");
  return updated;
}

export async function deleteKnowledgeDocument(id: string): Promise<void> {
  await fs.rm(knowledgeDir(id), { recursive: true, force: true });
}

export async function setKnowledgeStatus(id: string, status: KnowledgeIndexStatus, extra: Partial<KnowledgeDocument> = {}): Promise<KnowledgeDocument> {
  return updateKnowledgeDocument(id, { indexStatus: status, ...extra });
}

export async function getKnowledgeChunks(id: string): Promise<KnowledgeChunk[]> {
  try {
    const raw = await fs.readFile(knowledgeChunksPath(id), "utf-8");
    return JSON.parse(raw) as KnowledgeChunk[];
  } catch {
    return [];
  }
}

export async function getKnowledgeText(id: string): Promise<string | null> {
  try {
    return await fs.readFile(knowledgeTextPath(id), "utf-8");
  } catch {
    return null;
  }
}
