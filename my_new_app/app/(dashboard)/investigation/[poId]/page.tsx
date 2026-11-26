import Link from "next/link";
import { BackIcon } from "@/components/ui/icons";
import InvestigationView from "@/components/investigation/InvestigationView";

export default async function InvestigationPage({
  params,
}: {
  params: Promise<{ poId: string }>;
}) {
  const { poId: raw } = await params;
  // Row ids from arbitrary datasets may contain spaces etc.; tolerate both encoded and decoded params.
  let poId = raw;
  try { poId = decodeURIComponent(raw); } catch { /* already decoded */ }

  return (
    <div>
      {/* Back link */}
      <Link
        href="/transactions"
        className="mb-4 inline-flex items-center gap-2 text-sm text-zinc-500 hover:text-zinc-800"
      >
        <BackIcon className="h-4 w-4" />
        Back
      </Link>

      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          INVESTIGATION
        </h1>
        <p className="mt-1 font-mono text-lg font-semibold text-zinc-900">{poId}</p>
      </div>

      <InvestigationView poId={poId} />
    </div>
  );
}
