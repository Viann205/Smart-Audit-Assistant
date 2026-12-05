import { after, type NextRequest } from "next/server";
import type { DocumentType } from "@/lib/types";
import {
  createDocumentRecord,
  deleteDocument,
  documentInScope,
  listDocuments,
  updateDocument,
} from "@/lib/services/document-store";
import { uploadOriginalDocument } from "@/lib/services/blob-store";
import { enqueueDocument } from "@/lib/services/queue";
import {
  isImageFile,
  isPdfFile,
  validateFileSignature,
} from "@/lib/services/ocr/preprocess";

export const maxDuration = 60;

const DOCUMENT_TYPES: DocumentType[] = [
  "Purchase Requisition",
  "Quotation",
  "Purchase Order",
  "Goods Received Note",
  "Invoice",
  "Contract",
];

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25 MB

function isRecord(value: FormDataEntryValue | null): value is File {
  if (!value || typeof value !== "object") return false;
  return typeof (value as File).arrayBuffer === "function";
}

export async function POST(request: NextRequest) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json(
      { error: "Expected multipart/form-data body." },
      { status: 400 }
    );
  }

  // Accept single ("file") or batch ("file" x N, or "files" x N) uploads.
  // Frontend uploads one POST per file for per-file progress, but this also
  // supports many files in a single request.
  const files = [...form.getAll("file"), ...form.getAll("files")].filter(isRecord);
  if (files.length === 0) {
    return Response.json({ error: "Missing file field." }, { status: 400 });
  }

  const documentTypeRaw = String(form.get("documentType") ?? "");
  if (!DOCUMENT_TYPES.includes(documentTypeRaw as DocumentType)) {
    return Response.json(
      { error: `documentType must be one of: ${DOCUMENT_TYPES.join(", ")}` },
      { status: 400 }
    );
  }
  const documentType = documentTypeRaw as DocumentType;

  const missingConfig = [
    !process.env.DATABASE_URL ? "DATABASE_URL" : null,
    !process.env.BLOB_READ_WRITE_TOKEN ? "BLOB_READ_WRITE_TOKEN" : null,
  ].filter((key): key is string => key !== null);
  if (missingConfig.length > 0) {
    return Response.json(
      { error: `Document uploads are not configured. Add ${missingConfig.join(" and ")} to the deployment environment, then redeploy.` },
      { status: 503 }
    );
  }

  const poId = String(form.get("poId") ?? "").trim() || undefined;
  const supplier = String(form.get("supplier") ?? "").trim() || undefined;
  const title = String(form.get("title") ?? "").trim() || undefined;
  const department = String(form.get("department") ?? "").trim() || undefined;
  const auditId = String(form.get("audit") ?? "").trim() || undefined;

  // Fast path: single file keeps the exact legacy response shape { document }.
  if (files.length === 1) {
    const result = await ingestOne(files[0], { documentType, poId, supplier, title, department, auditId });
    if (!result.ok) {
      return Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json({ document: result.record }, { status: 202 });
  }

  // Batch path: ingest each file independently so one bad file
  // doesn't fail the whole batch. Returns 202 / 207 / 400.
  const documents: unknown[] = [];
  const errors: { fileName: string; error: string }[] = [];
  for (const file of files) {
    const result = await ingestOne(file, { documentType, poId, supplier, title, department, auditId });
    if (result.ok) {
      documents.push(result.record);
    } else {
      errors.push({ fileName: file.name || "document", error: result.error });
    }
  }

  if (documents.length === 0) {
    return Response.json(
      { error: `All ${files.length} files failed.`, errors, documents: [] },
      { status: 400 }
    );
  }
  return Response.json(
    {
      documents,
      errors,
      uploaded: documents.length,
      failed: errors.length,
      // Legacy shape for callers expecting a single document:
      document: documents[0],
    },
    { status: errors.length > 0 ? 207 : 202 }
  );
}

type IngestMeta = {
  documentType: DocumentType;
  poId?: string;
  supplier?: string;
  title?: string;
  department?: string;
  auditId?: string;
};

async function ingestOne(
  file: File,
  meta: IngestMeta
): Promise<
  | { ok: true; record: Awaited<ReturnType<typeof createDocumentRecord>> }
  | { ok: false; error: string; status: number }
> {
  const fileName = file.name || "document";
  if (!isPdfFile(fileName) && !isImageFile(fileName)) {
    return {
      ok: false,
      status: 400,
      error: `${fileName}: unsupported file type. Upload a PDF, PNG, JPEG, TIFF, BMP or WebP.`,
    };
  }

  if (file.size > MAX_FILE_SIZE) {
    return {
      ok: false,
      status: 413,
      error: `${fileName}: file is too large (max ${MAX_FILE_SIZE / 1024 / 1024} MB).`,
    };
  }

  let bytes: Buffer;
  try {
    const raw = await file.arrayBuffer();
    bytes = Buffer.from(raw);
  } catch {
    return { ok: false, status: 400, error: `${fileName}: could not read the uploaded file.` };
  }

  if (!validateFileSignature(fileName, bytes)) {
    return {
      ok: false,
      status: 400,
      error: `${fileName}: file contents do not match its extension. Upload refused.`,
    };
  }

  let record: Awaited<ReturnType<typeof createDocumentRecord>> | undefined;
  try {
    record = await createDocumentRecord({
      fileName,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      documentType: meta.documentType,
      poId: meta.poId,
      supplier: meta.supplier,
      title: meta.title,
      department: meta.department,
      auditId: meta.auditId,
    });

    const originalBlobUrl = await uploadOriginalDocument(
      record.id,
      fileName,
      bytes,
      file.type || "application/octet-stream"
    );
    const updatedRecord = await updateDocument(record.id, { originalBlobUrl });

    // Keep the serverless invocation alive until the Render dispatch has
    // completed, even though the upload response is returned immediately.
    after(() => enqueueDocument(updatedRecord.id));
    return { ok: true, record: updatedRecord };
  } catch (error) {
    console.error(`Document upload failed for ${fileName}:`, error);
    if (record) {
      await deleteDocument(record.id).catch((cleanupError) => {
        console.error(`Could not clean up failed document record ${record?.id}:`, cleanupError);
      });
    }
    return {
      ok: false,
      status: 500,
      error: `${fileName}: upload could not be saved. Check DATABASE_URL and BLOB_READ_WRITE_TOKEN in the deployment settings, then review the server logs.`,
    };
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const type = searchParams.get("type");
  const status = searchParams.get("status");
  const q = searchParams.get("q")?.toLowerCase();
  const scope = { department: searchParams.get("department"), audit: searchParams.get("audit") };

  // Each department + audit only sees its own evidence documents.
  let docs = (await listDocuments()).filter((d) => documentInScope(d, scope));

  if (type && type !== "All") {
    docs = docs.filter((d) => d.documentType === type);
  }
  if (status && status !== "All") {
    docs = docs.filter((d) => d.ocrStatus === status);
  }
  if (q) {
    docs = docs.filter(
      (d) =>
        d.fileName.toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q) ||
        (d.poId ?? "").toLowerCase().includes(q) ||
        (d.supplier ?? "").toLowerCase().includes(q)
    );
  }

  return Response.json({ documents: docs });
}