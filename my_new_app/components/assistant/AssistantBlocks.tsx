"use client";

import { useState } from "react";
import Link from "next/link";
import type { AssistantBlock } from "@/lib/assistant-types";
import { Heatmap, LineChart, StackedBars } from "./AssistantCharts";

const TONE: Record<string, string> = {
  danger: "text-red-600",
  warning: "text-amber-600",
  success: "text-emerald-700",
  default: "text-zinc-900",
};

const LEVEL_STYLE: Record<string, string> = {
  HIGH: "bg-red-50 text-red-700 ring-red-200",
  MEDIUM: "bg-amber-50 text-amber-700 ring-amber-200",
  LOW: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

const PREVIEW_ROWS = 10;

function StatsBlock({ block }: { block: Extract<AssistantBlock, { type: "stats" }> }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {block.items.map((s) => (
        <div key={s.label} className="rounded-lg border border-zinc-200 bg-white px-3 py-2">
          <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">{s.label}</p>
          <p className={`mt-0.5 text-lg font-semibold ${TONE[s.tone ?? "default"]}`}>{s.value}</p>
        </div>
      ))}
    </div>
  );
}

function Cell({ column, value, linkKey }: { column: string; value: string | number; linkKey?: string }) {
  const text = String(value);
  if (column === "level" && LEVEL_STYLE[text]) {
    return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${LEVEL_STYLE[text]}`}>{text}</span>;
  }
  if (column === linkKey && text && text !== "—") {
    return (
      <Link href={`/investigation/${encodeURIComponent(text)}`} className="whitespace-nowrap font-medium text-blue-600 hover:text-blue-700 hover:underline">
        {text}
      </Link>
    );
  }
  return <>{text}</>;
}

function TableBlock({ block }: { block: Extract<AssistantBlock, { type: "table" }> }) {
  const [expanded, setExpanded] = useState(false);
  const rows = expanded ? block.rows : block.rows.slice(0, PREVIEW_ROWS);
  const hiddenHere = block.rows.length - rows.length;
  return (
    <div className="rounded-lg border border-zinc-200 bg-white">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-100 px-3 py-2">
        <p className="text-xs font-semibold text-zinc-800">{block.title}</p>
        <p className="text-[11px] text-zinc-500">
          {block.total > block.rows.length
            ? `Showing ${rows.length} of ${block.total.toLocaleString()} — ask a narrower question to see others`
            : `${block.total.toLocaleString()} row${block.total === 1 ? "" : "s"}`}
        </p>
      </div>
      <div className={`overflow-x-auto ${expanded ? "max-h-[28rem] overflow-y-auto" : ""}`}>
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-zinc-50">
            <tr className="text-left">
              {block.columns.map((c) => (
                <th key={c.key} className={`whitespace-nowrap px-3 py-2 font-semibold uppercase tracking-wide text-zinc-500 ${c.align === "right" ? "text-right" : ""}`}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.map((r, i) => (
              <tr key={i} className="hover:bg-zinc-50">
                {block.columns.map((c) => (
                  <td key={c.key} className={`px-3 py-1.5 text-zinc-700 ${c.align === "right" ? "whitespace-nowrap text-right tabular-nums" : ""}`}>
                    <Cell column={c.key} value={r[c.key] ?? "—"} linkKey={block.linkKey} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(hiddenHere > 0 || expanded) && block.rows.length > PREVIEW_ROWS && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="w-full border-t border-zinc-100 py-1.5 text-xs font-medium text-blue-600 hover:bg-zinc-50"
        >
          {expanded ? "Show fewer" : `Show ${hiddenHere} more`}
        </button>
      )}
    </div>
  );
}

function BarsBlock({ block }: { block: Extract<AssistantBlock, { type: "bars" }> }) {
  const max = Math.max(1, ...block.items.map((i) => i.value));
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-3">
      <p className="mb-2 text-xs font-semibold text-zinc-800">{block.title}</p>
      <ul className="space-y-1.5">
        {block.items.map((i) => (
          <li key={i.label} className="grid grid-cols-[minmax(6rem,12rem)_1fr_auto] items-center gap-3 rounded text-xs hover:bg-zinc-50" title={`${i.label}: ${i.display}${i.sub ? ` — ${i.sub}` : ""}`}>
            <span className="truncate text-zinc-700">{i.label}</span>
            <div className="h-3 border-l border-[#c3c2b7]">
              {/* One series: categorical slot 1; 4px rounded data end, square at the baseline. */}
              <div className="h-full rounded-r-[4px] bg-[#2a78d6]" style={{ width: `${(i.value / max) * 100}%` }} />
            </div>
            <span className="whitespace-nowrap text-right tabular-nums">
              <span className="font-semibold text-zinc-900">{i.display}</span>
              {i.sub && <span className="ml-2 hidden text-zinc-400 md:inline">{i.sub}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PassagesBlock({ block }: { block: Extract<AssistantBlock, { type: "passages" }> }) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-zinc-800">{block.title}</p>
      {block.items.map((p, i) => (
        <blockquote key={i} className="rounded-lg border-l-4 border-blue-300 bg-blue-50/50 px-3 py-2">
          <p className="text-[11px] font-medium text-blue-700">{p.source}</p>
          <p className="mt-1 text-sm leading-relaxed text-zinc-700">{p.text}</p>
        </blockquote>
      ))}
    </div>
  );
}

function ListBlock({ block }: { block: Extract<AssistantBlock, { type: "list" }> }) {
  // Numbered steps ("1. ...") render as an ordered list instead of bullets.
  const numbered = block.items.length > 0 && block.items.every((t) => /^\d+\.\s/.test(t));
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-3">
      <p className="mb-1.5 text-xs font-semibold text-zinc-800">{block.title}</p>
      <ul className="space-y-1.5">
        {block.items.map((t, i) => {
          const m = numbered ? t.match(/^(\d+)\.\s(.*)$/) : null;
          return (
            <li key={i} className="flex items-start gap-2 text-sm text-zinc-700">
              {m ? (
                <span className="mt-px inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[11px] font-semibold text-white">{m[1]}</span>
              ) : (
                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-zinc-400" />
              )}
              <span>{m ? m[2] : t}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function AssistantBlocks({ blocks }: { blocks: AssistantBlock[] }) {
  return (
    <div className="space-y-3">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "stats": return <StatsBlock key={i} block={b} />;
          case "table": return <TableBlock key={i} block={b} />;
          case "bars": return <BarsBlock key={i} block={b} />;
          case "passages": return <PassagesBlock key={i} block={b} />;
          case "list": return <ListBlock key={i} block={b} />;
          case "line": return <LineChart key={i} block={b} />;
          case "stacked": return <StackedBars key={i} block={b} />;
          case "heatmap": return <Heatmap key={i} block={b} />;
        }
      })}
    </div>
  );
}
