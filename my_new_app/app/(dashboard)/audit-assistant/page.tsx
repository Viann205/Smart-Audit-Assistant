"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SendIcon } from "@/components/ui/icons";
import AssistantBlocks from "@/components/assistant/AssistantBlocks";
import { buildAssistantContext, type AssistantContext } from "@/lib/assistant-context";
import { currentDepartment, scopeQuery } from "@/lib/session";
import type { AssistantBlock, AssistantSource, AssistantState } from "@/lib/assistant-types";

interface UIMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  explanation?: string;
  blocks?: AssistantBlock[];
  sources?: AssistantSource[];
  followUps?: string[];
  links?: { label: string; href: string }[];
  error?: boolean;
}

const SUGGESTIONS: { title: string; questions: string[] }[] = [
  { title: "Risk overview", questions: ["How many high-risk orders are there?", "Which supplier has the most flagged orders?", "Flagged value by department"] },
  { title: "Audit rules", questions: ["How many split purchases?", "Show orders priced above list", "Which rule is broken most often?"] },
  { title: "Reviews & evidence", questions: ["How many findings are still pending?", "Which flagged orders have no documents?", "What documents are uploaded?"] },
  { title: "Guidance", questions: ["What controls apply to split purchases?", "What should I check for unknown suppliers?", "What can I ask?"] },
  { title: "Charts", questions: ["Show the trend of flagged orders over time", "Risk breakdown by supplier", "Heatmap of flagged orders by supplier and department"] },
];

const SOURCE_ICON: Record<AssistantSource["kind"], string> = {
  transactions: "▦", rules: "§", reviews: "✓", documents: "▤", knowledge: "❝", audit: "◷",
};

interface SourceCounts { documents: number | null; knowledge: number | null }

