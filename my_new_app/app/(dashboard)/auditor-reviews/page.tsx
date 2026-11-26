"use client";

import { Suspense } from "react";
import PageHeader from "@/components/ui/PageHeader";
import ReviewWorkspace from "@/components/review/ReviewWorkspace";

export default function AuditorReviewsPage() {
  return (
    <div>
      <PageHeader
        title="AUDITOR REVIEWS"
        subtitle="Human-in-the-loop review of AI-generated findings."
      />
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <ReviewWorkspace />
      </Suspense>
    </div>
  );
}
