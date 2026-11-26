export type KnowledgeCategory =
  | "Audit Policies"
  | "Procurement Procedures"
  | "Internal Controls"
  | "Audit Rules";

export type KnowledgeIndexStatus =
  | "queued"
  | "processing"
  | "indexed"
  | "failed";

export interface KnowledgeChunk {
  index: number;
  text: string;
  charStart: number;
  charEnd: number;
}

export interface KnowledgeDocument {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  category: KnowledgeCategory;
  uploadedAt: string;
  indexedAt?: string;
  indexStatus: KnowledgeIndexStatus;
  chunkCount: number;
  charCount: number;
  error?: string;
  /** Number of times reprocessing has been requested. */
  reprocessCount?: number;
  /**
   * Department that owns it, or SHARED_KNOWLEDGE ("*") for guidance every
   * department may use. Absent on documents from before departments.
   */
  department?: string;
  /** Department that shared it (only it may make the document private again). */
  sharedBy?: string;
}

/** `department` value of knowledge visible to every department (e.g. ISA standards). */
export const SHARED_KNOWLEDGE = "*";

export interface KnowledgeSearchHit {
  documentId: string;
  fileName: string;
  category: KnowledgeCategory;
  chunkIndex: number;
  text: string;
  score: number;
}

export interface AuditKnowledgeResult {
  id: string;
  title: string;
  section: string;
  summary: string;
  source: string;
  relevance: number;
}
