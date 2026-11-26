import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import type { SupportingDocument } from "@/lib/types";

const statusVariant: Record<string, "success" | "danger" | "info" | "warning"> = {
  Available: "success",
  Missing: "danger",
  "Under Review": "info",
  Requested: "warning",
};

export default function EvidenceCard({ doc }: { doc: SupportingDocument }) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-semibold text-zinc-900">{doc.documentType}</p>
          <p className="mt-1 text-xs text-zinc-500">{doc.documentId}</p>
        </div>
        <Badge variant={statusVariant[doc.status] ?? "neutral"}>
          {doc.status}
        </Badge>
      </div>
      <div className="mt-3">
        {doc.status === "Available" ? (
          <button className="text-xs font-medium text-blue-600 hover:text-blue-700">
            View Document
          </button>
        ) : (
          <button className="text-xs font-medium text-zinc-600 hover:text-zinc-800">
            Request Evidence
          </button>
        )}
      </div>
    </Card>
  );
}