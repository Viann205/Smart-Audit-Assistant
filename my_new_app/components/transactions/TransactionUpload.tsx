"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  saveAnalysis,
  listAnalyses,
  deleteAnalysis,
  setActiveAnalysis,
  getActiveId,
  listDepartmentAnalyses,
  whenAnalysesReady,
  type StoredAnalysis,
} from "@/lib/analysis-store";
import { getAudit } from "@/lib/audit-store";
import { checkPeriod, orderHistory } from "@/lib/analysis-derive";
import { currentAuditId, currentDepartment } from "@/lib/session";
import { getApprovals } from "@/lib/approvals";

type QueueState = "queued" | "scoring" | "done" | "error";

/** Columns of the dataset the procurement audit model was trained on (see model/score_api.py). */
const TRAINING_COLUMNS = [
  "PO_ID", "PR_ID", "Department", "Supplier", "Order_Date", "Delivery_Date", "Item_Category",
  "Order_Status", "Quantity", "Unit_Price", "Negotiated_Price", "Procurement_Method", "Defective_Units", "Compliance",
];
/** What to do when a file's name already exists in this audit. */
type NameChoice = "keep" | "replace";

const fileKey = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

/** "data.csv" -> "data (2).csv", skipping names already taken. */
function uniqueName(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export default function TransactionUpload({ onDone }: { onDone?: (d: unknown) => void }) {
  const [queue, setQueue] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ name: string; state: QueueState; detail?: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [msg, setMsg] = useState("");
  const [files, setFiles] = useState<StoredAnalysis[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, NameChoice>>({});
  const existingNames = new Set(files.map((f) => f.fileName ?? ""));

  const reload = useCallback(() => {
    const lib = listAnalyses();
    setFiles(lib);
    setActiveId(getActiveId() ?? lib[0]?.id ?? null);
  }, []);

  useEffect(() => {
    let alive = true;
    const h = () => reload();
    window.addEventListener("transactions:library", h);
    window.addEventListener("transactions:scored", h);
    // Initial load once stored analyses are in memory (async, not in the effect body).
    whenAnalysesReady().then(() => { if (alive) reload(); });
    return () => {
      alive = false;
      window.removeEventListener("transactions:library", h);
      window.removeEventListener("transactions:scored", h);
    };
  }, [reload]);

  function pick(list: File[]) {
    if (list.length === 0) return;
    setQueue((prev) => {
      const seen = new Set(prev.map(fileKey));
      const next = [...prev];
      for (const f of list) {
        const key = fileKey(f);
        if (!seen.has(key)) {
          seen.add(key);
          next.push(f);
        }
      }
      return next;
    });
  }

  async function scoreAll() {
    if (queue.length === 0 || busy) return;
    setBusy(true);
    setMsg("Scoring with anomaly model...");
    setProgress({ done: 0, total: queue.length });
    setStatus(queue.map((f) => ({ name: f.name, state: "queued" as QueueState })));
    const okNames: string[] = [];
    const failed: string[] = [];
    const warnLines: string[] = [];
    let lastPayload: unknown = null;
    const audit = getAudit(currentAuditId());
    const taken = new Set(listAnalyses().map((a) => a.fileName ?? ""));
    for (let i = 0; i < queue.length; i++) {
      const f = queue[i];
      setStatus((prev) => prev.map((s, idx) => (idx === i ? { ...s, state: "scoring" as QueueState } : s)));
      try {
        const fd = new FormData();
        fd.append("file", f);
        // Department context for the procurement audit model: earlier orders
        // (split purchases / duplicates across uploads) + approved counterparties.
        const history = orderHistory(listDepartmentAnalyses(currentDepartment()));
        if (history.length) fd.append("history", JSON.stringify(history));
        fd.append("approved", JSON.stringify(getApprovals(currentDepartment())));
        const r = await fetch("/api/transactions/analyze", { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Analysis failed");
        // Same name in this audit: keep both (default) unless the auditor chose to replace.
        const name = taken.has(f.name) && choices[fileKey(f)] !== "replace" ? uniqueName(f.name, taken) : f.name;
        taken.add(name);
        const payload = { ...d, id: name, fileName: name, analyzedAt: new Date().toISOString() };
        const period = checkPeriod(payload, audit?.periodStart, audit?.periodEnd);
        if (period) payload.periodCheck = period;
        saveAnalysis(payload);
        lastPayload = payload;
        okNames.push(name);
        if (period?.outside) {
          warnLines.push(`${name}: ${period.outside} of ${period.checked} rows have ${period.column} outside the audit period`);
        }
        if (Array.isArray(d.warnings)) {
          for (const w of d.warnings) warnLines.push(`${name}: ${String(w)}`);
        }
        const detail = `${d.count} rows, ${d.anomalies} anomalies`;
        setStatus((prev) =>
          prev.map((s, idx) => (idx === i ? { ...s, state: "done" as QueueState, detail } : s))
        );
      } catch (e) {
        const detail = e instanceof Error ? e.message : "Failed";
        failed.push(`${f.name}: ${detail}`);
        setStatus((prev) =>
          prev.map((s, idx) => (idx === i ? { ...s, state: "error" as QueueState, detail } : s))
        );
      } finally {
        setProgress({ done: i + 1, total: queue.length });
      }
    }
    if (okNames.length > 0) {
      const base =
        failed.length === 0
          ? `Done: scored ${okNames.length} file${okNames.length === 1 ? "" : "s"}.`
          : `Scored ${okNames.length} of ${queue.length}; ${failed.length} failed.`;
      setMsg(warnLines.length > 0 ? `${base} Notes: ${warnLines.slice(0, 3).join(" · ")}` : base);
      setQueue([]);
      setChoices({});
      if (lastPayload) onDone?.(lastPayload);
    } else {
      setMsg(failed.length > 0 ? `All failed: ${failed.slice(0, 2).join(" · ")}` : "Failed");
    }
    reload();
    setBusy(false);
  }

  function removeFile(id: string, fileName: string) {
    if (!window.confirm(`Delete "${fileName}" and its analysis?`)) return;
    deleteAnalysis(id);
    reload();
  }

  function activate(id: string) {
    setActiveAnalysis(id);
    reload();
  }

  return (
    <div className="mb-4 rounded-lg border border-zinc-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          className={`rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 ${busy ? "pointer-events-none" : ""}`}
        >
          {queue.length > 0 ? `Choose more… (${queue.length})` : "Choose files…"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.xlsx,.xls"
          multiple
          className="hidden"
          disabled={busy}
          onChange={(e) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            pick(files);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={scoreAll}
          disabled={busy || queue.length === 0}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
        >
          {busy && progress ? `Uploading ${progress.done}/${progress.total}...` : busy ? "Uploading..." : queue.length > 0 ? `Upload ${queue.length} file${queue.length === 1 ? "" : "s"}` : "Upload"}
        </button>
        {queue.length === 0 && !busy && (
          <span className="text-xs text-zinc-500">No files chosen — procurement transaction export (CSV/Excel).</span>
        )}
      </div>
      <p className="mt-2 text-xs text-zinc-500">
        Files are scored by the procurement audit model and must have at least 85% of its training columns, including all
        the ones it scores on: <span className="text-zinc-700">{TRAINING_COLUMNS.join(", ")}</span>. Common alternative names
        are accepted (e.g. Vendor, Qty).
      </p>

      {queue.length > 0 && (
        <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-xs">
          {queue.map((f, i) => (
            <li key={fileKey(f)} className="flex flex-wrap items-center gap-2 text-zinc-600">
              <span className="max-w-64 truncate font-medium text-zinc-800">{f.name}</span>
              <span className="text-zinc-400">{(f.size / 1024).toFixed(0)} KB</span>
              {existingNames.has(f.name) && !busy && (
                <label className="flex items-center gap-1 text-amber-700">
                  Already in this audit:
                  <select
                    value={choices[fileKey(f)] ?? "keep"}
                    onChange={(e) => setChoices((c) => ({ ...c, [fileKey(f)]: e.target.value as NameChoice }))}
                    className="rounded border border-amber-300 bg-white px-1 py-0.5 text-xs text-zinc-800"
                  >
                    <option value="keep">Keep both</option>
                    <option value="replace">Replace existing (its reviews are removed)</option>
                  </select>
                </label>
              )}
              {!busy && (
                <button
                  type="button"
                  onClick={() => setQueue((prev) => prev.filter((_, idx) => idx !== i))}
                  className="text-red-500 hover:text-red-700"
                >
                  remove
                </button>
              )}
              {status[i]?.state === "scoring" && <span className="text-blue-600">…scoring</span>}
              {status[i]?.state === "done" && <span className="text-green-600">ok {status[i].detail}</span>}
              {status[i]?.state === "error" && (
                <span className="text-red-600" title={status[i].detail}>fail</span>
              )}
            </li>
          ))}
        </ul>
      )}

      {busy && progress && progress.total > 1 && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
          <div
            className="h-full rounded-full bg-zinc-900 transition-all"
            style={{ width: `${(progress.done / progress.total) * 100}%` }}
          />
        </div>
      )}

      {msg && <p className="mt-2 text-sm text-zinc-600">{msg}</p>}

      <div className="mt-4 border-t border-zinc-100 pt-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Available files ({files.length})
          </h3>
          {activeId && files.length > 0 && (
            <span className="text-xs text-zinc-500">
              Active: <span className="font-medium text-zinc-800">{files.find((f) => f.id === activeId)?.fileName ?? activeId}</span>
            </span>
          )}
        </div>
        {files.length === 0 ? (
          <p className="text-xs text-zinc-400">No transaction files yet — upload CSV/Excel above to begin.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {files.map((f) => {
              const isActive = f.id === activeId;
              return (
                <li key={f.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <span className={`max-w-64 truncate font-medium ${isActive ? "text-zinc-900" : "text-zinc-700"}`}>
                    {f.fileName ?? f.id}
                  </span>
                  {isActive && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                      ACTIVE
                    </span>
                  )}
                  <span className="text-xs text-zinc-400">
                    {f.count} rows · {f.anomalies} anomalies
                    {f.analyzedAt ? ` · ${new Date(f.analyzedAt).toLocaleString()}` : ""}
                  </span>
                  <span className="ml-auto flex items-center gap-2">
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => activate(f.id)}
                        className="text-xs font-medium text-blue-600 hover:text-blue-700"
                      >
                        View
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeFile(f.id, f.fileName ?? f.id)}
                      className="text-xs font-medium text-red-600 hover:text-red-700"
                    >
                      Delete
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
