import Card from "@/components/ui/Card";

interface RiskOverviewChartProps {
  low: number;
  medium: number;
  high: number;
}

export default function RiskOverviewChart({
  low,
  medium,
  high,
}: RiskOverviewChartProps) {
  const total = low + medium + high;
  const lowPct = total > 0 ? Math.round((low / total) * 100) : 0;
  const mediumPct = total > 0 ? Math.round((medium / total) * 100) : 0;
  const highPct = total > 0 ? Math.round((high / total) * 100) : 0;

  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-zinc-900">RISK OVERVIEW</h3>
      <p className="mt-1 text-xs text-zinc-500">
        Distribution of transactions by risk level
      </p>

      <div className="mt-6 space-y-4">
        {/* Horizontal stacked bar */}
        <div className="flex h-3 w-full overflow-hidden rounded-full">
          <div
            className="bg-emerald-500"
            style={{ width: `${lowPct}%` }}
            title={`Low: ${low}`}
          />
          <div
            className="bg-amber-500"
            style={{ width: `${mediumPct}%` }}
            title={`Medium: ${medium}`}
          />
          <div
            className="bg-red-500"
            style={{ width: `${highPct}%` }}
            title={`High: ${high}`}
          />
        </div>

        {/* Legend */}
        <div className="grid grid-cols-3 gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              <span className="text-xs font-medium text-zinc-600">Low</span>
            </div>
            <p className="mt-1 text-lg font-semibold text-zinc-900">{low}</p>
            <p className="text-xs text-zinc-500">{lowPct}%</p>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
              <span className="text-xs font-medium text-zinc-600">Medium</span>
            </div>
            <p className="mt-1 text-lg font-semibold text-zinc-900">{medium}</p>
            <p className="text-xs text-zinc-500">{mediumPct}%</p>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
              <span className="text-xs font-medium text-zinc-600">High</span>
            </div>
            <p className="mt-1 text-lg font-semibold text-zinc-900">{high}</p>
            <p className="text-xs text-zinc-500">{highPct}%</p>
          </div>
        </div>
      </div>
    </Card>
  );
}