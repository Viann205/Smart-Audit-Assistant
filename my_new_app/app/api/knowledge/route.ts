import { promises as fs } from "fs";
import type { NextRequest } from "next/server";
import {
  KNOWLEDGE_CATEGORIES,
  generateKnowledgeId,
  isSupportedKnowledgeFile,
  knowledgeChunksPath,
  knowledgeDir,
  knowledgeManifestPath,
  knowledgeOriginalPath,
  knowledgeTextPath,
  maxKnowledgeFileSize,
  setKnowledgeStatus,
  splitIntoChunks,
} from "@/lib/services/knowledge-store";
import { extractKnowledgeText } from "@/lib/services/knowledge-extract";
import { cleanKnowledgeText } from "@/lib/services/knowledge-clean";
import type { KnowledgeCategory, KnowledgeDocument } from "@/lib/types";

export const maxDuration = 60;

function isFile(value: FormDataEntryValue | null): value is File {
  if (!value || typeof value !== "object") return false;
  return typeof (value as File).arrayBuffer === "function";
}

export async function POST(request: NextRequest) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Expected multipart/form-data body." }, { status: 400 });
  }

  const file = form.get("file");
  if (!isFile(file)) return Response.json({ error: "Missing file field." }, { status: 400 });

  const categoryRaw = String(form.get("category") ?? "");
  if (!KNOWLEDGE_CATEGORIES.includes(categoryRaw as KnowledgeCategory)) {
    return Response.json(
      { error: `category must be one of: ${KNOWLEDGE_CATEGORIES.join(", ")}` },
      { status: 400 }
    );
  }
  const category = categoryRaw as KnowledgeCategory;
  const department = String(form.get("department") ?? "").trim() || undefined;

  const fileName = file.name || "document";
  if (!isSupportedKnowledgeFile(fileName)) {
    return Response.json({ error: "Unsupported file type. Upload a PDF or DOCX file." }, { status: 400 });
  }
  if (file.size > maxKnowledgeFileSize()) {
    return Response.json({ error: "File is too large (max 25 MB)." }, { status: 413 });
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(await file.arrayBuffer());
  } catch {
    return Response.json({ error: "Could not read the uploaded file." }, { status: 400 });
  }

  const id = generateKnowledgeId();
  const now = new Date().toISOString();
  const manifest: KnowledgeDocument = {
    id,
    fileName,
    mimeType: file.type || "application/octet-stream",
    size: file.size,
    category,
    department,
    uploadedAt: now,
    indexStatus: "queued",
    chunkCount: 0,
    charCount: 0,
  };

  await fs.mkdir(knowledgeDir(id), { recursive: true });
  await fs.writeFile(knowledgeOriginalPath(id, fileName), bytes);
  await fs.writeFile(knowledgeManifestPath(id), JSON.stringify(manifest, null, 2), "utf-8");

  // Index synchronously so statuses are honest before the response returns.
  await indexKnowledgeDocument(id, fileName, bytes);

  const updated = await import("@/lib/services/knowledge-store").then((m) => m.getKnowledgeDocument(id));
  return Response.json({ document: updated ?? manifest }, { status: 201 });
}

async function indexKnowledgeDocument(id: string, fileName: string, bytes: Buffer): Promise<void> {
  await setKnowledgeStatus(id, "processing", { error: undefined });
  try {
    // 1. Extract raw text from the selected uploaded document (PDF/DOCX bytes).
    const raw = await extractKnowledgeText(fileName, bytes);
    if (!raw || raw.trim().length < 20) {
      throw new Error(
        "No extractable text found. Scanned PDFs without embedded text are not supported yet — upload a text-based PDF or DOCX."
      );
    }
    // 2. Clean: normalize unicode, drop separators/page numbers/noise, dedupe.
    const { cleanText } = cleanKnowledgeText(raw);
    if (!cleanText || cleanText.length < 20) {
      throw new Error(
        "Text extraction produced only noise after cleaning. Upload a clearer text-based PDF or DOCX."
      );
    }
    // 3. Chunk + 4. index for retrieval.
    const chunks = splitIntoChunks(cleanText);
    await fs.writeFile(knowledgeTextPath(id), cleanText, "utf-8");
    await fs.writeFile(knowledgeChunksPath(id), JSON.stringify(chunks, null, 2), "utf-8");
    await setKnowledgeStatus(id, "indexed", {
      chunkCount: chunks.length,
      charCount: cleanText.length,
      indexedAt: new Date().toISOString(),
      error: undefined,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await setKnowledgeStatus(id, "failed", { error: message, chunkCount: 0 });
  }
}

export async function GET(request: NextRequest) {
  const { listKnowledgeDocuments, knowledgeVisibleTo } = await import("@/lib/services/knowledge-store");
  const department = request.nextUrl.searchParams.get("department");
  const documents = (await listKnowledgeDocuments()).filter((d) => knowledgeVisibleTo(d, department));
  return Response.json({ documents });
}
