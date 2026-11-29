import { NextResponse, type NextRequest } from "next/server";
import { clientIp, isOwner, keyMatches, openMode, OWNER_COOKIE, ownerCookieValue } from "../../../lib/access";

export const dynamic = "force-dynamic";

// Owner sign-in (public launch, 2026-11-27): POST the key once; an httpOnly cookie holds a hash of it for 30 days.
const failures = new Map<string, number[]>();

export async function GET(request: NextRequest) {
  return NextResponse.json({ owner: isOwner(request), open: openMode() });
}

export async function POST(request: NextRequest) {
  const ip = clientIp(request.headers);
  const now = Date.now();
  const recent = (failures.get(ip) ?? []).filter((t) => now - t < 15 * 60_000);
  if (recent.length >= 5) return NextResponse.json({ ok: false, error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  let key = "";
  try { key = String(((await request.json()) as { key?: unknown }).key ?? "").trim(); } catch { /* empty body */ }
  if (!keyMatches(key)) {
    failures.set(ip, [...recent, now]);
    return NextResponse.json({ ok: false, error: "That key is not right." }, { status: 401 });
  }
  failures.delete(ip);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(OWNER_COOKIE, ownerCookieValue(key), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 30 * 86_400 });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(OWNER_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return response;
}
