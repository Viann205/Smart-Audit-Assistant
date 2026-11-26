"use client";

import { useEffect, useRef, useState } from "react";
import type { AssistantBlock } from "@/lib/assistant-types";

/*
 * Charts for the audit assistant, drawn as plain SVG/HTML (no chart library).
 * Palette = the dataviz skill's reference instance, light mode (the app has no
 * dark theme): one series in categorical slot 1, a single-hue blue ramp for
 * magnitude, status colours for risk levels with text labels + a table under
 * every chart (amber and the neutral grey are below 3:1 on the surface).
 */
const C = {
  series: "#2a78d6",
  surface: "#ffffff",
  ink: "#0b0b0b",
  ink2: "#52514e",
  muted: "#898781",
  grid: "#e1e0d9",
  axis: "#c3c2b7",
  tone: { critical: "#d03b3b", warning: "#fab219", neutral: "#c3c2b7" } as const,
};
/** Sequential blue ramp, light -> dark (steps 100..700). */
const RAMP = ["#cde2fb", "#b7d3f6", "#9ec5f4", "#86b6ef", "#6da7ec", "#5598e7", "#3987e5", "#2a78d6", "#256abf", "#1c5cab", "#184f95", "#104281", "#0d366b"];
const ZERO_CELL = "#f3f2ef";

const compact = (n: number) =>
  Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(Math.round(n));
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

/** A "nice" axis maximum and 4 tick steps. */
function niceScale(max: number): { top: number; ticks: number[] } {
  if (max <= 0) return { top: 1, ticks: [0, 1] };
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const top = step * Math.ceil(max / step);
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

interface Tip { x: number; y: number; value: string; label: string }

function Tooltip({ tip }: { tip: Tip | null }) {
  if (!tip) return null;
  return (
    <div
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs shadow-md"
      style={{ left: tip.x, top: tip.y - 8 }}
    >
      <p className="font-semibold tabular-nums text-zinc-900">{tip.value}</p>
      <p className="text-zinc-500">{tip.label}</p>
    </div>
  );
}

function Frame({ title, children, legend }: { title: string; children: React.ReactNode; legend?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs font-semibold text-zinc-800">{title}</p>
        {legend}
      </div>
      {children}
    </div>
  );
}

// --------------------------------------------------------------------------- line

export function LineChart({ block }: { block: Extract<AssistantBlock, { type: "line" }> }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pts = block.points;
  const H = 240, M = { top: 18, right: 56, bottom: 28, left: 44 };
  const innerW = Math.max(10, width - M.left - M.right);
  const innerH = H - M.top - M.bottom;
  const { top, ticks } = niceScale(Math.max(0, ...pts.map((p) => p.value)));
  const x = (i: number) => M.left + (pts.length <= 1 ? innerW / 2 : (i / (pts.length - 1)) * innerW);
  const y = (v: number) => M.top + innerH - (v / top) * innerH;
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const area = pts.length ? `${line}L${x(pts.length - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z` : "";
  const every = Math.max(1, Math.ceil(pts.length / Math.max(2, Math.floor(innerW / 70))));
  const maxIdx = pts.reduce((best, p, i) => (p.value > pts[best].value ? i : best), 0);
  const last = pts.length - 1;

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - box.left) / box.width;
    setHover(Math.max(0, Math.min(last, Math.round(rel * last))));
  }
  const tip: Tip | null = hover === null ? null : { x: x(hover), y: y(pts[hover].value), value: full(pts[hover].value), label: `${block.series} · ${pts[hover].x}` };

  return (
    <Frame title={block.title}>
      <div ref={ref} className="relative">
        {width > 0 && pts.length > 0 && (
          <svg width={width} height={H} role="img" aria-label={`${block.title}: line chart of ${pts.length} points`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={M.left} x2={M.left + innerW} y1={y(t)} y2={y(t)} stroke={t === 0 ? C.axis : C.grid} strokeWidth={1} />
                <text x={M.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={C.muted} className="tabular-nums">{compact(t)}</text>
              </g>
            ))}
            {pts.map((p, i) => (i % every === 0 || i === last) && (
              <text key={p.x} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill={C.muted}>{p.x}</text>
            ))}
            <path d={area} fill={C.series} opacity={0.1} />
            <path d={line} fill="none" stroke={C.series} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {/* Selective labels: the peak and the latest point. */}
            {[maxIdx, last].filter((v, i, a) => a.indexOf(v) === i).map((i) => (
              <g key={i}>
                <circle cx={x(i)} cy={y(pts[i].value)} r={4} fill={C.series} stroke={C.surface} strokeWidth={2} />
                <text x={i === last ? x(i) + 8 : x(i)} y={i === last ? y(pts[i].value) : y(pts[i].value) - 10} dy={i === last ? "0.32em" : 0}
                  textAnchor={i === last ? "start" : "middle"} fontSize={11} fontWeight={600} fill={C.ink}>
                  {compact(pts[i].value)}{i === maxIdx && i !== last ? " peak" : ""}
                </text>
              </g>
            ))}
            {hover !== null && (
              <g pointerEvents="none">
                <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + innerH} stroke={C.axis} strokeWidth={1} />
                <circle cx={x(hover)} cy={y(pts[hover].value)} r={4} fill={C.series} stroke={C.surface} strokeWidth={2} />
              </g>
            )}
            <rect x={M.left} y={M.top} width={innerW} height={innerH} fill="transparent"
              onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        )}
        <Tooltip tip={tip} />
      </div>
    </Frame>
  );
}

// --------------------------------------------------------------------------- stacked

