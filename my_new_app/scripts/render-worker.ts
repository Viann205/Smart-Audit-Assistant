import http from "node:http";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { rasterizePdf, isPdfFile } from "../lib/services/ocr/preprocess";
import { readPdfTextLayer } from "../lib/services/ocr/text-layer";
import { runOcrBatch } from "../lib/services/ocr/engine";
import { cleanOcrDocument } from "../lib/services/ocr/clean";
import { extractDocument } from "../lib/services/extract";

const port = Number(process.env.PORT || 10000);
const secret = process.env.RENDER_WORKER_SECRET;
const run = promisify(execFile);

interface WorkerRequest {
  id: string;
  fileName: string;
  documentType: string;
  poId?: string;
  supplier?: string;
  fileBase64: string;
  callbackUrl: string;
}

interface ScoreRequest {
  fileName: string;
  fileBase64: string;
  threshold?: string | number | null;
  history?: string | null;
  approved?: string | null;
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

async function scoreRequest(payload: ScoreRequest): Promise<{ status: number; body: unknown }> {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "audit-score-"));
  const safeName = path.basename(payload.fileName).replace(/[^a-zA-Z0-9._-]/g, "_") || "upload.csv";
  const source = path.join(workDir, safeName);
  try {
    await fs.writeFile(source, Buffer.from(payload.fileBase64, "base64"));
    const args = [path.join(process.cwd(), "model", "score_api.py"), source];
    if (payload.threshold !== undefined && payload.threshold !== null && String(payload.threshold).trim()) {
      args.push("--threshold", String(payload.threshold));
    }
    for (const field of ["history", "approved"] as const) {
      const value = payload[field];
      if (typeof value !== "string" || !value.trim()) continue;
      const contextPath = path.join(workDir, `${field}.json`);
      await fs.writeFile(contextPath, value);
      args.push(`--${field}`, contextPath);
    }

    const { stdout } = await run(process.env.PYTHON_EXECUTABLE || "python3", args, {
      timeout: 300000,
      maxBuffer: 200 * 1024 * 1024,
    });
    const jsonStart = stdout.indexOf("{");
    if (jsonStart < 0) throw new Error("Scoring script returned no JSON result.");
    return { status: 200, body: JSON.parse(stdout.slice(jsonStart)) };
  } catch (error) {
    const err = error as { code?: number | string; stdout?: string; stderr?: string; message?: string };
    try {
      const output = err.stdout ?? "";
      const jsonStart = output.indexOf("{");
      const result = JSON.parse(output.slice(jsonStart)) as { error?: string };
      if (typeof result.error === "string") {
        return { status: err.code === 2 ? 422 : 500, body: result };
      }
    } catch { /* use the process error below */ }
    return {
      status: 500,
      body: { error: err.stderr || err.message || "Procurement scoring failed." },
    };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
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
  const startedAt = Date.now();
  console.info(`[document-worker] Started ${payload.id} (${payload.fileName})`);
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
    console.info(`[document-worker] Completed ${payload.id} in ${Date.now() - startedAt}ms`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[document-worker] Failed ${payload.id}: ${message}`);
    await callback({
      id: payload.id,
      status: "failed",
      callbackUrl: payload.callbackUrl,
      error: message,
    }).catch((callbackError: unknown) => {
      console.error(`[document-worker] Failure callback failed for ${payload.id}:`, callbackError);
    });
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method !== "POST" || (req.url !== "/process" && req.url !== "/score")) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  if (secret) {
    const authorization = req.headers.authorization;
    if (authorization !== `Bearer ${secret}`) {
      console.warn(`[worker-http] Rejected unauthorized ${req.method} ${req.url}`);
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }
  }

  try {
    const payload = await readJson(req) as WorkerRequest | ScoreRequest;
    if (req.url === "/score") {
      const scorePayload = payload as ScoreRequest;
      if (!scorePayload.fileName || !scorePayload.fileBase64) {
        sendJson(res, 400, { error: "Missing scoring payload fields" });
        return;
      }
      const result = await scoreRequest(scorePayload);
      sendJson(res, result.status, result.body);
      return;
    }

    const workerPayload = payload as WorkerRequest;
    if (!workerPayload.id || !workerPayload.fileName || !workerPayload.fileBase64 || !workerPayload.callbackUrl) {
      sendJson(res, 400, { error: "Missing worker payload fields" });
      return;
    }
    console.info(`[worker-http] Accepted document job ${workerPayload.id}`);
    sendJson(res, 202, { accepted: true, id: workerPayload.id });
    void processRequest(workerPayload);
  } catch (error) {
    sendJson(res, 400, { error: error instanceof Error ? error.message : "Invalid JSON" });
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Render document worker listening on port ${port}`);
});
