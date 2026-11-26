import type { ReactNode } from "react";
import Card from "./Card";

interface StatCardProps {
  label: string;
  value: string;
  icon?: ReactNode;
  accent?: "default" | "danger" | "warning" | "success";
  sublabel?: string;
}

const accentClasses: Record<NonNullable<StatCardProps["accent"]>, string> = {
  default: "text-zinc-900",
  danger: "text-red-600",
  warning: "text-amber-600",
  success: "text-emerald-600",
};

export default function StatCard({
  label,
  value,
  icon,
  accent = "default",
  sublabel,
}: StatCardProps) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
            {label}
          </p>
          <p className={`mt-2 text-2xl font-semibold ${accentClasses[accent]}`}>
            {value}
          </p>
          {sublabel && (
            <p className="mt-1 text-xs text-zinc-500">{sublabel}</p>
          )}
        </div>
        {icon && <div className="text-zinc-400">{icon}</div>}
      </div>
    </Card>
  );
}