export function StackedBars({ block }: { block: Extract<AssistantBlock, { type: "stacked" }> }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const single = block.rows.length === 1;

  function show(e: React.PointerEvent<HTMLElement>, value: number, total: number, label: string) {
    const box = wrap.current!.getBoundingClientRect();
    const seg = e.currentTarget.getBoundingClientRect();
    setTip({ x: seg.left - box.left + seg.width / 2, y: seg.top - box.top, value: `${full(value)} (${total ? ((value / total) * 100).toFixed(1) : 0}%)`, label });
  }

  const legend = (
    <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-600">
      {block.segments.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: C.tone[s.tone] }} />
          {s.label}
        </span>
      ))}
    </div>
  );

  return (
    <Frame title={block.title} legend={legend}>
      <div ref={wrap} className="relative">
        <ul className="space-y-2">
          {block.rows.map((r) => {
            const total = r.values.reduce((a, v) => a + v, 0);
            const nonZero = r.values.map((v, i) => ({ v, i })).filter((s) => s.v > 0);
            return (
              <li key={r.label} className={single ? "" : "grid grid-cols-[minmax(6rem,11rem)_1fr_auto] items-center gap-3"}>
                {!single && <span className="truncate text-xs text-zinc-700" title={r.label}>{r.label}</span>}
                <div className="flex h-3.5 gap-[2px]" role="img" aria-label={`${r.label}: ${block.segments.map((s, i) => `${s.label} ${r.values[i]}`).join(", ")}`}>
                  {nonZero.map(({ v, i }, j) => (
                    <div
                      key={block.segments[i].key}
                      className={`h-full transition-opacity hover:opacity-80 ${j === nonZero.length - 1 ? "rounded-r" : ""}`}
                      style={{ width: `${(v / total) * 100}%`, background: C.tone[block.segments[i].tone] }}
                      onPointerEnter={(e) => show(e, v, total, `${block.segments[i].label} · ${r.label}`)}
                      onPointerLeave={() => setTip(null)}
                    />
                  ))}
                </div>
                {!single && (
                  <span className="whitespace-nowrap text-right text-[11px] tabular-nums text-zinc-500">
                    <span className="font-semibold text-zinc-900">{full(total)}</span> · {total ? ((r.values[0] / total) * 100).toFixed(1) : 0}% high
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {single && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600">
            {block.segments.map((s, i) => {
              const total = block.rows[0].values.reduce((a, v) => a + v, 0);
              return (
                <span key={s.key}>
                  {s.label}: <span className="font-semibold text-zinc-900 tabular-nums">{full(block.rows[0].values[i])}</span>{" "}
                  ({total ? ((block.rows[0].values[i] / total) * 100).toFixed(1) : 0}%)
                </span>
              );
            })}
          </div>
        )}
        <Tooltip tip={tip} />
      </div>
    </Frame>
  );
}

// --------------------------------------------------------------------------- heatmap

export function Heatmap({ block }: { block: Extract<AssistantBlock, { type: "heatmap" }> }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const max = Math.max(1, ...block.values.flat());
  const colour = (v: number) => (v <= 0 ? ZERO_CELL : RAMP[Math.min(RAMP.length - 1, Math.floor((v / max) * (RAMP.length - 1)))]);
  // Labels inside a fill: white on the darker half of the ramp, near-black on the lighter half.
  const ink = (v: number) => (v > 0 && v / max >= 0.5 ? "#ffffff" : C.ink);

  function show(e: React.PointerEvent<HTMLElement>, v: number, y: string, x: string) {
    const box = wrap.current!.getBoundingClientRect();
    const cell = e.currentTarget.getBoundingClientRect();
    setTip({ x: cell.left - box.left + cell.width / 2, y: cell.top - box.top, value: full(v), label: `${y} × ${x}` });
  }

  const legend = (
    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
      <span>0</span>
      <span className="inline-block h-2.5 w-20 rounded-sm" style={{ background: `linear-gradient(to right, ${RAMP[0]}, ${RAMP[RAMP.length - 1]})` }} />
      <span className="tabular-nums">{compact(max)}</span>
      <span className="ml-1">{block.measure}</span>
    </div>
  );

  return (
    <Frame title={block.title} legend={legend}>
      <div ref={wrap} className="relative overflow-x-auto">
        <div
          className="grid gap-[2px] text-[11px]"
          style={{ gridTemplateColumns: `minmax(7rem, 11rem) repeat(${block.xLabels.length}, minmax(3.25rem, 1fr))` }}
        >
          <div />
          {block.xLabels.map((x) => (
            <div key={x} className="flex items-end justify-center px-1 pb-1 text-center font-medium leading-tight text-zinc-600 [overflow-wrap:anywhere]" title={x}>{x}</div>
          ))}
          {block.yLabels.map((y, i) => (
            <div key={y} className="contents">
              <div className="flex items-center truncate pr-2 text-zinc-700" title={y}><span className="truncate">{y}</span></div>
              {block.values[i].map((v, j) => (
                <div
                  key={j}
                  className="flex h-8 items-center justify-center rounded-sm tabular-nums hover:outline hover:outline-2 hover:outline-zinc-900"
                  style={{ background: colour(v), color: ink(v) }}
                  onPointerEnter={(e) => show(e, v, y, block.xLabels[j])}
                  onPointerLeave={() => setTip(null)}
                >
                  {v > 0 ? compact(v) : ""}
                </div>
              ))}
            </div>
          ))}
        </div>
        <Tooltip tip={tip} />
      </div>
    </Frame>
  );
}
