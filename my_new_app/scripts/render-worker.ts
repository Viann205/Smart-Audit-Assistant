import http from "node:http";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getPdfPageCount, rasterizePdf, isPdfFile } from "../lib/services/ocr/preprocess";
import { readPdfTextLayer } from "../lib/services/ocr/text-layer";
import { runOcrBatch } from "../lib/services/ocr/engine";
import { cleanOcrDocument } from "../lib/services/ocr/clean";
import { extractDocument } from "../lib/services/extract";

const port = Number(process.env.PORT || 10000);
const secret = process.env.RENDER_WORKER_SECRET;

interface WorkerRequest {
  id: string;
  fileName: string;
  documentType: string;
  poId?: string;
  supplier?: string;
  fileBase64: string;
  callbackUrl: string;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function callback(payload: Record<string, unknown>) {
  const callbackPayload = payload as unknown as WorkerRequest;
  const response = await fetch(callbackPayload.callbackUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(secret ? { authorization: `Bearer ${secret}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`Callback failed: ${response.status}`);
}

async function processRequest(payload: WorkerRequest) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "audit-worker-"));
  const source = path.join(workDir, payload.fileName);
  try {
    await fs.writeFile(source, Buffer.from(payload.fileBase64, "base64"));
    await callback({ id: payload.id, status: "processing", callbackUrl: payload.callbackUrl });

    const textLayer = isPdfFile(payload.fileName) ? await readPdfTextLayer(source) : null;
    let ocr;
    if (textLayer) {
      ocr = textLayer;
    } else {
      const pages = isPdfFile(payload.fileName)
        ? await rasterizePdf(source, path.join(workDir, "ocr"))
        : [source];
      ocr = await runOcrBatch(pages);
    }

    const clean = cleanOcrDocument(ocr);
    const extraction = extractDocument({
      ocr,
      clean,
      documentType: payload.documentType as never,
      poIdOverride: payload.poId,
      supplierOverride: payload.supplier,
      engine: textLayer ? "PDF text layer (pdftotext)" : undefined,
    });

    await callback({
      id: payload.id,
      status: "completed",
      callbackUrl: payload.callbackUrl,
      extraction,
    });
  } catch (error) {
    await callback({
      id: payload.id,
      status: "failed",
      callbackUrl: payload.callbackUrl,
      error: error instanceof Error ? error.message : String(error),
    }).catch(() => undefined);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method !== "POST" || req.url !== "/process") {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  if (secret) {
    const authorization = req.headers.authorization;
    if (authorization !== `Bearer ${secret}`) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }
  }

  try {
    const payload = await readJson(req) as WorkerRequest;
    if (!payload.id || !payload.fileName || !payload.fileBase64 || !payload.callbackUrl) {
      sendJson(res, 400, { error: "Missing worker payload fields" });
      return;
    }
    sendJson(res, 202, { accepted: true, id: payload.id });
    void processRequest(payload);
  } catch (error) {
    sendJson(res, 400, { error: error instanceof Error ? error.message : "Invalid JSON" });
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Render document worker listening on port ${port}`);
});
