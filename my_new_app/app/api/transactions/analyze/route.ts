import { NextRequest, NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import { writeFile, unlink } from "fs/promises";
import path from "path";
import os from "os";
const run = promisify(execFile);
export async function POST(req: NextRequest) {
  const form = await req.formData();
  const file = form.get("file") as File | null;
  if (!file) return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
  const name = file.name || "upload";
  // Dynamic intake: any tabular dataset (CSV/TSV/PSV/Excel), not one template.
  if (!/\.(csv|tsv|psv|txt|xlsx|xls|xlsm|xlsb|ods)$/i.test(name)) {
    return NextResponse.json(
      { error: `Unsupported file "${name}". Upload any CSV/TSV/Excel table.` },
      { status: 400 }
    );
  }
  if (file.size > 50 * 1024 * 1024) {
    return NextResponse.json({ error: "File too large (max 50 MB)." }, { status: 413 });
  }
  const buf = Buffer.from(await file.arrayBuffer());
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmp = path.join(os.tmpdir(), `tx-${stamp}-${name.replace(/[^a-zA-Z0-9._-]/g, "_")}`);
  await writeFile(tmp, buf);
  const extras: string[] = [];
  try {
    const script = path.join(process.cwd(), "model", "score_api.py");
    const args = [script, tmp];
    const th = form.get("threshold");
    if (th) args.push("--threshold", String(th));
    // Department context for the procurement audit model (both optional JSON):
    // history  = the department's earlier orders, for split-purchase / duplicate rules
    // approved = counterparties the department approved, for the unknown-counterparty rule
    for (const field of ["history", "approved"] as const) {
      const value = form.get(field);
      if (typeof value !== "string" || !value.trim()) continue;
      const p = path.join(os.tmpdir(), `tx-${stamp}-${field}.json`);
      await writeFile(p, value);
      extras.push(p);
      args.push(`--${field}`, p);
    }
    const { stdout } = await run("python", args, { timeout: 300000, maxBuffer: 200 * 1024 * 1024 });
    const data = JSON.parse(stdout.slice(stdout.indexOf("{")));
    return NextResponse.json(data);
  } catch (e: unknown) {
    const err = e as { code?: number; stdout?: string; stderr?: string; message?: string };
    // The scorer reports user-facing errors as JSON on stdout; exit code 2 =
    // file rejected (not a procurement export the model can score).
    try {
      const body = JSON.parse((err.stdout ?? "").slice((err.stdout ?? "").indexOf("{")));
      if (typeof body.error === "string") {
        return NextResponse.json({ error: body.error }, { status: err.code === 2 ? 422 : 500 });
      }
    } catch { /* not JSON: fall through */ }
    const errorMessage = err.stderr || err.message || "Scoring failed due to unknown process error.";
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  } finally {
    for (const p of [tmp, ...extras]) unlink(p).catch(() => {});
  }
}
