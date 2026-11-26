"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/ui/PageHeader";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import {
  createAudit,
  ensureLegacyAudit,
  formatPeriod,
  updateAudit,
  useAllAudits,
  type Audit,
} from "@/lib/audit-store";
import { analysisAuditId, listDepartmentAnalyses, whenAnalysesReady } from "@/lib/analysis-store";
import { legacyAuditId, selectAudit, useSession } from "@/lib/session";

interface AuditForm {
  name: string;
  periodStart: string;
  periodEnd: string;
}

const EMPTY_FORM: AuditForm = { name: "", periodStart: "", periodEnd: "" };

function formError(f: AuditForm): string {
  if (!f.name.trim()) return "Give the audit a name.";
  if (!f.periodStart || !f.periodEnd) return "Choose the start and end of the period under audit.";
  if (f.periodEnd < f.periodStart) return "The period end must be on or after its start.";
  return "";
}

/** Choose, create or edit the audit (engagement) to work on in this department. */
export default function AuditsPage() {
  const router = useRouter();
  const session = useSession();
  const department = session?.department ?? "";
  const all = useAllAudits();
  const audits = useMemo(
    () => all.filter((a) => a.department === department).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [all, department]
  );
  const [fileCounts, setFileCounts] = useState<Map<string, number>>(() => new Map());
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<AuditForm>(EMPTY_FORM);
  const [editing, setEditing] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<AuditForm>(EMPTY_FORM);
  const [error, setError] = useState("");

  // Files per audit, and the "existing work" audit when pre-audit data exists.
  useEffect(() => {
    if (!department) return;
    let alive = true;
    const load = () => {
      if (!alive) return;
      const counts = new Map<string, number>();
      let legacy = false;
      for (const a of listDepartmentAnalyses(department)) {
        const id = analysisAuditId(a);
        counts.set(id, (counts.get(id) ?? 0) + 1);
        if (id === legacyAuditId(department)) legacy = true;
      }
      setFileCounts(counts);
      if (legacy) ensureLegacyAudit(department);
    };
    whenAnalysesReady().then(load);
    window.addEventListener("transactions:library", load);
    // Evidence documents uploaded before audits existed also count as existing work.
    fetch(`/api/documents?department=${encodeURIComponent(department)}&audit=${encodeURIComponent(legacyAuditId(department))}`, { headers: { Accept: "application/json" } })
      .then((r) => r.json())
      .then((b) => { if (alive && (b.documents ?? []).length > 0) ensureLegacyAudit(department); })
      .catch(() => {});
    return () => {
      alive = false;
      window.removeEventListener("transactions:library", load);
    };
  }, [department]);

  function open(id: string) {
    selectAudit(id);
    router.push("/dashboard");
  }

  function create(e: { preventDefault(): void }) {
    e.preventDefault();
    const err = formError(form);
    if (err) { setError(err); return; }
    const audit = createAudit(department, form.name, form.periodStart, form.periodEnd);
    setForm(EMPTY_FORM);
    setCreating(false);
    open(audit.id);
  }

  function startEdit(a: Audit) {
    setEditing(a.id);
    setEditForm({ name: a.name, periodStart: a.periodStart ?? "", periodEnd: a.periodEnd ?? "" });
    setError("");
  }

  function saveEdit(e: { preventDefault(): void }) {
    e.preventDefault();
    if (!editing) return;
    const err = formError(editForm);
    if (err) { setError(err); return; }
    updateAudit(editing, editForm);
    setEditing(null);
    setError("");
  }

  return (
    <div>
      <PageHeader
        title="AUDITS"
        subtitle={`Choose the ${department} audit to work on, or start a new one. Each audit keeps its own files, findings, reviews and evidence.`}
      />

      <div className="mb-4">
        {creating ? (
          <Card className="p-5">
            <h3 className="text-sm font-semibold text-zinc-900">NEW AUDIT</h3>
            <AuditFields form={form} onChange={setForm} idPrefix="new" />
            {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={create} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800">
                Create and open
              </button>
              <button type="button" onClick={() => { setCreating(false); setError(""); }} className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                Cancel
              </button>
            </div>
          </Card>
        ) : (
          <button
            type="button"
            onClick={() => { setCreating(true); setEditing(null); setError(""); }}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
          >
            + New audit
          </button>
        )}
      </div>

      {audits.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm text-zinc-500">No audits yet for {department}. Create one to start uploading transaction files.</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {audits.map((a) => {
            const isCurrent = session?.auditId === a.id;
            const files = fileCounts.get(a.id) ?? 0;
            return (
              <Card key={a.id} className="p-5">
                {editing === a.id ? (
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900">EDIT AUDIT</h3>
                    <AuditFields form={editForm} onChange={setEditForm} idPrefix={`edit-${a.id}`} />
                    {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
                    <div className="mt-4 flex gap-2">
                      <button type="button" onClick={saveEdit} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800">
                        Save
                      </button>
                      <button type="button" onClick={() => { setEditing(null); setError(""); }} className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-zinc-900">{a.name}</span>
                        {isCurrent && <Badge variant="success">CURRENT</Badge>}
                      </div>
                      <p className="mt-1 text-xs text-zinc-500">
                        {formatPeriod(a) || "No period set"} · {files} file{files === 1 ? "" : "s"} analysed
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs font-medium">
                      <button type="button" onClick={() => startEdit(a)} className="text-zinc-600 hover:text-zinc-900">
                        Edit
                      </button>
                      <button type="button" onClick={() => open(a.id)} className="rounded-md bg-zinc-900 px-4 py-2 text-white hover:bg-zinc-800">
                        {isCurrent ? "Continue" : "Open"}
                      </button>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AuditFields({ form, onChange, idPrefix }: { form: AuditForm; onChange: (f: AuditForm) => void; idPrefix: string }) {
  const input = "h-9 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none";
  return (
    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div className="sm:col-span-3">
        <label htmlFor={`${idPrefix}-name`} className="mb-1 block text-xs font-medium text-zinc-500">Audit name</label>
        <input id={`${idPrefix}-name`} type="text" value={form.name} onChange={(e) => onChange({ ...form, name: e.target.value })} placeholder="e.g. Q1 2026 payments review" className={input} />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-start`} className="mb-1 block text-xs font-medium text-zinc-500">Period start</label>
        <input id={`${idPrefix}-start`} type="date" value={form.periodStart} onChange={(e) => onChange({ ...form, periodStart: e.target.value })} className={input} />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-end`} className="mb-1 block text-xs font-medium text-zinc-500">Period end</label>
        <input id={`${idPrefix}-end`} type="date" value={form.periodEnd} onChange={(e) => onChange({ ...form, periodEnd: e.target.value })} className={input} />
      </div>
    </div>
  );
}
