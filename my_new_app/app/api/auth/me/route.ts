import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifyToken } from "@/lib/auth/token";

/** Who the session cookie belongs to (proxy.ts already rejects requests without one). */
export async function GET(req: NextRequest) {
  const session = verifyToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  return NextResponse.json({ email: session.sub, expiresAt: new Date(session.exp * 1000).toISOString() });
}
