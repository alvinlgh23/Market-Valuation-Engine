import { NextResponse, type NextRequest } from "next/server";
import { findApiKey, keyFromHeaders, takeRate, type ApiKeyEntry } from "./api-keys";
import { LimitError } from "./access";
import { runtimeError } from "./python-runtime";

// Public API v1: one wrapper for every route. Read-only, saved data only: no route starts a new company build, a
// forced refresh or anything owner-only. Every answer has the same envelope and carries the disclaimer.

export const API_VERSION = "v1";
export const DISCLAIMER = "CHAINSTOX research data for information only. Not investment advice.";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, X-API-Key, Content-Type",
  "Access-Control-Max-Age": "86400",
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

export function apiError(status: number, code: string, message: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ api_version: API_VERSION, error: { code, message } }, { status, headers: { ...CORS, ...headers, "Cache-Control": "no-store" } });
}

export function options() { return new NextResponse(null, { status: 204, headers: CORS }); }

type Handler<P> = (ctx: { request: NextRequest; params: P; key: ApiKeyEntry | null }) => Promise<{ data: unknown; as_of?: string | null; source?: string | null }>;

/** Wrap a v1 route. `open` routes (index, OpenAPI document) need no key and are not counted. */
export function v1<P = Record<string, string>>(handler: Handler<P>, options: { open?: boolean } = {}) {
  return async (request: NextRequest, context: { params: Promise<unknown> }) => {
    let key: ApiKeyEntry | null = null;
    const rateHeaders: Record<string, string> = {};
    if (!options.open) {
      const sent = keyFromHeaders(request.headers);
      if (!sent) return apiError(401, "MISSING_KEY", "Send your API key as 'Authorization: Bearer <key>'.", { "WWW-Authenticate": "Bearer" });
      key = findApiKey(sent);
      if (!key) return apiError(401, "INVALID_KEY", "This API key is not valid or has been revoked.", { "WWW-Authenticate": "Bearer" });
      const rate = takeRate(key);
      if (!rate.ok) return apiError(429, rate.scope === "day" ? "DAILY_LIMIT" : "RATE_LIMIT", rate.scope === "day" ? `Daily limit of ${rate.limit} requests reached.` : `Limit of ${rate.limit} requests a minute reached.`, { "Retry-After": String(rate.retryAfter) });
      rateHeaders["X-RateLimit-Limit"] = String(rate.limit);
      rateHeaders["X-RateLimit-Remaining"] = String(rate.remaining);
      rateHeaders["X-RateLimit-Day-Remaining"] = String(rate.dayRemaining);
    }
    try {
      const params = ((await context.params) ?? {}) as P;
      const result = await handler({ request, params, key });
      return NextResponse.json(
        { api_version: API_VERSION, as_of: result.as_of ?? null, source: result.source ?? null, disclaimer: DISCLAIMER, data: result.data },
        { headers: { ...CORS, ...rateHeaders, "Cache-Control": options.open ? "public, max-age=300" : "private, no-store" } },
      );
    } catch (error) {
      if (error instanceof ApiError) return apiError(error.status, error.code, error.message, rateHeaders);
      if (error instanceof LimitError) return apiError(error.status, error.code, error.message, { ...rateHeaders, ...(error.status === 503 ? { "Retry-After": "60" } : {}) });
      const failure = runtimeError(error);
      console.error(`[api/v1] ${request.nextUrl.pathname} failed: ${failure.code} ${failure.message}`);
      return apiError(502, "UPSTREAM_ERROR", "The data could not be read right now. Please try again later.", rateHeaders);
    }
  };
}

const TICKER = /^[A-Z][A-Z0-9.^=-]{0,11}$/;

/** Upper-case ticker from a path segment; 400 when it is not one. */
export function tickerParam(raw: unknown) {
  const ticker = decodeURIComponent(String(raw ?? "")).trim().toUpperCase();
  if (!TICKER.test(ticker)) throw new ApiError(400, "INVALID_TICKER", "Not a valid ticker.");
  return ticker;
}

/** Covered, but the saved result the route serves has not been written yet (it is built by the daily refresh). */
export function savedDataUnavailable(what: string): never {
  throw new ApiError(503, "SAVED_DATA_UNAVAILABLE", `The saved ${what} is not available yet. It is built by the daily refresh; please try again later.`);
}

export function notSaved(ticker: string): never {
  throw new ApiError(404, "NOT_COVERED", `No saved research for ${ticker}. The API serves companies already covered on the site; see GET /api/v1/companies.`);
}
