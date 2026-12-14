import type { NextRequest } from "next/server";

// Addresses a server listens on, never a place a partner can reach. Next.js builds request.nextUrl from the bind
// address (0.0.0.0:3000 in the container), so it is only trusted when it is not one of these.
const BIND_HOSTS = new Set(["0.0.0.0", "::", "[::]"]);

function hostOf(value: string | null | undefined) {
  return value?.split(",")[0]?.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "") || "";
}

function isBind(host: string) {
  return BIND_HOSTS.has(host.replace(/:\d+$/, "")) || host.startsWith("[::]");
}

function isLocal(host: string) {
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) || /\.localhost(:\d+)?$/.test(host);
}

/** The public address for links in the API docs: CHAINSTOX_DOMAIN when set; else the host the visitor used, as the
 *  proxy (Caddy, Cloudflare Tunnel) forwards it; never the container's bind address. */
export function publicOrigin(request: NextRequest) {
  const domain = hostOf(process.env.CHAINSTOX_DOMAIN);
  if (domain) return `https://${domain}`;
  const headers = request.headers;
  const host = [hostOf(headers.get("x-forwarded-host")), hostOf(headers.get("host"))].find((h) => h && !isBind(h));
  if (host) {
    const forwarded = headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto = forwarded === "http" || forwarded === "https" ? forwarded : isLocal(host) ? "http" : "https";
    return `${proto}://${host}`;
  }
  const own = request.nextUrl.origin;
  return isBind(hostOf(own.replace(/^https?:\/\//, ""))) ? own.replace(/\/\/[^/]+/, "//localhost:3000") : own;
}
