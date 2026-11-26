"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EyeIcon, EyeOffIcon, ShieldIcon } from "@/components/ui/icons";
import { signIn } from "@/lib/session";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: { preventDefault(): void }) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, remember: rememberMe }),
      });
      const data = (await res.json().catch(() => ({}))) as { email?: string; error?: string };
      if (!res.ok || !data.email) {
        setError(data.error ?? "Sign-in failed. Try again.");
        setPassword("");
        return;
      }
      signIn(data.email, rememberMe);
      // Only same-site paths, so a crafted ?next= link cannot send users elsewhere.
      const next = new URLSearchParams(window.location.search).get("next");
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/audits");
    } catch {
      setError("Cannot reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#edf2f8] p-3 sm:p-5">
      <div className="mx-auto grid min-h-[calc(100vh-24px)] max-w-[1500px] overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-[0_24px_70px_rgba(15,23,42,0.12)] lg:grid-cols-[1.12fr_0.88fr]">
        <section className="relative hidden overflow-hidden bg-[#091b33] lg:flex lg:flex-col">
          <div className="absolute inset-0 login-grid opacity-30" />
          <div className="relative z-10 flex items-center gap-3 px-10 pt-9">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-500 shadow-[0_10px_30px_rgba(59,130,246,.35)]">
              <ShieldIcon className="h-6 w-6 text-white" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-[0.16em] text-white">SMART AUDIT</p>
              <p className="mt-0.5 text-[10px] font-bold tracking-[0.24em] text-cyan-300">ASSISTANT</p>
            </div>
          </div>

          <div className="relative z-10 px-10 pt-12 xl:px-14 xl:pt-16">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.07] px-3 py-1.5 text-xs font-medium text-cyan-100 backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />
              Procurement Audit Intelligence
            </div>
            <h1 className="max-w-xl text-4xl font-semibold leading-[1.08] tracking-tight text-white xl:text-5xl">
              Turn audit data into clear decisions.
            </h1>
            <p className="mt-5 max-w-lg text-sm leading-6 text-slate-300 xl:text-base">
              Detect anomalies, reconcile evidence and investigate findings in one secure workspace.
            </p>
          </div>

          <div className="relative z-10 mx-10 mt-8 flex-1 xl:mx-14">
            <div className="absolute inset-x-0 bottom-[-24px] mx-auto max-w-[760px] overflow-hidden rounded-t-2xl border border-white/10 bg-white/[0.04] shadow-2xl">
              {/* Original SVG artwork created specifically for this audit application */}
              <img
                src="/audit-intelligence-illustration.svg"
                alt="Illustration of audit intelligence dashboards and evidence matching"
                className="block w-full"
              />
            </div>
          </div>
        </section>

        <section className="flex items-center justify-center px-6 py-10 sm:px-12 xl:px-16">
          <div className="w-full max-w-[420px]">
            <div className="mb-10 flex items-center gap-3 lg:hidden">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#091b33]">
                <ShieldIcon className="h-5 w-5 text-white" />
              </div>
              <div>
                <p className="text-sm font-bold tracking-[0.12em] text-slate-900">SMART AUDIT</p>
                <p className="text-[10px] font-bold tracking-[0.18em] text-blue-600">ASSISTANT</p>
              </div>
            </div>

            <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-blue-600">Secure access</p>
            <h2 className="text-3xl font-semibold tracking-tight text-slate-950">Welcome back</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">Sign in to continue to your audit workspace.</p>

            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              <div>
                <label htmlFor="email" className="mb-2 block text-sm font-semibold text-slate-700">Email / Username</label>
                <input
                  id="email"
                  type="text"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="auditor@organisation.com"
                  autoComplete="username"
                  className="h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
                  required
                />
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-sm font-semibold text-slate-700">Password</label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    className="h-12 w-full rounded-lg border border-slate-300 bg-white px-4 pr-12 text-sm text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Remember me on this device
              </label>

              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="h-12 w-full rounded-lg bg-[#091b33] text-sm font-semibold text-white shadow-[0_10px_24px_rgba(9,27,51,.18)] transition hover:bg-[#12315a] focus:outline-none focus:ring-4 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Signing in…" : "Sign in"}
              </button>
            </form>

            <p className="mt-8 text-center text-xs text-slate-400">© 2026 Smart Audit Assistant · Internal use only</p>
          </div>
        </section>
      </div>
    </main>
  );
}
