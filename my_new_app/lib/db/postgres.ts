import { neon } from "@neondatabase/serverless";

export function getSql() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured");
  }
  return neon(connectionString);
}

let authSchemaReady: Promise<void> | null = null;

export function ensureAuthSchema(): Promise<void> {
  if (!authSchemaReady) {
    authSchemaReady = (async () => {
      const sql = getSql();
      await sql`
        CREATE TABLE IF NOT EXISTS auth_users (
          email TEXT PRIMARY KEY,
          password_hash TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          failed_attempts INTEGER NOT NULL DEFAULT 0,
          locked_until TIMESTAMPTZ,
          last_login_at TIMESTAMPTZ
        )
      `;
    })().catch((error) => {
      authSchemaReady = null;
      throw error;
    });
  }
  return authSchemaReady;
}

export async function ensureDocumentSchema(): Promise<void> {
  const sql = getSql();
  await sql`
    CREATE TABLE IF NOT EXISTS document_intelligence (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      document_type TEXT NOT NULL,
      po_id TEXT,
      supplier TEXT,
      title TEXT,
      department TEXT,
      audit_id TEXT,
      ocr_status TEXT NOT NULL DEFAULT 'queued',
      processing_started_at TIMESTAMPTZ,
      progress JSONB,
      review_status TEXT NOT NULL DEFAULT 'unreviewed',
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ,
      page_count INTEGER,
      avg_confidence DOUBLE PRECISION,
      error TEXT,
      reprocess_count INTEGER NOT NULL DEFAULT 0,
      original_blob_url TEXT,
      extraction_json JSONB,
      clean_text TEXT,
      raw_text TEXT
    )
  `;
  // Safe for databases created before processing leases were introduced.
  await sql`ALTER TABLE document_intelligence ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ`;
  await sql`CREATE INDEX IF NOT EXISTS idx_document_intelligence_department ON document_intelligence(department)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_document_intelligence_audit ON document_intelligence(audit_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_document_intelligence_status ON document_intelligence(ocr_status)`;
}
