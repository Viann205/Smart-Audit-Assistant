import type { ExtractedField } from "@/lib/types";
import Button from "@/components/ui/Button";
import { CheckIcon, Edit3Icon } from "@/components/ui/icons";

interface FieldRowProps {
  field: ExtractedField;
  onVerify: (key: string, verified: boolean) => void;
  onCorrect: (key: string, value: string) => void;
}

export default function FieldRow({ field, onVerify, onCorrect }: FieldRowProps) {
  return (
    <tr className="hover:bg-zinc-50">
      <td className="px-4 py-3 font-medium text-zinc-900">{field.label}</td>
      <td className="px-4 py-3">
        {field.corrected ?? field.value}
        {field.corrected && (
          <span className="ml-1 text-[10px] font-normal text-zinc-400">(corrected)</span>
        )}
      </td>
      <td className="px-4 py-3 font-mono text-[10px] text-zinc-500">{field.source}</td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-zinc-600">{Math.round(field.confidence)}%</span>
          <div className="h-1.5 flex-1 rounded-full bg-zinc-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500"
              style={{ width: `${Math.round(field.confidence)}%` }}
            />
          </div>
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onVerify(field.key, !field.verified)}
            title={field.verified ? "Re-verify" : "Verify"}
          >
            <CheckIcon className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onCorrect(field.key, prompt("Correct value:", field.value) ?? field.value)}
            title="Edit"
          >
            <Edit3Icon className="h-3.5 w-3.5" />
          </Button>
        </div>
      </td>
    </tr>
  );
}
