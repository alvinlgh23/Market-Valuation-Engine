import type { NextRequest } from "next/server";

/** The public address for links in the API docs: the site's domain in production, the request's origin locally. */
export function publicOrigin(request: NextRequest) {
  const domain = process.env.CHAINSTOX_DOMAIN?.trim();
  return domain ? `https://${domain.replace(/^https?:\/\//, "").replace(/\/+$/, "")}` : request.nextUrl.origin;
}
