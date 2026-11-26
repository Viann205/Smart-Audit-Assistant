"use client";
import { Suspense } from "react";
import PageHeader from "@/components/ui/PageHeader";
import EvidenceMatchPanel from "@/components/evidence/EvidenceMatchPanel";
import ThreeWayMatch from "@/components/evidence/ThreeWayMatch";
export default function EvidenceMatchingPage() {
  return (
    <div>
      <PageHeader title="EVIDENCE MATCHING" subtitle="Automatic three-way match of purchase orders, goods received notes and invoices, plus a manual field-by-field cross-check." />
      <section id="manual">
        <h2 className="mb-1 text-sm font-semibold text-zinc-900">MANUAL CROSS-CHECK</h2>
        <p className="mb-4 text-sm text-zinc-500">Left: transaction row from your CSV/Excel. Right: supporting document. Bottom: field-by-field comparison.</p>
        <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
          <EvidenceMatchPanel />
        </Suspense>
      </section>
      <section className="mt-10">
        <ThreeWayMatch />
      </section>
    </div>
  );
}
