"use client";

import { useState } from "react";
import { useSession } from "@/lib/session";
import {
  APPROVAL_FIELD_LABELS,
  approveValue,
  revokeValue,
  useApprovals,
  type ApprovalField,
} from "@/lib/approvals";

const FIELDS = Object.keys(APPROVAL_FIELD_LABELS) as ApprovalField[];

/**
 * Counterparties this department has approved since the procurement audit
 * model was trained (rule R10 treats them as known on the next upload).
 */
export default function ApprovedCounterparties() {
  const department = useSession()?.department ?? "";
  const approvals = useApprovals(department);
  const [open, setOpen] = useState(false);
  const [field, setField] = useState<ApprovalField>("Supplier");
  const [value, setValue] = useState("");
  const total = FIELDS.reduce((n, f) => n + (approvals[f]?.length ?? 0), 0);

  function add(e: { preventDefault(): void }) {
    e.preventDefault();
    if (!value.trim()) return;
    approveValue(department, field, value.trim());
    setValue("");
  }

  return (
    <div className="mb-4 rounded-lg border border-zinc-200 bg-white p-4">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Approved counterparties ({total})
        </span>
        <span className="text-xs font-medium text-blue-600">{open ? "Hide" : "Manage"}</span>
      </button>
      {open && (
        <div className="mt-3">
          <p className="text-xs text-zinc-500">
            Suppliers, departments, categories or methods {department} has approved since the procurement model was
            trained (e.g. a newly onboarded vendor). Rule R10 &quot;unknown counterparty&quot; stops flagging them from the
            next upload; re-upload a file to apply to it.
          </p>
          <form onSubmit={add} className="mt-3 flex flex-wrap items-end gap-2">
            <select
              value={field}
              onChange={(e) => setField(e.target.value as ApprovalField)}
              aria-label="Field"
              className="h-9 rounded-md border border-zinc-300 bg-white px-2 text-sm"
            >
              {FIELDS.map((f) => <option key={f} value={f}>{APPROVAL_FIELD_LABELS[f]}</option>)}
            </select>
            <input
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Exact value as it appears in the file, e.g. Zeta_Ltd"
              aria-label="Value to approve"
              className="h-9 min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-3 text-sm"
            />
            <button type="submit" disabled={!value.trim()} className="h-9 rounded-md bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
              Approve
            </button>
          </form>
          {total === 0 ? (
            <p className="mt-3 text-xs text-zinc-400">Nothing approved yet. You can also approve values from a flagged row on the Investigation page.</p>
          ) : (
            <ul className="mt-3 space-y-1 text-sm">
              {FIELDS.flatMap((f) => (approvals[f] ?? []).map((v) => (
                <li key={`${f}:${v}`} className="flex items-center gap-2">
                  <span className="w-36 text-xs text-zinc-500">{APPROVAL_FIELD_LABELS[f]}</span>
                  <span className="font-medium text-zinc-900">{v}</span>
                  <button type="button" onClick={() => revokeValue(department, f, v)} className="ml-auto text-xs font-medium text-red-600 hover:text-red-700">
                    Remove
                  </button>
                </li>
              )))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