export default function AuditAssistantPage() {
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<AssistantState | null>(null);
  const [ctx, setCtx] = useState<AssistantContext | null>(null);
  const [counts, setCounts] = useState<SourceCounts>({ documents: null, knowledge: null });
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastAnswerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const counter = useRef(0);

  // What the assistant can see, for the sources strip.
  useEffect(() => {
    let alive = true;
    buildAssistantContext().then((c) => { if (alive) setCtx(c); }).catch(() => {});
    const count = (url: string) => fetch(url, { headers: { Accept: "application/json" } }).then((r) => r.json()).then((b) => (b.documents ?? []).length as number).catch(() => null);
    Promise.all([count(`/api/documents?${scopeQuery()}`), count(`/api/knowledge?department=${encodeURIComponent(currentDepartment())}`)])
      .then(([documents, knowledge]) => { if (alive) setCounts({ documents, knowledge }); });
    return () => { alive = false; };
  }, []);

  // Keep the newest answer in view: its top, so long answers are read from the start.
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last) return;
    if (last.role === "assistant") lastAnswerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    else scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    counter.current += 1;
    const userMsg: UIMessage = { id: `u-${counter.current}`, role: "user", content: question };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setBusy(true);
    try {
      const context = await buildAssistantContext();
      setCtx(context);
      const history = [...messages, userMsg].slice(-10).map((m) => ({ role: m.role, content: m.content }));
      const res = await fetch("/api/audit/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history, context, state }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Failed (${res.status})`);
      setState(body.state ?? null);
      setMessages((prev) => [...prev, {
        id: `a-${counter.current}`, role: "assistant", content: String(body.answer ?? "No answer returned."),
        explanation: typeof body.explanation === "string" ? body.explanation : undefined,
        blocks: body.blocks ?? [], sources: body.sources ?? [], followUps: body.followUps ?? [], links: body.links ?? [],
      }]);
    } catch (e) {
      setMessages((prev) => [...prev, { id: `a-${counter.current}`, role: "assistant", content: e instanceof Error ? e.message : "The assistant failed.", error: true }]);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function newChat() {
    setMessages([]);
    setState(null);
    setInput("");
    inputRef.current?.focus();
  }

  const reviewed = ctx?.reviews.length ?? 0;
  const sources = [
    { label: "Transactions", value: ctx?.activeFile ? `${ctx.activeFile.count.toLocaleString()} orders · ${ctx.activeFile.flagged.toLocaleString()} flagged` : "none uploaded", title: ctx?.activeFile?.fileName },
    { label: "Audit rules", value: ctx ? `${ctx.rules.length} rules` : "…" },
    { label: "Reviews", value: ctx ? `${reviewed} reviewed` : "…" },
    { label: "Evidence", value: counts.documents === null ? "…" : `${counts.documents} documents` },
    { label: "Knowledge", value: counts.knowledge === null ? "…" : `${counts.knowledge} documents` },
  ];
  const lastAssistantIndex = messages.map((m) => m.role).lastIndexOf("assistant");

  return (
    <div className="-my-4 flex h-[calc(100vh-2rem)] flex-col">
      {/* Header + sources */}
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 pb-3">
        <div className="mr-auto">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900">AUDIT ASSISTANT</h1>
          <p className="text-xs text-zinc-500">
            {ctx?.audit ? `${ctx.audit.name}` : "Current audit"}
            {ctx?.activeFile ? ` · ${ctx.activeFile.fileName}` : ""} · answers come only from the sources below
          </p>
        </div>
        <button
          type="button"
          onClick={newChat}
          disabled={!messages.length}
          className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
        >
          New conversation
        </button>
      </div>
      <div className="flex flex-wrap gap-2 py-2">
        {sources.map((s) => (
          <span key={s.label} title={s.title} className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-[11px] text-zinc-600">
            <span className="font-semibold text-zinc-800">{s.label}</span> · {s.value}
          </span>
        ))}
      </div>

      {/* Conversation */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50/60">
        <div className="mx-auto max-w-5xl space-y-5 px-4 py-5 sm:px-6">
          {messages.length === 0 && (
            <div className="py-6">
              <p className="text-center text-lg font-semibold text-zinc-900">What would you like to know about this audit?</p>
              <p className="mx-auto mt-1 max-w-2xl text-center text-sm text-zinc-500">
                Ask in plain words. I search the transactions, audit rules, your reviews, evidence documents and the knowledge base,
                and answer with figures, tables and links to each order.
              </p>
              <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2">
                {SUGGESTIONS.map((g) => (
                  <div key={g.title} className="rounded-lg border border-zinc-200 bg-white p-3">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{g.title}</p>
                    <div className="flex flex-col items-start gap-1">
                      {g.questions.map((q) => (
                        <button key={q} type="button" onClick={() => void send(q)} className="text-left text-sm text-blue-700 hover:text-blue-900 hover:underline">
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[75%] rounded-2xl rounded-br-sm bg-zinc-900 px-4 py-2.5 text-sm text-white">{m.content}</div>
              </div>
            ) : (
              <div key={m.id} ref={i === lastAssistantIndex ? lastAnswerRef : undefined} className="scroll-mt-4">
                <div className={`rounded-xl border bg-white p-4 shadow-sm ${m.error ? "border-red-200" : "border-zinc-200"}`}>
                  <p className={`text-[15px] leading-relaxed ${m.error ? "text-red-700" : "text-zinc-900"}`}>{m.content}</p>
                  {m.explanation && (
                    <div className="mt-3 rounded-lg border border-violet-100 bg-violet-50/70 px-3 py-2.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-violet-800">Ollama explanation · verify against the evidence below</p>
                      <p className="mt-1 text-sm leading-relaxed text-zinc-700">{m.explanation}</p>
                    </div>
                  )}
                  {m.links && m.links.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {m.links.map((l) => (
                        <Link key={l.href} href={l.href} className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-700">
                          {l.label} →
                        </Link>
                      ))}
                    </div>
                  )}
                  {m.blocks && m.blocks.length > 0 && <div className="mt-3"><AssistantBlocks blocks={m.blocks} /></div>}
                  {m.sources && m.sources.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-zinc-100 pt-2">
                      <span className="text-[11px] text-zinc-400">Sources:</span>
                      {m.sources.map((s, j) => (
                        <span key={j} className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600">
                          {SOURCE_ICON[s.kind]} {s.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                {m.followUps && m.followUps.length > 0 && i === lastAssistantIndex && !busy && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {m.followUps.map((q) => (
                      <button key={q} type="button" onClick={() => void send(q)} className="rounded-full border border-zinc-300 bg-white px-3 py-1 text-xs text-zinc-700 hover:bg-zinc-100">
                        {q}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ),
          )}

          {busy && (
            <div className="flex items-center gap-2 text-sm text-zinc-500">
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-zinc-400" />
              Searching transactions, rules, reviews, documents and knowledge…
            </div>
          )}
        </div>
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => { e.preventDefault(); void send(input); }}
        className="mt-3 flex items-end gap-2"
      >
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            e.target.style.height = "auto";
            e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); }
          }}
          rows={1}
          placeholder="Ask about orders, suppliers, audit rules, reviews, documents or policy…  (Enter to send, Shift+Enter for a new line)"
          aria-label="Ask the audit assistant"
          className="max-h-40 min-h-[48px] flex-1 resize-none rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-40"
          aria-label="Send"
        >
          <SendIcon />
        </button>
      </form>
    </div>
  );
}
