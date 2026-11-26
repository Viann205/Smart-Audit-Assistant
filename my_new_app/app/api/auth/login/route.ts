import { NextRequest, NextResponse } from "next/server";
import { verifyLogin } from "@/lib/auth/users";
import { clientIp, hitLoginLimit } from "@/lib/auth/rate-limit";
import { createToken, REMEMBER_TTL_S, SESSION_COOKIE, SESSION_TTL_S } from "@/lib/auth/token";

export async function POST(req: NextRequest) {
  const wait = hitLoginLimit(clientIp(req.headers));
  if (wait > 0) {
    return NextResponse.json(
      { error: "Too many sign-in attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(wait) } }
    );
  }

  let body: { email?: unknown; password?: unknown; remember?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const email = typeof body.email === "string" ? body.email : "";
  const password = typeof body.password === "string" ? body.password : "";
  const remember = body.remember === true;
  if (!email || !password || email.length > 254 || password.length > 1024) {
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }

  let token: string;
  let result;
  try {
    result = await verifyLogin(email, password);
    if (!result.ok) {
      const error =
        result.reason === "locked"
          ? "This account is temporarily locked after too many failed attempts. Try again in 15 minutes."
          : "Invalid email or password.";
      return NextResponse.json({ error }, { status: 401 });
    }
    token = createToken(result.email, remember ? REMEMBER_TTL_S : SESSION_TTL_S);
  } catch (err) {
    console.error("[auth] sign-in failed:", err);
    return NextResponse.json({ error: "Sign-in is not available. Check the server configuration." }, { status: 500 });
  }

  const res = NextResponse.json({ email: result.email });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    // Without "Remember me" it is a browser-session cookie (the token still expires after 8h).
    ...(remember ? { maxAge: REMEMBER_TTL_S } : {}),
  });
  return res;
}
