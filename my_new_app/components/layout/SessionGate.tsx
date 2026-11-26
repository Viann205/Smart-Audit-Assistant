"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { syncWithServer, useSession } from "@/lib/session";

/**
 * Dashboard pages need a signed-in auditor + department, and an audit chosen
 * on the Audits page; otherwise send them to login / the audit picker.
 * proxy.ts already blocks requests without a valid session cookie; this checks
 * the cookie once more on load so an expired sign-in is noticed client-side.
 */
export default function SessionGate({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [checked, setChecked] = useState(false);
  const needsAudit = !!session && !session.auditId && pathname !== "/audits";

  useEffect(() => {
    let cancelled = false;
    syncWithServer().then((ok) => {
      if (cancelled) return;
      if (!ok) router.replace("/login");
      setChecked(true);
    });
    return () => { cancelled = true; };
  }, [router]);

  useEffect(() => {
    if (checked && needsAudit) router.replace("/audits");
  }, [checked, needsAudit, router]);

  // undefined = still reading the session (server render / hydration).
  if (!checked || !session || needsAudit) return null;
  return <>{children}</>;
}
