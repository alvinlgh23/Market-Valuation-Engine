import { NextResponse, type NextRequest } from "next/server";
import { publicOrigin } from "../../../../lib/api-origin";
import { openApiDocument } from "../../../../lib/api-v1-openapi";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../lib/api-v1";

// GET /api/v1/openapi.json: the machine-readable description (OpenAPI 3.1). No key needed.
export function GET(request: NextRequest) {
  return NextResponse.json(openApiDocument(publicOrigin(request)), { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } });
}
