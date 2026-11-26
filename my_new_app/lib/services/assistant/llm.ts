/** Env-configured LLM client (OpenAI-compatible chat completions).
 * No key -> returns null so orchestrator falls back to deterministic answers.
 * Never called from client; server route only.
 */

export interface LlmChatMsg { role: "system" | "user" | "assistant"; content: string }

function cfg() {
  return {
    key: process.env.LLM_API_KEY?.trim() ?? "",
    url: process.env.LLM_API_URL?.trim() || "https://api.openai.com/v1/chat/completions",
    model: process.env.LLM_MODEL?.trim() || "gpt-4o-mini",
    timeout: Number(process.env.LLM_TIMEOUT_MS ?? 30000) || 30000,
    maxTokens: Number(process.env.LLM_MAX_TOKENS ?? 1200) || 1200,
  };
}

export function llmConfigured(): boolean {
  return Boolean(process.env.LLM_API_KEY?.trim());
}

export async function llmComplete(system: string, user: string, history: LlmChatMsg[] = []): Promise<string | null> {
  const c = cfg();
  if (!c.key) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), c.timeout);
  try {
    const res = await fetch(c.url, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.key}` },
      body: JSON.stringify({
        model: c.model,
        max_tokens: c.maxTokens,
        temperature: 0.2,
        messages: [{ role: "system", content: system }, ...history.slice(-8), { role: "user", content: user }],
      }),
    });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    const text: string | undefined =
      body?.choices?.[0]?.message?.content ?? body?.choices?.[0]?.text;
    return typeof text === "string" && text.trim() ? text.trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}
