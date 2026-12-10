import type { NextRequest } from "next/server";
import { publicOrigin } from "../../../../lib/api-origin";
import { openApiDocument } from "../../../../lib/api-v1-openapi";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/v1/docs: a plain, self-contained page for people integrating (no outside scripts). No key needed.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function GET(request: NextRequest) {
  const origin = publicOrigin(request);
  const spec = openApiDocument(origin);
  const base = `${origin}/api/v1`;
  const rows = Object.entries(spec.paths).map(([p, v]) => {
    const op = v.get as { summary: string; description: string; parameters?: Array<{ name: string; in: string }> };
    const example = p.replace("{ticker}", "NVDA") + (op.parameters?.some((x) => x.in === "query") ? "?q=nvidia" : "");
    return `<section><h3><span class="m">GET</span> <code>${esc(p)}</code></h3><p>${esc(op.description)}</p><pre>curl -H "Authorization: Bearer $CHAINSTOX_KEY" ${esc(base + example)}</pre></section>`;
  }).join("\n");
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CHAINSTOX API v1</title>
<style>body{font:15px/1.55 system-ui,-apple-system,sans-serif;max-width:820px;margin:40px auto;padding:0 20px;color:#1b2026}h1{font-size:26px;margin-bottom:4px}h2{margin-top:36px;font-size:19px}h3{font-size:15px;margin:22px 0 4px}code,pre{font:13px ui-monospace,Menlo,monospace}pre{background:#f3f5f7;padding:10px 12px;border-radius:6px;overflow-x:auto}.m{background:#1b6e4a;color:#fff;border-radius:4px;padding:1px 6px;font-size:12px}.muted{color:#5f6873}table{border-collapse:collapse}td{padding:3px 14px 3px 0;vertical-align:top}</style></head><body>
<h1>CHAINSTOX API <span class="muted">v1</span></h1>
<p class="muted">${esc(spec.info.description)}</p>
<h2>Getting started</h2>
<p>Base URL: <code>${esc(base)}</code>. Every request needs your key in the <code>Authorization</code> header. Ask the site owner for a key.</p>
<pre>curl -H "Authorization: Bearer $CHAINSTOX_KEY" ${esc(base)}/companies</pre>
<p>Every answer has the same shape:</p>
<pre>{ "api_version": "v1", "as_of": "2026-12-09", "source": "SAVED_CARD", "disclaimer": "...", "data": { ... } }</pre>
<h2>Errors and limits</h2>
<table>
<tr><td><code>401</code></td><td>MISSING_KEY / INVALID_KEY: no key, a wrong key or a revoked key.</td></tr>
<tr><td><code>404</code></td><td>NOT_COVERED: the company has no saved research yet.</td></tr>
<tr><td><code>429</code></td><td>RATE_LIMIT / DAILY_LIMIT: wait the seconds in <code>Retry-After</code>.</td></tr>
<tr><td><code>503</code></td><td>BUSY: the server is busy; try again in a minute.</td></tr>
</table>
<p>Responses carry <code>X-RateLimit-Remaining</code> and <code>X-RateLimit-Day-Remaining</code>.</p>
<h2>Endpoints</h2>
${rows}
<h2>Machine-readable</h2>
<p><a href="${esc(base)}/openapi.json">openapi.json</a> (OpenAPI 3.1): load it into Postman, Insomnia or a code generator.</p>
</body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
