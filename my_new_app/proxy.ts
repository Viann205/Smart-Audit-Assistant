import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, verifyToken } from "@/lib/auth/token";

/** Reachable without signing in. */
const PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  // The worker has no browser session; this endpoint authenticates itself
  // with RENDER_WORKER_SECRET in its route handler.
  "/api/documents/worker-callback",
]);

/**
 * Server-side gate: every page and API request needs a valid session cookie.
 * Pages redirect to /login; API calls get 401.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const signedIn = verifyToken(request.cookies.get(SESSION_COOKIE)?.value) !== null;

  if (PUBLIC_PATHS.has(pathname)) {
    if (signedIn && pathname === "/login") return NextResponse.redirect(new URL("/audits", request.url));
    return NextResponse.next();
  }
  if (signedIn) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  const res = NextResponse.redirect(login);
  // Drop an expired or tampered cookie.
  if (request.cookies.has(SESSION_COOKIE)) res.cookies.delete(SESSION_COOKIE);
  return res;
}

export const config = {
  // Everything except Next.js assets and files in public/.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
