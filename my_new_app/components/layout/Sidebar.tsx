"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  DashboardIcon,
  TransactionsIcon,
  AlertIcon,
  InvestigationIcon,
  DocumentsIcon,
  EvidenceIcon,
  KnowledgeIcon,
  AIFindingsIcon,
  AssistantIcon,
  ReviewIcon,
  HistoryIcon,
  LogoutIcon,
  ShieldIcon,
} from "@/components/ui/icons";
import { initials, signOut, useSession } from "@/lib/session";
import { formatPeriod, getAudit, useAllAudits } from "@/lib/audit-store";

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const navSections: NavSection[] = [
  {
    title: "AUDIT",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: <DashboardIcon /> },
      { label: "Transactions", href: "/transactions", icon: <TransactionsIcon /> },
      { label: "Risk Alerts", href: "/risk-alerts", icon: <AlertIcon /> },
      { label: "Investigation", href: "/investigation", icon: <InvestigationIcon /> },
      { label: "History", href: "/history", icon: <HistoryIcon /> },
    ],
  },
  {
    title: "EVIDENCE",
    items: [
      { label: "Documents", href: "/documents", icon: <DocumentsIcon /> },
      { label: "Evidence Matching", href: "/evidence-matching", icon: <EvidenceIcon /> },
    ],
  },
  {
    title: "INTELLIGENCE",
    items: [
      { label: "Audit Knowledge", href: "/audit-knowledge", icon: <KnowledgeIcon /> },
      { label: "AI Findings", href: "/ai-findings", icon: <AIFindingsIcon /> },
      { label: "Audit Assistant", href: "/audit-assistant", icon: <AssistantIcon /> },
      { label: "Document Intelligence", href: "/documents/intelligence", icon: <DocumentsIcon /> },
    ],
  },
  {
    title: "REVIEW",
    items: [
      { label: "Auditor Reviews", href: "/auditor-reviews", icon: <ReviewIcon /> },
    ],
  },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/dashboard";
  if (href === "/investigation") return pathname.startsWith("/investigation");
  return pathname === href;
}

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const session = useSession();
  const email = session?.email ?? "";
  const department = session?.department ?? "";
  useAllAudits(); // re-render when an audit is renamed / its period changes
  const audit = getAudit(session?.auditId);

  async function logOut() {
    await signOut();
    router.replace("/login");
  }

  return (
    <aside className="flex h-screen w-[272px] shrink-0 flex-col border-r border-slate-200/80 bg-[#0b1f3a] text-slate-300">
      <div className="px-5 pb-4 pt-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500 shadow-[0_8px_24px_rgba(59,130,246,.28)]">
            <ShieldIcon className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="text-[13px] font-bold tracking-[0.15em] text-white">SMART AUDIT</p>
            <p className="mt-0.5 text-[9px] font-bold tracking-[0.24em] text-cyan-300">ASSISTANT</p>
          </div>
        </div>

        {audit && (
          <div className="mt-5 rounded-xl border border-white/[0.08] bg-white/[0.055] p-3.5">
            <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-400">Active engagement</p>
            <p className="mt-1.5 truncate text-xs font-semibold text-white" title={audit.name}>{audit.name}</p>
            {formatPeriod(audit) && <p className="mt-1 text-[10px] text-slate-400">{formatPeriod(audit)}</p>}
            <Link href="/audits" className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-300 hover:text-cyan-200">
              Switch audit <span aria-hidden="true">→</span>
            </Link>
          </div>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {audit && navSections.map((section) => (
          <div key={section.title} className="mb-4">
            <p className="mb-1.5 px-3 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">{section.title}</p>
            <ul className="space-y-1">
              {section.items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <li key={item.label}>
                    <Link
                      href={item.href}
                      className={`group flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] transition-all ${active ? "bg-white/[0.11] font-semibold text-white shadow-inner" : "text-slate-400 hover:bg-white/[0.055] hover:text-slate-100"}`}
                    >
                      <span className={active ? "text-cyan-300" : "text-slate-500 group-hover:text-slate-300"}>{item.icon}</span>
                      <span>{item.label}</span>
                      {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-cyan-300" />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/[0.08] px-4 py-4">
        <div className="flex items-center gap-3 rounded-xl px-1">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-white ring-2 ring-white/10">{initials(email)}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white" title={email}>{email || "Auditor"}</p>
            <p className="truncate text-[10px] text-slate-400">{department} auditor</p>
          </div>
          <button type="button" onClick={logOut} title="Log out" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.08] hover:text-white">
            <LogoutIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}